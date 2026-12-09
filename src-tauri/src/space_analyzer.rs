use crate::fs_ops::{classify_kind, normalize_path};
use crate::models::{SpaceAnalysis, SpaceCategory, SpaceChild, SpaceProgress};
use rayon::prelude::*;
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Instant;

#[derive(Default)]
pub struct SpaceCache {
    pub roots: HashMap<String, SpaceAnalysis>,
    pub children_by_dir: HashMap<String, Vec<SpaceChild>>,
}

pub struct SpaceState {
    pub generation: Arc<AtomicU64>,
    pub cache: Arc<RwLock<SpaceCache>>,
}

impl SpaceState {
    pub fn new() -> Self {
        Self {
            generation: Arc::new(AtomicU64::new(0)),
            cache: Arc::new(RwLock::new(SpaceCache::default())),
        }
    }

    pub fn cancel(&self) {
        self.generation.fetch_add(1, Ordering::Relaxed);
    }

    pub fn get_children(&self, path: &str) -> Vec<SpaceChild> {
        let key = normalize_path(path).to_ascii_lowercase();
        let guard = self.cache.read().unwrap();
        guard.children_by_dir.get(&key).cloned().unwrap_or_default()
    }
}

#[cfg(windows)]
mod win_find {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    pub const INVALID_HANDLE_VALUE: isize = -1;
    pub const FIND_EX_INFO_BASIC: u32 = 1;
    pub const FIND_EX_SEARCH_NAME_MATCH: u32 = 0;
    pub const FIND_FIRST_EX_LARGE_FETCH: u32 = 2;
    pub const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x10;
    pub const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;

    #[repr(C)]
    #[derive(Copy, Clone)]
    pub struct FILETIME {
        pub dw_low_date_time: u32,
        pub dw_high_date_time: u32,
    }

    #[repr(C)]
    #[derive(Copy, Clone)]
    pub struct WIN32_FIND_DATAW {
        pub dw_file_attributes: u32,
        pub ft_creation_time: FILETIME,
        pub ft_last_access_time: FILETIME,
        pub ft_last_write_time: FILETIME,
        pub n_file_size_high: u32,
        pub n_file_size_low: u32,
        pub dw_reserved0: u32,
        pub dw_reserved1: u32,
        pub c_file_name: [u16; 260],
        pub c_alternate_file_name: [u16; 14],
    }

    const _: () = assert!(std::mem::size_of::<WIN32_FIND_DATAW>() == 592);

    #[link(name = "kernel32")]
    extern "system" {
        pub fn FindFirstFileExW(
            lpFileName: *const u16,
            fInfoLevelId: u32,
            lpFindFileData: *mut WIN32_FIND_DATAW,
            fSearchOp: u32,
            lpSearchFilter: *const std::ffi::c_void,
            dwAdditionalFlags: u32,
        ) -> isize;
        pub fn FindNextFileW(hFindFile: isize, lpFindFileData: *mut WIN32_FIND_DATAW) -> i32;
        pub fn FindClose(hFindFile: isize) -> i32;
    }

    pub struct FindHandle(pub isize);
    impl Drop for FindHandle {
        fn drop(&mut self) {
            if self.0 != INVALID_HANDLE_VALUE {
                unsafe {
                    FindClose(self.0);
                }
            }
        }
    }

