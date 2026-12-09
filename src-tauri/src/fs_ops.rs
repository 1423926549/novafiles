use crate::models::{
    BatchRenamePair, BatchRenameResult, DirSnapshot, FileEntry, FileOpProgress, SearchProgress,
    SearchResult, TextDocument, TextPreview,
};
use chrono::{DateTime, Local};
use jwalk::WalkDir;
use rayon::prelude::*;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[cfg(windows)]
use std::os::windows::fs::MetadataExt;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

const INVALID_WIN_CHARS: &[char] = &['\\', '/', ':', '*', '?', '"', '<', '>', '|'];

pub fn normalize_path(raw: &str) -> String {
    let mut trimmed = raw.trim().replace('/', "\\");
    if let Some(stripped) = trimmed.strip_prefix("\\\\?\\") {
        trimmed = stripped.to_string();
    }
    if trimmed.len() == 2 && trimmed.as_bytes()[1] == b':' {
        return format!("{}\\", trimmed);
    }
    if trimmed.len() == 3 && trimmed.as_bytes()[1] == b':' && trimmed.ends_with('\\') {
        return trimmed;
    }
    trimmed.trim_end_matches('\\').to_string()
}

pub fn classify_kind(ext: &str, is_dir: bool) -> &'static str {
    if is_dir {
        return "folder";
    }
    match ext.to_ascii_lowercase().as_str() {
        "rs" | "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "py" | "go" | "java" | "c"
        | "cpp" | "cc" | "h" | "hpp" | "cs" | "rb" | "php" | "swift" | "kt" | "dart" | "vue"
        | "svelte" | "html" | "css" | "scss" | "less" | "json" | "toml" | "yaml" | "yml"
        | "xml" | "sql" | "sh" | "ps1" | "bat" | "cmd" | "ini" | "env" | "lock" => "code",
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" | "ico" | "avif" | "heic"
        | "tiff" | "tif" | "psd" => "image",
        "mp4" | "mkv" | "mov" | "avi" | "webm" | "wmv" | "flv" | "m4v" => "video",
        "mp3" | "wav" | "flac" | "aac" | "ogg" | "m4a" | "wma" | "opus" => "audio",
        "md" | "markdown" | "txt" | "pdf" | "doc" | "docx" | "xls" | "xlsx" | "csv" | "ppt"
        | "pptx" | "rtf" | "log" => "doc",
        "zip" | "rar" | "7z" | "tar" | "gz" | "tgz" | "bz2" | "tbz2" | "xz" | "txz" | "zst"
        | "iso" | "exe" | "msi" | "parquet" => "archive",
        _ => "other",
    }
}

fn format_system_time(st: Option<SystemTime>) -> (i64, String) {
    match st {
        Some(t) => {
            let ms = t
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            let dt: DateTime<Local> = t.into();
            (ms, dt.format("%Y-%m-%d %H:%M").to_string())
        }
        None => (0, "--".to_string()),
    }
}

fn is_hidden_entry(meta: &fs::Metadata, name: &str) -> bool {
    #[cfg(windows)]
    {
        let attrs = meta.file_attributes();
        // FILE_ATTRIBUTE_HIDDEN (0x2) | FILE_ATTRIBUTE_SYSTEM (0x4)
        if (attrs & 0x2) != 0 || (attrs & 0x4) != 0 {
            return true;
        }
    }
    name.starts_with('.')
}

fn is_valid_win_filename(name: &str) -> bool {
    let t = name.trim();
    if t.is_empty() || t == "." || t == ".." {
        return false;
    }
    !t.chars().any(|c| INVALID_WIN_CHARS.contains(&c))
}

fn build_entry(path: PathBuf, meta: &fs::Metadata) -> FileEntry {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string_lossy().to_string());
    let path_str = normalize_path(&path.to_string_lossy());
    let parent_path = path
        .parent()
        .map(|p| normalize_path(&p.to_string_lossy()))
        .unwrap_or_default();
    let is_dir = meta.is_dir();
    let is_hidden = is_hidden_entry(meta, &name);
    let is_readonly = meta.permissions().readonly();
    let size = if is_dir { 0 } else { meta.len() };
    let (modified_ms, modified_str) = format_system_time(meta.modified().ok());
    let (_, created_str) = format_system_time(meta.created().ok());
    let ext = if is_dir {
        String::new()
    } else {
        path.extension()
            .map(|e| e.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default()
    };
    let kind = classify_kind(&ext, is_dir).to_string();

    FileEntry {
        id: path_str.clone(),
        name,
        path: path_str,
        parent_path,
        is_dir,
        is_hidden,
        is_readonly,
        size,
        modified_ms,
        modified_str,
        created_str,
        ext,
        kind,
    }
}

pub fn read_dir_fast(path: String, show_hidden: bool) -> Result<DirSnapshot, String> {
    let started = Instant::now();
    let norm = normalize_path(&path);
    let dir_path = Path::new(&norm);
    if !dir_path.exists() {
        return Err(format!("路径不存在: {norm}"));
    }
    if !dir_path.is_dir() {
        return Err(format!("不是有效目录: {norm}"));
    }

    let raw_entries: Vec<fs::DirEntry> = fs::read_dir(dir_path)
        .map_err(|e| format!("无法读取目录 {norm}: {e}"))?
        .filter_map(Result::ok)
        .collect();

    let convert = |entry: fs::DirEntry| -> Option<FileEntry> {
        let p = entry.path();
        let meta = entry.metadata().or_else(|_| fs::symlink_metadata(&p)).ok()?;
        let item = build_entry(p, &meta);
        if !show_hidden && item.is_hidden {
            return None;
        }
        Some(item)
    };

    let entries: Vec<FileEntry> = if raw_entries.len() > 64 {
        raw_entries.into_par_iter().filter_map(convert).collect()
    } else {
        raw_entries.into_iter().filter_map(convert).collect()
    };

    let total_count = entries.len();
    let elapsed_ms = (started.elapsed().as_secs_f64() * 1000.0 * 100.0).round() / 100.0;

    Ok(DirSnapshot {
        path: norm,
        entries,
        elapsed_ms,
        total_count,
    })
}

