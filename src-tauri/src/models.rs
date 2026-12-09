use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    pub path: String,
    pub letter: String,
    pub name: String,
    pub volume_name: String,
    pub drive_type: String,
    pub fs_type: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub used_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickFolder {
    pub label: String,
    pub path: String,
    pub icon: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub id: String,
    pub name: String,
    pub path: String,
    pub parent_path: String,
    pub is_dir: bool,
    pub is_hidden: bool,
    pub is_readonly: bool,
    pub size: u64,
    pub modified_ms: i64,
    pub modified_str: String,
    pub created_str: String,
    pub ext: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirSnapshot {
    pub path: String,
    pub entries: Vec<FileEntry>,
    pub elapsed_ms: f64,
    pub total_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub entries: Vec<FileEntry>,
    pub elapsed_ms: f64,
    pub truncated: bool,
    pub scanned_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchProgress {
    pub search_id: u64,
    pub root: String,
    pub query: String,
    pub scanned_count: usize,
    pub match_count: usize,
    pub elapsed_ms: f64,
    pub entries: Vec<FileEntry>,
    pub truncated: bool,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceChild {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub item_count: usize,
    pub percent: f64,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceCategory {
    pub name: String,
    pub bytes: u64,
    pub percent: f64,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceAnalysis {
    pub path: String,
    pub total_bytes: u64,
    pub total_files: usize,
    pub elapsed_ms: f64,
    pub children: Vec<SpaceChild>,
    pub categories: Vec<SpaceCategory>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceProgress {
    pub path: String,
    pub scanned_bytes: u64,
    pub scanned_files: usize,
    pub completed_children: usize,
    pub total_children: usize,
    pub elapsed_ms: f64,
    pub children: Vec<SpaceChild>,
    pub categories: Vec<SpaceCategory>,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextPreview {
    pub content: String,
    pub line_count: usize,
    pub truncated: bool,
    pub is_binary: bool,
    pub byte_size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextDocument {
    pub path: String,
    pub content: String,
    pub encoding: String,
    pub line_ending: String,
    pub line_count: usize,
    pub byte_size: u64,
    pub truncated: bool,
    pub is_binary: bool,
    pub readonly: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchRenamePair {
    pub old_path: String,
    pub new_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchRenameResult {
    pub renamed_count: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenWithApp {
    pub name: String,
    pub exe_path: String,
    pub command: String,
    pub icon_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveEntry {
    pub path: String,
    pub name: String,
    pub parent_dir: String,
    pub is_dir: bool,
    pub size: u64,
    pub compressed_size: u64,
    pub modified_str: String,
    pub ext: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveListing {
    pub archive_path: String,
    pub archive_name: String,
    pub format: String,
    pub total_entries: usize,
    pub total_uncompressed: u64,
    pub archive_size: u64,
    pub entries: Vec<ArchiveEntry>,
    pub elapsed_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveOpResult {
    pub output_path: String,
    pub processed_count: usize,
    pub total_bytes: u64,
    pub elapsed_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileOpProgress {
    pub op_id: u64,
    pub kind: String,
    pub phase: String,
    pub current_name: String,
    pub completed_items: usize,
    pub total_items: usize,
    pub completed_bytes: u64,
    pub total_bytes: u64,
    pub indeterminate: bool,
    pub elapsed_ms: f64,
    pub cancelled: bool,
    pub done: bool,
}
