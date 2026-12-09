import {
  Download,
  FileText,
  Folder,
  HardDrive,
  Image as ImageIcon,
  Monitor,
  Music,
  Star,
  Trash2,
  Video,
} from "lucide-react";
import { THIS_PC } from "../lib/api";
import type { DriveInfo, FavoriteItem, QuickFolder } from "../types/explorer";

interface SidebarProps {
  currentPath: string;
  drives: DriveInfo[];
  quickFolders: QuickFolder[];
  favorites: FavoriteItem[];
  onNavigate: (path: string) => void;
  onRemoveFavorite: (path: string) => void;
}

function QuickIcon({ icon }: { icon: string }) {
  switch (icon) {
    case "desktop":
      return <Monitor className="w-4 h-4 shrink-0 text-sky-500" />;
    case "download":
      return <Download className="w-4 h-4 shrink-0 text-emerald-500" />;
    case "doc":
      return <FileText className="w-4 h-4 shrink-0 text-blue-500" />;
    case "image":
      return <ImageIcon className="w-4 h-4 shrink-0 text-teal-500" />;
    case "video":
      return <Video className="w-4 h-4 shrink-0 text-pink-500" />;
    case "music":
      return <Music className="w-4 h-4 shrink-0 text-purple-500" />;
    default:
      return <Folder className="w-4 h-4 shrink-0 text-amber-500" />;
  }
}

export function Sidebar({
  currentPath,
  drives,
  quickFolders,
  favorites,
  onNavigate,
  onRemoveFavorite,
}: SidebarProps) {
  const norm = currentPath.toLowerCase();

  return (
    <aside className="fm-sidebar w-56 shrink-0 hidden md:flex flex-col overflow-y-auto fm-scroll p-2.5 gap-4 select-none">
      {/* Favorites */}
      <div>
        <div
          className="px-2 pb-1.5 text-xs font-semibold flex items-center justify-between"
          style={{ color: "var(--fm-text-subtle)" }}
        >
          <span>收藏夹</span>
          <span className="font-mono font-normal">{favorites.length}</span>
        </div>
        {favorites.length === 0 ? (
          <div
            className="px-2.5 py-1.5 text-xs"
            style={{ color: "var(--fm-text-subtle)" }}
          >
            右键文件夹可加入收藏
          </div>
        ) : (
          <div className="space-y-0.5">
            {favorites.map((fav) => {
              const active = norm === fav.path.toLowerCase();
              return (
                <div
                  key={fav.path}
                  className={`group flex items-center rounded-lg transition ${
                    active ? "fm-active font-medium" : "fm-hover"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onNavigate(fav.path)}
                    title={fav.path}
                    className="flex-1 min-w-0 px-2.5 py-1.5 flex items-center gap-2 text-xs text-left"
                  >
                    <Star className="w-3.5 h-3.5 shrink-0 text-amber-500 fill-amber-400" />
                    <span className="truncate">{fav.label}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveFavorite(fav.path)}
                    title="移除收藏"
                    className="opacity-0 group-hover:opacity-80 hover:opacity-100 p-1 mr-1 rounded fm-hover"
                    style={{ color: "var(--fm-text-subtle)" }}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick Folders */}
      {quickFolders.length > 0 && (
        <div>
          <div
            className="px-2 pb-1.5 text-xs font-semibold"
            style={{ color: "var(--fm-text-subtle)" }}
          >
            快速访问
          </div>
          <div className="space-y-0.5">
            {quickFolders.map((qf) => {
              const active = norm === qf.path.toLowerCase();
              return (
                <button
                  key={qf.path}
                  type="button"
                  onClick={() => onNavigate(qf.path)}
                  title={qf.path}
                  className={`w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-xs text-left transition ${
                    active ? "fm-active font-medium" : "fm-hover"
                  }`}
                >
                  <QuickIcon icon={qf.icon} />
                  <span className="truncate">{qf.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Drives */}
      <div>
        <div
          className="px-2 pb-1.5 text-xs font-semibold"
          style={{ color: "var(--fm-text-subtle)" }}
        >
          此电脑
        </div>
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => onNavigate(THIS_PC)}
            className={`w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-xs text-left transition ${
              currentPath === THIS_PC ? "fm-active font-medium" : "fm-hover"
            }`}
          >
            <Monitor
              className="w-4 h-4 shrink-0"
              style={{ color: "var(--fm-accent)" }}
            />
            <span>此电脑</span>
          </button>

          {drives.map((d) => {
            const pct =
              d.totalBytes > 0
                ? Math.round((d.usedBytes / d.totalBytes) * 100)
                : 0;
            const active = norm === d.path.toLowerCase();
            return (
              <button
                key={d.path}
                type="button"
                onClick={() => onNavigate(d.path)}
                title={`${d.name} (${d.fsType})`}
                className={`w-full px-2.5 py-1.5 rounded-lg text-left transition ${
                  active ? "fm-active font-medium" : "fm-hover"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-2 min-w-0">
                    <HardDrive
                      className="w-4 h-4 shrink-0"
                      style={{ color: "var(--fm-text-muted)" }}
                    />
                    <span className="truncate">{d.name}</span>
                  </span>
                  <span
                    className="text-[11px] font-mono shrink-0"
                    style={{ color: "var(--fm-text-subtle)" }}
                  >
                    {pct}%
                  </span>
                </div>
                <div
                  className="mt-1.5 h-1.5 w-full rounded-full overflow-hidden"
                  style={{ background: "var(--fm-bar-track)" }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${pct}%`,
                      background: pct > 85 ? "#ef4444" : "var(--fm-accent)",
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