    pub fn to_long_search_pattern(dir: &str) -> Vec<u16> {
        let trimmed = dir.trim_end_matches('\\');
        let long = if dir.starts_with("\\\\?\\") {
            format!("{trimmed}\\*")
        } else if let Some(rest) = dir.strip_prefix("\\\\") {
            format!("\\\\?\\UNC\\{}\\*", rest.trim_end_matches('\\'))
        } else if dir.len() == 3 && dir.as_bytes()[1] == b':' && dir.ends_with('\\') {
            format!("\\\\?\\{dir}*")
        } else {
            format!("\\\\?\\{trimmed}\\*")
        };
        OsStr::new(&long)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    pub fn utf16_name_slice(buf: &[u16; 260]) -> &[u16] {
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        &buf[..len]
    }

    pub fn is_dot_entry(slice: &[u16]) -> bool {
        (slice.len() == 1 && slice[0] == b'.' as u16)
            || (slice.len() == 2 && slice[0] == b'.' as u16 && slice[1] == b'.' as u16)
    }

    pub fn ext_from_utf16(slice: &[u16]) -> String {
        if let Some(pos) = slice.iter().rposition(|&c| c == b'.' as u16) {
            if pos > 0 && pos + 1 < slice.len() {
                return String::from_utf16_lossy(&slice[pos + 1..]).to_ascii_lowercase();
            }
        }
        String::new()
    }
}

fn add_cat_bytes(cats: &mut [u64; 6], kind: &str, bytes: u64) {
    match kind {
        "video" | "audio" => cats[0] += bytes,
        "code" => cats[1] += bytes,
        "image" => cats[2] += bytes,
        "doc" => cats[3] += bytes,
        "archive" => cats[4] += bytes,
        _ => cats[5] += bytes,
    }
}

fn build_categories(cat_totals: &[u64; 6], denom: f64) -> Vec<SpaceCategory> {
    let cat_defs = [
        ("视频与音频", "#ec4899", cat_totals[0]),
        ("代码与配置", "#6366f1", cat_totals[1]),
        ("图片与设计", "#10b981", cat_totals[2]),
        ("文档与表格", "#0ea5e9", cat_totals[3]),
        ("安装包与压缩包", "#f59e0b", cat_totals[4]),
        ("其他文件", "#64748b", cat_totals[5]),
    ];

    cat_defs
        .into_iter()
        .filter(|(_, _, b)| *b > 0)
        .map(|(name, color, bytes)| SpaceCategory {
            name: name.to_string(),
            bytes,
            percent: ((bytes as f64 / denom) * 1000.0).round() / 10.0,
            color: color.to_string(),
        })
        .collect()
}

#[derive(Default)]
struct DirAgg {
    bytes: u64,
    files: usize,
    cats: [u64; 6],
}

struct LiveStats {
    scanned_bytes: AtomicU64,
    scanned_files: AtomicUsize,
    completed_children: AtomicUsize,
    cat_totals: [AtomicU64; 6],
    started: Instant,
    last_emit: Mutex<Instant>,
}

impl LiveStats {
    fn new() -> Self {
        Self {
            scanned_bytes: AtomicU64::new(0),
            scanned_files: AtomicUsize::new(0),
            completed_children: AtomicUsize::new(0),
            cat_totals: std::array::from_fn(|_| AtomicU64::new(0)),
            started: Instant::now(),
            last_emit: Mutex::new(Instant::now() - std::time::Duration::from_secs(1)),
        }
    }

    fn record_file(&self, bytes: u64, kind: &str) {
        self.scanned_bytes.fetch_add(bytes, Ordering::Relaxed);
        self.scanned_files.fetch_add(1, Ordering::Relaxed);
        let idx = match kind {
            "video" | "audio" => 0,
            "code" => 1,
            "image" => 2,
            "doc" => 3,
            "archive" => 4,
            _ => 5,
        };
        self.cat_totals[idx].fetch_add(bytes, Ordering::Relaxed);
    }

