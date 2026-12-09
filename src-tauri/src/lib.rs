mod archive_ops;
mod fs_ops;
mod icon_extract;
mod models;
mod open_with;
mod space_analyzer;
mod win_drives;

use models::{
    ArchiveListing, ArchiveOpResult, BatchRenamePair, BatchRenameResult, DirSnapshot, DriveInfo,
    FileEntry, OpenWithApp, QuickFolder, SearchResult, SpaceAnalysis, SpaceChild, TextDocument,
    TextPreview,
};
use space_analyzer::SpaceState;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager, State};

pub struct SearchState(pub Arc<AtomicU64>);

pub struct FileOpState(pub Arc<Mutex<HashMap<u64, Arc<AtomicBool>>>>);

impl FileOpState {
    pub fn new() -> Self {
        Self(Arc::new(Mutex::new(HashMap::new())))
    }

    fn register(&self, op_id: u64) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut map) = self.0.lock() {
            map.insert(op_id, Arc::clone(&flag));
        }
        flag
    }

    fn cancel(&self, op_id: u64) {
        if let Ok(map) = self.0.lock() {
            if let Some(flag) = map.get(&op_id) {
                flag.store(true, Ordering::Relaxed);
            }
        }
    }
}

struct FileOpGuard {
    map: Arc<Mutex<HashMap<u64, Arc<AtomicBool>>>>,
    op_id: u64,
}

impl Drop for FileOpGuard {
    fn drop(&mut self) {
        if let Ok(mut m) = self.map.lock() {
            m.remove(&self.op_id);
        }
    }
}

#[tauri::command]
async fn list_drives() -> Result<Vec<DriveInfo>, String> {
    tauri::async_runtime::spawn_blocking(win_drives::list_drives)
        .await
        .map_err(|e| format!("任务调度失败: {e}"))
}

#[tauri::command]
async fn list_quick_folders() -> Result<Vec<QuickFolder>, String> {
    tauri::async_runtime::spawn_blocking(win_drives::list_quick_folders)
        .await
        .map_err(|e| format!("任务调度失败: {e}"))
}

#[tauri::command]
async fn pick_folder(title: Option<String>) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    std::thread::spawn(move || {
        let _ = tx.send(win_drives::pick_folder(title));
    });
    rx.await.map_err(|e| format!("文件夹选择线程通信失败: {e}"))?
}

#[tauri::command]
async fn dir_exists(path: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || win_drives::dir_exists(&path))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))
}

