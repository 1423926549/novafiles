import {
  ArrowRightLeft,
  Copy,
  Flame,
  Loader2,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { formatBytes } from "../lib/api";
import type { FileOpProgress } from "../types/explorer";

interface FileOpProgressCardProps {
  progress: FileOpProgress | null;
  startedAt: number | null;
  onCancel: (opId: number) => void;
}

export function FileOpProgressCard({
  progress,
  startedAt,
  onCancel,
}: FileOpProgressCardProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    setCancelling(false);
    if (!progress || progress.done) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 100);
    return () => window.clearInterval(id);
  }, [progress?.opId, progress?.done]);

  if (!progress) return null;

  const elapsedSec =
    progress.done && progress.elapsedMs > 0
      ? progress.elapsedMs / 1000
      : startedAt !== null
      ? Math.max(0, (nowMs - startedAt) / 1000)
      : progress.elapsedMs / 1000;

  let pct: number | null = null;
  if (!progress.indeterminate) {
    if (progress.totalBytes > 0) {
      pct = Math.min(
        100,
        Math.round((progress.completedBytes / progress.totalBytes) * 100)
      );
    } else if (progress.totalItems > 0) {
      pct = Math.min(
        100,
        Math.round((progress.completedItems / progress.totalItems) * 100)
      );
    }
  }

  const title =
    progress.kind === "trash"
      ? "正在移至回收站"
      : progress.kind === "delete"
      ? "正在彻底删除"
      : progress.kind === "copy"
      ? "正在复制文件"
      : "正在移动文件";

  const accentColor =
    progress.kind === "delete" ? "#ef4444" : "var(--fm-accent)";

  const Icon =
    progress.kind === "trash" ? (
      <Trash2 className="w-4 h-4 text-amber-500 shrink-0" />
    ) : progress.kind === "delete" ? (
      <Flame className="w-4 h-4 text-red-500 shrink-0" />
    ) : progress.kind === "copy" ? (
      <Copy className="w-4 h-4 shrink-0" style={{ color: "var(--fm-accent)" }} />
    ) : (
      <ArrowRightLeft
        className="w-4 h-4 shrink-0"
        style={{ color: "var(--fm-accent)" }}
      />
    );

  return (
    <div className="pointer-events-auto w-80 sm:w-96 rounded-2xl p-3.5 fm-surface-solid text-xs space-y-2.5 select-none">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 font-semibold">
          {!progress.done ? (
            <Loader2
              className="w-4 h-4 animate-spin shrink-0"
              style={{ color: accentColor }}
            />
          ) : (
            Icon
          )}
          <span className="truncate">{progress.phase || title}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {pct !== null && (
            <span
              className="font-mono font-semibold text-[11px]"
              style={{ color: accentColor }}
            >
              {pct}%
            </span>
          )}
          {!progress.done && (
            <button
              type="button"
              disabled={cancelling}
              onClick={() => {
                setCancelling(true);
                onCancel(progress.opId);
              }}
              className="px-2 py-0.5 rounded-md border fm-hover text-[11px] flex items-center gap-1 disabled:opacity-45"
              style={{ borderColor: "var(--fm-border-strong)" }}
              title="取消后续项"
            >
              <X className="w-3 h-3" />
              <span>{cancelling ? "取消中" : "取消"}</span>
            </button>
          )}
        </div>
      </div>

      {progress.currentName && (
        <div
          className="text-[11px] truncate font-mono"
          style={{ color: "var(--fm-text-muted)" }}
          title={progress.currentName}
        >
          当前：{progress.currentName}
        </div>
      )}

      <div
        className="h-2 w-full rounded-full overflow-hidden relative"
        style={{ background: "var(--fm-bar-track)" }}
      >
        {pct !== null ? (
          <div
            className="h-full rounded-full transition-all duration-100"
            style={{ width: `${pct}%`, background: accentColor }}
          />
        ) : (
          <div
            className="h-full rounded-full fm-indeterminate-bar"
            style={{ background: accentColor }}
          />
        )}
      </div>

      <div
        className="flex items-center justify-between gap-2 text-[11px] font-mono"
        style={{ color: "var(--fm-text-subtle)" }}
      >
        <span className="truncate">
          已处理 {progress.completedItems.toLocaleString()} /{" "}
          {progress.totalItems.toLocaleString()} 项
          {progress.totalBytes > 0
            ? ` · ${formatBytes(progress.completedBytes)} / ${formatBytes(
                progress.totalBytes
              )}`
            : ""}
        </span>
        <span className="shrink-0">已耗时 {elapsedSec.toFixed(1)} s</span>
      </div>

      {progress.kind === "trash" &&
        progress.indeterminate &&
        elapsedSec >= 2.0 &&
        !progress.done && (
          <div
            className="text-[11px] leading-snug pt-0.5"
            style={{ color: "var(--fm-text-subtle)" }}
          >
            大文件或大目录正在由系统回收站处理，如需实时进度与极速删除可使用{" "}
            <span className="fm-kbd">Shift+Del</span>
          </div>
        )}
    </div>
  );
}