    fn snapshot_cats(&self) -> [u64; 6] {
        std::array::from_fn(|i| self.cat_totals[i].load(Ordering::Relaxed))
    }
}

fn join_child_path(parent: &str, name: &str) -> String {
    if parent.ends_with('\\') {
        format!("{parent}{name}")
    } else {
        format!("{parent}\\{name}")
    }
}

#[cfg(windows)]
struct ImmediateItem {
    name: String,
    path: String,
    is_dir: bool,
    is_reparse: bool,
    size: u64,
    ext: String,
}

#[cfg(windows)]
fn read_dir_win32(dir_path: &str) -> Vec<ImmediateItem> {
    use win_find::*;

    let pattern = to_long_search_pattern(dir_path);
    let mut data: WIN32_FIND_DATAW = unsafe { std::mem::zeroed() };
    let mut handle = unsafe {
        FindFirstFileExW(
            pattern.as_ptr(),
            FIND_EX_INFO_BASIC,
            &mut data,
            FIND_EX_SEARCH_NAME_MATCH,
            std::ptr::null(),
            FIND_FIRST_EX_LARGE_FETCH,
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        handle = unsafe {
            FindFirstFileExW(
                pattern.as_ptr(),
                FIND_EX_INFO_BASIC,
                &mut data,
                FIND_EX_SEARCH_NAME_MATCH,
                std::ptr::null(),
                0,
            )
        };
    }
    if handle == INVALID_HANDLE_VALUE {
        return Vec::new();
    }

    let _guard = FindHandle(handle);
    let mut items = Vec::new();

    loop {
        let name_slice = utf16_name_slice(&data.c_file_name);
        if !is_dot_entry(name_slice) {
            let name = String::from_utf16_lossy(name_slice);
            let is_dir = (data.dw_file_attributes & FILE_ATTRIBUTE_DIRECTORY) != 0;
            let is_reparse = (data.dw_file_attributes & FILE_ATTRIBUTE_REPARSE_POINT) != 0;
            let size = if is_dir {
                0
            } else {
                ((data.n_file_size_high as u64) << 32) | (data.n_file_size_low as u64)
            };
            let ext = if is_dir {
                String::new()
            } else {
                ext_from_utf16(name_slice)
            };
            let path = join_child_path(dir_path, &name);
            items.push(ImmediateItem {
                name,
                path,
                is_dir,
                is_reparse,
                size,
                ext,
            });
        }
        let ok = unsafe { FindNextFileW(handle, &mut data) };
        if ok == 0 {
            break;
        }
    }

    items
}

#[cfg(windows)]
fn scan_dir_recursive(
    dir_path: &str,
    depth: usize,
    gen: u64,
    active_gen: &AtomicU64,
    stats: &LiveStats,
    tree_map: &Mutex<HashMap<String, Vec<SpaceChild>>>,
) -> Result<DirAgg, String> {
    if active_gen.load(Ordering::Relaxed) != gen {
        return Err("扫描已取消".to_string());
    }

    let items = read_dir_win32(dir_path);
    let mut agg = DirAgg::default();
    let mut subdirs: Vec<ImmediateItem> = Vec::new();
    let mut children_list: Vec<SpaceChild> = Vec::with_capacity(items.len().min(200));

    for item in items {
        if item.is_dir {
            if !item.is_reparse {
                subdirs.push(item);
            } else {
                children_list.push(SpaceChild {
                    name: item.name,
                    path: item.path,
                    is_dir: true,
                    size: 0,
                    item_count: 0,
                    percent: 0.0,
                    kind: "folder".to_string(),
                });
            }
        } else {
            let kind = classify_kind(&item.ext, false);
            agg.bytes += item.size;
            agg.files += 1;
            add_cat_bytes(&mut agg.cats, kind, item.size);
            stats.record_file(item.size, kind);
            children_list.push(SpaceChild {
                name: item.name,
                path: item.path,
                is_dir: false,
                size: item.size,
                item_count: 1,
                percent: 0.0,
                kind: kind.to_string(),
            });
        }
    }

    let sub_results: Vec<Result<(ImmediateItem, DirAgg), String>> =
        if depth < 3 && subdirs.len() > 1 {
            subdirs
                .into_par_iter()
                .map(|sub| {
                    let sub_agg = scan_dir_recursive(
                        &sub.path,
                        depth + 1,
                        gen,
                        active_gen,
                        stats,
                        tree_map,
                    )?;
                    Ok((sub, sub_agg))
                })
                .collect()
        } else {
            subdirs
                .into_iter()
                .map(|sub| {
                    let sub_agg = scan_dir_recursive(
                        &sub.path,
                        depth + 1,
                        gen,
                        active_gen,
                        stats,
                        tree_map,
                    )?;
                    Ok((sub, sub_agg))
                })
                .collect()
        };

    for res in sub_results {
        let (sub, sub_agg) = res?;
        agg.bytes += sub_agg.bytes;
        agg.files += sub_agg.files;
        for i in 0..6 {
            agg.cats[i] += sub_agg.cats[i];
        }
        children_list.push(SpaceChild {
            name: sub.name,
            path: sub.path,
            is_dir: true,
            size: sub_agg.bytes,
            item_count: sub_agg.files,
            percent: 0.0,
            kind: "folder".to_string(),
        });
    }

    let denom = agg.bytes.max(1) as f64;
    for c in &mut children_list {
        c.percent = ((c.size as f64 / denom) * 1000.0).round() / 10.0;
    }
    children_list.sort_by(|a, b| b.size.cmp(&a.size));
    if children_list.len() > 200 {
        children_list.truncate(200);
    }

    if !children_list.is_empty() {
        let key = dir_path.to_ascii_lowercase();
        let mut guard = tree_map.lock().unwrap();
        guard.insert(key, children_list);
    }

    Ok(agg)
}

#[cfg(windows)]
pub fn analyze_space_sync<F>(
    path: String,
    force_refresh: bool,
    state: &SpaceState,
    mut on_progress: Option<F>,
) -> Result<SpaceAnalysis, String>
where
    F: FnMut(SpaceProgress) + Send + Sync,
{
    let norm = normalize_path(&path);
    let root = Path::new(&norm);
    if !root.is_dir() {
        return Err(format!("无法分析非目录路径: {norm}"));
    }

    let cache_key = norm.to_ascii_lowercase();
    if !force_refresh {
        let guard = state.cache.read().unwrap();
        if let Some(cached) = guard.roots.get(&cache_key) {
            return Ok(cached.clone());
        }
    }

    let gen = state.generation.fetch_add(1, Ordering::Relaxed) + 1;
    let immediate = read_dir_win32(&norm);
    let total_children = immediate.len();
    let stats = LiveStats::new();
    let tree_map: Mutex<HashMap<String, Vec<SpaceChild>>> = Mutex::new(HashMap::new());
    let progress_cb = Mutex::new(&mut on_progress);

    // Initialize slots for all immediate entries so UI shows complete directory listing immediately
    let slots: Mutex<Vec<SpaceChild>> = Mutex::new(
        immediate
            .iter()
            .map(|item| {
                if item.is_dir {
                    SpaceChild {
                        name: item.name.clone(),
                        path: item.path.clone(),
                        is_dir: true,
                        size: 0,
                        item_count: 0,
                        percent: 0.0,
                        kind: "folder".to_string(),
                    }
                } else {
                    let kind = classify_kind(&item.ext, false);
                    SpaceChild {
                        name: item.name.clone(),
                        path: item.path.clone(),
                        is_dir: false,
                        size: item.size,
                        item_count: 1,
                        percent: 0.0,
                        kind: kind.to_string(),
                    }
                }
            })
            .collect(),
    );

    let emit_snapshot = |force: bool| {
        let mut cb_guard = progress_cb.lock().unwrap();
        let Some(cb) = cb_guard.as_mut() else {
            return;
        };
        if !force {
            let mut last = stats.last_emit.lock().unwrap();
            if last.elapsed().as_millis() < 120 {
                return;
            }
            *last = Instant::now();
        }
        let scanned_bytes = stats.scanned_bytes.load(Ordering::Relaxed);
        let scanned_files = stats.scanned_files.load(Ordering::Relaxed);
        let completed = stats.completed_children.load(Ordering::Relaxed);
        let cats = stats.snapshot_cats();
        let denom = scanned_bytes.max(1) as f64;
        let mut cur_children = slots.lock().unwrap().clone();
        for c in &mut cur_children {
            c.percent = ((c.size as f64 / denom) * 1000.0).round() / 10.0;
        }
        cur_children.sort_by(|a, b| b.size.cmp(&a.size));

        cb(SpaceProgress {
            path: norm.clone(),
            scanned_bytes,
            scanned_files,
            completed_children: completed,
            total_children,
            elapsed_ms: (stats.started.elapsed().as_secs_f64() * 1000.0 * 100.0).round() / 100.0,
            children: cur_children,
            categories: build_categories(&cats, denom),
            done: false,
        });
    };

    // Tally immediate files first
    let mut dir_indices: Vec<(usize, ImmediateItem)> = Vec::new();
    for (idx, item) in immediate.into_iter().enumerate() {
        if item.is_dir && !item.is_reparse {
            dir_indices.push((idx, item));
        } else {
            if !item.is_dir {
                let kind = classify_kind(&item.ext, false);
                stats.record_file(item.size, kind);
            }
            stats.completed_children.fetch_add(1, Ordering::Relaxed);
        }
    }

    emit_snapshot(true);

    // Parallel scan across top-level subdirectories (single-layer Rayon pool)
    let results: Vec<Result<(), String>> = dir_indices
        .into_par_iter()
        .map(|(idx, item)| {
            let agg = scan_dir_recursive(
                &item.path,
                1,
                gen,
                &state.generation,
                &stats,
                &tree_map,
            )?;
            {
                let mut s_guard = slots.lock().unwrap();
                if let Some(slot) = s_guard.get_mut(idx) {
                    slot.size = agg.bytes;
                    slot.item_count = agg.files;
                }
            }
            stats.completed_children.fetch_add(1, Ordering::Relaxed);
            emit_snapshot(false);
            Ok(())
        })
        .collect();

    for r in results {
        r?;
    }

    if state.generation.load(Ordering::Relaxed) != gen {
        return Err("扫描已取消".to_string());
    }

    let total_bytes = stats.scanned_bytes.load(Ordering::Relaxed);
    let total_files = stats.scanned_files.load(Ordering::Relaxed);
    let cat_totals = stats.snapshot_cats();
    let denom = total_bytes.max(1) as f64;
    let mut children = slots.into_inner().unwrap();
    for c in &mut children {
        c.percent = ((c.size as f64 / denom) * 1000.0).round() / 10.0;
    }
    children.sort_by(|a, b| b.size.cmp(&a.size));

    let categories = build_categories(&cat_totals, denom);
    let elapsed_ms = (stats.started.elapsed().as_secs_f64() * 1000.0 * 100.0).round() / 100.0;

    let analysis = SpaceAnalysis {
        path: norm.clone(),
        total_bytes,
        total_files,
        elapsed_ms,
        children: children.clone(),
        categories: categories.clone(),
    };

    // Persist root result + all scanned directory children into cache
    {
        let mut cache_guard = state.cache.write().unwrap();
        let mut local_tree = tree_map.into_inner().unwrap();
        for (k, v) in local_tree.drain() {
            cache_guard.children_by_dir.insert(k, v);
        }
        cache_guard
            .children_by_dir
            .insert(cache_key.clone(), children.clone());
        cache_guard.roots.insert(cache_key, analysis.clone());
    }

    // Emit final done progress snapshot
    {
        let mut cb_guard = progress_cb.lock().unwrap();
        if let Some(cb) = cb_guard.as_mut() {
            cb(SpaceProgress {
                path: norm,
                scanned_bytes: total_bytes,
                scanned_files: total_files,
                completed_children: total_children,
                total_children,
                elapsed_ms,
                children,
                categories,
                done: true,
            });
        }
    }

    Ok(analysis)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::{self, File};
    use std::io::Write;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn test_win32_space_analyzer_nested_tree_and_cache() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("novafiles_space_{nanos}"));
        let sub_a = root.join("FolderA");
        let sub_a_nested = sub_a.join("Nested");
        let sub_b = root.join("FolderB");
        fs::create_dir_all(&sub_a_nested).unwrap();
        fs::create_dir_all(&sub_b).unwrap();

        {
            let mut f = File::create(root.join("top.txt")).unwrap();
            f.write_all(&vec![b'a'; 100]).unwrap();
        }
        {
            let mut f = File::create(sub_a_nested.join("code.rs")).unwrap();
            f.write_all(&vec![b'b'; 250]).unwrap();
        }
        {
            let mut f = File::create(sub_b.join("pic.png")).unwrap();
            f.write_all(&vec![b'c'; 500]).unwrap();
        }

        let state = SpaceState::new();
        let root_str = root.to_string_lossy().to_string();
        let mut progress_events = 0usize;
        let analysis = analyze_space_sync(
            root_str.clone(),
            true,
            &state,
            Some(|_p: SpaceProgress| {
                progress_events += 1;
            }),
        )
        .unwrap();

        assert_eq!(analysis.total_bytes, 850);
        assert_eq!(analysis.total_files, 3);
        assert!(progress_events >= 1);
        assert_eq!(analysis.children[0].name, "FolderB");
        assert_eq!(analysis.children[0].size, 500);
        assert_eq!(analysis.children[1].name, "FolderA");
        assert_eq!(analysis.children[1].size, 250);

        // Verify cached children lookup for inline tree expansion
        let cached_sub_a = state.get_children(&sub_a.to_string_lossy());
        assert_eq!(cached_sub_a.len(), 1);
        assert_eq!(cached_sub_a[0].name, "Nested");
        assert_eq!(cached_sub_a[0].size, 250);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_real_project_src_scan_speed() {
        let src_dir = Path::new("src");
        if src_dir.is_dir() {
            let abs = fs::canonicalize(src_dir).unwrap();
            let clean = abs.to_string_lossy().trim_start_matches("\\\\?\\").to_string();
            let state = SpaceState::new();
            let res = analyze_space_sync::<fn(SpaceProgress)>(clean, true, &state, None).unwrap();
            assert!(res.total_bytes > 0);
            assert!(res.total_files > 0);
        }
    }
}
