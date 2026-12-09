import {
  AlertCircle,
  ArrowUp,
  FileArchive,
  FolderDown,
  FolderOpen,
  Loader2,
  Search,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  api,
  formatBytes,
  getArchiveStem,
  getParentPath,
} from "../lib/api";
import { EntryIcon } from "../lib/fileIcons";
import type {
  ArchiveEntry,
  ArchiveListing,
  ArchiveOpResult,
} from "../types/explorer";

interface ArchiveModalProps {
  open: boolean;
  archivePath: string | null;
  onClose: () => void;
  onExtracted: (destDir: string, res: ArchiveOpResult) => void;
  onError: (msg: string) => void;
  onInfo: (msg: string) => void;
}

export function ArchiveModal({
  open,
  archivePath,
  onClose,
  onExtracted,
  onError,
  onInfo,
}: ArchiveModalProps) {
  const [listing, setListing] = useState<ArchiveListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [internalDir, setInternalDir] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [extracting, setExtracting] = useState(false);
  const [openingPath, setOpeningPath] = useState<string | null>(null);

  const loadArchive = useCallback(async (path: string) => {
    setLoading(true);
    setLoadError(null);
    setListing(null);
    setInternalDir("");
    setSearchQuery("");
    setSelectedPaths(new Set());
    try {
      const res = await api.listArchive(path);
      setListing(res);
    } catch (err) {
      setLoadError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !archivePath) return;
    loadArchive(archivePath);
  }, [open, archivePath, loadArchive]);

  const busy = loading || extracting || openingPath !== null;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  const breadcrumbs = useMemo(() => {
    if (!internalDir) return [];
    const segs = internalDir.split("/").filter(Boolean);
    const list: Array<{ label: string; dir: string }> = [];
    let acc = "";
    for (const seg of segs) {
      acc = acc ? `${acc}/${seg}` : seg;
      list.push({ label: seg, dir: acc });
    }
    return list;
  }, [internalDir]);

  const visibleEntries = useMemo(() => {
    if (!listing) return [];
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      return listing.entries.filter(
        (e) =>
          e.name.toLowerCase().includes(q) ||
          e.path.toLowerCase().includes(q)
      );
    }
    return listing.entries.filter((e) => e.parentDir === internalDir);
  }, [listing, internalDir, searchQuery]);

  const fileCount = useMemo(
    () => (listing ? listing.entries.filter((e) => !e.isDir).length : 0),
    [listing]
  );

  const allVisibleSelected =
    visibleEntries.length > 0 &&
    visibleEntries.every((e) => selectedPaths.has(e.path));

  if (!open || !archivePath) return null;

  const archiveParent = getParentPath(archivePath);
  const archiveName =
    listing?.archiveName || archivePath.split("\\").pop() || archivePath;
  const archiveStem = getArchiveStem(archiveName);

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        for (const e of visibleEntries) next.delete(e.path);
        return next;
      });
    } else {
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        for (const e of visibleEntries) next.add(e.path);
        return next;
      });
    }
  };

  const toggleItem = (path: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleRowClick = (e: React.MouseEvent, entry: ArchiveEntry) => {
    if (e.ctrlKey || e.metaKey) {
      toggleItem(entry.path);
    } else {
      setSelectedPaths(new Set([entry.path]));
    }
  };

  const handleRowDoubleClick = async (entry: ArchiveEntry) => {
    if (entry.isDir) {
      setSearchQuery("");
      setInternalDir(entry.path);
      setSelectedPaths(new Set());
      return;
    }
    if (busy) return;
    setOpeningPath(entry.path);
    try {
      const tempPath = await api.extractArchiveEntryToTemp(
        archivePath,
        entry.path
      );
      await api.openWithDefault(tempPath);
      onInfo(`已临时解压并打开「${entry.name}」`);
    } catch (err) {
      onError(`打开压缩包内文件失败: ${String(err)}`);
    } finally {
      setOpeningPath(null);
    }
  };

  const handleExtractToSubfolder = async () => {
    if (busy) return;
    const destDir = `${archiveParent.replace(/\\+$/, "")}\\${archiveStem}`;
    setExtracting(true);
    try {
      const res = await api.extractArchive(archivePath, destDir);
      onExtracted(destDir, res);
    } catch (err) {
      onError(`解压失败: ${String(err)}`);
    } finally {
      setExtracting(false);
    }
  };

  const handleExtractAllToPicked = async () => {
    if (busy) return;
    try {
      const picked = await api.pickFolder("选择全部解压的目标目录");
      if (!picked) return;
      setExtracting(true);
      const res = await api.extractArchive(archivePath, picked);
      onExtracted(picked, res);
    } catch (err) {
      onError(`解压失败: ${String(err)}`);
    } finally {
      setExtracting(false);
    }
  };

  const handleExtractSelected = async () => {
    if (busy || selectedPaths.size === 0) return;
    try {
      const picked = await api.pickFolder("选择解压所选项目到的目录");
      if (!picked) return;
      setExtracting(true);
      const res = await api.extractArchive(
        archivePath,
        picked,
        Array.from(selectedPaths)
      );
      onExtracted(picked, res);
    } catch (err) {
      onError(`解压选中项失败: ${String(err)}`);
    } finally {
      setExtracting(false);
    }
  };

  const ratioPct =
    listing && listing.totalUncompressed > 0
      ? Math.round((listing.archiveSize / listing.totalUncompressed) * 100)
      : null;

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3">
      <div className="fm-surface-solid w-full max-w-4xl h-[82vh] rounded-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{
                background: "var(--fm-accent-soft)",
                color: "var(--fm-accent)",
              }}
            >
              <FileArchive className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="font-semibold text-sm truncate">{archiveName}</h3>
                {listing && (
                  <span
                    className="text-[11px] font-mono px-1.5 py-0.5 rounded shrink-0"
                    style={{
                      background: "var(--fm-accent-soft)",
                      color: "var(--fm-accent)",
                    }}
                  >
                    {listing.format}
                  </span>
                )}
              </div>
              <p
                className="text-xs mt-0.5 truncate font-mono"
                style={{ color: "var(--fm-text-subtle)" }}
              >
                {listing
                  ? `${fileCount} 个文件 · 原始 ${formatBytes(
                      listing.totalUncompressed
                    )} / 包体积 ${formatBytes(listing.archiveSize)}${
                      ratioPct !== null ? ` (${ratioPct}%)` : ""
                    } · 解析 ${listing.elapsedMs.toFixed(1)} ms`
                  : archivePath}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="p-1.5 rounded-lg fm-hover disabled:opacity-35 shrink-0"
            title="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Toolbar inside archive */}
        <div
          className="px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
          style={{
            borderColor: "var(--fm-border)",
            background: "var(--fm-window-bg)",
          }}
        >
          {/* Breadcrumbs inside archive */}
          <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto fm-scroll">
            <button
              type="button"
              disabled={!internalDir || Boolean(searchQuery.trim())}
              onClick={() => {
                const parent = internalDir.includes("/")
                  ? internalDir.slice(0, internalDir.lastIndexOf("/"))
                  : "";
                setInternalDir(parent);
                setSelectedPaths(new Set());
              }}
              className="p-1 rounded fm-hover disabled:opacity-35 shrink-0"
              title="返回上一级"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setInternalDir("");
                setSelectedPaths(new Set());
              }}
              className={`px-1.5 py-0.5 rounded fm-hover shrink-0 ${
                !internalDir ? "font-semibold" : ""
              }`}
            >
              根目录
            </button>
            {breadcrumbs.map((b, idx) => (
              <div key={b.dir} className="flex items-center gap-1 shrink-0">
                <span style={{ color: "var(--fm-text-subtle)" }}>/</span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setInternalDir(b.dir);
                    setSelectedPaths(new Set());
                  }}
                  className={`px-1.5 py-0.5 rounded fm-hover ${
                    idx === breadcrumbs.length - 1 ? "font-semibold" : ""
                  }`}
                >
                  {b.label}
                </button>
              </div>
            ))}
          </div>

          {/* Search & Extract controls */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div
              className="h-7 px-2 rounded-lg border flex items-center gap-1.5 w-44 sm:w-52"
              style={{
                borderColor: "var(--fm-border)",
                background: "var(--fm-surface-solid)",
              }}
            >
              <Search
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: "var(--fm-text-subtle)" }}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索包内文件..."
                className="flex-1 min-w-0 bg-transparent outline-none text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="p-0.5 rounded fm-hover"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {selectedPaths.size > 0 && (
              <button
                type="button"
                onClick={handleExtractSelected}
                disabled={busy}
                className="h-7 px-2.5 rounded-lg border fm-hover flex items-center gap-1 font-medium disabled:opacity-45"
                style={{
                  borderColor: "var(--fm-accent)",
                  color: "var(--fm-accent)",
                  background: "var(--fm-accent-soft)",
                }}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>解压所选 ({selectedPaths.size})...</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExtractToSubfolder}
              disabled={busy || !listing}
              className="h-7 px-2.5 rounded-lg fm-btn-primary font-medium flex items-center gap-1.5 disabled:opacity-45"
            >
              {extracting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FolderDown className="w-3.5 h-3.5" />
              )}
              <span>解压到同名目录</span>
            </button>

            <button
              type="button"
              onClick={handleExtractAllToPicked}
              disabled={busy || !listing}
              className="h-7 px-2.5 rounded-lg border fm-hover flex items-center gap-1.5 disabled:opacity-45"
              style={{ borderColor: "var(--fm-border-strong)" }}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>全部解压到...</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto fm-scroll text-xs">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center gap-2.5">
              <Loader2
                className="w-6 h-6 animate-spin"
                style={{ color: "var(--fm-accent)" }}
              />
              <span style={{ color: "var(--fm-text-muted)" }}>
                正在读取压缩包目录结构...
              </span>
            </div>
          ) : loadError ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
              <AlertCircle className="w-8 h-8 text-red-500" />
              <div className="text-red-500 max-w-md break-words">
                {loadError}
              </div>
              <button
                type="button"
                onClick={() => loadArchive(archivePath)}
                className="px-3 py-1.5 rounded-lg border fm-hover"
                style={{ borderColor: "var(--fm-border-strong)" }}
              >
                重新加载
              </button>
            </div>
          ) : visibleEntries.length === 0 ? (
            <div
              className="h-full flex flex-col items-center justify-center gap-1.5 p-6 text-center"
              style={{ color: "var(--fm-text-subtle)" }}
            >
              <span>
                {searchQuery.trim()
                  ? "未找到匹配的压缩包条目"
                  : "当前目录层级为空"}
              </span>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead
                className="sticky top-0 z-10 border-b select-none"
                style={{
                  borderColor: "var(--fm-border)",
                  background: "var(--fm-surface-solid)",
                  color: "var(--fm-text-subtle)",
                }}
              >
                <tr>
                  <th className="py-2 pl-4 pr-2 w-8">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      className="accent-[var(--fm-accent)] cursor-pointer"
                      title="全选当前视图"
                    />
                  </th>
                  <th className="py-2 pr-3 font-semibold">名称</th>
                  <th className="py-2 px-3 font-semibold text-right w-28">
                    原始大小
                  </th>
                  <th className="py-2 px-3 font-semibold text-right w-28">
                    压缩大小
                  </th>
                  <th className="py-2 pl-3 pr-4 font-semibold text-right w-36">
                    修改日期
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleEntries.map((entry) => {
                  const selected = selectedPaths.has(entry.path);
                  const isOpening = openingPath === entry.path;
                  return (
                    <tr
                      key={entry.path}
                      onClick={(e) => handleRowClick(e, entry)}
                      onDoubleClick={() => handleRowDoubleClick(entry)}
                      className={`cursor-pointer select-none transition-colors ${
                        selected ? "fm-active" : "fm-hover"
                      }`}
                    >
                      <td
                        className="py-1.5 pl-4 pr-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleItem(entry.path)}
                          className="accent-[var(--fm-accent)] cursor-pointer"
                        />
                      </td>
                      <td className="py-1.5 pr-3">
                        <div className="flex items-center gap-2 min-w-0">
                          {isOpening ? (
                            <Loader2
                              className="w-4 h-4 shrink-0 animate-spin"
                              style={{ color: "var(--fm-accent)" }}
                            />
                          ) : (
                            <EntryIcon kind={entry.kind} className="w-4 h-4" />
                          )}
                          <div className="min-w-0">
                            <div className="truncate font-medium">
                              {entry.name}
                            </div>
                            {searchQuery.trim() && entry.parentDir && (
                              <div
                                className="text-[11px] font-mono truncate"
                                style={{ color: "var(--fm-text-subtle)" }}
                              >
                                {entry.parentDir}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td
                        className="py-1.5 px-3 text-right font-mono"
                        style={{ color: "var(--fm-text-muted)" }}
                      >
                        {entry.isDir ? "--" : formatBytes(entry.size)}
                      </td>
                      <td
                        className="py-1.5 px-3 text-right font-mono"
                        style={{ color: "var(--fm-text-subtle)" }}
                      >
                        {entry.isDir || entry.compressedSize === 0
                          ? "--"
                          : formatBytes(entry.compressedSize)}
                      </td>
                      <td
                        className="py-1.5 pl-3 pr-4 text-right font-mono"
                        style={{ color: "var(--fm-text-subtle)" }}
                      >
                        {entry.modifiedStr}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-4 py-2.5 border-t flex items-center justify-between gap-2 text-xs shrink-0"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <span
            className="text-[11px] truncate"
            style={{ color: "var(--fm-text-subtle)" }}
          >
            提示：双击文件夹进入包内目录，双击文件临时解压并用默认应用打开
          </span>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-3.5 py-1.5 rounded-lg border fm-hover disabled:opacity-40 shrink-0"
            style={{ borderColor: "var(--fm-border-strong)" }}
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
