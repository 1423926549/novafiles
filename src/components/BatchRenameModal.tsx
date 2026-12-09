import { X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import type { FileEntry } from "../types/explorer";

interface BatchRenameModalProps {
  open: boolean;
  targets: FileEntry[];
  onClose: () => void;
  onApplied: (count: number, errors: string[]) => void;
}

export function BatchRenameModal({
  open,
  targets,
  onClose,
  onApplied,
}: BatchRenameModalProps) {
  const [findStr, setFindStr] = useState("");
  const [replaceStr, setReplaceStr] = useState("");
  const [prefix, setPrefix] = useState("");
  const [suffix, setSuffix] = useState("");
  const [useSeq, setUseSeq] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const previews = useMemo(() => {
    return targets.map((entry, idx) => {
      const dotIdx = entry.isDir ? -1 : entry.name.lastIndexOf(".");
      const hasExt = dotIdx > 0;
      let base = hasExt ? entry.name.slice(0, dotIdx) : entry.name;
      const ext = hasExt ? entry.name.slice(dotIdx) : "";

      if (findStr) {
        base = base.split(findStr).join(replaceStr);
      }
      base = prefix + base + suffix;
      if (useSeq) {
        base += `_${String(idx + 1).padStart(3, "0")}`;
      }
      const nextName = base + ext;
      return { entry, nextName, changed: nextName !== entry.name };
    });
  }, [targets, findStr, replaceStr, prefix, suffix, useSeq]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleApply = async () => {
    setSubmitting(true);
    try {
      const pairs = previews
        .filter((p) => p.changed)
        .map((p) => ({ oldPath: p.entry.path, newName: p.nextName }));
      const res = await api.batchRename(pairs);
      onApplied(res.renamedCount, res.errors);
      onClose();
    } catch (err) {
      onApplied(0, [String(err)]);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3">
      <div className="fm-surface-solid w-full max-w-2xl rounded-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div
          className="px-4 py-3 border-b flex items-center justify-between"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <div>
            <h3 className="font-semibold text-sm">批量重命名</h3>
            <p
              className="text-xs mt-0.5"
              style={{ color: "var(--fm-text-muted)" }}
            >
              将对 {targets.length} 个选中项目应用以下规则
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg fm-hover"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto fm-scroll text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span style={{ color: "var(--fm-text-muted)" }}>查找文本</span>
              <input
                type="text"
                value={findStr}
                onChange={(e) => setFindStr(e.target.value)}
                placeholder="例如: IMG_ 或 old"
                className="w-full h-8 px-2.5 rounded-lg border bg-transparent outline-none"
                style={{ borderColor: "var(--fm-border-strong)" }}
              />
            </label>
            <label className="space-y-1 block">
              <span style={{ color: "var(--fm-text-muted)" }}>替换为</span>
              <input
                type="text"
                value={replaceStr}
                onChange={(e) => setReplaceStr(e.target.value)}
                placeholder="留空则删除匹配"
                className="w-full h-8 px-2.5 rounded-lg border bg-transparent outline-none"
                style={{ borderColor: "var(--fm-border-strong)" }}
              />
            </label>
            <label className="space-y-1 block">
              <span style={{ color: "var(--fm-text-muted)" }}>添加前缀</span>
              <input
                type="text"
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                placeholder="例如: 2026_"
                className="w-full h-8 px-2.5 rounded-lg border bg-transparent outline-none"
                style={{ borderColor: "var(--fm-border-strong)" }}
              />
            </label>
            <label className="space-y-1 block">
              <span style={{ color: "var(--fm-text-muted)" }}>
                添加后缀（扩展名前）
              </span>
              <input
                type="text"
                value={suffix}
                onChange={(e) => setSuffix(e.target.value)}
                placeholder="例如: _v2"
                className="w-full h-8 px-2.5 rounded-lg border bg-transparent outline-none"
                style={{ borderColor: "var(--fm-border-strong)" }}
              />
            </label>
          </div>

          <label className="flex items-center gap-2 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={useSeq}
              onChange={(e) => setUseSeq(e.target.checked)}
              className="rounded"
            />
            <span>追加三位递增序号 (_001, _002...)</span>
          </label>

          <div
            className="border rounded-xl overflow-hidden"
            style={{ borderColor: "var(--fm-border)" }}
          >
            <div
              className="grid grid-cols-2 px-3 py-2 font-semibold border-b"
              style={{
                borderColor: "var(--fm-border)",
                background: "var(--fm-bar-track)",
              }}
            >
              <span>原名称</span>
              <span>重命名预览</span>
            </div>
            <div
              className="max-h-52 overflow-y-auto fm-scroll divide-y"
              style={{ borderColor: "var(--fm-border)" }}
            >
              {previews.map((p) => (
                <div
                  key={p.entry.path}
                  className="grid grid-cols-2 px-3 py-2 items-center gap-2"
                >
                  <span
                    className="truncate"
                    style={{ color: "var(--fm-text-muted)" }}
                  >
                    {p.entry.name}
                  </span>
                  <span
                    className="truncate font-medium"
                    style={{
                      color: p.changed ? "var(--fm-accent)" : "var(--fm-text)",
                    }}
                  >
                    {p.nextName}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div
          className="px-4 py-3 border-t flex items-center justify-end gap-2 text-xs"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg border fm-hover"
            style={{ borderColor: "var(--fm-border)" }}
          >
            取消
          </button>
          <button
            type="button"
            disabled={submitting || previews.every((p) => !p.changed)}
            onClick={handleApply}
            className="px-4 py-1.5 rounded-lg fm-btn-primary font-medium disabled:opacity-45"
          >
            {submitting ? "应用中..." : "应用重命名"}
          </button>
        </div>
      </div>
    </div>
  );
}
