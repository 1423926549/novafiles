import { formatBytes } from "../lib/api";
import type { FileEntry } from "../types/explorer";

interface StatusBarProps {
  totalCount: number;
  selectedEntries: FileEntry[];
  elapsedMs: number;
  isSearch: boolean;
  searching: boolean;
  scannedCount: number;
}

export function StatusBar({
  totalCount,
  selectedEntries,
  elapsedMs,
  isSearch,
  searching,
  scannedCount,
}: StatusBarProps) {
  const selectedSize = selectedEntries.reduce(
    (sum, e) => sum + (e.isDir ? 0 : e.size),
    0
  );

  return (
    <footer
      className="px-3 py-1.5 border-t flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 select-none"
      style={{
        borderColor: "var(--fm-border)",
        background: "var(--fm-titlebar-bg)",
        color: "var(--fm-text-muted)",
      }}
    >
      <div className="flex items-center gap-2">
        <span>共 {totalCount.toLocaleString()} 项</span>
        {selectedEntries.length > 0 && (
          <>
            <span>·</span>
            <span className="font-medium" style={{ color: "var(--fm-accent)" }}>
              已选 {selectedEntries.length} 项
              {selectedSize > 0 ? ` (${formatBytes(selectedSize)})` : ""}
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-3">
        <span className="hidden sm:inline-flex items-center gap-1.5 font-mono">
          <span
            className={`w-2 h-2 rounded-full ${
              searching ? "bg-sky-500 animate-pulse" : "bg-emerald-500"
            }`}
          />
          {searching
            ? `Rust 并发搜索中 · 已扫 ${scannedCount.toLocaleString()} 项`
            : `Rust ${isSearch ? "并发搜索" : "并行扫描"} · ${elapsedMs.toFixed(1)} ms · 虚拟滚动就绪`}
        </span>
        <span className="hidden md:inline-flex items-center gap-1">
          <span className="fm-kbd">Ctrl+K</span> 命令面板
        </span>
      </div>
    </footer>
  );
}
