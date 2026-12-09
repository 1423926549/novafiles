import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatBytes } from "../lib/api";
import type { DriveInfo, FavoriteItem, FileEntry, QuickFolder } from "../types/explorer";

export interface PaletteCommand {
  id: string;
  label: string;
  hint: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  commands: PaletteCommand[];
  drives: DriveInfo[];
  quickFolders: QuickFolder[];
  favorites: FavoriteItem[];
  currentEntries: FileEntry[];
  onClose: () => void;
  onNavigate: (path: string) => void;
  onOpenEntry: (entry: FileEntry) => void;
}

export function CommandPalette({
  open,
  commands,
  drives,
  quickFolders,
  favorites,
  currentEntries,
  onClose,
  onNavigate,
  onOpenEntry,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 15);
    }
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: Array<{ key: string; label: string; hint: string; run: () => void }> = [];

    for (const c of commands) {
      if (!q || c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q)) {
        list.push({ key: `cmd-${c.id}`, label: c.label, hint: c.hint, run: c.run });
      }
    }

    for (const f of favorites) {
      if (!q || f.label.toLowerCase().includes(q) || f.path.toLowerCase().includes(q)) {
        list.push({
          key: `fav-${f.path}`,
          label: `跳转收藏: ${f.label}`,
          hint: f.path,
          run: () => onNavigate(f.path),
        });
      }
    }

    for (const d of drives) {
      if (!q || d.name.toLowerCase().includes(q) || d.path.toLowerCase().includes(q)) {
        list.push({
          key: `drv-${d.path}`,
          label: `打开磁盘: ${d.name}`,
          hint: d.path,
          run: () => onNavigate(d.path),
        });
      }
    }

    for (const qf of quickFolders) {
      if (!q || qf.label.toLowerCase().includes(q)) {
        list.push({
          key: `qf-${qf.path}`,
          label: `打开: ${qf.label}`,
          hint: qf.path,
          run: () => onNavigate(qf.path),
        });
      }
    }

    if (q) {
      for (const e of currentEntries) {
        if (e.name.toLowerCase().includes(q)) {
          list.push({
            key: `cur-${e.path}`,
            label: e.name,
            hint: e.isDir ? "文件夹" : formatBytes(e.size),
            run: () => onOpenEntry(e),
          });
          if (list.length >= 24) break;
        }
      }
    }

    return list.slice(0, 24);
  }, [query, commands, favorites, drives, quickFolders, currentEntries, onNavigate, onOpenEntry]);

  if (!open) return null;

  return (
    <div
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-16 p-3"
    >
      <div className="fm-surface-solid w-full max-w-xl rounded-2xl overflow-hidden">
        <div
          className="px-3.5 py-2.5 border-b flex items-center gap-2.5"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <Search
            className="w-4 h-4 shrink-0"
            style={{ color: "var(--fm-accent)" }}
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "Enter" && results.length > 0) {
                onClose();
                results[0].run();
              }
            }}
            placeholder="输入命令、磁盘、收藏目录或当前文件名..."
            className="flex-1 bg-transparent outline-none text-sm"
          />
          <span className="fm-kbd">Esc</span>
        </div>

        <div className="max-h-80 overflow-y-auto fm-scroll p-1.5 text-xs space-y-0.5">
          {results.length === 0 ? (
            <div
              className="p-6 text-center"
              style={{ color: "var(--fm-text-subtle)" }}
            >
              没有匹配的命令或项目
            </div>
          ) : (
            results.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  onClose();
                  item.run();
                }}
                className="w-full px-3 py-2 rounded-lg fm-hover flex items-center justify-between text-left transition"
              >
                <span className="truncate">{item.label}</span>
                <span
                  className="font-mono shrink-0 ml-2 truncate max-w-[200px]"
                  style={{ color: "var(--fm-text-subtle)" }}
                >
                  {item.hint}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
