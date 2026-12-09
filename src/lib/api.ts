import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type {
  ArchiveFormat,
  ArchiveListing,
  ArchiveOpResult,
  BatchRenamePair,
  BatchRenameResult,
  DirSnapshot,
  DriveInfo,
  FileEntry,
  OpenWithApp,
  QuickFolder,
  SearchResult,
  SpaceAnalysis,
  SpaceChild,
  TextDocument,
  TextPreview,
} from "../types/explorer";

export const THIS_PC = "__THIS_PC__";

export const api = {
  listDrives: () => invoke<DriveInfo[]>("list_drives"),
  listQuickFolders: () => invoke<QuickFolder[]>("list_quick_folders"),
  pickFolder: (title?: string) => invoke<string | null>("pick_folder", { title }),
  dirExists: (path: string) => invoke<boolean>("dir_exists", { path }),
  readDirFast: (path: string, showHidden: boolean) =>
    invoke<DirSnapshot>("read_dir_fast", { path, showHidden }),
  searchFiles: (
    root: string,
    query: string,
    recursive: boolean,
    showHidden: boolean,
    maxResults = 500,
    searchId?: number
  ) =>
    invoke<SearchResult>("search_files", {
      root,
      query,
      recursive,
      showHidden,
      maxResults,
      searchId,
    }),
  cancelSearch: () => invoke<void>("cancel_search"),
  analyzeSpace: (path: string, forceRefresh = false) =>
    invoke<SpaceAnalysis>("analyze_space", { path, forceRefresh }),
  cancelSpaceAnalysis: () => invoke<void>("cancel_space_analysis"),
  getSpaceChildren: (path: string) =>
    invoke<SpaceChild[]>("get_space_children", { path }),
  readTextPreview: (path: string, maxBytes = 96 * 1024) =>
    invoke<TextPreview>("read_text_preview", { path, maxBytes }),
  readTextFile: (path: string, maxBytes = 2 * 1024 * 1024) =>
    invoke<TextDocument>("read_text_file", { path, maxBytes }),
  writeTextFile: (
    path: string,
    content: string,
    encoding?: string,
    lineEnding?: string
  ) => invoke<FileEntry>("write_text_file", { path, content, encoding, lineEnding }),
  createFolder: (parent: string, name: string) =>
    invoke<FileEntry>("create_folder", { parent, name }),
  createFile: (parent: string, name: string, content?: string) =>
    invoke<FileEntry>("create_file", { parent, name, content }),
  renameEntry: (oldPath: string, newName: string) =>
    invoke<FileEntry>("rename_entry", { oldPath, newName }),
  batchRename: (pairs: BatchRenamePair[]) =>
    invoke<BatchRenameResult>("batch_rename", { pairs }),
  copyEntries: (sources: string[], destDir: string, opId?: number) =>
    invoke<number>("copy_entries", { sources, destDir, opId }),
  moveEntries: (sources: string[], destDir: string, opId?: number) =>
    invoke<number>("move_entries", { sources, destDir, opId }),
  trashEntries: (paths: string[], opId?: number) =>
    invoke<number>("trash_entries", { paths, opId }),
  deleteEntriesPermanently: (paths: string[], opId?: number) =>
    invoke<number>("delete_entries_permanently", { paths, opId }),
  cancelFileOp: (opId: number) =>
    invoke<void>("cancel_file_op", { opId }),
  openWithDefault: (path: string) =>
    invoke<void>("open_with_default", { path }),
  listOpenWithApps: (path: string) =>
    invoke<OpenWithApp[]>("list_open_with_apps", { path }),
  openWithApp: (path: string, exePath: string, command: string) =>
    invoke<void>("open_with_app", { path, exePath, command }),
  openWithDialog: (path: string) =>
    invoke<void>("open_with_dialog", { path }),
  openInTerminal: (path: string) =>
    invoke<void>("open_in_terminal", { path }),
  revealInExplorer: (path: string) =>
    invoke<void>("reveal_in_explorer", { path }),
  listArchive: (archivePath: string) =>
    invoke<ArchiveListing>("list_archive", { archivePath }),
  extractArchive: (
    archivePath: string,
    destDir: string,
    selectedPaths?: string[]
  ) =>
    invoke<ArchiveOpResult>("extract_archive", {
      archivePath,
      destDir,
      selectedPaths,
    }),
  extractArchiveEntryToTemp: (archivePath: string, entryPath: string) =>
    invoke<string>("extract_archive_entry_to_temp", {
      archivePath,
      entryPath,
    }),
  compressEntries: (
    sources: string[],
    outputPath: string,
    format: ArchiveFormat
  ) => invoke<ArchiveOpResult>("compress_entries", { sources, outputPath, format }),
};

export function toAssetUrl(filePath: string): string {
  return convertFileSrc(filePath);
}

