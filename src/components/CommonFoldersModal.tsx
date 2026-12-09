import {
  ArrowDown,
  ArrowUp,
  Check,
  Folder,
  FolderOpen,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api, getFolderTitle, normalizePath, THIS_PC } from "../lib/api";
import type { QuickFolder } from "../types/explorer";

interface CommonFoldersModalProps {
  open: boolean;
  items: QuickFolder[];
  defaultItems: QuickFolder[];
  onClose: () => void;
  onSave: (next: QuickFolder[]) => void;
  onResetDefault: () => void;
}

export function CommonFoldersModal({
  open,
  items,
  defaultItems,
  onClose,
  onSave,
  onResetDefault,
}: CommonFoldersModalProps) {
  const [draft, setDraft] = useState<QuickFolder[]>([]);
  const [newPath, setNewPath] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editPath, setEditPath] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraft(items.map((x) => ({ ...x })));
    setNewPath("");
    setNewLabel("");
    setEditingIndex(null);
    setEditLabel("");
    setEditPath("");
    setError(null);
    setHint(null);
  }, [open, items]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (editingIndex !== null) {
          setEditingIndex(null);
          setError(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, editingIndex, onClose]);

  if (!open) return null;

  const handleBrowseNew = async () => {
    setError(null);
    try {
      const picked = await api.pickFolder("选择常用文件夹");
      if (!picked) return;
      const norm = normalizePath(picked);
      setNewPath(norm);
      if (!newLabel.trim()) {
        setNewLabel(getFolderTitle(norm));
      }
      setHint(null);
    } catch (err) {
      setError(`打开文件夹选择框失败: ${String(err)}`);
    }
  };

  const handleAdd = async () => {
    const raw = newPath.trim();
    if (!raw) {
      setError("请输入或选择一个文件夹路径");
      return;
    }
    const norm = normalizePath(raw);
    if (norm === THIS_PC) {
      setError("不能添加「此电脑」本身作为常用文件夹");
      return;
    }
    if (draft.some((x) => x.path.toLowerCase() === norm.toLowerCase())) {
      setError("该目录已在常用文件夹列表中");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const exists = await api.dirExists(norm);
      if (!exists) {
        setError(`目录不存在或无法访问: ${norm}`);
        return;
      }
      const label = newLabel.trim() || getFolderTitle(norm);
      setDraft((prev) => [...prev, { label, path: norm, icon: "folder" }]);
      setNewPath("");
      setNewLabel("");
      setHint(null);
    } catch (err) {
      setError(`校验目录失败: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draft.length) return;
    setDraft((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
    if (editingIndex === index) {
      setEditingIndex(target);
    } else if (editingIndex === target) {
      setEditingIndex(index);
    }
    setHint(null);
  };

  const handleRemove = (index: number) => {
    setDraft((prev) => prev.filter((_, idx) => idx !== index));
    if (editingIndex === index) {
      setEditingIndex(null);
    } else if (editingIndex !== null && editingIndex > index) {
      setEditingIndex(editingIndex - 1);
    }
    setError(null);
    setHint(null);
  };

  const startEditRow = (index: number) => {
    const item = draft[index];
    setEditingIndex(index);
    setEditLabel(item.label);
    setEditPath(item.path);
    setError(null);
  };

  const handleBrowseEditRow = async () => {
    setError(null);
    try {
      const picked = await api.pickFolder("重新选择文件夹");
      if (!picked) return;
      const norm = normalizePath(picked);
      setEditPath(norm);
      if (!editLabel.trim()) {
        setEditLabel(getFolderTitle(norm));
      }
    } catch (err) {
      setError(`打开文件夹选择框失败: ${String(err)}`);
    }
  };

  const saveEditRow = async (index: number) => {
    const raw = editPath.trim();
    if (!raw) {
      setError("路径不能为空");
      return;
    }
    const norm = normalizePath(raw);
    if (norm === THIS_PC) {
      setError("不能将「此电脑」设为常用文件夹");
      return;
    }
    if (
      draft.some(
        (x, idx) => idx !== index && x.path.toLowerCase() === norm.toLowerCase()
      )
    ) {
      setError("列表中已存在相同路径的目录");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const exists = await api.dirExists(norm);
      if (!exists) {
        setError(`目录不存在或无法访问: ${norm}`);
        return;
      }
      const nextLabel = editLabel.trim() || getFolderTitle(norm);
      setDraft((prev) =>
        prev.map((item, idx) =>
          idx === index
            ? {
                ...item,
                label: nextLabel,
                path: norm,
              }
            : item
        )
      );
      setEditingIndex(null);
      setHint(null);
    } catch (err) {
      setError(`校验目录失败: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreDefaults = () => {
    setDraft(defaultItems.map((x) => ({ ...x })));
    setEditingIndex(null);
    setError(null);
    setHint(`已载入系统默认 ${defaultItems.length} 项，点击「保存」生效`);
  };

  const matchesDefaults =
    draft.length === defaultItems.length &&
    draft.every(
      (item, idx) =>
        item.path.toLowerCase() === defaultItems[idx].path.toLowerCase() &&
        item.label === defaultItems[idx].label &&
        item.icon === defaultItems[idx].icon
    );

  const handleSaveAll = () => {
    if (matchesDefaults) {
      onResetDefault();
    } else {
      onSave(draft);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3">
      <div className="fm-surface-solid w-full max-w-2xl rounded-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div
          className="px-4 py-3 border-b flex items-center justify-between"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <div>
            <h3 className="font-semibold text-sm">自定义常用文件夹</h3>
            <p
              className="text-xs mt-0.5"
              style={{ color: "var(--fm-text-muted)" }}
            >
              仅作用于「此电脑」页面，不影响左侧「快速访问」
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg fm-hover"
            title="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto fm-scroll text-xs">
          {/* Add folder bar */}
          <div
            className="p-3 rounded-xl border space-y-2.5"
            style={{
              borderColor: "var(--fm-border)",
              background: "var(--fm-window-bg)",
            }}
          >
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="flex-1 flex items-center gap-1.5 min-w-0">
                <input
                  type="text"
                  value={newPath}
                  onChange={(e) => {
                    setNewPath(e.target.value);
                    setError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAdd();
                    }
                  }}
                  placeholder="输入路径如 D:\Projects，或点击右侧浏览..."
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border bg-transparent outline-none font-mono"
                  style={{ borderColor: "var(--fm-border-strong)" }}
                />
                <button
                  type="button"
                  onClick={handleBrowseNew}
                  disabled={busy}
                  className="h-8 px-2.5 rounded-lg border fm-hover flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                  style={{ borderColor: "var(--fm-border-strong)" }}
                >
                  <FolderOpen className="w-3.5 h-3.5 text-amber-500" />
                  <span>浏览...</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAdd();
                  }
                }}
                placeholder="显示名称（留空自动使用文件夹名）"
                className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border bg-transparent outline-none"
                style={{ borderColor: "var(--fm-border-strong)" }}
              />
              <button
                type="button"
                onClick={handleAdd}
                disabled={busy || !newPath.trim()}
                className="h-8 px-3.5 rounded-lg fm-btn-primary font-medium flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-45"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>添加</span>
              </button>
            </div>
          </div>

          {error && (
            <div className="px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/25 text-red-500">
              {error}
            </div>
          )}

          {hint && !error && (
            <div
              className="px-3 py-2 rounded-lg border"
              style={{
                borderColor: "var(--fm-accent)",
                background: "var(--fm-accent-soft)",
                color: "var(--fm-accent)",
              }}
            >
              {hint}
            </div>
          )}

          {/* List */}
          <div>
            <div
              className="flex items-center justify-between mb-1.5"
              style={{ color: "var(--fm-text-muted)" }}
            >
              <span>当前列表 ({draft.length})</span>
              <span>支持调整显示顺序与名称</span>
            </div>

            <div
              className="border rounded-xl overflow-hidden max-h-[42vh] overflow-y-auto fm-scroll divide-y"
              style={{ borderColor: "var(--fm-border)" }}
            >
              {draft.length === 0 ? (
                <div
                  className="px-4 py-8 text-center"
                  style={{ color: "var(--fm-text-subtle)" }}
                >
                  列表为空。请在上方添加文件夹，或点击左下角「恢复默认」。
                </div>
              ) : (
                draft.map((item, idx) => {
                  const isEditing = editingIndex === idx;
                  return (
                    <div
                      key={`${item.path}-${idx}`}
                      className="px-3 py-2 flex items-center gap-2.5"
                      style={{ borderColor: "var(--fm-border)" }}
                    >
                      <Folder className="w-4 h-4 shrink-0 text-amber-500 fill-amber-400/25" />

                      {isEditing ? (
                        <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={editLabel}
                            onChange={(e) => setEditLabel(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                saveEditRow(idx);
                              }
                            }}
                            placeholder="显示名称"
                            className="h-7 px-2 rounded border bg-transparent outline-none text-xs"
                            style={{ borderColor: "var(--fm-accent)" }}
                          />
                          <div className="flex items-center gap-1 min-w-0">
                            <input
                              type="text"
                              value={editPath}
                              onChange={(e) => setEditPath(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  saveEditRow(idx);
                                }
                              }}
                              placeholder="文件夹路径"
                              className="flex-1 min-w-0 h-7 px-2 rounded border bg-transparent outline-none text-xs font-mono"
                              style={{ borderColor: "var(--fm-accent)" }}
                            />
                            <button
                              type="button"
                              onClick={handleBrowseEditRow}
                              disabled={busy}
                              title="浏览文件夹"
                              className="h-7 px-2 rounded border fm-hover shrink-0"
                              style={{ borderColor: "var(--fm-border-strong)" }}
                            >
                              <FolderOpen className="w-3.5 h-3.5 text-amber-500" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex-1 min-w-0">
                          <div className="font-medium truncate">{item.label}</div>
                          <div
                            className="text-[11px] font-mono truncate"
                            style={{ color: "var(--fm-text-subtle)" }}
                          >
                            {item.path}
                          </div>
                        </div>
                      )}

                      <div className="flex items-center gap-0.5 shrink-0">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => saveEditRow(idx)}
                              disabled={busy}
                              title="确认修改"
                              className="p-1.5 rounded-lg fm-hover text-emerald-500"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingIndex(null);
                                setError(null);
                              }}
                              title="取消修改"
                              className="p-1.5 rounded-lg fm-hover"
                              style={{ color: "var(--fm-text-muted)" }}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleMove(idx, -1)}
                              disabled={idx === 0}
                              title="上移"
                              className="p-1.5 rounded-lg fm-hover disabled:opacity-30"
                              style={{ color: "var(--fm-text-muted)" }}
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMove(idx, 1)}
                              disabled={idx === draft.length - 1}
                              title="下移"
                              className="p-1.5 rounded-lg fm-hover disabled:opacity-30"
                              style={{ color: "var(--fm-text-muted)" }}
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditRow(idx)}
                              title="编辑名称或路径"
                              className="p-1.5 rounded-lg fm-hover"
                              style={{ color: "var(--fm-text-muted)" }}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemove(idx)}
                              title="移除"
                              className="p-1.5 rounded-lg hover:bg-red-500/12 text-red-500"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div
          className="px-4 py-3 border-t flex items-center justify-between gap-2 text-xs"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <button
            type="button"
            onClick={handleRestoreDefaults}
            className="px-3 py-1.5 rounded-lg border fm-hover flex items-center gap-1.5"
            style={{ borderColor: "var(--fm-border-strong)" }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>恢复默认</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border fm-hover"
              style={{ borderColor: "var(--fm-border-strong)" }}
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={busy || editingIndex !== null}
              className="px-4 py-1.5 rounded-lg fm-btn-primary font-medium disabled:opacity-45"
            >
              保存
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