#[tauri::command]
async fn read_dir_fast(path: String, show_hidden: bool) -> Result<DirSnapshot, String> {
    tauri::async_runtime::spawn_blocking(move || fs_ops::read_dir_fast(path, show_hidden))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn search_files(
    root: String,
    query: String,
    recursive: bool,
    show_hidden: bool,
    max_results: Option<usize>,
    search_id: Option<u64>,
    app: tauri::AppHandle,
    state: State<'_, SearchState>,
) -> Result<SearchResult, String> {
    let counter = Arc::clone(&state.0);
    let generation = counter.fetch_add(1, Ordering::Relaxed) + 1;
    let max_res = max_results.unwrap_or(500).clamp(1, 2000);
    let sid = search_id.unwrap_or(generation);
    tauri::async_runtime::spawn_blocking(move || {
        fs_ops::search_files(
            root,
            query,
            recursive,
            show_hidden,
            max_res,
            sid,
            generation,
            &counter,
            Some(move |progress| {
                let _ = app.emit("search-progress", progress);
            }),
        )
    })
    .await
    .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
fn cancel_search(state: State<'_, SearchState>) {
    state.0.fetch_add(1, Ordering::Relaxed);
}

#[tauri::command]
async fn analyze_space(
    path: String,
    force_refresh: Option<bool>,
    app: tauri::AppHandle,
    state: State<'_, SpaceState>,
) -> Result<SpaceAnalysis, String> {
    let space_state = SpaceState {
        generation: Arc::clone(&state.generation),
        cache: Arc::clone(&state.cache),
    };
    let force = force_refresh.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        space_analyzer::analyze_space_sync(
            path,
            force,
            &space_state,
            Some(move |progress| {
                let _ = app.emit("space-analysis-progress", progress);
            }),
        )
    })
    .await
    .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
fn cancel_space_analysis(state: State<'_, SpaceState>) {
    state.cancel();
}

#[tauri::command]
fn get_space_children(path: String, state: State<'_, SpaceState>) -> Vec<SpaceChild> {
    state.get_children(&path)
}

#[tauri::command]
async fn read_text_preview(path: String, max_bytes: Option<usize>) -> Result<TextPreview, String> {
    let limit = max_bytes.unwrap_or(96 * 1024);
    tauri::async_runtime::spawn_blocking(move || fs_ops::read_text_preview(path, limit))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn read_text_file(path: String, max_bytes: Option<usize>) -> Result<TextDocument, String> {
    let limit = max_bytes.unwrap_or(2 * 1024 * 1024);
    tauri::async_runtime::spawn_blocking(move || fs_ops::read_text_file(path, limit))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn write_text_file(
    path: String,
    content: String,
    encoding: Option<String>,
    line_ending: Option<String>,
) -> Result<FileEntry, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fs_ops::write_text_file(path, content, encoding, line_ending)
    })
    .await
    .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn create_folder(parent: String, name: String) -> Result<FileEntry, String> {
    tauri::async_runtime::spawn_blocking(move || fs_ops::create_folder(parent, name))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn create_file(
    parent: String,
    name: String,
    content: Option<String>,
) -> Result<FileEntry, String> {
    tauri::async_runtime::spawn_blocking(move || fs_ops::create_file(parent, name, content))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn rename_entry(old_path: String, new_name: String) -> Result<FileEntry, String> {
    tauri::async_runtime::spawn_blocking(move || fs_ops::rename_entry(old_path, new_name))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn batch_rename(pairs: Vec<BatchRenamePair>) -> Result<BatchRenameResult, String> {
    tauri::async_runtime::spawn_blocking(move || fs_ops::batch_rename(pairs))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn copy_entries(
    sources: Vec<String>,
    dest_dir: String,
    op_id: Option<u64>,
    app: tauri::AppHandle,
    state: State<'_, FileOpState>,
) -> Result<usize, String> {
    let oid = op_id.unwrap_or(0);
    let cancel = state.register(oid);
    let map = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = FileOpGuard { map, op_id: oid };
        fs_ops::copy_entries_with_progress(
            sources,
            dest_dir,
            oid,
            &cancel,
            Some(move |progress| {
                let _ = app.emit("file-op-progress", progress);
            }),
        )
    })
    .await
    .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn move_entries(
    sources: Vec<String>,
    dest_dir: String,
    op_id: Option<u64>,
    app: tauri::AppHandle,
    state: State<'_, FileOpState>,
) -> Result<usize, String> {
    let oid = op_id.unwrap_or(0);
    let cancel = state.register(oid);
    let map = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = FileOpGuard { map, op_id: oid };
        fs_ops::move_entries_with_progress(
            sources,
            dest_dir,
            oid,
            &cancel,
            Some(move |progress| {
                let _ = app.emit("file-op-progress", progress);
            }),
        )
    })
    .await
    .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn trash_entries(
    paths: Vec<String>,
    op_id: Option<u64>,
    app: tauri::AppHandle,
    state: State<'_, FileOpState>,
) -> Result<usize, String> {
    let oid = op_id.unwrap_or(0);
    let cancel = state.register(oid);
    let map = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = FileOpGuard { map, op_id: oid };
        fs_ops::trash_entries_with_progress(
            paths,
            oid,
            &cancel,
            Some(move |progress| {
                let _ = app.emit("file-op-progress", progress);
            }),
        )
    })
    .await
    .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn delete_entries_permanently(
    paths: Vec<String>,
    op_id: Option<u64>,
    app: tauri::AppHandle,
    state: State<'_, FileOpState>,
) -> Result<usize, String> {
    let oid = op_id.unwrap_or(0);
    let cancel = state.register(oid);
    let map = Arc::clone(&state.0);
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = FileOpGuard { map, op_id: oid };
        fs_ops::delete_entries_permanently_with_progress(
            paths,
            oid,
            &cancel,
            Some(move |progress| {
                let _ = app.emit("file-op-progress", progress);
            }),
        )
    })
    .await
    .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
fn cancel_file_op(op_id: u64, state: State<'_, FileOpState>) {
    state.cancel(op_id);
}

#[tauri::command]
async fn open_with_default(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || fs_ops::open_with_default(path))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn list_open_with_apps(path: String) -> Result<Vec<OpenWithApp>, String> {
    tauri::async_runtime::spawn_blocking(move || open_with::list_open_with_apps(path))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))
}