export function normalizePath(raw: string): string {
  const trimmed = raw.trim().replace(/\//g, "\\");
  if (!trimmed || trimmed === THIS_PC || trimmed === "此电脑") return THIS_PC;
  if (/^[a-zA-Z]:$/.test(trimmed)) return `${trimmed.toUpperCase()}\\`;
  if (/^[a-zA-Z]:\\$/.test(trimmed)) return trimmed.toUpperCase();
  return trimmed.replace(/\\+$/, "");
}

export function getParentPath(path: string): string {
  if (!path || path === THIS_PC) return THIS_PC;
  if (/^[a-zA-Z]:\\$/.test(path)) return THIS_PC;
  const clean = path.replace(/\\+$/, "");
  const idx = clean.lastIndexOf("\\");
  if (idx <= 2) return clean.slice(0, 3);
  return clean.slice(0, idx);
}

export function getFolderTitle(path: string, drives: DriveInfo[] = []): string {
  if (!path || path === THIS_PC) return "此电脑";
  if (/^[a-zA-Z]:\\$/.test(path)) {
    const match = drives.find(
      (d) => d.path.toLowerCase() === path.toLowerCase()
    );
    return match ? match.name : path;
  }
  const parts = path.replace(/\\+$/, "").split("\\");
  return parts[parts.length - 1] || path;
}

export function splitBreadcrumbs(
  path: string
): Array<{ label: string; path: string }> {
  if (!path || path === THIS_PC) {
    return [{ label: "此电脑", path: THIS_PC }];
  }
  const parts = path.replace(/\\+$/, "").split("\\");
  const crumbs: Array<{ label: string; path: string }> = [
    { label: "此电脑", path: THIS_PC },
  ];
  let acc = "";
  parts.forEach((seg, idx) => {
    acc = idx === 0 ? `${seg}\\` : `${acc.replace(/\\+$/, "")}\\${seg}`;
    crumbs.push({ label: seg, path: acc });
  });
  return crumbs;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  const fixed = idx === 0 || val >= 100 ? val.toFixed(0) : val.toFixed(1);
  return `${fixed} ${units[idx]}`;
}

export interface NewFilePreset {
  id: string;
  label: string;
  defaultName: string;
  extLabel: string;
  content: string;
}

export const NEW_FILE_PRESETS: NewFilePreset[] = [
  {
    id: "txt",
    label: "文本文档",
    defaultName: "新建文本文档.txt",
    extLabel: ".txt",
    content: "",
  },
  {
    id: "md",
    label: "Markdown 文档",
    defaultName: "新建文档.md",
    extLabel: ".md",
    content: "# 新建文档\n\n",
  },
  {
    id: "json",
    label: "JSON 文件",
    defaultName: "config.json",
    extLabel: ".json",
    content: "{\n  \n}\n",
  },
  {
    id: "csv",
    label: "CSV 表格",
    defaultName: "新建表格.csv",
    extLabel: ".csv",
    content: "\uFEFF列1,列2,列3\n",
  },
  {
    id: "html",
    label: "HTML 网页",
    defaultName: "index.html",
    extLabel: ".html",
    content:
      "<!doctype html>\n<html lang=\"zh-CN\">\n<head>\n  <meta charset=\"UTF-8\" />\n  <title>Document</title>\n</head>\n<body>\n  \n</body>\n</html>\n",
  },
  {
    id: "ps1",
    label: "PowerShell 脚本",
    defaultName: "script.ps1",
    extLabel: ".ps1",
    content: "# PowerShell Script\n",
  },
  {
    id: "custom",
    label: "自定义文件...",
    defaultName: "untitled.txt",
    extLabel: "自定义",
    content: "",
  },
];

export function suggestUniqueName(
  baseName: string,
  existingNames: string[]
): string {
  const existing = new Set(existingNames.map((n) => n.toLowerCase()));
  if (!existing.has(baseName.toLowerCase())) return baseName;
  const dot = baseName.lastIndexOf(".");
  const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
  const ext = dot > 0 ? baseName.slice(dot) : "";
  for (let i = 2; i < 1000; i++) {
    const candidate = `${stem} (${i})${ext}`;
    if (!existing.has(candidate.toLowerCase())) return candidate;
  }
  return baseName;
}

export function isArchiveFile(
  entry: Pick<FileEntry, "isDir" | "name" | "ext">
): boolean {
  if (entry.isDir) return false;
  const lower = entry.name.toLowerCase();
  return [
    ".zip",
    ".7z",
    ".rar",
    ".tar",
    ".tar.gz",
    ".tgz",
    ".tar.bz2",
    ".tbz2",
    ".tar.xz",
    ".txz",
    ".tar.zst",
  ].some((ext) => lower.endsWith(ext));
}

export function getArchiveStem(filename: string): string {
  const lower = filename.toLowerCase();
  for (const compound of [".tar.gz", ".tar.bz2", ".tar.xz", ".tar.zst"]) {
    if (lower.endsWith(compound)) {
      return filename.slice(0, -compound.length) || filename;
    }
  }
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(0, dot) : filename;
}

export function kindLabel(entry: Pick<FileEntry, "isDir" | "kind" | "ext">): string {
  if (entry.isDir) return "文件夹";
  const upper = entry.ext ? entry.ext.toUpperCase() : "";
  switch (entry.kind) {
    case "code":
      return `${upper || "CODE"} 源码`;
    case "image":
      return `${upper || "IMG"} 图像`;
    case "video":
      return `${upper || "VID"} 视频`;
    case "audio":
      return `${upper || "AUD"} 音频`;
    case "doc":
      return `${upper || "DOC"} 文档`;
    case "archive":
      return `${upper || "PKG"} 压缩/包`;
    default:
      return upper ? `${upper} 文件` : "文件";
  }
}
