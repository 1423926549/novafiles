import { Folder, HardDrive, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { formatBytes } from "../lib/api";
import type { DriveInfo, FavoriteItem, QuickFolder } from "../types/explorer";

interface ThisPcViewProps {
  drives: DriveInfo[];
  commonFolders: QuickFolder[];
  favorites: FavoriteItem[];
  iconSize?: number;
  onOpenPath: (path: string) => void;
  onDriveContextMenu: (e: React.MouseEvent, drive: DriveInfo) => void;
  onFolderContextMenu: (
    e: React.MouseEvent,
    path: string,
    label: string
  ) => void;
  onOpenCommonFoldersSettings: () => void;
}

export function ThisPcView({
  drives,
  commonFolders,
  favorites,
  iconSize = 16,
  onOpenPath,
  onDriveContextMenu,
  onFolderContextMenu,
  onOpenCommonFoldersSettings,
}: ThisPcViewProps) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const driveIconSize = Math.round(iconSize * 1.4);
  const driveBoxSize = Math.max(36, Math.round(iconSize * 2.35));
  const folderIconSize = Math.round(iconSize * 1.35);

  return (
    <div
      onClick={() => setSelectedKey(null)}
      className="p-4 space-y-6 min-h-full select-none"
    >
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold">
            设备和驱动器 ({drives.length})
          </h2>
          <span
            className="text-xs font-mono"
            style={{ color: "var(--fm-text-subtle)" }}
          >
            单击选中 · 双击打开 · 右键菜单
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {drives.map((d) => {
            const pct =
              d.totalBytes > 0
                ? Math.round((d.usedBytes / d.totalBytes) * 100)
                : 0;
            const key = `drive:${d.path}`;
            const isSelected = selectedKey === key;

            return (
              <button
                key={d.path}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedKey(key);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onOpenPath(d.path);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onOpenPath(d.path);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelectedKey(key);
                  onDriveContextMenu(e, d);
                }}
                className={`fm-surface rounded-xl p-3.5 text-left transition group ${
                  isSelected ? "fm-active fm-pane-ring" : "fm-hover"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        width: `${driveBoxSize}px`,
                        height: `${driveBoxSize}px`,
                        background: "var(--fm-accent-soft)",
                        color: "var(--fm-accent)",
                      }}
                    >
                      <HardDrive size={driveIconSize} />
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-xs truncate">
                        {d.name}
                      </div>
                      <div
                        className="text-xs truncate mt-0.5"
                        style={{ color: "var(--fm-text-subtle)" }}
                      >
                        {d.driveType} · {d.fsType}
                      </div>
                    </div>
                  </div>
                  <span
                    className="text-xs font-mono font-semibold"
                    style={{ color: pct > 85 ? "#ef4444" : "var(--fm-accent)" }}
                  >
                    {pct}%
                  </span>
                </div>

                <div
                  className="mt-3 h-2 w-full rounded-full overflow-hidden"
                  style={{ background: "var(--fm-bar-track)" }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${pct}%`,
                      background:
                        pct > 85
                          ? "#ef4444"
                          : "linear-gradient(90deg, var(--fm-accent), #38bdf8)",
                    }}
                  />
                </div>

                <div
                  className="mt-2 flex items-center justify-between text-xs"
                  style={{ color: "var(--fm-text-muted)" }}
                >
                  <span>{formatBytes(d.freeBytes)} 可用</span>
                  <span className="font-mono">
                    {formatBytes(d.usedBytes)} / {formatBytes(d.totalBytes)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold">
            常用文件夹 ({commonFolders.length})
          </h2>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenCommonFoldersSettings();
            }}
            className="px-2.5 py-1 rounded-lg border fm-hover flex items-center gap-1.5 text-xs transition"
            style={{
              borderColor: "var(--fm-border)",
              color: "var(--fm-text-muted)",
            }}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>自定义</span>
          </button>
        </div>

        {commonFolders.length === 0 ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenCommonFoldersSettings();
            }}
            className="w-full fm-surface fm-hover rounded-xl p-4 border border-dashed text-xs text-center transition"
            style={{
              borderColor: "var(--fm-border-strong)",
              color: "var(--fm-text-subtle)",
            }}
          >
            暂无常用文件夹，点击此处或右上角「自定义」添加常用目录或恢复默认
          </button>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {commonFolders.map((qf) => {
              const key = `qf:${qf.path}`;
              const isSelected = selectedKey === key;
              return (
                <button
                  key={qf.path}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedKey(key);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onOpenPath(qf.path);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") onOpenPath(qf.path);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setSelectedKey(key);
                    onFolderContextMenu(e, qf.path, qf.label);
                  }}
                  className={`fm-surface rounded-xl p-3 text-left transition flex items-center gap-2.5 ${
                    isSelected ? "fm-active fm-pane-ring" : "fm-hover"
                  }`}
                >
                  <Folder
                    size={folderIconSize}
                    className="shrink-0 text-amber-500 fill-amber-400/25"
                  />
                  <div className="min-w-0">
                    <div className="font-medium text-xs truncate">
                      {qf.label}
                    </div>
                    <div
                      className="text-[11px] truncate font-mono"
                      style={{ color: "var(--fm-text-subtle)" }}
                    >
                      {qf.path}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {favorites.length > 0 && (
        <div>
          <h2 className="text-sm font-semibold mb-3">已收藏目录</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {favorites.map((fav) => {
              const key = `fav:${fav.path}`;
              const isSelected = selectedKey === key;
              return (
                <button
                  key={fav.path}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedKey(key);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onOpenPath(fav.path);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") onOpenPath(fav.path);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setSelectedKey(key);
                    onFolderContextMenu(e, fav.path, fav.label);
                  }}
                  className={`fm-surface rounded-xl p-3 text-left transition flex items-center gap-2.5 ${
                    isSelected ? "fm-active fm-pane-ring" : "fm-hover"
                  }`}
                >
                  <Folder
                    size={folderIconSize}
                    className="shrink-0 text-amber-500 fill-amber-400/25"
                  />
                  <div className="min-w-0">
                    <div className="font-medium text-xs truncate">
                      {fav.label}
                    </div>
                    <div
                      className="text-[11px] truncate font-mono"
                      style={{ color: "var(--fm-text-subtle)" }}
                    >
                      {fav.path}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
