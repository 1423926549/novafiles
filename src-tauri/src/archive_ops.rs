use crate::fs_ops::classify_kind;
use crate::models::{ArchiveEntry, ArchiveListing, ArchiveOpResult};
use chrono::{DateTime, Local};
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, BufReader};
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::time::Instant;
use tar::{Archive as TarArchive, Builder as TarBuilder};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(windows)]
mod win_cp {
    #[link(name = "kernel32")]
    extern "system" {
        fn MultiByteToWideChar(
            code_page: u32,
            dw_flags: u32,
            lp_multi_byte_str: *const u8,
            cb_multi_byte: i32,
            lp_wide_char_str: *mut u16,
            cch_wide_char: i32,
        ) -> i32;
    }

    pub fn multi_byte_to_string(code_page: u32, bytes: &[u8]) -> Option<String> {
        if bytes.is_empty() {
            return Some(String::new());
        }
        let src_len = i32::try_from(bytes.len()).ok()?;
        unsafe {
            let needed = MultiByteToWideChar(
                code_page,
                0x0000_0008, // MB_ERR_INVALID_CHARS
                bytes.as_ptr(),
                src_len,
                std::ptr::null_mut(),
                0,
            );
            if needed <= 0 {
                return None;
            }
            let mut wide = vec![0u16; needed as usize];
            let written = MultiByteToWideChar(
                code_page,
                0x0000_0008,
                bytes.as_ptr(),
                src_len,
                wide.as_mut_ptr(),
                needed,
            );
            if written <= 0 {
                return None;
            }
            Some(String::from_utf16_lossy(&wide[..written as usize]))
        }
    }
}

/// Decodes piped stdout/stderr from Windows console tools (`tar.exe` / `bsdtar`),
/// which emit text in the system ANSI code page (`CP_ACP`, e.g. GBK/936 on Chinese Windows).
fn decode_system_output(bytes: &[u8]) -> String {
    #[cfg(windows)]
    {
        if let Some(s) = win_cp::multi_byte_to_string(0, bytes) {
            return s;
        }
        if let Some(s) = win_cp::multi_byte_to_string(936, bytes) {
            return s;
        }
    }
    String::from_utf8_lossy(bytes).into_owned()
}

/// Decodes raw path bytes inside `.zip` / `.tar` archives: prefers valid UTF-8,
/// then falls back to Windows ANSI (`CP_ACP`) and GBK (`936`) for legacy Chinese archives.
fn decode_archive_bytes(bytes: &[u8]) -> String {
    if let Ok(s) = std::str::from_utf8(bytes) {
        return s.to_string();
    }
    #[cfg(windows)]
    {
        if let Some(s) = win_cp::multi_byte_to_string(0, bytes) {
            return s;
        }
        if let Some(s) = win_cp::multi_byte_to_string(936, bytes) {
            return s;
        }
    }
    String::from_utf8_lossy(bytes).into_owned()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ArchiveKind {
    Zip,
    TarGz,
    Tar,
    SystemTar,
}

fn detect_archive_kind(path: &Path) -> Result<(ArchiveKind, &'static str), String> {
    let lower = path
        .file_name()
        .map(|n| n.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();

    if lower.ends_with(".zip") {
        Ok((ArchiveKind::Zip, "ZIP"))
    } else if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") {
        Ok((ArchiveKind::TarGz, "TAR.GZ"))
    } else if lower.ends_with(".tar") {
        Ok((ArchiveKind::Tar, "TAR"))
    } else if lower.ends_with(".7z") {
        Ok((ArchiveKind::SystemTar, "7Z"))
    } else if lower.ends_with(".rar") {
        Ok((ArchiveKind::SystemTar, "RAR"))
    } else if lower.ends_with(".tar.bz2") || lower.ends_with(".tbz2") {
        Ok((ArchiveKind::SystemTar, "TAR.BZ2"))
    } else if lower.ends_with(".tar.xz") || lower.ends_with(".txz") {
        Ok((ArchiveKind::SystemTar, "TAR.XZ"))
    } else if lower.ends_with(".tar.zst") {
        Ok((ArchiveKind::SystemTar, "TAR.ZST"))
    } else {
        Err(format!("暂不支持该压缩包格式: {}", path.display()))
    }
}

/// Sanitizes an archive member path into a safe relative `PathBuf`,
/// rejecting any path traversal (`..`), root prefix, or drive component.
pub fn sanitize_rel_path(raw: &str) -> Option<PathBuf> {
    let normalized = raw.trim().replace('\\', "/");
    if normalized.is_empty() || normalized.starts_with('/') {
        return None;
    }

    let mut clean = PathBuf::new();
    for seg in normalized.split('/') {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." || (seg.len() >= 2 && seg.as_bytes()[1] == b':') {
            return None;
        }
        let candidate = Path::new(seg);
        if candidate
            .components()
            .any(|c| !matches!(c, Component::Normal(_)))
        {
            return None;
        }
        clean.push(seg);
    }

    if clean.as_os_str().is_empty() {
        None
    } else {
        Some(clean)
    }
}