pub fn search_files<F>(
    root: String,
    query: String,
    recursive: bool,
    show_hidden: bool,
    max_results: usize,
    search_id: u64,
    generation: u64,
    current_gen: &AtomicU64,
    mut on_progress: Option<F>,
) -> Result<SearchResult, String>
where
    F: FnMut(SearchProgress),
{
    let started = Instant::now();
    let q = query.trim().to_ascii_lowercase();
    if q.is_empty() {
        return Ok(SearchResult {
            entries: Vec::new(),
            elapsed_ms: 0.0,
            truncated: false,
            scanned_count: 0,
        });
    }

    let roots_to_scan: Vec<PathBuf> = if root.trim() == "__THIS_PC__" {
        crate::win_drives::list_drives()
            .into_iter()
            .map(|d| PathBuf::from(d.path))
            .filter(|p| p.is_dir())
            .collect()
    } else {
        let norm = normalize_path(&root);
        let root_path = PathBuf::from(&norm);
        if !root_path.is_dir() {
            return Err(format!("搜索目录无效: {norm}"));
        }
        vec![root_path]
    };
    let norm = if root.trim() == "__THIS_PC__" {
        "此电脑".to_string()
    } else {
        normalize_path(&root)
    };

    let max_depth = if recursive { usize::MAX } else { 1 };
    let mut entries = Vec::with_capacity(max_results.min(256));
    let mut scanned_count = 0usize;
    let mut truncated = false;
    let mut last_emit = Instant::now();

    if let Some(cb) = on_progress.as_mut() {
        cb(SearchProgress {
            search_id,
            root: norm.clone(),
            query: query.clone(),
            scanned_count: 0,
            match_count: 0,
            elapsed_ms: 0.0,
            entries: Vec::new(),
            truncated: false,
            done: false,
        });
    }

    for scan_root in &roots_to_scan {
        if truncated {
            break;
        }
        let walker = WalkDir::new(scan_root)
            .min_depth(1)
            .max_depth(max_depth)
            .follow_links(false)
            .skip_hidden(!show_hidden)
            .process_read_dir(|_depth, _path, _state, children| {
                children.retain(|dir_entry_res| {
                    if let Ok(de) = dir_entry_res {
                        let name = de.file_name.to_string_lossy();
                        let lower = name.to_ascii_lowercase();
                        if lower == "$recycle.bin" || lower == "system volume information" {
                            return false;
                        }
                    }
                    true
                });
            });

        for item_res in walker {
            if scanned_count % 128 == 0 {
                if current_gen.load(Ordering::Relaxed) != generation {
                    return Err("搜索已取消".to_string());
                }
                if last_emit.elapsed().as_millis() >= 100 {
                    last_emit = Instant::now();
                    if let Some(cb) = on_progress.as_mut() {
                        let elapsed_ms =
                            (started.elapsed().as_secs_f64() * 1000.0 * 100.0).round() / 100.0;
                        cb(SearchProgress {
                            search_id,
                            root: norm.clone(),
                            query: query.clone(),
                            scanned_count,
                            match_count: entries.len(),
                            elapsed_ms,
                            entries: entries.clone(),
                            truncated: false,
                            done: false,
                        });
                    }
                }
            }
            let Ok(item) = item_res else { continue };
            scanned_count += 1;

            let name = item.file_name().to_string_lossy().to_string();
            if !name.to_ascii_lowercase().contains(&q) {
                continue;
            }

            let p = item.path();
            let Ok(meta) = item.metadata().or_else(|_| fs::symlink_metadata(&p)) else {
                continue;
            };
            let entry = build_entry(p, &meta);
            if !show_hidden && entry.is_hidden {
                continue;
            }
            entries.push(entry);
            if entries.len() >= max_results {
                truncated = true;
                break;
            }
        }
    }

    let elapsed_ms = (started.elapsed().as_secs_f64() * 1000.0 * 100.0).round() / 100.0;
    if let Some(cb) = on_progress.as_mut() {
        cb(SearchProgress {
            search_id,
            root: norm,
            query,
            scanned_count,
            match_count: entries.len(),
            elapsed_ms,
            entries: entries.clone(),
            truncated,
            done: true,
        });
    }

    Ok(SearchResult {
        entries,
        elapsed_ms,
        truncated,
        scanned_count,
    })
}

#[cfg(windows)]
mod text_cp {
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

        fn WideCharToMultiByte(
            code_page: u32,
            dw_flags: u32,
            lp_wide_char_str: *const u16,
            cch_wide_char: i32,
            lp_multi_byte_str: *mut u8,
            cb_multi_byte: i32,
            lp_default_char: *const u8,
            lp_used_default_char: *mut i32,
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

    pub fn string_to_multi_byte(code_page: u32, text: &str) -> Result<Vec<u8>, String> {
        if text.is_empty() {
            return Ok(Vec::new());
        }
        let wide: Vec<u16> = text.encode_utf16().collect();
        let src_len = i32::try_from(wide.len()).map_err(|_| "文本过长，超出编码范围".to_string())?;
        unsafe {
            let mut used_default: i32 = 0;
            let needed = WideCharToMultiByte(
                code_page,
                0x0000_0400, // WC_NO_BEST_FIT_CHARS
                wide.as_ptr(),
                src_len,
                std::ptr::null_mut(),
                0,
                std::ptr::null(),
                &mut used_default,
            );
            if needed <= 0 {
                return Err("无法将文本转换为 GBK 编码".to_string());
            }
            if used_default != 0 {
                return Err("文本包含 GBK 不支持的字符，请将右下角编码切换为 UTF-8 后再保存".to_string());
            }
            let mut out = vec![0u8; needed as usize];
            let mut used_default2: i32 = 0;
            let written = WideCharToMultiByte(
                code_page,
                0x0000_0400,
                wide.as_ptr(),
                src_len,
                out.as_mut_ptr(),
                needed,
                std::ptr::null(),
                &mut used_default2,
            );
            if written <= 0 || used_default2 != 0 {
                return Err("文本包含 GBK 不支持的字符，请将右下角编码切换为 UTF-8 后再保存".to_string());
            }
            out.truncate(written as usize);
            Ok(out)
        }
    }
}

fn decode_utf16_slice(bytes: &[u8], little_endian: bool) -> String {
    let pair_len = bytes.len() / 2;
    let mut units = Vec::with_capacity(pair_len);
    for chunk in bytes.chunks_exact(2) {
        let val = if little_endian {
            u16::from_le_bytes([chunk[0], chunk[1]])
        } else {
            u16::from_be_bytes([chunk[0], chunk[1]])
        };
        units.push(val);
    }
    String::from_utf16_lossy(&units)
}

fn trim_incomplete_utf8_tail(bytes: &[u8]) -> &[u8] {
    let len = bytes.len();
    for back in 1..=3.min(len) {
        let start = len - back;
        let b = bytes[start];
        if (b & 0x80) == 0 {
            return bytes;
        }
        // Check if b is a multibyte leading byte
        if (b & 0xE0) == 0xC0 {
            return if back < 2 { &bytes[..start] } else { bytes };
        }
        if (b & 0xF0) == 0xE0 {
            return if back < 3 { &bytes[..start] } else { bytes };
        }
        if (b & 0xF8) == 0xF0 {
            return if back < 4 { &bytes[..start] } else { bytes };
        }
    }
    bytes
}

pub fn decode_text_bytes(bytes: &[u8], truncated: bool) -> (String, &'static str, bool) {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        let body = &bytes[3..];
        let body = if truncated {
            trim_incomplete_utf8_tail(body)
        } else {
            body
        };
        let check_len = body.len().min(8192);
        if body[..check_len].contains(&0) {
            return (String::new(), "UTF-8 BOM", true);
        }
        let s = String::from_utf8_lossy(body).into_owned();
        return (s, "UTF-8 BOM", false);
    }

    if bytes.starts_with(&[0xFF, 0xFE]) {
        return (decode_utf16_slice(&bytes[2..], true), "UTF-16 LE", false);
    }

    if bytes.starts_with(&[0xFE, 0xFF]) {
        return (decode_utf16_slice(&bytes[2..], false), "UTF-16 BE", false);
    }

    let check_len = bytes.len().min(8192);
    if bytes[..check_len].contains(&0) {
        return (String::new(), "UTF-8", true);
    }

    let utf8_candidate = if truncated {
        trim_incomplete_utf8_tail(bytes)
    } else {
        bytes
    };
    if let Ok(s) = std::str::from_utf8(utf8_candidate) {
        return (s.to_string(), "UTF-8", false);
    }

    #[cfg(windows)]
    {
        if let Some(s) = text_cp::multi_byte_to_string(936, bytes) {
            return (s, "GBK", false);
        }
        if let Some(s) = text_cp::multi_byte_to_string(0, bytes) {
            return (s, "GBK", false);
        }
    }

    (String::from_utf8_lossy(bytes).into_owned(), "UTF-8", false)
}

