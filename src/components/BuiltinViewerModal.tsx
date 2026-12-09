import {
  AlertTriangle,
  Copy,
  ExternalLink,
  Maximize2,
  Minimize2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { EntryIcon } from "../lib/fileIcons";
import type { BuiltinViewerCategory, FileEntry } from "../types/explorer";
import { AudioViewer } from "./viewers/AudioViewer";
import { ImageViewer } from "./viewers/ImageViewer";
import { PdfViewer } from "./viewers/PdfViewer";
import { TextViewer } from "./viewers/TextViewer";
import { VideoViewer } from "./viewers/VideoViewer";

export type ViewerModalCategory = Exclude<BuiltinViewerCategory, "archive">;

interface BuiltinViewerModalProps {
  open: boolean;
  entry: FileEntry | null;
  category: ViewerModalCategory | null;
  siblings: FileEntry[];
  onSelectEntry: (entry: FileEntry) => void;
  onClose: () => void;
  onOpenExternal: (entry: FileEntry) => void;
  onSaved: (updated: FileEntry) => void;
  onToast: (msg: string, tone?: "info" | "success" | "error") => void;
}

const CATEGORY_BADGES: Record<ViewerModalCategory, string> = {
  text: "文本编辑器",
  markdown: "Markdown",
  table: "表格",
  image: "看图",
  audio: "音频播放",
  video: "视频播放",
  pdf: "PDF 阅读",
};

export function BuiltinViewerModal({
  open,
  entry,
  category,
  siblings,
  onSelectEntry,
  onClose,
  onOpenExternal,
  onSaved,
  onToast,
}: BuiltinViewerModalProps) {
  const [expanded, setExpanded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmUnsaved, setConfirmUnsaved] = useState(false);
  const saveFnRef = useRef<(() => Promise<boolean>) | null>(null);

  useEffect(() => {
    setDirty(false);
    setConfirmUnsaved(false);
  }, [entry?.path, open]);

  const requestClose = useCallback(() => {
    if (dirty) {
      setConfirmUnsaved(true);
      return;
    }
    onClose();
  }, [dirty, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        requestClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, requestClose]);

  if (!open || !entry || !category) return null;

  const isTextLike =
    category === "text" || category === "markdown" || category === "table";

  const handleSaveAndClose = async () => {
    const fn = saveFnRef.current;
    if (fn) {
      const ok = await fn();
      if (ok) {
        setConfirmUnsaved(false);
        onClose();
      }
    } else {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className={`fm-surface-solid flex flex-col overflow-hidden transition-all ${
          expanded
            ? "w-full h-full rounded-xl"
            : "w-full max-w-5xl h-[86vh] rounded-2xl"
        }`}
      >
        {/* Modal Header */}
        <div
          className="px-4 py-2.5 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <EntryIcon kind={entry.kind} className="w-5 h-5 shrink-0" />
            <span className="font-semibold text-sm truncate" title={entry.path}>
              {entry.name}
              {dirty ? " •" : ""}
            </span>
            <span
              className="px-1.5 py-0.5 rounded text-[11px] font-medium shrink-0"
              style={{
                background: "var(--fm-accent-soft)",
                color: "var(--fm-accent)",
              }}
            >
              {CATEGORY_BADGES[category]}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 text-xs">
            <button
              type="button"
              onClick={() => onOpenExternal(entry)}
              className="px-2.5 py-1 rounded-lg border fm-hover flex items-center gap-1.5 transition"
              style={{ borderColor: "var(--fm-border)" }}
              title="使用系统默认程序打开当前文件"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">系统程序打开</span>
            </button>

            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="p-1.5 rounded-lg fm-hover transition"
              style={{ color: "var(--fm-text-muted)" }}
              title={expanded ? "还原窗口大小" : "铺满窗口"}
            >
              {expanded ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={requestClose}
              className="p-1.5 rounded-lg fm-hover transition"
              style={{ color: "var(--fm-text-subtle)" }}
              title="关闭 (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Unsaved changes bar */}
        {confirmUnsaved && (
          <div
            className="px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
            style={{
              borderColor: "var(--fm-border)",
              background: "rgba(245, 158, 11, 0.14)",
            }}
          >
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-medium">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>当前文件有尚未保存的修改，关闭前是否保存？</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveAndClose}
                className="px-3 py-1 rounded-lg fm-btn-primary font-medium"
              >
                保存并关闭
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmUnsaved(false);
                  onClose();
                }}
                className="px-3 py-1 rounded-lg border fm-hover text-red-500"
                style={{ borderColor: "var(--fm-border-strong)" }}
              >
                不保存关闭
              </button>
              <button
                type="button"
                onClick={() => setConfirmUnsaved(false)}
                className="px-2.5 py-1 rounded-lg border fm-hover"
                style={{ borderColor: "var(--fm-border)" }}
              >
                取消
              </button>
            </div>
          </div>
        )}

        {/* Viewer Content */}
        {isTextLike ? (
          <TextViewer
            entry={entry}
            category={category}
            onDirtyChange={setDirty}
            onRegisterSave={(fn) => {
              saveFnRef.current = fn;
            }}
            onSaved={onSaved}
            onOpenExternal={() => onOpenExternal(entry)}
            onToast={onToast}
          />
        ) : category === "image" ? (
          <ImageViewer
            entry={entry}
            siblings={siblings}
            onSelectEntry={onSelectEntry}
            onOpenExternal={() => onOpenExternal(entry)}
          />
        ) : category === "audio" ? (
          <AudioViewer
            entry={entry}
            siblings={siblings}
            onSelectEntry={onSelectEntry}
            onOpenExternal={() => onOpenExternal(entry)}
          />
        ) : category === "video" ? (
          <VideoViewer
            entry={entry}
            siblings={siblings}
            onSelectEntry={onSelectEntry}
            onOpenExternal={() => onOpenExternal(entry)}
          />
        ) : (
          <PdfViewer
            entry={entry}
            onOpenExternal={() => onOpenExternal(entry)}
          />
        )}

        {/* Thin path footer for non-text viewers */}
        {!isTextLike && (
          <div
            className="px-4 py-1.5 border-t flex items-center justify-between gap-2 text-[11px] shrink-0"
            style={{
              borderColor: "var(--fm-border)",
              color: "var(--fm-text-subtle)",
            }}
          >
            <span className="font-mono truncate">{entry.path}</span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(entry.path).catch(() => {});
                onToast(`已复制路径: ${entry.path}`);
              }}
              className="px-2 py-0.5 rounded fm-hover flex items-center gap-1 shrink-0"
            >
              <Copy className="w-3 h-3" />
              <span>复制路径</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