fn normalize_archive_path(raw: &str) -> Option<String> {
    let rel = sanitize_rel_path(raw)?;
    let parts: Vec<String> = rel
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().to_string()),
            _ => None,
        })
        .collect();
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

fn make_entry(
    norm_path: String,
    is_dir: bool,
    size: u64,
    compressed_size: u64,
    modified_str: String,
) -> ArchiveEntry {
    let (parent_dir, name) = match norm_path.rsplit_once('/') {
        Some((p, n)) => (p.to_string(), n.to_string()),
        None => (String::new(), norm_path.clone()),
    };
    let ext = if is_dir {
        String::new()
    } else {
        Path::new(&name)
            .extension()
            .map(|e| e.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default()
    };
    let kind = classify_kind(&ext, is_dir).to_string();

    ArchiveEntry {
        path: norm_path,
        name,
        parent_dir,
        is_dir,
        size,
        compressed_size,
        modified_str,
        ext,
        kind,
    }
}

fn synthesize_parent_dirs(raw_entries: Vec<ArchiveEntry>) -> Vec<ArchiveEntry> {
    let mut map: HashMap<String, ArchiveEntry> = HashMap::new();
    for entry in raw_entries {
        if let Some(existing) = map.get_mut(&entry.path) {
            if !existing.is_dir || entry.size > existing.size {
                *existing = entry;
            }
        } else {
            map.insert(entry.path.clone(), entry);
        }
    }

    let paths: Vec<String> = map.keys().cloned().collect();
    for full in paths {
        let mut cur = full.as_str();
        while let Some((parent, _)) = cur.rsplit_once('/') {
            if parent.is_empty() {
                break;
            }
            if !map.contains_key(parent) {
                map.insert(
                    parent.to_string(),
                    make_entry(parent.to_string(), true, 0, 0, "--".to_string()),
                );
            }
            cur = parent;
        }
    }

    let mut entries: Vec<ArchiveEntry> = map.into_values().collect();
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.path.to_ascii_lowercase().cmp(&b.path.to_ascii_lowercase()))
    });
    entries
}

fn format_unix_mtime(mtime: u64) -> String {
    if mtime == 0 {
        return "--".to_string();
    }
    match DateTime::from_timestamp(mtime as i64, 0) {
        Some(utc) => {
            let local: DateTime<Local> = utc.into();
            local.format("%Y-%m-%d %H:%M").to_string()
        }
        None => "--".to_string(),
    }
}

fn format_zip_dt(dt: Option<zip::DateTime>) -> String {
    match dt {
        Some(d) => format!(
            "{:04}-{:02}-{:02} {:02}:{:02}",
            d.year(),
            d.month(),
            d.day(),
            d.hour(),
            d.minute()
        ),
        None => "--".to_string(),
    }
}

fn parse_bsdtar_line(line: &str) -> Option<ArchiveEntry> {
    let trimmed = line.trim_end_matches(['\r', '\n']);
    if trimmed.is_empty() {
        return None;
    }

    let is_dir = trimmed.starts_with('d') || trimmed.ends_with('/');
    // bsdtar -tvf format on Windows typically looks like:
    // drwxr-xr-x  0 0      0           0 Dec  9 10:59 folder/
    // -rw-r--r--  0 0      0       12345 Dec  9  2026 path/to/file.txt
    // Split at most 9 tokens so file paths containing spaces stay intact.
    let mut parts = Vec::with_capacity(9);
    let bytes = trimmed.as_bytes();
    let mut i = 0;
    let len = bytes.len();
    while parts.len() < 8 && i < len {
        while i < len && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= len {
            break;
        }
        let start = i;
        while i < len && !bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        parts.push(&trimmed[start..i]);
    }
    while i < len && bytes[i].is_ascii_whitespace() {
        i += 1;
    }

    if parts.len() == 8 && i < len {
        let size = parts[4].parse::<u64>().unwrap_or(0);
        let date_str = format!("{} {} {}", parts[5], parts[6], parts[7]);
        let raw_name = trimmed[i..].trim();
        let norm = normalize_archive_path(raw_name)?;
        return Some(make_entry(norm, is_dir, size, 0, date_str));
    }

    let norm = normalize_archive_path(trimmed)?;
    Some(make_entry(norm, is_dir, 0, 0, "--".to_string()))
}