pub fn encode_text_bytes(content: &str, encoding: &str, line_ending: &str) -> Result<Vec<u8>, String> {
    let lf = content.replace("\r\n", "\n");
    let normalized = if line_ending.eq_ignore_ascii_case("CRLF") {
        lf.replace('\n', "\r\n")
    } else {
        lf
    };

    match encoding {
        "UTF-8" | "" => Ok(normalized.into_bytes()),
        "UTF-8 BOM" => {
            let mut out = Vec::with_capacity(3 + normalized.len());
            out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
            out.extend_from_slice(normalized.as_bytes());
            Ok(out)
        }
        "UTF-16 LE" => {
            let mut out = Vec::with_capacity(2 + normalized.len() * 2);
            out.extend_from_slice(&[0xFF, 0xFE]);
            for unit in normalized.encode_utf16() {
                out.extend_from_slice(&unit.to_le_bytes());
            }
            Ok(out)
        }
        "UTF-16 BE" => {
            let mut out = Vec::with_capacity(2 + normalized.len() * 2);
            out.extend_from_slice(&[0xFE, 0xFF]);
            for unit in normalized.encode_utf16() {
                out.extend_from_slice(&unit.to_be_bytes());
            }
            Ok(out)
        }
        "GBK" => {
            #[cfg(windows)]
            {
                text_cp::string_to_multi_byte(936, &normalized)
            }
            #[cfg(not(windows))]
            {
                Ok(normalized.into_bytes())
            }
        }
        other => Err(format!("不支持的文本编码: {other}")),
    }
}

pub fn read_text_preview(path: String, max_bytes: usize) -> Result<TextPreview, String> {
    let norm = normalize_path(&path);
    let p = Path::new(&norm);
    let meta = fs::metadata(p).map_err(|e| format!("无法读取文件信息: {e}"))?;
    if meta.is_dir() {
        return Err("不支持将目录作为文本预览".to_string());
    }
    let byte_size = meta.len();
    let limit = max_bytes.clamp(1024, 512 * 1024);

    let file = File::open(p).map_err(|e| format!("无法打开文件: {e}"))?;
    let mut buf = Vec::with_capacity((byte_size as usize).min(limit + 1));
    file.take((limit + 1) as u64)
        .read_to_end(&mut buf)
        .map_err(|e| format!("读取失败: {e}"))?;

    let truncated = buf.len() > limit;
    if truncated {
        buf.truncate(limit);
    }

    let (content, _encoding, is_binary) = decode_text_bytes(&buf, truncated);
    if is_binary {
        return Ok(TextPreview {
            content: String::new(),
            line_count: 0,
            truncated,
            is_binary: true,
            byte_size,
        });
    }

    let line_count = content.lines().count();

    Ok(TextPreview {
        content,
        line_count,
        truncated,
        is_binary: false,
        byte_size,
    })
}

pub fn read_text_file(path: String, max_bytes: usize) -> Result<TextDocument, String> {
    let norm = normalize_path(&path);
    let p = Path::new(&norm);
    let meta = fs::metadata(p).map_err(|e| format!("无法读取文件信息: {e}"))?;
    if meta.is_dir() {
        return Err("不支持将目录作为文本打开".to_string());
    }
    let byte_size = meta.len();
    let readonly = meta.permissions().readonly();
    let limit = max_bytes.clamp(4096, 16 * 1024 * 1024);

    let file = File::open(p).map_err(|e| format!("无法打开文件: {e}"))?;
    let mut buf = Vec::with_capacity((byte_size as usize).min(limit + 1));
    file.take((limit + 1) as u64)
        .read_to_end(&mut buf)
        .map_err(|e| format!("读取失败: {e}"))?;

    let truncated = buf.len() > limit;
    if truncated {
        buf.truncate(limit);
    }

    let (raw_content, encoding, is_binary) = decode_text_bytes(&buf, truncated);
    if is_binary {
        return Ok(TextDocument {
            path: norm,
            content: String::new(),
            encoding: encoding.to_string(),
            line_ending: "LF".to_string(),
            line_count: 0,
            byte_size,
            truncated,
            is_binary: true,
            readonly,
        });
    }

    let line_ending = if raw_content.contains("\r\n") {
        "CRLF"
    } else {
        "LF"
    };
    let normalized = raw_content.replace("\r\n", "\n");
    let line_count = if normalized.is_empty() {
        1
    } else {
        normalized.split('\n').count()
    };

    Ok(TextDocument {
        path: norm,
        content: normalized,
        encoding: encoding.to_string(),
        line_ending: line_ending.to_string(),
        line_count,
        byte_size,
        truncated,
        is_binary: false,
        readonly,
    })
}

pub fn write_text_file(
    path: String,
    content: String,
    encoding: Option<String>,
    line_ending: Option<String>,
) -> Result<FileEntry, String> {
    let norm = normalize_path(&path);
    let p = Path::new(&norm);
    if p.exists() {
        let meta = fs::metadata(p).map_err(|e| format!("无法读取目标文件信息: {e}"))?;
        if meta.is_dir() {
            return Err("目标路径是文件夹，无法写入文本".to_string());
        }
        if meta.permissions().readonly() {
            return Err("文件为只读属性，无法保存".to_string());
        }
    } else if let Some(parent) = p.parent() {
        if !parent.exists() {
            return Err(format!("父目录不存在: {}", parent.to_string_lossy()));
        }
    }

    let enc = encoding.as_deref().unwrap_or("UTF-8");
    let le = line_ending.as_deref().unwrap_or("LF");
    let bytes = encode_text_bytes(&content, enc, le)?;
    fs::write(p, &bytes).map_err(|e| format!("保存文件失败: {e}"))?;
    let meta = fs::metadata(p).map_err(|e| format!("读取保存后文件信息失败: {e}"))?;
    Ok(build_entry(p.to_path_buf(), &meta))
}

pub fn create_folder(parent: String, name: String) -> Result<FileEntry, String> {
    let clean = name.trim();
    if !is_valid_win_filename(clean) {
        return Err("文件夹名称包含非法字符或为空".to_string());
    }
    let norm_parent = normalize_path(&parent);
    let target = Path::new(&norm_parent).join(clean);
    if target.exists() {
        return Err(format!("目标已存在: {}", target.to_string_lossy()));
    }
    fs::create_dir(&target).map_err(|e| format!("创建文件夹失败: {e}"))?;
    let meta = fs::metadata(&target).map_err(|e| format!("读取新建文件夹属性失败: {e}"))?;
    Ok(build_entry(target, &meta))
}

pub fn create_file(
    parent: String,
    name: String,
    content: Option<String>,
) -> Result<FileEntry, String> {
    let clean = name.trim();
    if !is_valid_win_filename(clean) {
        return Err("文件名称包含非法字符或为空".to_string());
    }
    let norm_parent = normalize_path(&parent);
    let target = Path::new(&norm_parent).join(clean);
    if target.exists() {
        return Err(format!("目标已存在: {}", target.to_string_lossy()));
    }
    let body = content.unwrap_or_default();
    fs::write(&target, body.as_bytes()).map_err(|e| format!("创建文件失败: {e}"))?;
    let meta = fs::metadata(&target).map_err(|e| format!("读取新建文件属性失败: {e}"))?;
    Ok(build_entry(target, &meta))
}

