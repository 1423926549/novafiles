import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Columns2,
  Eye,
  EyeOff,
  FilePlus2,
  FolderPlus,
  LayoutGrid,
  List,
  Loader2,
  PanelRight,
  Pencil,
  PieChart,
  Plus,
  RefreshCw,
  Rows3,
  Search,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  NEW_FILE_PRESETS,
  normalizePath,
  splitBreadcrumbs,
  THIS_PC,
} from "../lib/api";
import type { PaneState, SearchStatus, ViewMode } from "../types/explorer";

interface ToolbarProps {
  pane: PaneState;
  splitMode: boolean;
  previewOpen: boolean;
  showHidden: boolean;
  searchQuery: string;
  searchRecursive: boolean;
  searchStatus: SearchStatus;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onBack: () => void;
  onForward: () => void;
  onUp: () => void;
  onRefresh: () => void;
  onNavigate: (path: string) => void;
  onSearchChange: (q: string) => void;
  onToggleSearchScope: () => void;
  onCreateFolder: () => void;
  onCreateFile: (presetId: string) => void;
  onToggleSplit: () => void;
  onChangeView: (mode: ViewMode) => void;
  onTogglePreview: () => void;
  onToggleAnalyzer: () => void;
  onToggleHidden: () => void;
}

function formatSearchElapsed(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  if (ms >= 10) return `${Math.round(ms)} ms`;
  return `${ms.toFixed(1)} ms`;
}