fn new_tar_cmd() -> Command {
    let mut cmd = Command::new("tar.exe");
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

fn list_via_system_tar(archive_path: &Path) -> Result<Vec<ArchiveEntry>, String> {
    let out = new_tar_cmd()
        .arg("-tvf")
        .arg(archive_path)
        .output()
        .map_err(|e| format!("无法调用系统 tar.exe 读取压缩包: {e}"))?;

    if !out.status.success() {
        let err = decode_system_output(&out.stderr).trim().to_string();
        return Err(if err.is_empty() {
            "读取压缩包目录失败，可能已损坏或受密码保护".to_string()
        } else {
            format!("读取压缩包失败: {err}")
        });
    }

    let stdout = decode_system_output(&out.stdout);
    let mut entries = Vec::new();
    for line in stdout.lines() {
        if let Some(entry) = parse_bsdtar_line(line) {
            entries.push(entry);
        }
    }

    if entries.is_empty() {
        let fallback = new_tar_cmd()
            .arg("-tf")
            .arg(archive_path)
            .output()
            .map_err(|e| format!("无法调用系统 tar.exe 读取压缩包: {e}"))?;
        if fallback.status.success() {
            for line in decode_system_output(&fallback.stdout).lines() {
                let raw = line.trim();
                let is_dir = raw.ends_with('/') || raw.ends_with('\\');
                if let Some(norm) = normalize_archive_path(raw) {
                    entries.push(make_entry(norm, is_dir, 0, 0, "--".to_string()));
                }
            }
        }
    }

    Ok(entries)
}

fn collect_raw_tar_entries<R: io::Read>(mut archive: TarArchive<R>) -> Result<Vec<ArchiveEntry>, String> {
    let mut list = Vec::new();
    let iter = archive
        .entries()
        .map_err(|e| format!("读取 TAR 归档内容失败: {e}"))?;

    for item in iter {
        let entry = item.map_err(|e| format!("解析 TAR 条目失败: {e}"))?;
        let header = entry.header();
        let is_dir = header.entry_type().is_dir();
        let size = header.size().unwrap_or(0);
        let mtime = header.mtime().unwrap_or(0);
        let raw_str = decode_archive_bytes(&entry.path_bytes());
        if let Some(norm) = normalize_archive_path(&raw_str) {
            list.push(make_entry(
                norm,
                is_dir,
                if is_dir { 0 } else { size },
                0,
                format_unix_mtime(mtime),
            ));
        }
    }
    Ok(list)
}

fn zip_entry_name<R: io::Read>(zf: &zip::read::ZipFile<'_, R>) -> String {
    match zf.name() {
        Ok(cow) => cow.into_owned(),
        Err(_) => decode_archive_bytes(zf.name_raw()),
    }
}

pub fn list_archive(archive_path: String) -> Result<ArchiveListing, String> {
    let started = Instant::now();
    let path = Path::new(&archive_path);
    if !path.is_file() {
        return Err(format!("找不到压缩包文件: {archive_path}"));
    }

    let archive_size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let archive_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| archive_path.clone());
    let (kind, format_label) = detect_archive_kind(path)?;

    let raw_entries = match kind {
        ArchiveKind::Zip => {
            let file = File::open(path).map_err(|e| format!("打开 ZIP 文件失败: {e}"))?;
            let mut zip = ZipArchive::new(BufReader::new(file))
                .map_err(|e| format!("解析 ZIP 压缩包失败: {e}"))?;
            let mut list = Vec::with_capacity(zip.len());
            for i in 0..zip.len() {
                let zf = zip
                    .by_index(i)
                    .map_err(|e| format!("读取 ZIP 条目失败: {e}"))?;
                let is_dir = zf.is_dir();
                let size = if is_dir { 0 } else { zf.size() };
                let compressed_size = if is_dir { 0 } else { zf.compressed_size() };
                let modified_str = format_zip_dt(zf.last_modified());
                let raw_name = zip_entry_name(&zf);
                if let Some(norm) = normalize_archive_path(&raw_name) {
                    list.push(make_entry(norm, is_dir, size, compressed_size, modified_str));
                }
            }
            list
        }
        ArchiveKind::Tar => {
            let file = File::open(path).map_err(|e| format!("打开 TAR 文件失败: {e}"))?;
            collect_raw_tar_entries(TarArchive::new(BufReader::new(file)))?
        }
        ArchiveKind::TarGz => {
            let file = File::open(path).map_err(|e| format!("打开 TAR.GZ 文件失败: {e}"))?;
            let gz = GzDecoder::new(BufReader::new(file));
            collect_raw_tar_entries(TarArchive::new(gz))?
        }
        ArchiveKind::SystemTar => list_via_system_tar(path)?,
    };

    let entries = synthesize_parent_dirs(raw_entries);
    let total_uncompressed: u64 = entries.iter().filter(|e| !e.is_dir).map(|e| e.size).sum();
    let total_entries = entries.len();

    Ok(ArchiveListing {
        archive_path,
        archive_name,
        format: format_label.to_string(),
        total_entries,
        total_uncompressed,
        archive_size,
        entries,
        elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
    })
}