pub fn rename_entry(old_path: String, new_name: String) -> Result<FileEntry, String> {
    let clean = new_name.trim();
    if !is_valid_win_filename(clean) {
        return Err("名称不能为空且不能包含 \\ / : * ? \" < > |".to_string());
    }
    let norm_old = normalize_path(&old_path);
    let old_p = Path::new(&norm_old);
    if !old_p.exists() {
        return Err(format!("原路径不存在: {norm_old}"));
    }
    let parent = old_p
        .parent()
        .ok_or_else(|| "无法重命名驱动器根目录".to_string())?;
    let new_p = parent.join(clean);
    if new_p != old_p && new_p.exists() {
        return Err(format!("同名文件或文件夹已存在: {clean}"));
    }
    fs::rename(old_p, &new_p).map_err(|e| format!("重命名失败: {e}"))?;
    let meta = fs::symlink_metadata(&new_p).map_err(|e| format!("读取属性失败: {e}"))?;
    Ok(build_entry(new_p, &meta))
}

pub fn batch_rename(pairs: Vec<BatchRenamePair>) -> Result<BatchRenameResult, String> {
    let mut errors = Vec::new();
    let mut valid_moves: Vec<(PathBuf, PathBuf)> = Vec::new();
    let mut seen_targets = HashSet::new();

    for pair in pairs {
        let clean = pair.new_name.trim();
        if !is_valid_win_filename(clean) {
            errors.push(format!("非法文件名: {}", pair.new_name));
            continue;
        }
        let norm_old = normalize_path(&pair.old_path);
        let old_p = PathBuf::from(&norm_old);
        if !old_p.exists() {
            errors.push(format!("找不到原文件: {}", norm_old));
            continue;
        }
        let Some(parent) = old_p.parent() else {
            errors.push(format!("无法重命名根目录: {}", norm_old));
            continue;
        };
        let target = parent.join(clean);
        if target == old_p {
            continue;
        }
        let key = target.to_string_lossy().to_ascii_lowercase();
        if !seen_targets.insert(key) {
            errors.push(format!("目标名称重复: {}", clean));
            continue;
        }
        valid_moves.push((old_p, target));
    }

    if valid_moves.is_empty() {
        return Ok(BatchRenameResult {
            renamed_count: 0,
            errors,
        });
    }

    // Two-phase temp rename to prevent collisions when swapping/shifting names in same folder
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut staged: Vec<(PathBuf, PathBuf, PathBuf)> = Vec::new();

    for (idx, (old_p, final_p)) in valid_moves.into_iter().enumerate() {
        let parent = old_p.parent().unwrap();
        let temp_p = parent.join(format!(".__novafiles_tmp_{stamp}_{idx}"));
        match fs::rename(&old_p, &temp_p) {
            Ok(_) => staged.push((old_p, temp_p, final_p)),
            Err(e) => errors.push(format!("{} -> 失败: {e}", old_p.to_string_lossy())),
        }
    }

    let mut renamed_count = 0usize;
    for (old_p, temp_p, final_p) in staged {
        if final_p.exists() {
            let _ = fs::rename(&temp_p, &old_p);
            errors.push(format!("目标已存在，已跳过: {}", final_p.to_string_lossy()));
            continue;
        }
        match fs::rename(&temp_p, &final_p) {
            Ok(_) => renamed_count += 1,
            Err(e) => {
                let _ = fs::rename(&temp_p, &old_p);
                errors.push(format!("重命名失败: {e}"));
            }
        }
    }

    Ok(BatchRenameResult {
        renamed_count,
        errors,
    })
}

fn unique_dest_path(dest_dir: &Path, file_name: &str, is_dir: bool) -> PathBuf {
    let candidate = dest_dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }

    let (stem, ext) = if is_dir {
        (file_name.to_string(), String::new())
    } else {
        let p = Path::new(file_name);
        let s = p
            .file_stem()
            .map(|x| x.to_string_lossy().to_string())
            .unwrap_or_else(|| file_name.to_string());
        let e = p
            .extension()
            .map(|x| format!(".{}", x.to_string_lossy()))
            .unwrap_or_default();
        (s, e)
    };

    for i in 1..1000 {
        let suffix = if i == 1 {
            " - 副本".to_string()
        } else {
            format!(" - 副本 ({i})")
        };
        let next = dest_dir.join(format!("{stem}{suffix}{ext}"));
        if !next.exists() {
            return next;
        }
    }
    candidate
}

fn emit_file_op<F: FnMut(FileOpProgress)>(
    on_progress: &mut Option<F>,
    op_id: u64,
    kind: &str,
    phase: &str,
    current_name: &str,
    completed_items: usize,
    total_items: usize,
    completed_bytes: u64,
    total_bytes: u64,
    indeterminate: bool,
    started: Instant,
    cancelled: bool,
    done: bool,
) {
    if let Some(cb) = on_progress.as_mut() {
        cb(FileOpProgress {
            op_id,
            kind: kind.to_string(),
            phase: phase.to_string(),
            current_name: current_name.to_string(),
            completed_items,
            total_items,
            completed_bytes,
            total_bytes,
            indeterminate,
            elapsed_ms: started.elapsed().as_secs_f64() * 1000.0,
            cancelled,
            done,
        });
    }
}

fn entry_display_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string_lossy().to_string())
}

fn copy_file_chunked<F: FnMut(FileOpProgress)>(
    src: &Path,
    dst: &Path,
    op_id: u64,
    kind: &str,
    phase: &str,
    current_name: &str,
    completed_items: usize,
    total_items: usize,
    completed_bytes: &mut u64,
    total_bytes: u64,
    started: Instant,
    last_emit: &mut Instant,
    cancel: &AtomicBool,
    on_progress: &mut Option<F>,
) -> Result<(), String> {
    let mut reader = File::open(src).map_err(|e| format!("读取源文件失败: {e}"))?;
    let mut writer = File::create(dst).map_err(|e| format!("创建目标文件失败: {e}"))?;
    let mut buf = vec![0u8; 1024 * 1024];

    loop {
        if cancel.load(Ordering::Relaxed) {
            drop(writer);
            let _ = fs::remove_file(dst);
            return Err("__CANCELLED__".to_string());
        }
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("读取文件失败: {e}"))?;
        if n == 0 {
            break;
        }
        writer
            .write_all(&buf[..n])
            .map_err(|e| format!("写入文件失败: {e}"))?;
        *completed_bytes += n as u64;

        if last_emit.elapsed() >= Duration::from_millis(80) {
            emit_file_op(
                on_progress,
                op_id,
                kind,
                phase,
                current_name,
                completed_items,
                total_items,
                *completed_bytes,
                total_bytes,
                false,
                started,
                false,
                false,
            );
            *last_emit = Instant::now();
        }
    }
    Ok(())
}

fn collect_copy_stats(src: &Path, items: &mut usize, bytes: &mut u64) {
    let Ok(meta) = fs::symlink_metadata(src) else {
        return;
    };
    if meta.is_file() {
        *items += 1;
        *bytes += meta.len();
    } else if meta.is_dir() && !meta.file_type().is_symlink() {
        let Ok(rd) = fs::read_dir(src) else {
            return;
        };
        for entry in rd.flatten() {
            collect_copy_stats(&entry.path(), items, bytes);
        }
    }
}

