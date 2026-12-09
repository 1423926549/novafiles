import {
  Copy,
  ExternalLink,
  FileArchive,
  FolderDown,
  FolderSearch,
  Loader2,
  Sparkles,
  Star,
  Terminal,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api, formatBytes, isArchiveFile, kindLabel, toAssetUrl } from "../lib/api";
import { EntryIcon } from "../lib/fileIcons";
import type {
  FileEntry,
  SpaceAnalysis,
  TextPreview,
} from "../types/explorer";

interface PreviewPanelProps {
  open: boolean;
  entry: FileEntry | null;
  isFavorite: boolean;
  onClose: () => void;
  onOpenDefault: (entry: FileEntry) => void;
  onOpenWithDialog: (entry: FileEntry) => void;
  onOpenTerminal: (entry: FileEntry) => void;
  onRevealExplorer: (entry: FileEntry) => void;
  onCopyPath: (entry: FileEntry) => void;
  onToggleFavorite: (entry: FileEntry) => void;
  onViewArchive?: (entry: FileEntry) => void;
  onExtractArchive?: (entry: FileEntry) => void;
}

export function PreviewPanel({
  open,
  entry,
  isFavorite,
  onClose,
  onOpenDefault,
  onOpenWithDialog,
  onOpenTerminal,
  onRevealExplorer,
  onCopyPath,
  onToggleFavorite,
  onViewArchive,
  onExtractArchive,
}: PreviewPanelProps) {
  const [textPreview, setTextPreview] = useState<TextPreview | null>(null);
  const [folderStats, setFolderStats] = useState<SpaceAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [imgDims, setImgDims] = useState<string | null>(null);

  useEffect(() => {
    setTextPreview(null);
    setFolderStats(null);
    setImgDims(null);
    if (!open || !entry) return;

    let cancelled = false;
    if (entry.isDir) {
      setLoading(true);
      api
        .analyzeSpace(entry.path)
        .then((res) => {
          if (!cancelled) setFolderStats(res);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else if (
      entry.kind === "code" ||
      (entry.kind === "doc" &&
        ["md", "markdown", "txt", "log", "csv", "rtf"].includes(entry.ext))
    ) {
      setLoading(true);
      api
        .readTextPreview(entry.path)
        .then((res) => {
          if (!cancelled) setTextPreview(res);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [open, entry]);

  if (!open) return null;

  return (
    <aside
      className="w-80 xl:w-96 shrink-0 border-l flex flex-col min-h-0 overflow-hidden"
      style={{
        borderColor: "var(--fm-border)",
        background: "var(--fm-surface-solid)",
      }}
    >
      <div
        className="px-3.5 py-2.5 border-b flex items-center justify-between shrink-0"
        style={{ borderColor: "var(--fm-border)" }}
      >
        <div className="flex items-center gap-2 text-xs font-semibold">
          <span>快速预览</span>
          <span className="fm-kbd">Space</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded fm-hover"
          style={{ color: "var(--fm-text-subtle)" }}
          title="收起预览"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto fm-scroll p-3.5 text-xs">
        {!entry ? (
          <div className="space-y-4">
            <div className="fm-surface rounded-xl p-4 text-center space-y-2">
              <div
                className="font-semibold text-sm"
                style={{ color: "var(--fm-text)" }}
              >
                未选中文件
              </div>
              <div style={{ color: "var(--fm-text-muted)" }}>
                点击左侧任意文件或文件夹，即可实时预览图片、视频、代码、Markdown 或目录占用。
              </div>
            </div>
            <div className="fm-surface rounded-xl p-3 space-y-2">
              <div className="font-semibold">常用快捷键</div>
              <div className="flex justify-between">
                <span>快速预览</span>
                <span className="fm-kbd">Space</span>
              </div>
              <div className="flex justify-between">
                <span>命令面板</span>
                <span className="fm-kbd">Ctrl+K</span>
              </div>
              <div className="flex justify-between">
                <span>搜索文件</span>
                <span className="fm-kbd">Ctrl+F</span>
              </div>
              <div className="flex justify-between">
                <span>重命名</span>
                <span className="fm-kbd">F2</span>
              </div>
              <div className="flex justify-between">
                <span>移至回收站</span>
                <span className="fm-kbd">Delete</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            <div className="flex items-start gap-2.5">
              <EntryIcon kind={entry.kind} className="w-8 h-8" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-sm break-all">
                  {entry.name}
                </div>
                <div
                  className="text-xs mt-0.5"
                  style={{ color: "var(--fm-text-subtle)" }}
                >
                  {kindLabel(entry)}
                  {!entry.isDir ? ` · ${formatBytes(entry.size)}` : ""}
                </div>
              </div>
            </div>

            {/* Media / Text / Folder Preview */}
            {entry.kind === "image" ? (
              <div
                className="rounded-xl overflow-hidden border flex items-center justify-center max-h-64"
                style={{
                  borderColor: "var(--fm-border)",
                  background: "var(--fm-code-bg)",
                }}
              >
                <img
                  src={toAssetUrl(entry.path)}
                  alt={entry.name}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    setImgDims(`${img.naturalWidth} × ${img.naturalHeight}`);
                  }}
                  className="max-w-full max-h-64 object-contain"
                />
              </div>
            ) : entry.kind === "video" ? (
              <div
                className="rounded-xl overflow-hidden border bg-black"
                style={{ borderColor: "var(--fm-border)" }}
              >
                <video
                  key={entry.path}
                  src={toAssetUrl(entry.path)}
                  controls
                  preload="metadata"
                  className="w-full max-h-56"
                />
              </div>
            ) : entry.kind === "audio" ? (
              <div className="fm-surface rounded-xl p-3">
                <audio
                  key={entry.path}
                  src={toAssetUrl(entry.path)}
                  controls
                  className="w-full"
                />
              </div>
            ) : loading ? (
              <div className="fm-surface rounded-xl p-6 flex items-center justify-center gap-2">
                <Loader2
                  className="w-4 h-4 animate-spin"
                  style={{ color: "var(--fm-accent)" }}
                />
                <span style={{ color: "var(--fm-text-muted)" }}>
                  读取预览中...
                </span>
              </div>
            ) : entry.isDir && folderStats ? (
              <div className="fm-surface rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">目录体积概览</span>
                  <span
                    className="font-mono"
                    style={{ color: "var(--fm-accent)" }}
                  >
                    {formatBytes(folderStats.totalBytes)} ·{" "}
                    {folderStats.totalFiles.toLocaleString()} 文件
                  </span>
                </div>
                {folderStats.children.slice(0, 5).map((child) => (
                  <div key={child.path} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="truncate pr-2">{child.name}</span>
                      <span
                        className="font-mono shrink-0"
                        style={{ color: "var(--fm-text-subtle)" }}
                      >
                        {formatBytes(child.size)}
                      </span>
                    </div>
                    <div
                      className="h-1.5 rounded-full overflow-hidden"
                      style={{ background: "var(--fm-bar-track)" }}
                    >
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(5, child.percent)}%`,
                          background: "var(--fm-accent)",
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : textPreview && !textPreview.isBinary ? (
              <div
                className="rounded-xl border overflow-hidden"
                style={{
                  borderColor: "var(--fm-border)",
                  background: "var(--fm-code-bg)",
                }}
              >
                <div
                  className="px-3 py-1.5 border-b flex items-center justify-between font-mono text-[11px]"
                  style={{
                    borderColor: "var(--fm-border)",
                    color: "var(--fm-text-subtle)",
                  }}
                >
                  <span>{(entry.ext || "TXT").toUpperCase()} · UTF-8</span>
                  <span>
                    {textPreview.lineCount} 行
                    {textPreview.truncated ? " (已截断)" : ""}
                  </span>
                </div>
                <pre className="p-3 overflow-x-auto max-h-72 fm-scroll font-mono text-[11px] leading-relaxed select-text">
                  {textPreview.content
                    .split("\n")
                    .slice(0, 120)
                    .map((ln, idx) => (
                      <div key={idx} className="whitespace-pre">
                        <span
                          className="inline-block w-7 select-none"
                          style={{ color: "var(--fm-text-subtle)" }}
                        >
                          {idx + 1}
                        </span>
                        {ln}
                      </div>
                    ))}
                </pre>
              </div>
            ) : (
              <div className="fm-surface rounded-xl p-5 flex flex-col items-center justify-center gap-2">
                <EntryIcon kind={entry.kind} className="w-11 h-11" />
                <span
                  className="font-mono"
                  style={{ color: "var(--fm-text-muted)" }}
                >
                  {textPreview?.isBinary ? "二进制文件" : kindLabel(entry)}
                </span>
              </div>
            )}

            {/* Metadata */}
            <div className="fm-surface rounded-xl p-3 space-y-2">
              <div className="flex justify-between gap-2">
                <span
                  className="shrink-0"
                  style={{ color: "var(--fm-text-subtle)" }}
                >
                  所在目录
                </span>
                <span className="font-mono text-right break-all">
                  {entry.parentPath}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span style={{ color: "var(--fm-text-subtle)" }}>修改时间</span>
                <span className="font-mono">{entry.modifiedStr}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span style={{ color: "var(--fm-text-subtle)" }}>创建时间</span>
                <span className="font-mono">{entry.createdStr}</span>
              </div>
              {imgDims && (
                <div className="flex justify-between gap-2">
                  <span style={{ color: "var(--fm-text-subtle)" }}>分辨率</span>
                  <span className="font-mono">{imgDims}</span>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onOpenDefault(entry)}
                className="py-2 px-2.5 rounded-lg fm-btn-primary font-medium flex items-center justify-center gap-1.5 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{entry.isDir ? "进入目录" : "系统打开"}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenTerminal(entry)}
                className="py-2 px-2.5 rounded-lg border fm-hover flex items-center justify-center gap-1.5 transition"
                style={{ borderColor: "var(--fm-border)" }}
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>终端打开</span>
              </button>
              <button
                type="button"
                onClick={() => onCopyPath(entry)}
                className="py-2 px-2.5 rounded-lg border fm-hover flex items-center justify-center gap-1.5 transition"
                style={{ borderColor: "var(--fm-border)" }}
              >
                <Copy className="w-3.5 h-3.5" />
                <span>复制路径</span>
              </button>
              {entry.isDir ? (
                <button
                  type="button"
                  onClick={() => onToggleFavorite(entry)}
                  className="py-2 px-2.5 rounded-lg border fm-hover flex items-center justify-center gap-1.5 transition"
                  style={{ borderColor: "var(--fm-border)" }}
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      isFavorite ? "text-amber-500 fill-amber-400" : ""
                    }`}
                  />
                  <span>{isFavorite ? "取消收藏" : "收藏目录"}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onRevealExplorer(entry)}
                  className="py-2 px-2.5 rounded-lg border fm-hover flex items-center justify-center gap-1.5 transition"
                  style={{ borderColor: "var(--fm-border)" }}
                >
                  <FolderSearch className="w-3.5 h-3.5" />
                  <span>定位文件</span>
                </button>
              )}
              {!entry.isDir && isArchiveFile(entry) && (
                <>
                  <button
                    type="button"
                    onClick={() => onViewArchive?.(entry)}
                    className="col-span-2 py-2 px-2.5 rounded-lg border fm-hover flex items-center justify-center gap-1.5 font-medium transition"
                    style={{
                      borderColor: "var(--fm-accent)",
                      background: "var(--fm-accent-soft)",
                      color: "var(--fm-accent)",
                    }}
                  >
                    <FileArchive className="w-3.5 h-3.5" />
                    <span>弹窗查看压缩包内容</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onExtractArchive?.(entry)}
                    className="col-span-2 py-2 px-2.5 rounded-lg border fm-hover flex items-center justify-center gap-1.5 transition"
                    style={{ borderColor: "var(--fm-border)" }}
                  >
                    <FolderDown className="w-3.5 h-3.5 text-emerald-500" />
                    <span>解压到同名目录</span>
                  </button>
                </>
              )}
              {!entry.isDir && (
                <button
                  type="button"
                  onClick={() => onOpenWithDialog(entry)}
                  className="col-span-2 py-2 px-2.5 rounded-lg border fm-hover flex items-center justify-center gap-1.5 transition"
                  style={{ borderColor: "var(--fm-border)" }}
                >
                  <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                  <span>打开方式（选择应用）...</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