fn prepare_selection(selected_paths: Option<Vec<String>>) -> Option<Vec<String>> {
    let raw = selected_paths?;
    let list: Vec<String> = raw
        .into_iter()
        .filter_map(|p| normalize_archive_path(&p))
        .collect();
    if list.is_empty() {
        None
    } else {
        Some(list)
    }
}

fn matches_selection(entry_norm: &str, is_dir: bool, sel: &Option<Vec<String>>) -> bool {
    let Some(targets) = sel else {
        return true;
    };
    targets.iter().any(|t| {
        entry_norm == t
            || entry_norm.starts_with(&format!("{t}/"))
            || (is_dir && t.starts_with(&format!("{entry_norm}/")))
    })
}

fn extract_tar_reader<R: io::Read>(
    mut archive: TarArchive<R>,
    dest: &Path,
    sel: &Option<Vec<String>>,
) -> Result<(usize, u64), String> {
    let mut count = 0usize;
    let mut total_bytes = 0u64;

    let iter = archive
        .entries()
        .map_err(|e| format!("读取 TAR 归档失败: {e}"))?;
    for item in iter {
        let mut entry = item.map_err(|e| format!("读取 TAR 条目失败: {e}"))?;
        let entry_type = entry.header().entry_type();
        let is_dir = entry_type.is_dir();
        if !is_dir && !entry_type.is_file() {
            continue;
        }
        let raw_str = decode_archive_bytes(&entry.path_bytes());
        let Some(rel) = sanitize_rel_path(&raw_str) else {
            continue;
        };
        let Some(norm) = normalize_archive_path(&raw_str) else {
            continue;
        };
        if !matches_selection(&norm, is_dir, sel) {
            continue;
        }

        let target = dest.join(&rel);
        if is_dir {
            fs::create_dir_all(&target).map_err(|e| format!("创建目录失败: {e}"))?;
        } else {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("创建父目录失败: {e}"))?;
            }
            let mut out = File::create(&target).map_err(|e| format!("创建目标文件失败: {e}"))?;
            let copied = io::copy(&mut entry, &mut out)
                .map_err(|e| format!("写入解压文件失败: {e}"))?;
            total_bytes += copied;
            count += 1;
        }
    }

    Ok((count, total_bytes))
}