fn copy_dir_recursive_with_progress<F: FnMut(FileOpProgress)>(
    src: &Path,
    dst: &Path,
    op_id: u64,
    kind: &str,
    phase: &str,
    completed_items: &mut usize,
    total_items: usize,
    completed_bytes: &mut u64,
    total_bytes: u64,
    started: Instant,
    last_emit: &mut Instant,
    cancel: &AtomicBool,
    on_progress: &mut Option<F>,
) -> Result<(), String> {
    if cancel.load(Ordering::Relaxed) {
        return Err("__CANCELLED__".to_string());
    }
    fs::create_dir_all(dst).map_err(|e| format!("创建目标目录失败: {e}"))?;
    let entries = fs::read_dir(src).map_err(|e| format!("读取源目录失败: {e}"))?;
    for entry_res in entries {
        if cancel.load(Ordering::Relaxed) {
            return Err("__CANCELLED__".to_string());
        }
        let entry = entry_res.map_err(|e| format!("遍历目录失败: {e}"))?;
        let src_child = entry.path();
        let dst_child = dst.join(entry.file_name());
        let ft = entry.file_type().map_err(|e| format!("读取类型失败: {e}"))?;
        if ft.is_dir() && !ft.is_symlink() {
            copy_dir_recursive_with_progress(
                &src_child,
                &dst_child,
                op_id,
                kind,
                phase,
                completed_items,
                total_items,
                completed_bytes,
                total_bytes,
                started,
                last_emit,
                cancel,
                on_progress,
            )?;
        } else if ft.is_file() {
            let cur_name = entry.file_name().to_string_lossy().to_string();
            copy_file_chunked(
                &src_child,
                &dst_child,
                op_id,
                kind,
                phase,
                &cur_name,
                *completed_items,
                total_items,
                completed_bytes,
                total_bytes,
                started,
                last_emit,
                cancel,
                on_progress,
            )?;
            *completed_items += 1;
        }
    }
    Ok(())
}

fn is_same_or_descendant(src: &Path, dest_dir: &Path) -> bool {
    let s = normalize_path(&src.to_string_lossy()).to_ascii_lowercase();
    let d = normalize_path(&dest_dir.to_string_lossy()).to_ascii_lowercase();
    d == s || d.starts_with(&format!("{s}\\"))
}

pub fn copy_entries_with_progress<F: FnMut(FileOpProgress)>(
    sources: Vec<String>,
    dest_dir: String,
    op_id: u64,
    cancel: &AtomicBool,
    mut on_progress: Option<F>,
) -> Result<usize, String> {
    let started = Instant::now();
    let mut last_emit = Instant::now();
    let norm_dest = normalize_path(&dest_dir);
    let dest = Path::new(&norm_dest);
    if !dest.is_dir() {
        return Err(format!("目标目录不存在: {norm_dest}"));
    }

    let mut total_items = 0usize;
    let mut total_bytes = 0u64;
    let mut valid_sources = Vec::with_capacity(sources.len());
    for raw_src in sources {
        let norm_src = normalize_path(&raw_src);
        let src = PathBuf::from(&norm_src);
        if !src.exists() {
            return Err(format!("源路径不存在: {norm_src}"));
        }
        if src.is_dir() && is_same_or_descendant(&src, dest) {
            return Err(format!("无法将文件夹复制到其自身或子目录中: {norm_src}"));
        }
        collect_copy_stats(&src, &mut total_items, &mut total_bytes);
        valid_sources.push(src);
    }
    let total_items_disp = total_items.max(valid_sources.len());

    emit_file_op(
        &mut on_progress,
        op_id,
        "copy",
        "正在复制文件",
        valid_sources
            .first()
            .map(|p| entry_display_name(p))
            .unwrap_or_default()
            .as_str(),
        0,
        total_items_disp,
        0,
        total_bytes,
        false,
        started,
        false,
        false,
    );

    let mut completed_items = 0usize;
    let mut completed_bytes = 0u64;
    let mut top_count = 0usize;

    for src in &valid_sources {
        if cancel.load(Ordering::Relaxed) {
            emit_file_op(
                &mut on_progress,
                op_id,
                "copy",
                "已取消复制",
                &entry_display_name(src),
                completed_items,
                total_items_disp,
                completed_bytes,
                total_bytes,
                false,
                started,
                true,
                true,
            );
            return Ok(top_count);
        }
        let name = entry_display_name(src);
        let target = unique_dest_path(dest, &name, src.is_dir());
        let step_res = if src.is_dir() {
            copy_dir_recursive_with_progress(
                src,
                &target,
                op_id,
                "copy",
                "正在复制文件",
                &mut completed_items,
                total_items_disp,
                &mut completed_bytes,
                total_bytes,
                started,
                &mut last_emit,
                cancel,
                &mut on_progress,
            )
        } else {
            let r = copy_file_chunked(
                src,
                &target,
                op_id,
                "copy",
                "正在复制文件",
                &name,
                completed_items,
                total_items_disp,
                &mut completed_bytes,
                total_bytes,
                started,
                &mut last_emit,
                cancel,
                &mut on_progress,
            );
            if r.is_ok() {
                completed_items += 1;
            }
            r
        };

        if let Err(e) = step_res {
            if e == "__CANCELLED__" {
                emit_file_op(
                    &mut on_progress,
                    op_id,
                    "copy",
                    "已取消复制",
                    &name,
                    completed_items,
                    total_items_disp,
                    completed_bytes,
                    total_bytes,
                    false,
                    started,
                    true,
                    true,
                );
                return Ok(top_count);
            }
            return Err(e);
        }
        top_count += 1;
    }

    emit_file_op(
        &mut on_progress,
        op_id,
        "copy",
        "复制完成",
        "",
        completed_items,
        total_items_disp,
        completed_bytes,
        total_bytes,
        false,
        started,
        false,
        true,
    );
    Ok(top_count)
}

#[allow(dead_code)]
pub fn copy_entries(sources: Vec<String>, dest_dir: String) -> Result<usize, String> {
    copy_entries_with_progress(
        sources,
        dest_dir,
        0,
        &AtomicBool::new(false),
        None::<fn(FileOpProgress)>,
    )
}

pub fn move_entries_with_progress<F: FnMut(FileOpProgress)>(
    sources: Vec<String>,
    dest_dir: String,
    op_id: u64,
    cancel: &AtomicBool,
    mut on_progress: Option<F>,
) -> Result<usize, String> {
    let started = Instant::now();
    let mut last_emit = Instant::now();
    let norm_dest = normalize_path(&dest_dir);
    let dest = Path::new(&norm_dest);
    if !dest.is_dir() {
        return Err(format!("目标目录不存在: {norm_dest}"));
    }

    let total_top = sources.len();
    emit_file_op(
        &mut on_progress,
        op_id,
        "move",
        "正在移动文件",
        sources
            .first()
            .map(|s| entry_display_name(Path::new(&normalize_path(s))))
            .unwrap_or_default()
            .as_str(),
        0,
        total_top,
        0,
        0,
        total_top == 1,
        started,
        false,
        false,
    );

    let mut count = 0usize;
    for raw_src in sources {
        if cancel.load(Ordering::Relaxed) {
            emit_file_op(
                &mut on_progress,
                op_id,
                "move",
                "已取消移动",
                "",
                count,
                total_top,
                0,
                0,
                false,
                started,
                true,
                true,
            );
            return Ok(count);
        }
        let norm_src = normalize_path(&raw_src);
        let src = Path::new(&norm_src);
        if !src.exists() {
            return Err(format!("源路径不存在: {norm_src}"));
        }
        if src.is_dir() && is_same_or_descendant(src, dest) {
            return Err(format!("无法将文件夹移动到其自身或子目录中: {norm_src}"));
        }
        if let Some(parent) = src.parent() {
            if normalize_path(&parent.to_string_lossy()).eq_ignore_ascii_case(&norm_dest) {
                continue;
            }
        }
        let name = src
            .file_name()
            .ok_or_else(|| format!("无效文件名: {norm_src}"))?
            .to_string_lossy()
            .to_string();
        let target = unique_dest_path(dest, &name, src.is_dir());

        emit_file_op(
            &mut on_progress,
            op_id,
            "move",
            "正在移动文件",
            &name,
            count,
            total_top,
            0,
            0,
            total_top == 1,
            started,
            false,
            false,
        );

        if fs::rename(src, &target).is_err() {
            let mut sub_items = 0usize;
            let mut sub_bytes = 0u64;
            collect_copy_stats(src, &mut sub_items, &mut sub_bytes);
            let mut done_sub_items = 0usize;
            let mut done_sub_bytes = 0u64;
            let copy_res = if src.is_dir() {
                copy_dir_recursive_with_progress(
                    src,
                    &target,
                    op_id,
                    "move",
                    "跨盘移动中",
                    &mut done_sub_items,
                    sub_items.max(1),
                    &mut done_sub_bytes,
                    sub_bytes,
                    started,
                    &mut last_emit,
                    cancel,
                    &mut on_progress,
                )
            } else {
                copy_file_chunked(
                    src,
                    &target,
                    op_id,
                    "move",
                    "跨盘移动中",
                    &name,
                    0,
                    1,
                    &mut done_sub_bytes,
                    sub_bytes,
                    started,
                    &mut last_emit,
                    cancel,
                    &mut on_progress,
                )
            };
            if let Err(e) = copy_res {
                if e == "__CANCELLED__" {
                    let _ = if target.is_dir() {
                        fs::remove_dir_all(&target)
                    } else {
                        fs::remove_file(&target)
                    };
                    emit_file_op(
                        &mut on_progress,
                        op_id,
                        "move",
                        "已取消移动",
                        &name,
                        count,
                        total_top,
                        0,
                        0,
                        false,
                        started,
                        true,
                        true,
                    );
                    return Ok(count);
                }
                return Err(e);
            }
            if src.is_dir() {
                fs::remove_dir_all(src).map_err(|e| format!("移除源目录失败: {e}"))?;
            } else {
                fs::remove_file(src).map_err(|e| format!("移除源文件失败: {e}"))?;
            }
        }
        count += 1;
    }

    emit_file_op(
        &mut on_progress,
        op_id,
        "move",
        "移动完成",
        "",
        count,
        total_top,
        0,
        0,
        false,
        started,
        false,
        true,
    );
    Ok(count)
}

