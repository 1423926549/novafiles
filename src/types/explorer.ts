export interface DriveInfo {
  path: string;
  letter: string;
  name: string;
  volumeName: string;
  driveType: string;
  fsType: string;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
}

export interface QuickFolder {
  label: string;
  path: string;
  icon: string;
}

export type EntryKind =
  | "folder"
  | "code"
  | "image"
  | "video"
  | "audio"
  | "doc"
  | "archive"
  | "other";

export interface FileEntry {
  id: string;
  name: string;
  path: string;
  parentPath: string;
  isDir: boolean;
  isHidden: boolean;
  isReadonly: boolean;
  size: number;
  modifiedMs: number;
  modifiedStr: string;
  createdStr: string;
  ext: string;
  kind: EntryKind;
}

export interface DirSnapshot {
  path: string;
  entries: FileEntry[];
  elapsedMs: number;
  totalCount: number;
}

export interface SearchResult {
  entries: FileEntry[];
  elapsedMs: number;
  truncated: boolean;
  scannedCount: number;
}

export interface SpaceChild {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  itemCount: number;
  percent: number;
  kind: EntryKind;
}

export interface SpaceCategory {
  name: string;
  bytes: number;
  percent: number;
  color: string;
}

export interface SpaceAnalysis {
  path: string;
  totalBytes: number;
  totalFiles: number;
  elapsedMs: number;
  children: SpaceChild[];
  categories: SpaceCategory[];
}

export interface SpaceProgress {
  path: string;
  scannedBytes: number;
  scannedFiles: number;
  completedChildren: number;
  totalChildren: number;
  elapsedMs: number;
  children: SpaceChild[];
  categories: SpaceCategory[];
  done: boolean;
}

export interface TextPreview {
  content: string;
  lineCount: number;
  truncated: boolean;
  isBinary: boolean;
  byteSize: number;
}

export interface TextDocument {
  path: string;
  content: string;
  encoding: "UTF-8" | "UTF-8 BOM" | "GBK" | "UTF-16 LE" | "UTF-16 BE" | string;
  lineEnding: "CRLF" | "LF";
  lineCount: number;
  byteSize: number;
  truncated: boolean;
  isBinary: boolean;
  readonly: boolean;
}

export type BuiltinViewerCategory =
  | "text"
  | "markdown"
  | "table"
  | "image"
  | "audio"
  | "video"
  | "pdf"
  | "archive";

export type OpenTarget =
  | { mode: "builtin" }
  | { mode: "system" }
  | { mode: "app"; appName: string; exePath: string; command: string };

export interface OpenWithPreferences {
  extensions: Record<string, OpenTarget>;
  categories: Partial<Record<BuiltinViewerCategory, "builtin" | "system">>;
}

export interface BatchRenamePair {
  oldPath: string;
  newName: string;
}

export interface BatchRenameResult {
  renamedCount: number;
  errors: string[];
}

export type FilterKind =
  | "all"
  | "folder"
  | "code"
  | "image"
  | "doc"
  | "video"
  | "large";

export type SortField = "name" | "modified" | "kind" | "size";
export type SortDir = "asc" | "desc";
export type ViewMode = "list" | "grid" | "compact";

export interface ColumnWidths {
  name: number;
  modified: number;
  kind: number;
  size: number;
}

export interface PaneState {
  path: string;
  history: string[];
  historyIndex: number;
  entries: FileEntry[];
  loading: boolean;
  error: string | null;
  elapsedMs: number;
  selectedPaths: string[];
  lastClickedPath: string | null;
  filterKind: FilterKind;
  sortBy: SortField;
  sortDir: SortDir;
  viewMode: ViewMode;
  analyzerMode: boolean;
}

export interface TabState {
  id: string;
  title: string;
  splitMode: boolean;
  activePaneIdx: 0 | 1;
  panes: [PaneState, PaneState];
}

export interface FavoriteItem {
  label: string;
  path: string;
}

export interface ClipboardState {
  mode: "copy" | "cut";
  paths: string[];
}

export interface ToastItem {
  id: string;
  message: string;
  tone?: "info" | "success" | "error";
}

export interface OpenWithApp {
  name: string;
  exePath: string;
  command: string;
  iconDataUrl?: string | null;
}

export interface SearchProgress {
  searchId: number;
  root: string;
  query: string;
  scannedCount: number;
  matchCount: number;
  elapsedMs: number;
  entries: FileEntry[];
  truncated: boolean;
  done: boolean;
}

export interface SearchStatus {
  searching: boolean;
  scannedCount: number;
  matchCount: number;
  elapsedMs: number | null;
  truncated: boolean;
}

export interface DisplaySettings {
  fontSize: number;
  iconSize: number;
}

export type ArchiveFormat = "zip" | "tar.gz" | "tar";

export interface ArchiveEntry {
  path: string;
  name: string;
  parentDir: string;
  isDir: boolean;
  size: number;
  compressedSize: number;
  modifiedStr: string;
  ext: string;
  kind: EntryKind;
}

export interface ArchiveListing {
  archivePath: string;
  archiveName: string;
  format: string;
  totalEntries: number;
  totalUncompressed: number;
  archiveSize: number;
  entries: ArchiveEntry[];
  elapsedMs: number;
}

export interface ArchiveOpResult {
  outputPath: string;
  processedCount: number;
  totalBytes: number;
  elapsedMs: number;
}

export type FileOpKind = "trash" | "delete" | "copy" | "move";

export interface FileOpProgress {
  opId: number;
  kind: FileOpKind;
  phase: string;
  currentName: string;
  completedItems: number;
  totalItems: number;
  completedBytes: number;
  totalBytes: number;
  indeterminate: boolean;
  elapsedMs: number;
  cancelled: boolean;
  done: boolean;
}
