import type {
  BuiltinViewerCategory,
  FileEntry,
  OpenTarget,
  OpenWithPreferences,
} from "../types/explorer";
import { isArchiveFile } from "./api";

const MARKDOWN_EXTS = new Set(["md", "markdown"]);

const TABLE_EXTS = new Set(["csv", "tsv"]);

const TEXT_EXTS = new Set([
  "txt",
  "log",
  "lrc",
  "srt",
  "vtt",
  "json",
  "jsonc",
  "xml",
  "yaml",
  "yml",
  "toml",
  "ini",
  "cfg",
  "conf",
  "env",
  "properties",
  "html",
  "htm",
  "css",
  "scss",
  "less",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "vue",
  "svelte",
  "rs",
  "py",
  "go",
  "java",
  "kt",
  "c",
  "cpp",
  "cc",
  "h",
  "hpp",
  "cs",
  "php",
  "rb",
  "sql",
  "sh",
  "ps1",
  "bat",
  "cmd",
  "gitignore",
  "dockerfile",
  "editorconfig",
  "npmrc",
  "prettierrc",
  "eslintrc",
  "lock",
  "gradle",
  "makefile",
  "cmake",
  "lua",
  "swift",
  "dart",
  "r",
  "tex",
  "diff",
  "patch",
]);

const EXTENSIONLESS_TEXT_NAMES = new Set([
  "dockerfile",
  "makefile",
  "license",
  "readme",
  "changelog",
  ".gitignore",
  ".env",
  ".editorconfig",
  ".gitattributes",
  ".npmrc",
  ".dockerignore",
]);

const IMAGE_EXTS = new Set([
  "png",
  "jpg",
  "jpeg",
  "jfif",
  "gif",
  "webp",
  "bmp",
  "ico",
  "svg",
  "avif",
  "apng",
]);

const AUDIO_EXTS = new Set([
  "mp3",
  "wav",
  "flac",
  "ogg",
  "m4a",
  "aac",
  "opus",
]);

const VIDEO_EXTS = new Set(["mp4", "webm", "m4v", "mov", "mkv"]);

const PDF_EXTS = new Set(["pdf"]);

export interface BuiltinCategoryMeta {
  id: BuiltinViewerCategory;
  label: string;
  desc: string;
  examples: string;
}

export const BUILTIN_CATEGORIES_META: BuiltinCategoryMeta[] = [
  {
    id: "text",
    label: "文本 / 代码 / 日志 / 配置",
    desc: "支持 UTF-8 / GBK 自动识别、行号、搜索替换及 Ctrl+S 直接编辑保存",
    examples: ".txt .log .json .yaml .ini .html .ts .rs .py .ps1 等",
  },
  {
    id: "markdown",
    label: "Markdown 文档",
    desc: "支持排版预览、分屏对照与直接编辑保存",
    examples: ".md .markdown",
  },
  {
    id: "table",
    label: "CSV / TSV 表格",
    desc: "支持表格渲染筛选与源码编辑切换",
    examples: ".csv .tsv",
  },
  {
    id: "image",
    label: "图片",
    desc: "支持缩放、旋转、1:1 切换与同目录连续看图",
    examples: ".png .jpg .jpeg .gif .webp .svg .bmp .ico .avif",
  },
  {
    id: "audio",
    label: "音频",
    desc: "支持倍速、循环与同目录列表连播",
    examples: ".mp3 .wav .flac .ogg .m4a .aac .opus",
  },
  {
    id: "video",
    label: "视频",
    desc: "WebView2 原生解码播放（冷门编码自动提示外部打开）",
    examples: ".mp4 .webm .m4v .mov .mkv",
  },
  {
    id: "pdf",
    label: "PDF 文档",
    desc: "复用系统 WebView2 原生 PDF 阅读器",
    examples: ".pdf",
  },
  {
    id: "archive",
    label: "压缩包",
    desc: "弹窗查看内部目录、包内搜索与加解压",
    examples: ".zip .rar .7z .tar .tar.gz .tar.xz .tar.zst",
  },
];

export const DEFAULT_OPEN_WITH_PREFS: OpenWithPreferences = {
  extensions: {},
  categories: {},
};

export function getFileExtensionKey(
  entry: Pick<FileEntry, "isDir" | "name" | "ext">
): string {
  if (entry.isDir) return "";
  const lower = entry.name.toLowerCase();
  for (const compound of [".tar.gz", ".tar.bz2", ".tar.xz", ".tar.zst"]) {
    if (lower.endsWith(compound)) {
      return compound.slice(1);
    }
  }
  const ext = (entry.ext || "").trim().toLowerCase().replace(/^\.+/, "");
  if (ext) return ext;
  if (EXTENSIONLESS_TEXT_NAMES.has(lower)) {
    return lower;
  }
  return "";
}

export function getBuiltinCategory(
  entry: Pick<FileEntry, "isDir" | "name" | "ext">
): BuiltinViewerCategory | null {
  if (entry.isDir) return null;
  if (isArchiveFile(entry)) return "archive";

  const lowerName = entry.name.toLowerCase();
  const ext = (entry.ext || "").trim().toLowerCase().replace(/^\.+/, "");

  if (MARKDOWN_EXTS.has(ext)) return "markdown";
  if (TABLE_EXTS.has(ext)) return "table";
  if (IMAGE_EXTS.has(ext)) return "image";
  if (AUDIO_EXTS.has(ext)) return "audio";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (PDF_EXTS.has(ext)) return "pdf";
  if (TEXT_EXTS.has(ext)) return "text";
  if (!ext && EXTENSIONLESS_TEXT_NAMES.has(lowerName)) return "text";

  return null;
}

export function resolveOpenTarget(
  entry: Pick<FileEntry, "isDir" | "name" | "ext">,
  prefs: OpenWithPreferences
): OpenTarget {
  if (entry.isDir) {
    return { mode: "system" };
  }
  const builtinCat = getBuiltinCategory(entry);
  const extKey = getFileExtensionKey(entry);
  if (extKey && prefs.extensions[extKey]) {
    const custom = prefs.extensions[extKey];
    if (custom.mode === "builtin" && !builtinCat) {
      return { mode: "system" };
    }
    return custom;
  }
  if (builtinCat) {
    const catSetting = prefs.categories[builtinCat] ?? "builtin";
    return catSetting === "system" ? { mode: "system" } : { mode: "builtin" };
  }
  return { mode: "system" };
}

export function describeOpenTarget(
  target: OpenTarget,
  builtinCat: BuiltinViewerCategory | null
): string {
  if (target.mode === "builtin") {
    if (builtinCat === "archive") return "NovaFiles 内置压缩包查看器";
    if (
      builtinCat === "text" ||
      builtinCat === "markdown" ||
      builtinCat === "table"
    ) {
      return "NovaFiles 内置查看 / 编辑";
    }
    return "NovaFiles 内置打开";
  }
  if (target.mode === "app") {
    return target.appName;
  }
  return "系统默认程序";
}

export function isSameOpenTarget(a: OpenTarget, b: OpenTarget): boolean {
  if (a.mode !== b.mode) return false;
  if (a.mode === "app" && b.mode === "app") {
    return a.exePath.toLowerCase() === b.exePath.toLowerCase();
  }
  return true;
}