#[tauri::command]
async fn open_with_app(
    path: String,
    exe_path: String,
    command: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || open_with::open_with_app(path, exe_path, command))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn open_with_dialog(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || open_with::open_with_dialog(path))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn open_in_terminal(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || fs_ops::open_in_terminal(path))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn reveal_in_explorer(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || fs_ops::reveal_in_explorer(path))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn list_archive(archive_path: String) -> Result<ArchiveListing, String> {
    tauri::async_runtime::spawn_blocking(move || archive_ops::list_archive(archive_path))
        .await
        .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn extract_archive(
    archive_path: String,
    dest_dir: String,
    selected_paths: Option<Vec<String>>,
) -> Result<ArchiveOpResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        archive_ops::extract_archive(archive_path, dest_dir, selected_paths)
    })
    .await
    .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn extract_archive_entry_to_temp(
    archive_path: String,
    entry_path: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        archive_ops::extract_archive_entry_to_temp(archive_path, entry_path)
    })
    .await
    .map_err(|e| format!("任务调度失败: {e}"))?
}

#[tauri::command]
async fn compress_entries(
    sources: Vec<String>,
    output_path: String,
    format: String,
) -> Result<ArchiveOpResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        archive_ops::compress_entries(sources, output_path, format)
    })
    .await
    .map_err(|e| format!("任务调度失败: {e}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                let monitor = window
                    .current_monitor()
                    .ok()
                    .flatten()
                    .or_else(|| window.primary_monitor().ok().flatten());
                if let Some(m) = monitor {
                    let scale = m.scale_factor().max(1.0);
                    let work = m.work_area();
                    let work_w = work.size.width as f64 / scale;
                    let work_h = work.size.height as f64 / scale;
                    let target_w = (work_w * 0.78)
                        .clamp(800.0, 1520.0)
                        .min((work_w - 48.0).max(640.0));
                    let target_h = (work_h * 0.82)
                        .clamp(540.0, 960.0)
                        .min((work_h - 48.0).max(480.0));
                    let _ = window.set_size(tauri::LogicalSize::new(target_w, target_h));
                    let _ = window.center();
                }
                let _ = window.maximize();
                let _ = window.show();
            }
            Ok(())
        })
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(SearchState(Arc::new(AtomicU64::new(0))))
        .manage(SpaceState::new())
        .manage(FileOpState::new())
        .invoke_handler(tauri::generate_handler![
            list_drives,
            list_quick_folders,
            pick_folder,
            dir_exists,
            read_dir_fast,
            search_files,
            cancel_search,
            analyze_space,
            cancel_space_analysis,
            get_space_children,
            read_text_preview,
            read_text_file,
            write_text_file,
            create_folder,
            create_file,
            rename_entry,
            batch_rename,
            copy_entries,
            move_entries,
            trash_entries,
            delete_entries_permanently,
            cancel_file_op,
            open_with_default,
            list_open_with_apps,
            open_with_app,
            open_with_dialog,
            open_in_terminal,
            reveal_in_explorer,
            list_archive,
            extract_archive,
            extract_archive_entry_to_temp,
            compress_entries
        ])
        .run(tauri::generate_context!())
        .expect("error while running NovaFiles");
}
