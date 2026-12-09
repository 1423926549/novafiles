import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowRightLeft, Copy, FolderOpen, Loader2, Search, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatBytes, kindLabel, THIS_PC, toAssetUrl } from "../lib/api";
import { EntryIcon } from "../lib/fileIcons";
import type {
  ColumnWidths,
  DisplaySettings,
  DriveInfo,
  FavoriteItem,
  FileEntry,
  FilterKind,
  PaneState,
  QuickFolder,
  SearchStatus,
  SortField,
} from "../types/explorer";
import { StorageAnalyzer } from "./StorageAnalyzer";
import { ThisPcView } from "./ThisPcView";

interface FilePaneProps {
  paneIndex: 0 | 1;
  pane: PaneState;
  isActive: boolean;
  splitMode: boolean;
  searchQuery: string;
  searchRecursive: boolean;
  searchStatus: SearchStatus;
  searchEntries: FileEntry[] | null;
  onCancelSearch: () => void;
  onClearSearch: () => void;
  drives: DriveInfo[];
  commonFolders: QuickFolder[];
  favorites: FavoriteItem[];
  displaySettings: DisplaySettings;
  colWidths: ColumnWidths;
  onColWidthsChange: (next: ColumnWidths) => void;
  renamingPath: string | null;
  onStartInlineRename: (path: string) => void;
  onCommitInlineRename: (entry: FileEntry, newName: string) => void;
  onCancelInlineRename: () => void;
  onFocusPane: () => void;
  onNavigate: (path: string) => void;
  onOpenInNewTab: (path: string) => void;
  onExitAnalyzer: () => void;
  onFilterChange: (f: FilterKind) => void;
  onSortChange: (col: SortField) => void;
  onSelectPaths: (paths: string[], lastClicked: string | null) => void;
  onOpenEntry: (entry: FileEntry) => void;
  onContextMenu: (e: React.MouseEvent, entry: FileEntry) => void;
  onDriveContextMenu: (e: React.MouseEvent, drive: DriveInfo) => void;
  onFolderContextMenu: (
    e: React.MouseEvent,
    path: string,
    label: string
  ) => void;
  onOpenCommonFoldersSettings: () => void;
  onBackgroundContextMenu: (e: React.MouseEvent) => void;
  onTransferToOtherPane: (mode: "copy" | "move") => void;
  onDropEntries: (sourcePaths: string[], destDir: string, isMove: boolean) => void;
}

const COL_LIMITS: Record<SortField, [number, number]> = {
  name: [140, 900],
  modified: [110, 320],
  kind: [80, 260],
  size: [84, 260],
};

const DEFAULT_SINGLE_COL_WIDTH: Record<SortField, number> = {
  name: 360,
  modified: 156,
  kind: 112,
  size: 112,
};

const FILTER_CHIPS: Array<{ id: FilterKind; label: string }> = [
  { id: "all", label: "全部" },
  { id: "folder", label: "文件夹" },
  { id: "code", label: "代码" },
  { id: "image", label: "图片" },
  { id: "doc", label: "文档" },
  { id: "video", label: "视频" },
  { id: "large", label: "大文件 (>50MB)" },
];