#[allow(dead_code)]
pub fn move_entries(sources: Vec<String>, dest_dir: String) -> Result<usize, String> {
    move_entries_with_progress(
        sources,
        dest_dir,
        0,
        &AtomicBool::new(false),
        None::<fn(FileOpProgress)>,
    )
}

pub fn trash_entries_with_progress<F: FnMut(FileOpProgress)>(
    paths: Vec<String>,
    op_id: u64,
    cancel: &AtomicBool,
    mut on_progress: Option<F>,
) -> Result<usize, String> {
    if paths.is_empty() {
        return Ok(0);
    }
    let started = Instant::now();
    let norm_paths: Vec<String> = paths.iter().map(|p| normalize_path(p)).collect();
    let total_items = norm_paths.len();
    let mut item_sizes = Vec::with_capacity(total_items);
    let mut total_bytes = 0u64;

    for p in &norm_paths {
        let sz = fs::symlink_metadata(p)
            .ok()
            .filter(|m| m.is_file())
            .map(|m| m.len())
            .unwrap_or(0);
        total_bytes += sz;
        item_sizes.push(sz);
    }

    let first_name = entry_display_name(Path::new(&norm_paths[0]));
    let indeterminate = total_items == 1;

    emit_file_op(
        &mut on_progress,
        op_id,
        "trash",
        "正在移至回收站",
        &first_name,
        0,
        total_items,
        0,
        total_bytes,
        indeterminate,
        started,
        false,
        false,
    );

    let mut completed = 0usize;
    let mut completed_bytes = 0u64;

    for (idx, p) in norm_paths.iter().enumerate() {
        if cancel.load(Ordering::Relaxed) {
            emit_file_op(
                &mut on_progress,
                op_id,
                "trash",
                "已取消移至回收站",
                &entry_display_name(Path::new(p)),
                completed,
                total_items,
                completed_bytes,
                total_bytes,
                false,
                started,
                true,
                true,
            );
            return Ok(completed);
        }

        let name = entry_display_name(Path::new(p));
        emit_file_op(
            &mut on_progress,
            op_id,
            "trash",
            "正在移至回收站",
            &name,
            completed,
            total_items,
            completed_bytes,
            total_bytes,
            indeterminate,
            started,
            false,
            false,
        );

        trash::delete(p).map_err(|e| format!("移至回收站失败 ({name}): {e}"))?;
        completed += 1;
        completed_bytes += item_sizes[idx];

        emit_file_op(
            &mut on_progress,
            op_id,
            "trash",
            "正在移至回收站",
            &name,
            completed,
            total_items,
            completed_bytes,
            total_bytes,
            false,
            started,
            false,
            false,
        );
    }

    emit_file_op(
        &mut on_progress,
        op_id,
        "trash",
        "已移至回收站",
        "",
        completed,
        total_items,
        completed_bytes,
        total_bytes,
        false,
        started,
        false,
        true,
    );

    Ok(completed)
}

#[allow(dead_code)]
pub fn trash_entries(paths: Vec<String>) -> Result<usize, String> {
    trash_entries_with_progress(
        paths,
        0,
        &AtomicBool::new(false),
        None::<fn(FileOpProgress)>,
    )
}

fn clear_readonly_if_needed(path: &Path) {
    if let Ok(meta) = fs::symlink_metadata(path) {
        let mut perms = meta.permissions();
        if perms.readonly() {
            perms.set_readonly(false);
            let _ = fs::set_permissions(path, perms);
        }
    }
}

fn remove_file_force(path: &Path) -> Result<(), String> {
    if let Err(err) = fs::remove_file(path) {
        clear_readonly_if_needed(path);
        fs::remove_file(path).map_err(|e2| {
            format!("删除文件 {} 失败: {e2} (原错误: {err})", path.display())
        })
    } else {
        Ok(())
    }
}

fn remove_dir_force(path: &Path) -> Result<(), String> {
    if let Err(err) = fs::remove_dir(path) {
        clear_readonly_if_needed(path);
        fs::remove_dir(path).map_err(|e2| {
            format!("删除目录 {} 失败: {e2} (原错误: {err})", path.display())
        })
    } else {
        Ok(())
    }
}

fn collect_delete_targets_recursive<F: FnMut(FileOpProgress)>(
    path: &Path,
    files: &mut Vec<(PathBuf, u64)>,
    dirs: &mut Vec<PathBuf>,
    total_bytes: &mut u64,
    op_id: u64,
    started: Instant,
    last_emit: &mut Instant,
    cancel: &AtomicBool,
    on_progress: &mut Option<F>,
) -> Result<(), String> {
    if cancel.load(Ordering::Relaxed) {
        return Err("__CANCELLED__".to_string());
    }
    let meta = match fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(_) => return Ok(()),
    };
    let ft = meta.file_type();
    if ft.is_symlink() {
        // Never traverse symlink/junction targets during permanent deletion
        if meta.is_dir() {
            dirs.push(path.to_path_buf());
        } else {
            files.push((path.to_path_buf(), 0));
        }
        return Ok(());
    }

    if meta.is_dir() {
        dirs.push(path.to_path_buf());
        if let Ok(rd) = fs::read_dir(path) {
            for entry in rd.flatten() {
                collect_delete_targets_recursive(
                    &entry.path(),
                    files,
                    dirs,
                    total_bytes,
                    op_id,
                    started,
                    last_emit,
                    cancel,
                    on_progress,
                )?;
            }
        }
    } else {
        let len = meta.len();
        *total_bytes += len;
        files.push((path.to_path_buf(), len));
    }

    if last_emit.elapsed() >= Duration::from_millis(80) {
        emit_file_op(
            on_progress,
            op_id,
            "delete",
            "正在统计待删除项...",
            &entry_display_name(path),
            0,
            files.len() + dirs.len(),
            0,
            *total_bytes,
            true,
            started,
            false,
            false,
        );
        *last_emit = Instant::now();
    }
    Ok(())
}