export function Toolbar({
  pane,
  splitMode,
  previewOpen,
  showHidden,
  searchQuery,
  searchRecursive,
  searchStatus,
  searchInputRef,
  onBack,
  onForward,
  onUp,
  onRefresh,
  onNavigate,
  onSearchChange,
  onToggleSearchScope,
  onCreateFolder,
  onCreateFile,
  onToggleSplit,
  onChangeView,
  onTogglePreview,
  onToggleAnalyzer,
  onToggleHidden,
}: ToolbarProps) {
  const [editingPath, setEditingPath] = useState(false);
  const [pathDraft, setPathDraft] = useState("");
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const pathInputRef = useRef<HTMLInputElement | null>(null);
  const newMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!newMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (newMenuRef.current && !newMenuRef.current.contains(e.target as Node)) {
        setNewMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNewMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [newMenuOpen]);

  const crumbs = splitBreadcrumbs(pane.path);
  const canBack = pane.historyIndex > 0;
  const canForward = pane.historyIndex < pane.history.length - 1;
  const canUp = pane.path !== THIS_PC;

  useEffect(() => {
    if (!editingPath) return;
    setPathDraft(pane.path === THIS_PC ? "此电脑" : pane.path);
    setTimeout(() => {
      pathInputRef.current?.focus();
      pathInputRef.current?.select();
    }, 10);

    const onPointerDown = (e: PointerEvent) => {
      if (pathInputRef.current && !pathInputRef.current.contains(e.target as Node)) {
        setEditingPath(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [editingPath, pane.path]);

  const commitPath = () => {
    const clean = pathDraft.trim();
    setEditingPath(false);
    if (!clean) return;
    onNavigate(normalizePath(clean));
  };

  return (
    <div
      className="px-3 py-2 flex flex-wrap items-center gap-2 border-b shrink-0"
      style={{ borderColor: "var(--fm-border)", background: "var(--fm-surface)" }}
    >
      {/* Navigation */}
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={onBack}
          disabled={!canBack}
          title="后退 (Alt+Left)"
          className="p-1.5 rounded-lg fm-hover disabled:opacity-35 transition"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onForward}
          disabled={!canForward}
          title="前进 (Alt+Right)"
          className="p-1.5 rounded-lg fm-hover disabled:opacity-35 transition"
        >
          <ArrowRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onUp}
          disabled={!canUp}
          title="上一级 (Backspace)"
          className="p-1.5 rounded-lg fm-hover disabled:opacity-35 transition"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onRefresh}
          title="刷新 (F5)"
          className="p-1.5 rounded-lg fm-hover transition"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {/* Breadcrumbs / Path Edit */}
      <div
        onDoubleClick={() => setEditingPath(true)}
        className="flex-[0.9] min-w-[160px] h-8 px-2.5 rounded-lg border flex items-center justify-between gap-2 overflow-hidden"
        style={{
          borderColor: "var(--fm-border)",
          background: "var(--fm-window-bg)",
        }}
      >
        {editingPath ? (
          <input
            ref={pathInputRef}
            type="text"
            value={pathDraft}
            onChange={(e) => setPathDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitPath();
              if (e.key === "Escape") setEditingPath(false);
            }}
            placeholder="输入路径如 D:\AgyProjects 回车..."
            className="w-full bg-transparent outline-none text-xs font-mono"
            style={{ color: "var(--fm-text)" }}
          />
        ) : (
          <div className="flex items-center gap-1 overflow-x-auto fm-scroll text-xs whitespace-nowrap flex-1 min-w-0">
            {crumbs.map((c, idx) => (
              <div key={c.path} className="flex items-center gap-1 shrink-0">
                {idx > 0 && (
                  <span style={{ color: "var(--fm-text-subtle)" }}>/</span>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate(c.path)}
                  className={`px-1.5 py-0.5 rounded fm-hover transition ${
                    idx === crumbs.length - 1 ? "font-semibold" : ""
                  }`}
                  style={
                    idx === crumbs.length - 1
                      ? undefined
                      : { color: "var(--fm-text-muted)" }
                  }
                >
                  {c.label}
                </button>
              </div>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => setEditingPath((v) => !v)}
          title="编辑路径 (Ctrl+L)"
          className="p-1 rounded fm-hover shrink-0"
          style={{ color: "var(--fm-text-subtle)" }}
        >
          <Pencil className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Instant Search */}
      <div
        className="w-full sm:flex-[1.1] sm:min-w-[280px] lg:min-w-[310px] xl:min-w-[360px] sm:max-w-[520px] h-8 px-2.5 rounded-lg border border-[var(--fm-border)] focus-within:border-[var(--fm-accent)] transition-colors flex items-center gap-1.5"
        style={{
          background: "var(--fm-window-bg)",
        }}
      >
        {searchStatus.searching ? (
          <Loader2
            className="w-3.5 h-3.5 shrink-0 animate-spin"
            style={{ color: "var(--fm-accent)" }}
          />
        ) : (
          <Search
            className="w-3.5 h-3.5 shrink-0"
            style={{ color: "var(--fm-text-subtle)" }}
          />
        )}
        <input
          ref={searchInputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="搜索文件 (Ctrl+F)..."
          className="flex-1 min-w-[110px] bg-transparent outline-none text-xs"
          style={{ color: "var(--fm-text)" }}
        />
        {searchQuery.trim() && (searchStatus.searching || searchStatus.elapsedMs !== null) && (
          <span
            title={
              searchStatus.searching
                ? `正在搜索，已扫描 ${searchStatus.scannedCount} 项`
                : `搜索耗时 ${(searchStatus.elapsedMs ?? 0).toFixed(1)} ms`
            }
            className="text-[11px] font-mono px-1.5 py-0.5 rounded shrink-0"
            style={{
              background: "var(--fm-accent-soft)",
              color: "var(--fm-accent)",
            }}
          >
            {searchStatus.searching
              ? `已扫 ${
                  searchStatus.scannedCount >= 1000
                    ? (searchStatus.scannedCount / 1000).toFixed(1) + "k"
                    : searchStatus.scannedCount
                }`
              : formatSearchElapsed(searchStatus.elapsedMs ?? 0)}
          </span>
        )}
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            className="p-0.5 rounded fm-hover shrink-0"
            style={{ color: "var(--fm-text-subtle)" }}
            title="清空搜索"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleSearchScope}
          title="切换当前目录快速过滤 / 子目录递归并发搜索"
          className="text-[11px] px-1.5 py-0.5 rounded border shrink-0 font-medium transition"
          style={
            searchRecursive
              ? {
                  borderColor: "var(--fm-accent)",
                  background: "var(--fm-accent-soft)",
                  color: "var(--fm-accent)",
                }
              : {
                  borderColor: "var(--fm-border)",
                  color: "var(--fm-text-muted)",
                }
          }
        >
          {searchRecursive ? "包含子目录" : "仅当前目录"}
        </button>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-1 shrink-0 text-xs">
        <div ref={newMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setNewMenuOpen((v) => !v)}
            disabled={pane.path === THIS_PC}
            title="新建文件夹或文件"
            className="h-8 px-2.5 rounded-lg border fm-hover disabled:opacity-40 flex items-center gap-1 transition"
            style={
              newMenuOpen
                ? {
                    borderColor: "var(--fm-accent)",
                    background: "var(--fm-accent-soft)",
                    color: "var(--fm-accent)",
                  }
                : { borderColor: "var(--fm-border)" }
            }
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">新建</span>
            <ChevronDown className="w-3 h-3 opacity-70" />
          </button>

          {newMenuOpen && pane.path !== THIS_PC && (
            <div className="absolute left-0 top-9 z-40 w-56 rounded-xl p-1.5 fm-surface-solid text-xs select-none">
              <button
                type="button"
                onClick={() => {
                  setNewMenuOpen(false);
                  onCreateFolder();
                }}
                className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center justify-between text-left transition"
              >
                <span className="flex items-center gap-2">
                  <FolderPlus className="w-4 h-4 text-amber-500" />
                  <span>文件夹</span>
                </span>
                <span className="fm-kbd">Ctrl+Shift+N</span>
              </button>
              <div
                className="my-1 border-t"
                style={{ borderColor: "var(--fm-border)" }}
              />
              {NEW_FILE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setNewMenuOpen(false);
                    onCreateFile(preset.id);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center justify-between text-left transition"
                >
                  <span className="flex items-center gap-2">
                    <FilePlus2 className="w-4 h-4 text-sky-500" />
                    <span>{preset.label}</span>
                  </span>
                  <span
                    className="font-mono text-[11px]"
                    style={{ color: "var(--fm-text-subtle)" }}
                  >
                    {preset.extLabel}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleSplit}
          title="双栏分屏对比"
          className="h-8 px-2.5 rounded-lg border fm-hover flex items-center gap-1.5 transition"
          style={
            splitMode
              ? {
                  borderColor: "var(--fm-accent)",
                  background: "var(--fm-accent-soft)",
                  color: "var(--fm-accent)",
                }
              : { borderColor: "var(--fm-border)" }
          }
        >
          <Columns2 className="w-3.5 h-3.5" />
          <span className="hidden md:inline">双栏</span>
        </button>

        {/* View Mode */}
        <div
          className="h-8 p-0.5 rounded-lg border flex items-center gap-0.5"
          style={{
            borderColor: "var(--fm-border)",
            background: "var(--fm-window-bg)",
          }}
        >
          {(
            [
              { id: "list", label: "列表视图", icon: List },
              { id: "grid", label: "网格视图", icon: LayoutGrid },
              { id: "compact", label: "紧凑视图", icon: Rows3 },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = pane.viewMode === id && !pane.analyzerMode;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChangeView(id)}
                title={label}
                className="h-7 px-2 rounded-md flex items-center transition"
                style={
                  active
                    ? {
                        background: "var(--fm-surface-solid)",
                        color: "var(--fm-accent)",
                        boxShadow: "0 1px 2px rgba(0,0,0,0.08)",
                      }
                    : { color: "var(--fm-text-muted)" }
                }
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onTogglePreview}
          title="快速预览面板 (Space)"
          className="h-8 px-2.5 rounded-lg border fm-hover flex items-center gap-1.5 transition"
          style={
            previewOpen
              ? {
                  borderColor: "var(--fm-accent)",
                  background: "var(--fm-accent-soft)",
                  color: "var(--fm-accent)",
                }
              : { borderColor: "var(--fm-border)" }
          }
        >
          <PanelRight className="w-3.5 h-3.5" />
          <span className="hidden md:inline">预览</span>
        </button>

        <button
          type="button"
          onClick={onToggleAnalyzer}
          disabled={pane.path === THIS_PC}
          title="目录空间占用分析"
          className="h-8 px-2.5 rounded-lg border fm-hover disabled:opacity-40 flex items-center gap-1.5 transition"
          style={
            pane.analyzerMode
              ? {
                  borderColor: "var(--fm-accent)",
                  background: "var(--fm-accent-soft)",
                  color: "var(--fm-accent)",
                }
              : { borderColor: "var(--fm-border)" }
          }
        >
          <PieChart className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">空间分析</span>
        </button>

        <button
          type="button"
          onClick={onToggleHidden}
          title={showHidden ? "隐藏系统/隐藏文件" : "显示隐藏文件"}
          className="h-8 px-2 rounded-lg border fm-hover flex items-center transition"
          style={
            showHidden
              ? {
                  borderColor: "var(--fm-accent)",
                  background: "var(--fm-accent-soft)",
                  color: "var(--fm-accent)",
                }
              : {
                  borderColor: "var(--fm-border)",
                  color: "var(--fm-text-muted)",
                }
          }
        >
          {showHidden ? (
            <Eye className="w-3.5 h-3.5" />
          ) : (
            <EyeOff className="w-3.5 h-3.5" />
          )}
        </button>
      </div>
    </div>
  );
}