pub fn extract_archive(
    archive_path: String,
    dest_dir: String,
    selected_paths: Option<Vec<String>>,
) -> Result<ArchiveOpResult, String> {
    let started = Instant::now();
    let src = Path::new(&archive_path);
    if !src.is_file() {
        return Err(format!("找不到压缩包文件: {archive_path}"));
    }

    let dest = PathBuf::from(&dest_dir);
    fs::create_dir_all(&dest).map_err(|e| format!("创建解压目录失败: {e}"))?;

    let (kind, _) = detect_archive_kind(src)?;
    let sel = prepare_selection(selected_paths);

    let (processed_count, total_bytes) = match kind {
        ArchiveKind::Zip => {
            let file = File::open(src).map_err(|e| format!("打开 ZIP 文件失败: {e}"))?;
            let mut zip = ZipArchive::new(BufReader::new(file))
                .map_err(|e| format!("解析 ZIP 文件失败: {e}"))?;
            let mut count = 0usize;
            let mut bytes = 0u64;

            for i in 0..zip.len() {
                let mut zf = zip
                    .by_index(i)
                    .map_err(|e| format!("读取 ZIP 条目失败: {e}"))?;
                let is_dir = zf.is_dir();
                let raw_name = zip_entry_name(&zf);
                let Some(rel) = sanitize_rel_path(&raw_name) else {
                    continue;
                };
                let Some(norm) = normalize_archive_path(&raw_name) else {
                    continue;
                };
                if !matches_selection(&norm, is_dir, &sel) {
                    continue;
                }

                let target = dest.join(&rel);
                if is_dir {
                    fs::create_dir_all(&target).map_err(|e| format!("创建目录失败: {e}"))?;
                } else {
                    if let Some(parent) = target.parent() {
                        fs::create_dir_all(parent).map_err(|e| format!("创建父目录失败: {e}"))?;
                    }
                    let mut out =
                        File::create(&target).map_err(|e| format!("创建目标文件失败: {e}"))?;
                    let copied = io::copy(&mut zf, &mut out)
                        .map_err(|e| format!("写入解压文件失败: {e}"))?;
                    bytes += copied;
                    count += 1;
                }
            }
            (count, bytes)
        }
        ArchiveKind::Tar => {
            let file = File::open(src).map_err(|e| format!("打开 TAR 文件失败: {e}"))?;
            extract_tar_reader(TarArchive::new(BufReader::new(file)), &dest, &sel)?
        }
        ArchiveKind::TarGz => {
            let file = File::open(src).map_err(|e| format!("打开 TAR.GZ 文件失败: {e}"))?;
            let gz = GzDecoder::new(BufReader::new(file));
            extract_tar_reader(TarArchive::new(gz), &dest, &sel)?
        }
        ArchiveKind::SystemTar => {
            let mut cmd = new_tar_cmd();
            cmd.arg("-xf").arg(src).arg("-C").arg(&dest);

            let mut matched_raw = Vec::new();
            if let Some(ref targets) = sel {
                let list_out = new_tar_cmd()
                    .arg("-tf")
                    .arg(src)
                    .output()
                    .map_err(|e| format!("读取压缩包索引失败: {e}"))?;
                if list_out.status.success() {
                    for line in decode_system_output(&list_out.stdout).lines() {
                        let raw = line.trim_end_matches(['\r', '\n']);
                        let is_dir = raw.ends_with('/') || raw.ends_with('\\');
                        if let Some(norm) = normalize_archive_path(raw) {
                            if targets.iter().any(|t| {
                                norm == *t || norm.starts_with(&format!("{t}/"))
                            }) && !is_dir
                            {
                                matched_raw.push(raw.to_string());
                            } else if is_dir
                                && targets.iter().any(|t| norm == *t || norm.starts_with(&format!("{t}/")))
                            {
                                matched_raw.push(raw.to_string());
                            }
                        }
                    }
                }
                if matched_raw.is_empty() {
                    return Err("压缩包中未找到匹配的选中条目".to_string());
                }
                cmd.arg("--");
                for item in &matched_raw {
                    cmd.arg(item);
                }
            }

            let out = cmd
                .output()
                .map_err(|e| format!("无法调用系统 tar.exe 解压: {e}"))?;
            if !out.status.success() {
                let err = decode_system_output(&out.stderr).trim().to_string();
                return Err(if err.is_empty() {
                    "解压失败，请检查压缩包格式或权限".to_string()
                } else {
                    format!("解压失败: {err}")
                });
            }

            let count = if !matched_raw.is_empty() {
                matched_raw.len()
            } else {
                list_via_system_tar(src)
                    .map(|v| v.iter().filter(|e| !e.is_dir).count())
                    .unwrap_or(1)
            };
            (count, 0)
        }
    };

    Ok(ArchiveOpResult {
        output_path: dest_dir,
        processed_count,
        total_bytes,
        elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
    })
}

