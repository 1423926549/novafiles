import { listen } from "@tauri-apps/api/event";
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FolderSearch,
  Loader2,
  PieChart,
  RefreshCw,
  Square,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, formatBytes } from "../lib/api";
import { EntryIcon } from "../lib/fileIcons";
import type {
  SpaceCategory,
  SpaceChild,
  SpaceProgress,
} from "../types/explorer";

interface StorageAnalyzerProps {
  path: string;
  onOpenInNewTab: (folderPath: string) => void;
  onExit: () => void;
}

export function StorageAnalyzer({
  path,
  onOpenInNewTab,
  onExit,
}: StorageAnalyzerProps) {
  const [children, setChildren] = useState<SpaceChild[]>([]);
  const [categories, setCategories] = useState<SpaceCategory[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [totalFiles, setTotalFiles] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [completedChildren, setCompletedChildren] = useState(0);
  const [totalChildren, setTotalChildren] = useState(0);
  const [scanning, setScanning] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Inline expandable tree state (never navigates away from current tab)
  const [expanded, setExpanded] = useState<Record<string, SpaceChild[]>>({});
  const [loadingNode, setLoadingNode] = useState<string | null>(null);
  const activePathRef = useRef(path);

  const startScan = useCallback(
    (forceRefresh: boolean) => {
      activePathRef.current = path;
      setScanning(true);
      setError(null);
      setExpanded({});
      if (forceRefresh) {
        setChildren([]);
        setCategories([]);
        setTotalBytes(0);
        setTotalFiles(0);
        setCompletedChildren(0);
        setTotalChildren(0);
      }

      api
        .analyzeSpace(path, forceRefresh)
        .then((res) => {
          if (activePathRef.current !== path) return;
          setChildren(res.children);
          setCategories(res.categories);
          setTotalBytes(res.totalBytes);
          setTotalFiles(res.totalFiles);
          setElapsedMs(res.elapsedMs);
          setCompletedChildren(res.children.length);
          setTotalChildren(res.children.length);
          setScanning(false);
        })
        .catch((err) => {
          if (activePathRef.current !== path) return;
          const msg = String(err);
          if (!msg.includes("已取消")) {
            setError(msg);
          }
          setScanning(false);
        });
    },
    [path]
  );

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let mounted = true;

    listen<SpaceProgress>("space-analysis-progress", (event) => {
      if (!mounted) return;
      const p = event.payload;
      if (p.path.toLowerCase() !== path.toLowerCase()) return;
      setChildren(p.children);
      setCategories(p.categories);
      setTotalBytes(p.scannedBytes);
      setTotalFiles(p.scannedFiles);
      setCompletedChildren(p.completedChildren);
      setTotalChildren(p.totalChildren);
      setElapsedMs(p.elapsedMs);
      if (p.done) {
        setScanning(false);
      }
    }).then((fn) => {
      if (mounted) unlisten = fn;
      else fn();
    });

    startScan(false);

    return () => {
      mounted = false;
      if (unlisten) unlisten();
      api.cancelSpaceAnalysis().catch(() => {});
    };
  }, [path, startScan]);

  const toggleExpandFolder = async (item: SpaceChild) => {
    if (!item.isDir) return;
    if (expanded[item.path]) {
      setExpanded((prev) => {
        const next = { ...prev };
        delete next[item.path];
        return next;
      });
      return;
    }

    try {
      let sub = await api.getSpaceChildren(item.path);
      if (sub.length === 0 && !scanning) {
        setLoadingNode(item.path);
        const res = await api.analyzeSpace(item.path, false);
        sub = res.children;
      }
      setExpanded((prev) => ({ ...prev, [item.path]: sub }));
    } catch {
      setExpanded((prev) => ({ ...prev, [item.path]: [] }));
    } finally {
      setLoadingNode(null);
    }
  };

  const renderTreeRows = (items: SpaceChild[], depth: number): React.ReactNode => {
    return items.map((item) => {
      const isOpen = Boolean(expanded[item.path]);
      const subItems = expanded[item.path];
      const isLoadingSub = loadingNode === item.path;

      return (
        <div key={item.path}>
          <div
            onClick={() => {
              if (item.isDir) toggleExpandFolder(item);
            }}
            style={{ paddingLeft: `${8 + depth * 18}px` }}
            className={`group pr-2 py-2 rounded-lg transition space-y-1.5 ${
              item.isDir ? "fm-hover cursor-pointer" : "opacity-90"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 min-w-0">
                {item.isDir ? (
                  isLoadingSub ? (
                    <Loader2
                      className="w-3.5 h-3.5 shrink-0 animate-spin"
                      style={{ color: "var(--fm-accent)" }}
                    />
                  ) : isOpen ? (
                    <ChevronDown
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: "var(--fm-text-subtle)" }}
                    />
                  ) : (
                    <ChevronRight
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: "var(--fm-text-subtle)" }}
                    />
                  )
                ) : (
                  <span className="w-3.5 shrink-0" />
                )}
                <EntryIcon kind={item.kind} className="w-4 h-4" />
                <span className="font-medium truncate">{item.name}</span>
                {item.isDir && (
                  <span
                    className="text-[11px] font-mono shrink-0"
                    style={{ color: "var(--fm-text-subtle)" }}
                  >
                    ({item.itemCount.toLocaleString()} 文件)
                  </span>
                )}
              </span>

              <div className="flex items-center gap-2 shrink-0">
                <span className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition">
                  <button
                    type="button"
                    title="在资源管理器中定位"
                    onClick={(e) => {
                      e.stopPropagation();
                      api.revealInExplorer(item.path).catch(() => {});
                    }}
                    className="p-1 rounded fm-hover"
                    style={{ color: "var(--fm-text-muted)" }}
                  >
                    <FolderSearch className="w-3.5 h-3.5" />
                  </button>
                  {item.isDir && (
                    <button
                      type="button"
                      title="在新标签页中打开"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenInNewTab(item.path);
                      }}
                      className="p-1 rounded fm-hover"
                      style={{ color: "var(--fm-text-muted)" }}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  )}
                </span>

                <span
                  className="font-mono min-w-[110px] text-right"
                  style={{ color: "var(--fm-text-muted)" }}
                >
                  {formatBytes(item.size)} ({item.percent}%)
                </span>
              </div>
            </div>

            <div
              className="h-1.5 w-full rounded-full overflow-hidden"
              style={{ background: "var(--fm-bar-track)" }}
            >
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${item.size > 0 ? Math.max(1.2, item.percent) : 0}%`,
                  background: item.isDir ? "var(--fm-accent)" : "#10b981",
                }}
              />
            </div>
          </div>

          {isOpen && (
            <div>
              {subItems && subItems.length > 0 ? (
                renderTreeRows(subItems, depth + 1)
              ) : (
                <div
                  style={{
                    paddingLeft: `${30 + depth * 18}px`,
                    color: "var(--fm-text-subtle)",
                  }}
                  className="py-1.5 text-[11px]"
                >
                  {scanning ? "扫描尚未汇总该子目录，请稍候再展开" : "空文件夹"}
                </div>
              )}
            </div>
          )}
        </div>
      );
    });
  };

  if (error) {
    return (
      <div className="p-6 text-xs space-y-3">
        <div className="text-red-500">分析失败：{error}</div>
        <button
          type="button"
          onClick={onExit}
          className="px-3 py-1.5 rounded-lg border fm-hover"
          style={{ borderColor: "var(--fm-border)" }}
        >
          返回文件列表
        </button>
      </div>
    );
  }

  const scanPct =
    totalChildren > 0
      ? Math.round((completedChildren / totalChildren) * 100)
      : 0;

  return (
    <div className="p-4 space-y-4 text-xs select-none">
      {/* Header Summary & Live Progress */}
      <div className="fm-surface rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {scanning ? (
              <Loader2
                className="w-4 h-4 animate-spin shrink-0"
                style={{ color: "var(--fm-accent)" }}
              />
            ) : (
              <PieChart
                className="w-4 h-4 shrink-0"
                style={{ color: "var(--fm-accent)" }}
              />
            )}
            <div>
              <div className="text-sm font-semibold">
                空间占用分析 · {path}
              </div>
              <div
                className="text-xs mt-0.5"
                style={{ color: "var(--fm-text-muted)" }}
              >
                {scanning
                  ? `Win32 原生高速扫描中 (${completedChildren}/${totalChildren} 项 · ${scanPct}%) · 已统计 ${totalFiles.toLocaleString()} 文件`
                  : `共扫描 ${totalFiles.toLocaleString()} 个文件 · 耗时 ${elapsedMs.toFixed(
                      1
                    )} ms · 点击文件夹可原地展开详情（不会跳转页面）`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className="font-mono font-semibold text-sm mr-1"
              style={{ color: "var(--fm-accent)" }}
            >
              {formatBytes(totalBytes)}
            </span>

            {scanning ? (
              <button
                type="button"
                onClick={() => {
                  api.cancelSpaceAnalysis().catch(() => {});
                  setScanning(false);
                }}
                className="px-2.5 py-1 rounded-lg border fm-hover flex items-center gap-1 text-red-500"
                style={{ borderColor: "var(--fm-border)" }}
              >
                <Square className="w-3 h-3 fill-current" />
                <span>停止</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => startScan(true)}
                className="px-2.5 py-1 rounded-lg border fm-hover flex items-center gap-1"
                style={{ borderColor: "var(--fm-border)" }}
              >
                <RefreshCw className="w-3 h-3" />
                <span>重新扫描</span>
              </button>
            )}

            <button
              type="button"
              onClick={onExit}
              className="px-2.5 py-1 rounded-lg border fm-hover"
              style={{ borderColor: "var(--fm-border)" }}
            >
              关闭分析
            </button>
          </div>
        </div>

        {scanning && (
          <div
            className="h-1.5 w-full rounded-full overflow-hidden"
            style={{ background: "var(--fm-bar-track)" }}
          >
            <div
              className="h-full rounded-full transition-all duration-150"
              style={{
                width: `${Math.max(4, scanPct)}%`,
                background: "var(--fm-accent)",
              }}
            />
          </div>
        )}

        {categories.length > 0 && (
          <>
            <div className="h-3.5 w-full rounded-full overflow-hidden flex gap-0.5">
              {categories.map((c) => (
                <div
                  key={c.name}
                  title={`${c.name}: ${formatBytes(c.bytes)} (${c.percent}%)`}
                  style={{
                    width: `${Math.max(1.5, c.percent)}%`,
                    background: c.color,
                  }}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {categories.map((c) => (
                <span key={c.name} className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ background: c.color }}
                  />
                  <span>{c.name}</span>
                  <span
                    className="font-mono"
                    style={{ color: "var(--fm-text-subtle)" }}
                  >
                    {formatBytes(c.bytes)} ({c.percent}%)
                  </span>
                </span>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Expandable Inline Size Tree */}
      <div className="fm-surface rounded-xl p-3 space-y-1">
        <div className="font-semibold px-2 pb-1 flex items-center justify-between">
          <span>子项体积排行（点击文件夹原地展开/收起）</span>
          <span
            className="text-[11px] font-normal"
            style={{ color: "var(--fm-text-subtle)" }}
          >
            悬停右侧按钮可新标签打开或定位
          </span>
        </div>

        {children.length === 0 ? (
          <div className="px-2 py-6 text-center" style={{ color: "var(--fm-text-subtle)" }}>
            {scanning ? "正在枚举目录结构..." : "当前目录为空"}
          </div>
        ) : (
          renderTreeRows(children, 0)
        )}
      </div>
    </div>
  );
}