function InlineRenameInput({
  entry,
  onCommit,
  onCancel,
}: {
  entry: FileEntry;
  onCommit: (nextName: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(entry.name);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const doneRef = useRef(false);
  const commitLatestRef = useRef<() => void>(() => {});

  commitLatestRef.current = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    onCommit(draft);
  };

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    const dotIdx = entry.isDir ? -1 : entry.name.lastIndexOf(".");
    if (dotIdx > 0) {
      el.setSelectionRange(0, dotIdx);
    } else {
      el.select();
    }
  }, [entry.isDir, entry.name]);

  // Only commit on a NEW pointerdown outside the input (or window blur),
  // never when drag-selecting text past the edge of the input.
  useEffect(() => {
    const onOutsidePointerDown = (e: PointerEvent) => {
      if (inputRef.current && !inputRef.current.contains(e.target as Node)) {
        commitLatestRef.current();
      }
    };
    const onWindowBlur = () => commitLatestRef.current();
    window.addEventListener("pointerdown", onOutsidePointerDown, true);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("pointerdown", onOutsidePointerDown, true);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, []);

  return (
    <input
      ref={inputRef}
      type="text"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          commitLatestRef.current();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          doneRef.current = true;
          onCancel();
        }
      }}
      style={{
        borderColor: "var(--fm-accent)",
        background: "var(--fm-surface-solid)",
        color: "var(--fm-text)",
      }}
      className="w-full h-6 px-1.5 rounded border-[1.5px] outline-none text-xs font-medium select-text"
    />
  );
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const lower = text.toLowerCase();
  const qLower = q.toLowerCase();
  const idx = lower.indexOf(qLower);
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="fm-highlight">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export function FilePane({
  paneIndex,
  pane,
  isActive,
  splitMode,
  searchQuery,
  searchRecursive,
  searchStatus,
  searchEntries,
  onCancelSearch,
  onClearSearch,
  drives,
  commonFolders,
  favorites,
  displaySettings,
  colWidths,
  onColWidthsChange,
  renamingPath,
  onStartInlineRename,
  onCommitInlineRename,
  onCancelInlineRename,
  onFocusPane,
  onNavigate,
  onOpenInNewTab,
  onExitAnalyzer,
  onFilterChange,
  onSortChange,
  onSelectPaths,
  onOpenEntry,
  onContextMenu,
  onDriveContextMenu,
  onFolderContextMenu,
  onOpenCommonFoldersSettings,
  onBackgroundContextMenu,
  onTransferToOtherPane,
  onDropEntries,
}: FilePaneProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [dragOverPane, setDragOverPane] = useState(false);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [resizingCol, setResizingCol] = useState<SortField | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const renameTimerRef = useRef<number | null>(null);

  const clearRenameTimer = () => {
    if (renameTimerRef.current !== null) {
      window.clearTimeout(renameTimerRef.current);
      renameTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      clearRenameTimer();
    };
  }, []);

  const gridTemplate = `${colWidths.name}px ${colWidths.modified}px ${colWidths.kind}px ${colWidths.size}px`;
  const rowContentWidth =
    colWidths.name + colWidths.modified + colWidths.kind + colWidths.size + 24;

  const startResizeColumn = (e: React.PointerEvent, col: SortField) => {
    e.stopPropagation();
    e.preventDefault();
    dragCleanupRef.current?.();

    const startX = e.clientX;
    const startW = colWidths[col];
    const [minW, maxW] = COL_LIMITS[col];
    setResizingCol(col);
    document.body.style.cursor = "col-resize";

    const onMove = (ev: PointerEvent) => {
      const nextW = Math.max(minW, Math.min(maxW, Math.round(startW + (ev.clientX - startX))));
      onColWidthsChange({ ...colWidths, [col]: nextW });
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      document.body.style.cursor = "";
      setResizingCol(null);
      dragCleanupRef.current = null;
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  };

  const autoFitColumn = (e: React.MouseEvent, col: SortField) => {
    e.stopPropagation();
    if (col === "name") {
      let maxChars = 14;
      const sample = visibleEntries.slice(0, 200);
      for (const item of sample) {
        let visualLen = 0;
        for (const ch of item.name) {
          visualLen += ch.charCodeAt(0) > 255 ? 1.85 : 1;
        }
        if (visualLen > maxChars) maxChars = visualLen;
      }
      const fitWidth = Math.max(180, Math.min(680, Math.round(maxChars * 7.6 + 56)));
      onColWidthsChange({ ...colWidths, name: fitWidth });
    } else {
      onColWidthsChange({ ...colWidths, [col]: DEFAULT_SINGLE_COL_WIDTH[col] });
    }
  };

  const visibleEntries = useMemo(() => {
    const base =
      searchQuery.trim() && searchEntries && isActive
        ? searchEntries
        : pane.entries;

    const q = searchQuery.trim().toLowerCase();
    let list = base;

    if (q && !(searchEntries && isActive)) {
      list = list.filter((e) => e.name.toLowerCase().includes(q));
    }

    if (pane.filterKind !== "all") {
      list = list.filter((e) => {
        if (pane.filterKind === "large") return !e.isDir && e.size >= 50 * 1024 * 1024;
        return e.kind === pane.filterKind;
      });
    }

    const dir = pane.sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (pane.sortBy !== "size") {
        if (a.isDir && !b.isDir) return -1;
        if (!a.isDir && b.isDir) return 1;
      }
      if (pane.sortBy === "size") return (a.size - b.size) * dir;
      if (pane.sortBy === "modified") return (a.modifiedMs - b.modifiedMs) * dir;
      if (pane.sortBy === "kind") {
        return kindLabel(a).localeCompare(kindLabel(b), "zh-CN") * dir;
      }
      return a.name.localeCompare(b.name, "zh-CN") * dir;
    });
  }, [
    pane.entries,
    pane.filterKind,
    pane.sortBy,
    pane.sortDir,
    searchQuery,
    searchEntries,
    isActive,
  ]);

  const maxSize = useMemo(
    () => Math.max(1, ...visibleEntries.map((e) => (e.isDir ? 0 : e.size))),
    [visibleEntries]
  );

  const selectedSet = useMemo(
    () => new Set(pane.selectedPaths),
    [pane.selectedPaths]
  );

  const showParentSub = Boolean(searchQuery.trim() && searchEntries && isActive);
  const baseRowH = Math.max(
    Math.round(displaySettings.fontSize * 2.55),
    displaySettings.iconSize + 14
  );
  const rowInnerH = showParentSub
    ? baseRowH + Math.round(displaySettings.fontSize * 1.05)
    : baseRowH;
  const rowSlotH = rowInnerH + 4;

  const iconScale = displaySettings.iconSize / 16;
  const gridCardMinW = Math.round(
    156 * Math.max(0.88, Math.min(1.45, (iconScale + displaySettings.fontSize / 13) / 2))
  );
  const gridThumbH = Math.round(96 * Math.max(0.82, Math.min(1.55, iconScale)));
  const gridIconPx = Math.round(40 * iconScale);

  const virtualizer = useVirtualizer({
    count: pane.viewMode === "list" ? visibleEntries.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowSlotH,
    overscan: 16,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, rowSlotH]);

  const handleRowClick = (e: React.MouseEvent, entry: FileEntry) => {
    e.stopPropagation();
    onFocusPane();
    clearRenameTimer();

    if (e.shiftKey && pane.lastClickedPath) {
      const a = visibleEntries.findIndex((x) => x.path === pane.lastClickedPath);
      const b = visibleEntries.findIndex((x) => x.path === entry.path);
      if (a >= 0 && b >= 0) {
        const [start, end] = a < b ? [a, b] : [b, a];
        const range = visibleEntries.slice(start, end + 1).map((x) => x.path);
        onSelectPaths(range, pane.lastClickedPath);
        return;
      }
    }

    if (e.ctrlKey || e.metaKey) {
      const next = new Set(pane.selectedPaths);
      if (next.has(entry.path)) next.delete(entry.path);
      else next.add(entry.path);
      onSelectPaths(Array.from(next), entry.path);
      return;
    }

    // Windows File Explorer slow second-click on already-selected item triggers inline rename
    if (
      isActive &&
      pane.selectedPaths.length === 1 &&
      pane.selectedPaths[0] === entry.path &&
      renamingPath !== entry.path
    ) {
      renameTimerRef.current = window.setTimeout(() => {
        renameTimerRef.current = null;
        onStartInlineRename(entry.path);
      }, 380);
      return;
    }

    onSelectPaths([entry.path], entry.path);
  };

  const handleDragStart = (e: React.DragEvent, entry: FileEntry) => {
    clearRenameTimer();
    const paths = selectedSet.has(entry.path)
      ? pane.selectedPaths
      : [entry.path];
    e.dataTransfer.setData(
      "application/x-novafiles",
      JSON.stringify({ sourcePaneIndex: paneIndex, paths })
    );
    e.dataTransfer.effectAllowed = "copyMove";
  };

  const handlePaneDrop = (e: React.DragEvent, targetFolderPath?: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverPane(false);
    setDragOverFolder(null);
    const raw = e.dataTransfer.getData("application/x-novafiles");
    if (!raw) return;
    try {
      const payload = JSON.parse(raw) as {
        sourcePaneIndex: number;
        paths: string[];
      };
      const dest = targetFolderPath || pane.path;
      if (dest === THIS_PC || !payload.paths?.length) return;
      const isMove = !e.ctrlKey;
      onDropEntries(payload.paths, dest, isMove);
    } catch {
      // ignore invalid drag payload
    }
  };

  const sortArrow = (col: SortField) =>
    pane.sortBy === col ? (pane.sortDir === "asc" ? " ↑" : " ↓") : "";

  return (
    <div
      onClick={() => {
        onFocusPane();
      }}
      onDragOver={(e) => {
        if (pane.path !== THIS_PC && e.dataTransfer.types.includes("application/x-novafiles")) {
          e.preventDefault();
          setDragOverPane(true);
        }
      }}
      onDragLeave={() => setDragOverPane(false)}
      onDrop={(e) => handlePaneDrop(e)}
      className={`flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden transition ${
        splitMode && paneIndex === 0 ? "border-b md:border-b-0 md:border-r" : ""
      } ${splitMode && isActive ? "fm-pane-ring" : ""} ${
        dragOverPane ? "fm-drag-over" : ""
      }`}
      style={{ borderColor: "var(--fm-border)" }}
    >
      {/* Quick Filter Chips */}
      <div
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onFocusPane();
          onBackgroundContextMenu(e);
        }}
        className="px-3 py-1.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
        style={{ borderColor: "var(--fm-border)" }}
      >
        <div className="flex items-center gap-1 overflow-x-auto fm-scroll">
          {FILTER_CHIPS.map((chip) => {
            const active = pane.filterKind === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFocusPane();
                  onFilterChange(chip.id);
                }}
                className={`px-2.5 py-1 rounded-full shrink-0 transition ${
                  active ? "fm-btn-primary font-medium" : "fm-hover"
                }`}
                style={active ? undefined : { color: "var(--fm-text-muted)" }}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
        {splitMode && (
          <span
            className="text-[11px] font-mono px-2 py-0.5 rounded truncate max-w-[200px]"
            style={{
              background: isActive ? "var(--fm-accent-soft)" : "var(--fm-bar-track)",
              color: isActive ? "var(--fm-accent)" : "var(--fm-text-muted)",
            }}
          >
            {isActive ? "● 焦点: " : ""}
            {pane.path === THIS_PC ? "此电脑" : pane.path}
          </span>
        )}
      </div>

      {/* Search Progress Banner */}
      {isActive && searchQuery.trim() && searchRecursive && (
        <div
          className="relative px-3 py-1.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 overflow-hidden"
          style={{
            borderColor: "var(--fm-border)",
            background: "var(--fm-surface)",
          }}
        >
          {searchStatus.searching ? (
            <>
              <span className="flex items-center gap-2 min-w-0">
                <Loader2
                  className="w-3.5 h-3.5 animate-spin shrink-0"
                  style={{ color: "var(--fm-accent)" }}
                />
                <span className="truncate">
                  正在深度搜索 “{searchQuery.trim()}” · 已扫描{" "}
                  <strong className="font-mono">
                    {searchStatus.scannedCount.toLocaleString()}
                  </strong>{" "}
                  项 · 已匹配{" "}
                  <strong className="font-mono" style={{ color: "var(--fm-accent)" }}>
                    {searchStatus.matchCount.toLocaleString()}
                  </strong>{" "}
                  项
                  {searchStatus.elapsedMs !== null
                    ? ` · ${searchStatus.elapsedMs.toFixed(0)} ms`
                    : ""}
                </span>
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCancelSearch();
                }}
                className="px-2 py-0.5 rounded border fm-hover flex items-center gap-1 text-red-500 shrink-0"
                style={{ borderColor: "var(--fm-border)" }}
              >
                <Square className="w-2.5 h-2.5 fill-current" />
                <span>停止</span>
              </button>
              <div
                className="absolute left-0 right-0 bottom-0 h-[2px] overflow-hidden"
                style={{ background: "var(--fm-bar-track)" }}
              >
                <div
                  className="h-full fm-indeterminate-bar rounded-full"
                  style={{ background: "var(--fm-accent)" }}
                />
              </div>
            </>
          ) : (
            <>
              <span className="flex items-center gap-2 min-w-0" style={{ color: "var(--fm-text-muted)" }}>
                <Search className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--fm-accent)" }} />
                <span className="truncate">
                  共扫描{" "}
                  <strong className="font-mono">
                    {searchStatus.scannedCount.toLocaleString()}
                  </strong>{" "}
                  项，找到{" "}
                  <strong className="font-mono" style={{ color: "var(--fm-accent)" }}>
                    {searchStatus.matchCount.toLocaleString()}
                  </strong>{" "}
                  个匹配{searchStatus.truncated ? "（已达 1000 项上限）" : ""}
                  {searchStatus.elapsedMs !== null
                    ? ` · 耗时 ${searchStatus.elapsedMs.toFixed(1)} ms`
                    : ""}
                </span>
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClearSearch();
                }}
                className="px-2 py-0.5 rounded border fm-hover shrink-0"
                style={{ borderColor: "var(--fm-border)" }}
              >
                清除搜索
              </button>
            </>
          )}
        </div>
      )}

      {/* Split-Pane Transfer Banner */}
      {splitMode && isActive && pane.selectedPaths.length > 0 && (
        <div
          className="px-3 py-1.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
          style={{
            borderColor: "var(--fm-border)",
            background: "var(--fm-accent-soft)",
          }}
        >
          <span>
            已选 {pane.selectedPaths.length} 项（可直接拖拽到另一栏或下方快速传输）
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onTransferToOtherPane("copy")}
              className="px-2.5 py-0.5 rounded border fm-surface-solid font-medium flex items-center gap-1"
            >
              <Copy className="w-3 h-3" />
              复制到另一栏
            </button>
            <button
              type="button"
              onClick={() => onTransferToOtherPane("move")}
              className="px-2.5 py-0.5 rounded fm-btn-primary font-medium flex items-center gap-1"
            >
              <ArrowRightLeft className="w-3 h-3" />
              移动到另一栏
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div
        ref={scrollRef}
        onClick={() => {
          if (renamingPath) return;
          if (pane.selectedPaths.length > 0) {
            onSelectPaths([], null);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onFocusPane();
          onBackgroundContextMenu(e);
        }}
        className="flex-1 overflow-auto fm-scroll relative"
      >
        {pane.analyzerMode && pane.path !== THIS_PC ? (
          <StorageAnalyzer
            path={pane.path}
            onOpenInNewTab={onOpenInNewTab}
            onExit={onExitAnalyzer}
          />
        ) : pane.path === THIS_PC && !searchQuery.trim() ? (
          <ThisPcView
            drives={drives}
            commonFolders={commonFolders}
            favorites={favorites}
            iconSize={displaySettings.iconSize}
            onOpenPath={onNavigate}
            onDriveContextMenu={onDriveContextMenu}
            onFolderContextMenu={onFolderContextMenu}
            onOpenCommonFoldersSettings={onOpenCommonFoldersSettings}
          />
        ) : pane.loading ? (
          <div
            className="h-full min-h-[240px] flex flex-col items-center justify-center gap-2 text-xs"
            style={{ color: "var(--fm-text-muted)" }}
          >
            <Loader2
              className="w-6 h-6 animate-spin"
              style={{ color: "var(--fm-accent)" }}
            />
            <span>正在加载目录...</span>
          </div>
        ) : pane.error ? (
          <div className="p-6 text-xs text-red-500">{pane.error}</div>
        ) : visibleEntries.length === 0 ? (
          isActive && searchQuery.trim() && searchRecursive && searchStatus.searching ? (
            <div
              className="h-full min-h-[240px] flex flex-col items-center justify-center p-8 text-center gap-2.5"
              style={{ color: "var(--fm-text-muted)" }}
            >
              <Loader2
                className="w-8 h-8 animate-spin"
                style={{ color: "var(--fm-accent)" }}
              />
              <div className="font-medium text-sm">
                正在深度搜索 “{searchQuery.trim()}”...
              </div>
              <div className="text-xs font-mono" style={{ color: "var(--fm-text-subtle)" }}>
                已扫描 {searchStatus.scannedCount.toLocaleString()} 项 · 命中后将实时显示
              </div>
            </div>
          ) : (
            <div
              className="h-full min-h-[240px] flex flex-col items-center justify-center p-8 text-center"
              style={{ color: "var(--fm-text-subtle)" }}
            >
              <FolderOpen className="w-11 h-11 mb-2 opacity-50" />
              <div
                className="font-medium text-sm"
                style={{ color: "var(--fm-text-muted)" }}
              >
                {searchQuery.trim() ? "没有找到匹配的文件" : "当前文件夹为空"}
              </div>
              <div className="text-xs mt-1">
                {searchQuery.trim()
                  ? "试试更换关键词或切换为「递归快搜」"
                  : "可右键或点击顶部「新建」创建文件夹"}
              </div>
            </div>
          )
        ) : pane.viewMode === "list" ? (
          <div style={{ minWidth: `${rowContentWidth + 96}px` }}>
            {/* Sticky Header (aligned with interactive row width + right blank gutter) */}
            <div
              className="flex items-center border-b sticky top-0 z-10 select-none"
              style={{
                borderColor: "var(--fm-border)",
                background: "var(--fm-surface-solid)",
                color: "var(--fm-text-subtle)",
              }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: gridTemplate,
                  width: `${rowContentWidth}px`,
                }}
                className="ml-2 px-3 py-1.5 text-xs font-semibold shrink-0"
              >
                {(
                  [
                    { col: "name", label: "名称", align: "left" },
                    { col: "modified", label: "修改日期", align: "left" },
                    { col: "kind", label: "类型", align: "left" },
                    { col: "size", label: "大小", align: "right" },
                  ] as const
                ).map(({ col, label, align }) => {
                  const isResizing = resizingCol === col;
                  return (
                    <div
                      key={col}
                      className={`relative flex items-center min-w-0 ${
                        align === "right" ? "justify-end pr-2" : "pr-2"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSortChange(col);
                        }}
                        className={`truncate hover:underline ${
                          align === "right" ? "text-right" : "text-left"
                        }`}
                      >
                        {label}
                        {sortArrow(col)}
                      </button>
                      <div
                        role="separator"
                        aria-orientation="vertical"
                        title="拖动调整列宽（双击自适应）"
                        onPointerDown={(e) => startResizeColumn(e, col)}
                        onDoubleClick={(e) => autoFitColumn(e, col)}
                        onClick={(e) => e.stopPropagation()}
                        className="group/resizer absolute -right-1 top-0 bottom-0 w-2.5 cursor-col-resize flex items-center justify-center z-10"
                      >
                        <span
                          className="w-[2px] h-3.5 rounded-full transition-colors"
                          style={{
                            background: isResizing
                              ? "var(--fm-accent)"
                              : "var(--fm-border-strong)",
                            opacity: isResizing ? 1 : 0.45,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex-1 min-w-[84px]" />
            </div>

            {/* Virtualized Rows + Right-hand Windows Explorer Blank Canvas + Bottom Breathing Room */}
            <div
              style={{
                height: `${virtualizer.getTotalSize() + 96}px`,
                position: "relative",
                width: "100%",
              }}
            >
              {virtualizer.getVirtualItems().map((vRow) => {
                const entry = visibleEntries[vRow.index];
                const selected = selectedSet.has(entry.path);
                const pct = entry.isDir
                  ? 0
                  : Math.max(3, Math.round((entry.size / maxSize) * 100));
                const showParent = Boolean(searchQuery.trim() && searchEntries);
                const isDropFolder = dragOverFolder === entry.path;
                const isRenaming = isActive && renamingPath === entry.path;

                return (
                  <div
                    key={entry.path}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      height: `${vRow.size}px`,
                      transform: `translateY(${vRow.start}px)`,
                    }}
                    className="flex items-center"
                  >
                    <div
                      draggable={!isRenaming}
                      onDragStart={(e) => handleDragStart(e, entry)}
                      onDragOver={(e) => {
                        if (entry.isDir) {
                          e.preventDefault();
                          e.stopPropagation();
                          setDragOverFolder(entry.path);
                        }
                      }}
                      onDragLeave={() => setDragOverFolder(null)}
                      onDrop={(e) => {
                        if (entry.isDir) handlePaneDrop(e, entry.path);
                      }}
                      onClick={(e) => handleRowClick(e, entry)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        clearRenameTimer();
                        if (!isRenaming) onOpenEntry(entry);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        clearRenameTimer();
                        if (!selectedSet.has(entry.path)) {
                          onSelectPaths([entry.path], entry.path);
                        }
                        onContextMenu(e, entry);
                      }}
                      style={{
                        display: "grid",
                        gridTemplateColumns: gridTemplate,
                        width: `${rowContentWidth}px`,
                        height: `${rowInnerH}px`,
                      }}
                      className={`ml-2 px-3 rounded-lg shrink-0 items-center text-xs cursor-pointer select-none transition-colors ${
                        isDropFolder
                          ? "fm-drag-over"
                          : selected
                          ? "fm-active"
                          : "fm-hover"
                      } ${entry.isHidden ? "opacity-65" : ""}`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 pr-2">
                        <EntryIcon
                          kind={entry.kind}
                          size={displaySettings.iconSize}
                        />
                        <div className="min-w-0 flex-1">
                          {isRenaming ? (
                            <InlineRenameInput
                              entry={entry}
                              onCommit={(nextName) =>
                                onCommitInlineRename(entry, nextName)
                              }
                              onCancel={onCancelInlineRename}
                            />
                          ) : (
                            <div className="truncate font-medium">
                              <HighlightText text={entry.name} query={searchQuery} />
                            </div>
                          )}
                          {showParent && (
                            <div
                              className="text-[11px] truncate font-mono"
                              style={{ color: "var(--fm-text-subtle)" }}
                            >
                              {entry.parentPath}
                            </div>
                          )}
                        </div>
                      </div>
                      <div
                        className="font-mono truncate"
                        style={{ color: "var(--fm-text-muted)" }}
                      >
                        {entry.modifiedStr}
                      </div>
                      <div
                        className="truncate"
                        style={{ color: "var(--fm-text-subtle)" }}
                      >
                        {kindLabel(entry)}
                      </div>
                      <div className="flex items-center justify-end">
                        <div className="w-full h-5 rounded relative flex items-center justify-end px-1.5 overflow-hidden">
                          {!entry.isDir && entry.size > 0 && (
                            <div
                              className="absolute inset-y-0 right-0 rounded"
                              style={{
                                width: `${pct}%`,
                                background: "var(--fm-accent-soft)",
                              }}
                            />
                          )}
                          <span className="relative font-mono font-medium">
                            {entry.isDir ? "--" : formatBytes(entry.size)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Blank right-hand canvas: clicking clears selection, right-clicking opens folder menu */}
                    <div
                      className="flex-1 min-w-[76px] h-full"
                      title="空白处右键可新建文件/文件夹"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        ) : pane.viewMode === "grid" ? (
          <div
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(${gridCardMinW}px, 1fr))`,
            }}
            className="p-3 pb-24 grid gap-3"
          >
            {visibleEntries.slice(0, 400).map((entry) => {
              const selected = selectedSet.has(entry.path);
              const isRenaming = isActive && renamingPath === entry.path;
              return (
                <div
                  key={entry.path}
                  draggable={!isRenaming}
                  onDragStart={(e) => handleDragStart(e, entry)}
                  onClick={(e) => handleRowClick(e, entry)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    clearRenameTimer();
                    if (!isRenaming) onOpenEntry(entry);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    clearRenameTimer();
                    if (!selectedSet.has(entry.path)) {
                      onSelectPaths([entry.path], entry.path);
                    }
                    onContextMenu(e, entry);
                  }}
                  className={`fm-surface rounded-xl p-2.5 cursor-pointer select-none transition flex flex-col gap-2 ${
                    selected ? "fm-pane-ring fm-active" : "fm-hover"
                  }`}
                >
                  {entry.kind === "image" ? (
                    <div
                      className="w-full overflow-hidden rounded-lg flex items-center justify-center"
                      style={{
                        height: `${gridThumbH}px`,
                        background: "var(--fm-bar-track)",
                      }}
                    >
                      <img
                        src={toAssetUrl(entry.path)}
                        alt={entry.name}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div
                      className="w-full rounded-lg flex items-center justify-center"
                      style={{
                        height: `${gridThumbH}px`,
                        background: "var(--fm-bar-track)",
                      }}
                    >
                      <EntryIcon kind={entry.kind} size={gridIconPx} />
                    </div>
                  )}
                  <div className="min-w-0">
                    {isRenaming ? (
                      <InlineRenameInput
                        entry={entry}
                        onCommit={(nextName) =>
                          onCommitInlineRename(entry, nextName)
                        }
                        onCancel={onCancelInlineRename}
                      />
                    ) : (
                      <div className="font-medium text-xs truncate">
                        <HighlightText text={entry.name} query={searchQuery} />
                      </div>
                    )}
                    <div
                      className="flex items-center justify-between mt-0.5 text-[11px]"
                      style={{ color: "var(--fm-text-subtle)" }}
                    >
                      <span>{kindLabel(entry)}</span>
                      <span className="font-mono">
                        {entry.isDir ? "--" : formatBytes(entry.size)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-3 pb-24 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
            {visibleEntries.slice(0, 600).map((entry) => {
              const selected = selectedSet.has(entry.path);
              const isRenaming = isActive && renamingPath === entry.path;
              return (
                <div
                  key={entry.path}
                  draggable={!isRenaming}
                  onDragStart={(e) => handleDragStart(e, entry)}
                  onClick={(e) => handleRowClick(e, entry)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    clearRenameTimer();
                    if (!isRenaming) onOpenEntry(entry);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    clearRenameTimer();
                    if (!selectedSet.has(entry.path)) {
                      onSelectPaths([entry.path], entry.path);
                    }
                    onContextMenu(e, entry);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 cursor-pointer text-xs select-none transition ${
                    selected ? "fm-active font-medium" : "fm-hover"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0 flex-1">
                    <EntryIcon
                      kind={entry.kind}
                      size={displaySettings.iconSize}
                    />
                    {isRenaming ? (
                      <InlineRenameInput
                        entry={entry}
                        onCommit={(nextName) =>
                          onCommitInlineRename(entry, nextName)
                        }
                        onCancel={onCancelInlineRename}
                      />
                    ) : (
                      <span className="truncate">
                        <HighlightText text={entry.name} query={searchQuery} />
                      </span>
                    )}
                  </span>
                  <span
                    className="font-mono shrink-0 text-[11px]"
                    style={{ color: "var(--fm-text-subtle)" }}
                  >
                    {entry.isDir ? "--" : formatBytes(entry.size)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