fn fnv1a_hash(s: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

pub fn extract_archive_entry_to_temp(
    archive_path: String,
    entry_path: String,
) -> Result<String, String> {
    let src = Path::new(&archive_path);
    if !src.is_file() {
        return Err(format!("找不到压缩包文件: {archive_path}"));
    }
    let norm_target = normalize_archive_path(&entry_path)
        .ok_or_else(|| format!("无效的压缩包条目路径: {entry_path}"))?;
    let file_name = Path::new(&norm_target)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "preview.bin".to_string());

    let stamp = fs::metadata(src)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let key = format!("{}|{}|{}", archive_path, norm_target, stamp);
    let temp_dir = std::env::temp_dir()
        .join("NovaFiles_ArchivePreview")
        .join(format!("{:016x}", fnv1a_hash(&key)));
    fs::create_dir_all(&temp_dir).map_err(|e| format!("创建临时预览目录失败: {e}"))?;

    let (kind, _) = detect_archive_kind(src)?;
    let out_file_path = temp_dir.join(&file_name);

    match kind {
        ArchiveKind::Zip => {
            let file = File::open(src).map_err(|e| format!("打开 ZIP 文件失败: {e}"))?;
            let mut zip = ZipArchive::new(BufReader::new(file))
                .map_err(|e| format!("解析 ZIP 文件失败: {e}"))?;
            let mut found = false;
            for i in 0..zip.len() {
                let mut zf = zip
                    .by_index(i)
                    .map_err(|e| format!("读取 ZIP 条目失败: {e}"))?;
                if zf.is_dir() {
                    continue;
                }
                let raw_name = zip_entry_name(&zf);
                if normalize_archive_path(&raw_name).as_deref() == Some(norm_target.as_str()) {
                    let mut out = File::create(&out_file_path)
                        .map_err(|e| format!("创建临时文件失败: {e}"))?;
                    io::copy(&mut zf, &mut out)
                        .map_err(|e| format!("写入临时文件失败: {e}"))?;
                    found = true;
                    break;
                }
            }
            if !found {
                return Err(format!("在压缩包中未找到条目: {norm_target}"));
            }
            Ok(out_file_path.to_string_lossy().to_string())
        }
        ArchiveKind::Tar => {
            let file = File::open(src).map_err(|e| format!("打开 TAR 文件失败: {e}"))?;
            extract_single_from_tar(TarArchive::new(BufReader::new(file)), &norm_target, &out_file_path)?;
            Ok(out_file_path.to_string_lossy().to_string())
        }
        ArchiveKind::TarGz => {
            let file = File::open(src).map_err(|e| format!("打开 TAR.GZ 文件失败: {e}"))?;
            let gz = GzDecoder::new(BufReader::new(file));
            extract_single_from_tar(TarArchive::new(gz), &norm_target, &out_file_path)?;
            Ok(out_file_path.to_string_lossy().to_string())
        }
        ArchiveKind::SystemTar => {
            let res = extract_archive(
                archive_path,
                temp_dir.to_string_lossy().to_string(),
                Some(vec![norm_target.clone()]),
            )?;
            if res.processed_count == 0 {
                return Err(format!("未能解压预览条目: {norm_target}"));
            }
            let rel = sanitize_rel_path(&norm_target).unwrap_or_else(|| PathBuf::from(&file_name));
            let nested = temp_dir.join(rel);
            if nested.is_file() {
                Ok(nested.to_string_lossy().to_string())
            } else if out_file_path.is_file() {
                Ok(out_file_path.to_string_lossy().to_string())
            } else {
                Err(format!("未能定位解压后的预览文件: {norm_target}"))
            }
        }
    }
}

fn extract_single_from_tar<R: io::Read>(
    mut archive: TarArchive<R>,
    norm_target: &str,
    out_file_path: &Path,
) -> Result<(), String> {
    let iter = archive
        .entries()
        .map_err(|e| format!("读取 TAR 归档失败: {e}"))?;
    for item in iter {
        let mut entry = item.map_err(|e| format!("读取 TAR 条目失败: {e}"))?;
        if entry.header().entry_type().is_dir() {
            continue;
        }
        let raw_str = decode_archive_bytes(&entry.path_bytes());
        if normalize_archive_path(&raw_str).as_deref() == Some(norm_target) {
            let mut out =
                File::create(out_file_path).map_err(|e| format!("创建临时文件失败: {e}"))?;
            io::copy(&mut entry, &mut out).map_err(|e| format!("写入临时文件失败: {e}"))?;
            return Ok(());
        }
    }
    Err(format!("在压缩包中未找到条目: {norm_target}"))
}

fn collect_compress_items(
    sources: &[String],
    output_canonical: Option<&Path>,
) -> Result<Vec<(PathBuf, String, bool)>, String> {
    let mut items = Vec::new();
    let mut seen_rel = HashSet::new();

    for raw_src in sources {
        let src_path = PathBuf::from(raw_src);
        if !src_path.exists() {
            return Err(format!("找不到待压缩源路径: {raw_src}"));
        }
        let root_name = src_path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| "archive_root".to_string());

        if src_path.is_file() {
            if let Some(out_c) = output_canonical {
                if fs::canonicalize(&src_path).ok().as_deref() == Some(out_c) {
                    continue;
                }
            }
            if seen_rel.insert(root_name.clone()) {
                items.push((src_path, root_name, false));
            }
        } else if src_path.is_dir() {
            if let Some(out_c) = output_canonical {
                if let Ok(src_c) = fs::canonicalize(&src_path) {
                    if out_c == src_c {
                        return Err("输出压缩包路径不能与待压缩文件夹相同".to_string());
                    }
                }
            }
            let dir_rel = format!("{}/", root_name);
            if seen_rel.insert(dir_rel.clone()) {
                items.push((src_path.clone(), root_name.clone(), true));
            }
            walk_dir_for_compress(&src_path, &root_name, output_canonical, &mut seen_rel, &mut items)?;
        }
    }

    Ok(items)
}

