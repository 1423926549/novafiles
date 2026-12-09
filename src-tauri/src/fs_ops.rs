use crate::models::{
    BatchRenamePair, BatchRenameResult, DirSnapshot, FileEntry, SearchProgress, SearchResult,
    TextPreview,
};
use chrono::{DateTime, Local};
use jwalk::WalkDir;
use rayon::prelude::*;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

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

    let check_len = buf.len().min(4096);
    if buf[..check_len].contains(&0) {
        return Ok(TextPreview {
            content: String::new(),
            line_count: 0,
            truncated,
            is_binary: true,
            byte_size,
        });
    }

    let content = String::from_utf8_lossy(&buf).into_owned();
    let line_count = content.lines().count();

    Ok(TextPreview {
        content,
        line_count,
        truncated,
        is_binary: false,
        byte_size,
    })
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

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("创建目标目录失败: {e}"))?;
    let entries = fs::read_dir(src).map_err(|e| format!("读取源目录失败: {e}"))?;
    for entry_res in entries {
        let entry = entry_res.map_err(|e| format!("遍历目录失败: {e}"))?;
        let src_child = entry.path();
        let dst_child = dst.join(entry.file_name());
        let ft = entry.file_type().map_err(|e| format!("读取类型失败: {e}"))?;
        if ft.is_dir() {
            copy_dir_recursive(&src_child, &dst_child)?;
        } else {
            fs::copy(&src_child, &dst_child).map_err(|e| format!("复制文件失败: {e}"))?;
        }
    }
    Ok(())
}

fn is_same_or_descendant(src: &Path, dest_dir: &Path) -> bool {
    let s = normalize_path(&src.to_string_lossy()).to_ascii_lowercase();
    let d = normalize_path(&dest_dir.to_string_lossy()).to_ascii_lowercase();
    d == s || d.starts_with(&format!("{s}\\"))
}

pub fn copy_entries(sources: Vec<String>, dest_dir: String) -> Result<usize, String> {
    let norm_dest = normalize_path(&dest_dir);
    let dest = Path::new(&norm_dest);
    if !dest.is_dir() {
        return Err(format!("目标目录不存在: {norm_dest}"));
    }
    let mut count = 0usize;
    for raw_src in sources {
        let norm_src = normalize_path(&raw_src);
        let src = Path::new(&norm_src);
        if !src.exists() {
            return Err(format!("源路径不存在: {norm_src}"));
        }
        if src.is_dir() && is_same_or_descendant(src, dest) {
            return Err(format!("无法将文件夹复制到其自身或子目录中: {norm_src}"));
        }
        let name = src
            .file_name()
            .ok_or_else(|| format!("无效文件名: {norm_src}"))?
            .to_string_lossy()
            .to_string();
        let target = unique_dest_path(dest, &name, src.is_dir());
        if src.is_dir() {
            copy_dir_recursive(src, &target)?;
        } else {
            fs::copy(src, &target).map_err(|e| format!("复制文件失败: {e}"))?;
        }
        count += 1;
    }
    Ok(count)
}

pub fn move_entries(sources: Vec<String>, dest_dir: String) -> Result<usize, String> {
    let norm_dest = normalize_path(&dest_dir);
    let dest = Path::new(&norm_dest);
    if !dest.is_dir() {
        return Err(format!("目标目录不存在: {norm_dest}"));
    }
    let mut count = 0usize;
    for raw_src in sources {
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

        if fs::rename(src, &target).is_err() {
            if src.is_dir() {
                copy_dir_recursive(src, &target)?;
                fs::remove_dir_all(src).map_err(|e| format!("移除源目录失败: {e}"))?;
            } else {
                fs::copy(src, &target).map_err(|e| format!("跨盘移动复制失败: {e}"))?;
                fs::remove_file(src).map_err(|e| format!("移除源文件失败: {e}"))?;
            }
        }
        count += 1;
    }
    Ok(count)
}

pub fn trash_entries(paths: Vec<String>) -> Result<usize, String> {
    if paths.is_empty() {
        return Ok(0);
    }
    let norm_paths: Vec<String> = paths.iter().map(|p| normalize_path(p)).collect();
    trash::delete_all(&norm_paths).map_err(|e| format!("移至回收站失败: {e}"))?;
    Ok(norm_paths.len())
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
}