pub fn delete_entries_permanently_with_progress<F: FnMut(FileOpProgress)>(
    paths: Vec<String>,
    op_id: u64,
    cancel: &AtomicBool,
    mut on_progress: Option<F>,
) -> Result<usize, String> {
    if paths.is_empty() {
        return Ok(0);
    }
    let started = Instant::now();
    let mut last_emit = Instant::now();
    let norm_paths: Vec<String> = paths.iter().map(|p| normalize_path(p)).collect();

    emit_file_op(
        &mut on_progress,
        op_id,
        "delete",
        "正在统计待删除项...",
        &entry_display_name(Path::new(&norm_paths[0])),
        0,
        norm_paths.len(),
        0,
        0,
        true,
        started,
        false,
        false,
    );

    let mut files: Vec<(PathBuf, u64)> = Vec::new();
    let mut dirs: Vec<PathBuf> = Vec::new();
    let mut total_bytes = 0u64;

    for raw in &norm_paths {
        let p = PathBuf::from(raw);
        if let Err(e) = collect_delete_targets_recursive(
            &p,
            &mut files,
            &mut dirs,
            &mut total_bytes,
            op_id,
            started,
            &mut last_emit,
            cancel,
            &mut on_progress,
        ) {
            if e == "__CANCELLED__" {
                emit_file_op(
                    &mut on_progress,
                    op_id,
                    "delete",
                    "已取消删除",
                    "",
                    0,
                    files.len() + dirs.len(),
                    0,
                    total_bytes,
                    false,
                    started,
                    true,
                    true,
                );
                return Ok(0);
            }
            return Err(e);
        }
    }

    let total_items = (files.len() + dirs.len()).max(1);
    let mut completed_items = 0usize;
    let mut completed_bytes = 0u64;

    emit_file_op(
        &mut on_progress,
        op_id,
        "delete",
        "正在彻底删除",
        files
            .first()
            .map(|(p, _)| entry_display_name(p))
            .or_else(|| dirs.last().map(|d| entry_display_name(d)))
            .unwrap_or_default()
            .as_str(),
        0,
        total_items,
        0,
        total_bytes,
        false,
        started,
        false,
        false,
    );
    last_emit = Instant::now();

    for (file_path, sz) in &files {
        if cancel.load(Ordering::Relaxed) {
            emit_file_op(
                &mut on_progress,
                op_id,
                "delete",
                "已取消删除",
                &entry_display_name(file_path),
                completed_items,
                total_items,
                completed_bytes,
                total_bytes,
                false,
                started,
                true,
                true,
            );
            return Ok(completed_items);
        }

        remove_file_force(file_path)?;
        completed_items += 1;
        completed_bytes += *sz;

        if last_emit.elapsed() >= Duration::from_millis(80) {
            emit_file_op(
                &mut on_progress,
                op_id,
                "delete",
                "正在彻底删除",
                &entry_display_name(file_path),
                completed_items,
                total_items,
                completed_bytes,
                total_bytes,
                false,
                started,
                false,
                false,
            );
            last_emit = Instant::now();
        }
    }

    for dir_path in dirs.into_iter().rev() {
        if cancel.load(Ordering::Relaxed) {
            emit_file_op(
                &mut on_progress,
                op_id,
                "delete",
                "已取消删除",
                &entry_display_name(&dir_path),
                completed_items,
                total_items,
                completed_bytes,
                total_bytes,
                false,
                started,
                true,
                true,
            );
            return Ok(completed_items);
        }

        remove_dir_force(&dir_path)?;
        completed_items += 1;

        if last_emit.elapsed() >= Duration::from_millis(80) {
            emit_file_op(
                &mut on_progress,
                op_id,
                "delete",
                "正在彻底删除",
                &entry_display_name(&dir_path),
                completed_items,
                total_items,
                completed_bytes,
                total_bytes,
                false,
                started,
                false,
                false,
            );
            last_emit = Instant::now();
        }
    }

    emit_file_op(
        &mut on_progress,
        op_id,
        "delete",
        "彻底删除完成",
        "",
        completed_items,
        total_items,
        completed_bytes,
        total_bytes,
        false,
        started,
        false,
        true,
    );

    Ok(completed_items)
}

pub fn open_with_default(path: String) -> Result<(), String> {
    let norm = normalize_path(&path);
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new("cmd")
            .args(["/C", "start", "", &norm])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("无法打开文件: {e}"))?;
    }
    #[cfg(not(windows))]
    {
        let _ = norm;
    }
    Ok(())
}

pub fn open_in_terminal(path: String) -> Result<(), String> {
    let norm = normalize_path(&path);
    let p = Path::new(&norm);
    let target_dir = if p.is_dir() {
        norm
    } else {
        p.parent()
            .map(|x| normalize_path(&x.to_string_lossy()))
            .unwrap_or(norm)
    };

    #[cfg(windows)]
    {
        if Command::new("wt.exe")
            .args(["-d", &target_dir])
            .spawn()
            .is_ok()
        {
            return Ok(());
        }
        let escaped = target_dir.replace('\'', "''");
        Command::new("powershell.exe")
            .args([
                "-NoExit",
                "-Command",
                &format!("Set-Location -LiteralPath '{escaped}'"),
            ])
            .spawn()
            .map_err(|e| format!("无法启动终端: {e}"))?;
    }
    #[cfg(not(windows))]
    {
        let _ = target_dir;
    }
    Ok(())
}

pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    let norm = normalize_path(&path);
    #[cfg(windows)]
    {
        Command::new("explorer.exe")
            .arg(format!("/select,{norm}"))
            .spawn()
            .map_err(|e| format!("无法打开资源管理器: {e}"))?;
    }
    #[cfg(not(windows))]
    {
        let _ = norm;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::win_drives::list_drives;
    use std::io::Write;

    fn make_temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("novafiles_test_{tag}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_list_drives_non_empty() {
        let drives = list_drives();
        assert!(!drives.is_empty(), "Expected at least one Windows drive");
    }

    #[test]
    fn test_read_dir_create_rename_copy_and_preview() {
        let root = make_temp_dir("ops");
        let root_str = root.to_string_lossy().to_string();

        // Create folder
        let created = create_folder(root_str.clone(), "Alpha".to_string()).unwrap();
        assert!(created.is_dir);
        assert_eq!(created.name, "Alpha");

        // Create text file inside root
        let txt_path = root.join("hello.rs");
        {
            let mut f = File::create(&txt_path).unwrap();
            writeln!(f, "fn main() {{\n    println!(\"hi\");\n}}").unwrap();
        }

        // Read dir
        let snap = read_dir_fast(root_str.clone(), false).unwrap();
        assert_eq!(snap.total_count, 2);

        // Preview text
        let preview = read_text_preview(txt_path.to_string_lossy().to_string(), 4096).unwrap();
        assert!(!preview.is_binary);
        assert_eq!(preview.line_count, 3);
        assert!(preview.content.contains("fn main"));

        // Rename single
        let renamed = rename_entry(created.path.clone(), "Beta".to_string()).unwrap();
        assert_eq!(renamed.name, "Beta");

        // Copy file into Beta
        let copied = copy_entries(
            vec![txt_path.to_string_lossy().to_string()],
            renamed.path.clone(),
        )
        .unwrap();
        assert_eq!(copied, 1);
        assert!(Path::new(&renamed.path).join("hello.rs").exists());

        // Batch rename
        let f1 = root.join("img_1.txt");
        let f2 = root.join("img_2.txt");
        File::create(&f1).unwrap();
        File::create(&f2).unwrap();
        let br = batch_rename(vec![
            BatchRenamePair {
                old_path: f1.to_string_lossy().to_string(),
                new_name: "photo_001.txt".to_string(),
            },
            BatchRenamePair {
                old_path: f2.to_string_lossy().to_string(),
                new_name: "photo_002.txt".to_string(),
            },
        ])
        .unwrap();
        assert_eq!(br.renamed_count, 2);
        assert!(root.join("photo_001.txt").exists());
        assert!(root.join("photo_002.txt").exists());

        // Space analysis
        let space_state = crate::space_analyzer::SpaceState::new();
        let analysis = crate::space_analyzer::analyze_space_sync::<fn(crate::models::SpaceProgress)>(
            root_str,
            true,
            &space_state,
            None,
        )
        .unwrap();
        assert!(analysis.total_bytes > 0);
        assert!(!analysis.children.is_empty());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_create_file() {
        let root = make_temp_dir("create_file");
        let root_str = root.to_string_lossy().to_string();

        let created = create_file(
            root_str.clone(),
            "notes.md".to_string(),
            Some("# Hello\n".to_string()),
        )
        .unwrap();
        assert!(!created.is_dir);
        assert_eq!(created.name, "notes.md");
        assert_eq!(fs::read_to_string(&created.path).unwrap(), "# Hello\n");

        // Reject duplicate
        assert!(create_file(root_str.clone(), "notes.md".to_string(), None).is_err());
        // Reject invalid Windows characters
        assert!(create_file(root_str, "bad:name.txt".to_string(), None).is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_search_files_emits_progress() {
        let root = make_temp_dir("search_prog");
        let nested = root.join("sub");
        fs::create_dir_all(&nested).unwrap();
        File::create(nested.join("alpha_target.txt")).unwrap();

        let gen = AtomicU64::new(1);
        let mut events = Vec::new();
        let res = search_files(
            root.to_string_lossy().to_string(),
            "alpha".to_string(),
            true,
            false,
            100,
            42,
            1,
            &gen,
            Some(|p: SearchProgress| {
                events.push(p);
            }),
        )
        .unwrap();

        assert_eq!(res.entries.len(), 1);
        assert!(events.len() >= 2);
        assert_eq!(events.last().unwrap().done, true);
        assert_eq!(events.last().unwrap().search_id, 42);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_permanent_delete_with_progress() {
        let root = make_temp_dir("perm_del");
        let target_dir = root.join("big_dir");
        let sub = target_dir.join("nested");
        fs::create_dir_all(&sub).unwrap();
        fs::write(target_dir.join("a.bin"), vec![42u8; 4096]).unwrap();
        fs::write(sub.join("b.bin"), vec![99u8; 8192]).unwrap();

        let cancel = AtomicBool::new(false);
        let mut events = Vec::new();
        let count = delete_entries_permanently_with_progress(
            vec![target_dir.to_string_lossy().to_string()],
            7,
            &cancel,
            Some(|p: FileOpProgress| events.push(p)),
        )
        .unwrap();

        assert_eq!(count, 4); // 2 files + 2 dirs
        assert!(!target_dir.exists());
        assert!(!events.is_empty());
        let last = events.last().unwrap();
        assert!(last.done);
        assert_eq!(last.op_id, 7);
        assert_eq!(last.completed_bytes, 4096 + 8192);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_copy_entries_with_progress() {
        let root = make_temp_dir("copy_prog");
        let src_file = root.join("payload.bin");
        let dest_dir = root.join("dest");
        fs::create_dir_all(&dest_dir).unwrap();
        fs::write(&src_file, vec![7u8; 16384]).unwrap();

        let cancel = AtomicBool::new(false);
        let mut events = Vec::new();
        let count = copy_entries_with_progress(
            vec![src_file.to_string_lossy().to_string()],
            dest_dir.to_string_lossy().to_string(),
            9,
            &cancel,
            Some(|p: FileOpProgress| events.push(p)),
        )
        .unwrap();

        assert_eq!(count, 1);
        assert_eq!(fs::read(dest_dir.join("payload.bin")).unwrap().len(), 16384);
        assert!(events.len() >= 2);
        let last = events.last().unwrap();
        assert!(last.done);
        assert_eq!(last.completed_bytes, 16384);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_text_document_encodings_and_roundtrip() {
        let root = make_temp_dir("text_doc");

        // UTF-8 BOM + CRLF roundtrip
        let bom_path = root.join("bom.txt");
        let saved_bom = write_text_file(
            bom_path.to_string_lossy().to_string(),
            "第一行\n第二行".to_string(),
            Some("UTF-8 BOM".to_string()),
            Some("CRLF".to_string()),
        )
        .unwrap();
        assert!(saved_bom.size > 0);
        let raw_bom = fs::read(&bom_path).unwrap();
        assert!(raw_bom.starts_with(&[0xEF, 0xBB, 0xBF]));
        assert!(raw_bom.windows(2).any(|w| w == b"\r\n"));
        let doc_bom = read_text_file(bom_path.to_string_lossy().to_string(), 65536).unwrap();
        assert_eq!(doc_bom.encoding, "UTF-8 BOM");
        assert_eq!(doc_bom.line_ending, "CRLF");
        assert_eq!(doc_bom.content, "第一行\n第二行");
        assert_eq!(doc_bom.line_count, 2);

        // GBK roundtrip (Windows)
        let gbk_path = root.join("gbk.txt");
        write_text_file(
            gbk_path.to_string_lossy().to_string(),
            "中文编码测试,123".to_string(),
            Some("GBK".to_string()),
            Some("LF".to_string()),
        )
        .unwrap();
        let doc_gbk = read_text_file(gbk_path.to_string_lossy().to_string(), 65536).unwrap();
        assert_eq!(doc_gbk.encoding, "GBK");
        assert_eq!(doc_gbk.line_ending, "LF");
        assert_eq!(doc_gbk.content, "中文编码测试,123");

        // UTF-16 LE roundtrip
        let u16_path = root.join("u16.txt");
        write_text_file(
            u16_path.to_string_lossy().to_string(),
            "Unicode 文本".to_string(),
            Some("UTF-16 LE".to_string()),
            Some("LF".to_string()),
        )
        .unwrap();
        let doc_u16 = read_text_file(u16_path.to_string_lossy().to_string(), 65536).unwrap();
        assert_eq!(doc_u16.encoding, "UTF-16 LE");
        assert_eq!(doc_u16.content, "Unicode 文本");

        // Binary detection
        let bin_path = root.join("data.bin");
        fs::write(&bin_path, [0x89u8, 0x50, 0x4E, 0x47, 0x00, 0x01, 0x02]).unwrap();
        let doc_bin = read_text_file(bin_path.to_string_lossy().to_string(), 65536).unwrap();
        assert!(doc_bin.is_binary);

        // Truncated multibyte UTF-8 should stay UTF-8 without trailing replacement char
        let mut trunc_bytes = "你好世界".as_bytes().to_vec();
        trunc_bytes.pop(); // leave incomplete UTF-8 sequence at end
        let (decoded, enc, is_bin) = decode_text_bytes(&trunc_bytes, true);
        assert!(!is_bin);
        assert_eq!(enc, "UTF-8");
        assert_eq!(decoded, "你好世");

        let _ = fs::remove_dir_all(&root);
    }
}