fn walk_dir_for_compress(
    dir: &Path,
    rel_prefix: &str,
    output_canonical: Option<&Path>,
    seen_rel: &mut HashSet<String>,
    items: &mut Vec<(PathBuf, String, bool)>,
) -> Result<(), String> {
    let read_dir = fs::read_dir(dir)
        .map_err(|e| format!("读取目录 {} 失败: {e}", dir.display()))?;

    for entry_res in read_dir {
        let entry = entry_res.map_err(|e| format!("遍历目录项失败: {e}"))?;
        let path = entry.path();
        let meta = match fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if let Some(out_c) = output_canonical {
            if fs::canonicalize(&path).ok().as_deref() == Some(out_c) {
                continue;
            }
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let rel = format!("{rel_prefix}/{name}");
        if meta.is_dir() {
            let dir_key = format!("{rel}/");
            if seen_rel.insert(dir_key) {
                items.push((path.clone(), rel.clone(), true));
            }
            walk_dir_for_compress(&path, &rel, output_canonical, seen_rel, items)?;
        } else if meta.is_file() {
            if seen_rel.insert(rel.clone()) {
                items.push((path, rel, false));
            }
        }
    }
    Ok(())
}

pub fn compress_entries(
    sources: Vec<String>,
    output_path: String,
    format: String,
) -> Result<ArchiveOpResult, String> {
    let started = Instant::now();
    if sources.is_empty() {
        return Err("请先选择要压缩的文件或文件夹".to_string());
    }

    let out_path = PathBuf::from(&output_path);
    if let Some(parent) = out_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目标目录失败: {e}"))?;
    }
    let output_canonical = fs::canonicalize(&out_path).ok();
    let items = collect_compress_items(&sources, output_canonical.as_deref())?;
    if items.is_empty() {
        return Err("没有可打包的有效文件或目录".to_string());
    }

    let fmt_lower = format.trim().to_ascii_lowercase();
    let mut processed_count = 0usize;
    let mut total_bytes = 0u64;

    if fmt_lower == "zip" {
        let out_file = File::create(&out_path).map_err(|e| format!("创建 ZIP 文件失败: {e}"))?;
        let mut writer = ZipWriter::new(out_file);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        for (src, rel, is_dir) in &items {
            if *is_dir {
                writer
                    .add_directory(format!("{rel}/"), options)
                    .map_err(|e| format!("写入 ZIP 目录项失败: {e}"))?;
            } else {
                writer
                    .start_file(rel, options)
                    .map_err(|e| format!("写入 ZIP 文件头失败: {e}"))?;
                let mut f = File::open(src)
                    .map_err(|e| format!("读取源文件 {} 失败: {e}", src.display()))?;
                let copied = io::copy(&mut f, &mut writer)
                    .map_err(|e| format!("压缩写入文件 {} 失败: {e}", src.display()))?;
                total_bytes += copied;
                processed_count += 1;
            }
        }
        writer.finish().map_err(|e| format!("完成 ZIP 归档失败: {e}"))?;
    } else if fmt_lower == "tar.gz" || fmt_lower == "targz" || fmt_lower == "tgz" {
        let out_file =
            File::create(&out_path).map_err(|e| format!("创建 TAR.GZ 文件失败: {e}"))?;
        let enc = GzEncoder::new(out_file, Compression::default());
        let mut builder = TarBuilder::new(enc);
        for (src, rel, is_dir) in &items {
            if *is_dir {
                builder
                    .append_dir(rel, src)
                    .map_err(|e| format!("写入 TAR 目录失败: {e}"))?;
            } else {
                let size = fs::metadata(src).map(|m| m.len()).unwrap_or(0);
                builder
                    .append_path_with_name(src, rel)
                    .map_err(|e| format!("写入 TAR 文件 {} 失败: {e}", src.display()))?;
                total_bytes += size;
                processed_count += 1;
            }
        }
        let gz = builder
            .into_inner()
            .map_err(|e| format!("完成 TAR 构建失败: {e}"))?;
        gz.finish().map_err(|e| format!("刷新 GZIP 数据流失败: {e}"))?;
    } else if fmt_lower == "tar" {
        let out_file = File::create(&out_path).map_err(|e| format!("创建 TAR 文件失败: {e}"))?;
        let mut builder = TarBuilder::new(out_file);
        for (src, rel, is_dir) in &items {
            if *is_dir {
                builder
                    .append_dir(rel, src)
                    .map_err(|e| format!("写入 TAR 目录失败: {e}"))?;
            } else {
                let size = fs::metadata(src).map(|m| m.len()).unwrap_or(0);
                builder
                    .append_path_with_name(src, rel)
                    .map_err(|e| format!("写入 TAR 文件 {} 失败: {e}", src.display()))?;
                total_bytes += size;
                processed_count += 1;
            }
        }
        builder.finish().map_err(|e| format!("完成 TAR 归档失败: {e}"))?;
    } else {
        return Err(format!("不支持的输出压缩格式: {format}"));
    }

    Ok(ArchiveOpResult {
        output_path,
        processed_count,
        total_bytes,
        elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("novafiles_archive_test_{tag}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_sanitize_rel_path_blocks_traversal() {
        assert!(sanitize_rel_path("../evil.txt").is_none());
        assert!(sanitize_rel_path("a/../../evil.txt").is_none());
        assert!(sanitize_rel_path("/etc/passwd").is_none());
        assert!(sanitize_rel_path(r"C:\Windows\win.ini").is_none());
        assert_eq!(
            sanitize_rel_path("./docs/readme.md"),
            Some(PathBuf::from("docs").join("readme.md"))
        );
    }

    #[test]
    fn test_zip_compress_list_extract_roundtrip() {
        let root = make_temp_dir("zip");
        let src_dir = root.join("sample");
        let nested = src_dir.join("sub");
        fs::create_dir_all(&nested).unwrap();
        fs::write(src_dir.join("hello.txt"), b"hello zip world").unwrap();
        fs::write(nested.join("data.json"), br#"{"ok":true}"#).unwrap();

        let zip_path = root.join("bundle.zip");
        let res = compress_entries(
            vec![src_dir.to_string_lossy().to_string()],
            zip_path.to_string_lossy().to_string(),
            "zip".to_string(),
        )
        .unwrap();
        assert_eq!(res.processed_count, 2);

        let listing = list_archive(zip_path.to_string_lossy().to_string()).unwrap();
        assert_eq!(listing.format, "ZIP");
        assert!(listing.entries.iter().any(|e| e.path == "sample/hello.txt"));
        assert!(listing.entries.iter().any(|e| e.path == "sample/sub/data.json"));

        let out_full = root.join("out_full");
        extract_archive(
            zip_path.to_string_lossy().to_string(),
            out_full.to_string_lossy().to_string(),
            None,
        )
        .unwrap();
        assert_eq!(
            fs::read(out_full.join("sample/hello.txt")).unwrap(),
            b"hello zip world"
        );
        assert_eq!(
            fs::read(out_full.join("sample/sub/data.json")).unwrap(),
            br#"{"ok":true}"#
        );

        let out_sub = root.join("out_sub");
        extract_archive(
            zip_path.to_string_lossy().to_string(),
            out_sub.to_string_lossy().to_string(),
            Some(vec!["sample/sub".to_string()]),
        )
        .unwrap();
        assert!(!out_sub.join("sample/hello.txt").exists());
        assert_eq!(
            fs::read(out_sub.join("sample/sub/data.json")).unwrap(),
            br#"{"ok":true}"#
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_targz_compress_list_extract_roundtrip() {
        let root = make_temp_dir("tgz");
        let file_a = root.join("note.txt");
        fs::write(&file_a, b"tar gz content").unwrap();

        let tgz_path = root.join("pack.tar.gz");
        let res = compress_entries(
            vec![file_a.to_string_lossy().to_string()],
            tgz_path.to_string_lossy().to_string(),
            "tar.gz".to_string(),
        )
        .unwrap();
        assert_eq!(res.processed_count, 1);

        let listing = list_archive(tgz_path.to_string_lossy().to_string()).unwrap();
        assert_eq!(listing.format, "TAR.GZ");
        assert!(listing.entries.iter().any(|e| e.path == "note.txt"));

        let out_dir = root.join("extracted");
        extract_archive(
            tgz_path.to_string_lossy().to_string(),
            out_dir.to_string_lossy().to_string(),
            None,
        )
        .unwrap();
        assert_eq!(fs::read(out_dir.join("note.txt")).unwrap(), b"tar gz content");

        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(windows)]
    #[test]
    fn test_decode_gbk_chinese_archive_names() {
        let gbk_path = b"\xd6\xd0\xce\xc4\xc4\xbf\xc2\xbc/\xb2\xe2\xca\xd4.txt";
        let gbk_date = b"12\xd4\xc2 09 11:19";
        assert_eq!(decode_archive_bytes(gbk_path), "中文目录/测试.txt");
        assert_eq!(decode_system_output(gbk_path), "中文目录/测试.txt");
        assert_eq!(decode_system_output(gbk_date), "12月 09 11:19");
    }
}
