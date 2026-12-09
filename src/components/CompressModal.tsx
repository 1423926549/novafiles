import { FolderOpen, Loader2, PackagePlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  api,
  getArchiveStem,
  getFolderTitle,
  normalizePath,
  suggestUniqueName,
} from "../lib/api";
import { EntryIcon } from "../lib/fileIcons";
import type {
  ArchiveFormat,
  ArchiveOpResult,
  FileEntry,
} from "../types/explorer";

interface CompressModalProps {
  open: boolean;
  sources: FileEntry[];
  defaultDir: string;
  existingNames: string[];
  onClose: () => void;
  onCompressed: (res: ArchiveOpResult) => void;
}

const FORMAT_OPTIONS: Array<{
  id: ArchiveFormat;
  label: string;
  desc: string;
}> = [
  { id: "zip", label: ".zip", desc: "通用兼容（Windows / macOS / Linux）" },
  { id: "tar.gz", label: ".tar.gz", desc: "Gzip 高压缩归档" },
  { id: "tar", label: ".tar", desc: "无压缩快速打包" },
];

function replaceArchiveExt(name: string, nextFmt: ArchiveFormat): string {
  const lower = name.toLowerCase();
  for (const ext of [".tar.gz", ".zip", ".tar"]) {
    if (lower.endsWith(ext)) {
      return `${name.slice(0, -ext.length)}.${nextFmt}`;
    }
  }
  return `${name}.${nextFmt}`;
}

export function CompressModal({
  open,
  sources,
  defaultDir,
  existingNames,
  onClose,
  onCompressed,
}: CompressModalProps) {
  const [format, setFormat] = useState<ArchiveFormat>("zip");
  const [archiveName, setArchiveName] = useState("");
  const [destDir, setDestDir] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const baseStem =
      sources.length === 1
        ? sources[0].isDir
          ? sources[0].name
          : getArchiveStem(sources[0].name)
        : getFolderTitle(defaultDir) || "归档";
    const initialFmt: ArchiveFormat = "zip";
    setFormat(initialFmt);
    setArchiveName(suggestUniqueName(`${baseStem}.${initialFmt}`, existingNames));
    setDestDir(defaultDir);
    setError(null);
  }, [open, sources, defaultDir, existingNames]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, submitting, onClose]);

  if (!open || sources.length === 0) return null;

  const handleFormatChange = (nextFmt: ArchiveFormat) => {
    setFormat(nextFmt);
    setArchiveName((prev) => replaceArchiveExt(prev.trim() || "archive", nextFmt));
    setError(null);
  };

  const handleBrowseDir = async () => {
    setError(null);
    try {
      const picked = await api.pickFolder("选择保存压缩包的目录");
      if (picked) setDestDir(normalizePath(picked));
    } catch (err) {
      setError(`选择保存目录失败: ${String(err)}`);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (submitting) return;
    const cleanDir = normalizePath(destDir);
    let cleanName = archiveName.trim();
    if (!cleanName) {
      setError("请输入压缩包文件名");
      return;
    }
    if (!cleanDir || cleanDir === "__THIS_PC__") {
      setError("请选择有效的保存目录");
      return;
    }
    if (!cleanName.toLowerCase().endsWith(`.${format}`)) {
      cleanName = `${cleanName}.${format}`;
    }

    const fullOut = `${cleanDir.replace(/\\+$/, "")}\\${cleanName}`;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.compressEntries(
        sources.map((s) => s.path),
        fullOut,
        format
      );
      onCompressed(res);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3">
      <form
        onSubmit={handleSubmit}
        className="fm-surface-solid w-full max-w-lg rounded-2xl overflow-hidden flex flex-col"
      >
        <div
          className="px-4 py-3 border-b flex items-center justify-between"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <div className="flex items-center gap-2">
            <PackagePlus
              className="w-4 h-4"
              style={{ color: "var(--fm-accent)" }}
            />
            <div>
              <h3 className="font-semibold text-sm">添加到压缩包</h3>
              <p
                className="text-xs mt-0.5"
                style={{ color: "var(--fm-text-muted)" }}
              >
                已选 {sources.length} 个文件或文件夹
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1.5 rounded-lg fm-hover disabled:opacity-35"
            title="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs">
          {/* Format selector */}
          <div className="space-y-1.5">
            <span style={{ color: "var(--fm-text-muted)" }}>压缩格式</span>
            <div className="grid grid-cols-3 gap-2">
              {FORMAT_OPTIONS.map((opt) => {
                const active = format === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleFormatChange(opt.id)}
                    className={`p-2 rounded-xl border text-left transition ${
                      active ? "" : "fm-hover"
                    }`}
                    style={
                      active
                        ? {
                            borderColor: "var(--fm-accent)",
                            background: "var(--fm-accent-soft)",
                          }
                        : { borderColor: "var(--fm-border)" }
                    }
                  >
                    <div
                      className="font-mono font-semibold"
                      style={active ? { color: "var(--fm-accent)" } : undefined}
                    >
                      {opt.label}
                    </div>
                    <div
                      className="text-[11px] mt-0.5 truncate"
                      style={{ color: "var(--fm-text-subtle)" }}
                      title={opt.desc}
                    >
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Archive file name */}
          <label className="space-y-1.5 block">
            <span style={{ color: "var(--fm-text-muted)" }}>压缩包名称</span>
            <input
              type="text"
              value={archiveName}
              onChange={(e) => setArchiveName(e.target.value)}
              className="w-full h-8 px-2.5 rounded-lg border bg-transparent outline-none font-mono"
              style={{ borderColor: "var(--fm-border-strong)" }}
            />
          </label>

          {/* Output folder */}
          <div className="space-y-1.5">
            <span style={{ color: "var(--fm-text-muted)" }}>保存位置</span>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={destDir}
                onChange={(e) => setDestDir(e.target.value)}
                className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border bg-transparent outline-none font-mono"
                style={{ borderColor: "var(--fm-border-strong)" }}
              />
              <button
                type="button"
                onClick={handleBrowseDir}
                disabled={submitting}
                className="h-8 px-2.5 rounded-lg border fm-hover flex items-center gap-1.5 shrink-0"
                style={{ borderColor: "var(--fm-border-strong)" }}
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-500" />
                <span>浏览...</span>
              </button>
            </div>
          </div>

          {/* Selected sources preview */}
          <div className="space-y-1">
            <span style={{ color: "var(--fm-text-muted)" }}>待打包项目</span>
            <div
              className="max-h-28 overflow-y-auto fm-scroll rounded-xl border p-2 space-y-1"
              style={{
                borderColor: "var(--fm-border)",
                background: "var(--fm-window-bg)",
              }}
            >
              {sources.map((s) => (
                <div key={s.path} className="flex items-center gap-2 truncate">
                  <EntryIcon kind={s.kind} className="w-3.5 h-3.5" />
                  <span className="truncate">{s.name}</span>
                </div>
              ))}
            </div>
          </div>

          {error && (
            <div className="px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/25 text-red-500 break-words">
              {error}
            </div>
          )}
        </div>

        <div
          className="px-4 py-3 border-t flex items-center justify-end gap-2 text-xs"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-3.5 py-1.5 rounded-lg border fm-hover disabled:opacity-40"
            style={{ borderColor: "var(--fm-border-strong)" }}
          >
            取消
          </button>
          <button
            type="submit"
            disabled={submitting || !archiveName.trim()}
            className="px-4 py-1.5 rounded-lg fm-btn-primary font-medium flex items-center gap-1.5 disabled:opacity-45"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{submitting ? "正在压缩..." : "开始压缩"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
