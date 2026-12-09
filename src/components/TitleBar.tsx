import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowUpCircle,
  Copy,
  Minus,
  Moon,
  Plus,
  RefreshCw,
  Square,
  Sun,
  Type,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import appIcon from "../assets/app-icon.png";
import type { TabState } from "../types/explorer";
import type { UpdateStatus } from "./UpdateModal";

interface TitleBarProps {
  tabs: TabState[];
  activeTabId: string;
  theme: "light" | "dark";
  updateStatus: UpdateStatus;
  availableVersion: string | null;
  displaySettingsOpen: boolean;
  displayTriggerRef: React.RefObject<HTMLButtonElement | null>;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onNewTab: () => void;
  onToggleTheme: () => void;
  onOpenUpdate: () => void;
  onToggleDisplaySettings: () => void;
}

export function TitleBar({
  tabs,
  activeTabId,
  theme,
  updateStatus,
  availableVersion,
  displaySettingsOpen,
  displayTriggerRef,
  onSelectTab,
  onCloseTab,
  onNewTab,
  onToggleTheme,
  onOpenUpdate,
  onToggleDisplaySettings,
}: TitleBarProps) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let mounted = true;
    (async () => {
      try {
        const win = getCurrentWindow();
        const isMax = await win.isMaximized();
        if (mounted) setMaximized(isMax);
        unlisten = await win.onResized(async () => {
          try {
            const next = await win.isMaximized();
            if (mounted) setMaximized(next);
          } catch {
            // ignore outside tauri
          }
        });
      } catch {
        // ignore outside tauri
      }
    })();
    return () => {
      mounted = false;
      unlisten?.();
    };
  }, []);

  const handleMinimize = async () => {
    try {
      await getCurrentWindow().minimize();
    } catch {
      // ignore outside tauri
    }
  };

  const handleToggleMaximize = async () => {
    try {
      const win = getCurrentWindow();
      await win.toggleMaximize();
      setMaximized(await win.isMaximized());
    } catch {
      // ignore outside tauri
    }
  };

  const handleClose = async () => {
    try {
      await getCurrentWindow().close();
    } catch {
      // ignore outside tauri
    }
  };

  return (
    <header
      data-tauri-drag-region
      className="fm-titlebar h-11 px-3 pt-1.5 flex items-end justify-between gap-2 select-none shrink-0"
    >
      <div
        data-tauri-drag-region
        className="flex items-end gap-2 min-w-0 flex-1 h-full"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-2 pr-2 pb-1.5 shrink-0"
        >
          <img
            src={appIcon}
            alt="NovaFiles"
            className="w-6 h-6 rounded-md object-contain shrink-0"
            data-tauri-drag-region
          />
          <span
            data-tauri-drag-region
            className="font-semibold text-xs tracking-wide"
          >
            NovaFiles
          </span>
        </div>

        <div className="flex items-end gap-1 overflow-x-auto fm-scroll min-w-0 flex-1 h-full">
          {tabs.map((tab) => {
            const active = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                onClick={() => onSelectTab(tab.id)}
                className={`group flex items-center gap-2 px-3 py-1.5 rounded-t-lg text-xs cursor-pointer shrink-0 max-w-[190px] transition ${
                  active ? "font-semibold shadow-sm" : "fm-hover opacity-80"
                }`}
                style={
                  active
                    ? {
                        background: "var(--fm-tab-active)",
                        color: "var(--fm-text)",
                        border: "1px solid var(--fm-border)",
                        borderBottomColor: "transparent",
                      }
                    : { color: "var(--fm-text-muted)" }
                }
              >
                <span className="truncate">{tab.title}</span>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tab.id);
                    }}
                    className="p-0.5 rounded opacity-60 hover:opacity-100 fm-hover shrink-0"
                    title="关闭标签页 (Ctrl+W)"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={onNewTab}
            title="新建标签页 (Ctrl+T)"
            className="p-1.5 mb-1 rounded-md fm-hover shrink-0 transition"
            style={{ color: "var(--fm-text-muted)" }}
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        className="flex items-center gap-1 pb-1.5 shrink-0"
        style={{ color: "var(--fm-text-muted)" }}
      >
        <button
          ref={displayTriggerRef}
          type="button"
          onClick={onToggleDisplaySettings}
          title="字体与图标大小设置"
          className="w-8 h-7 rounded-md fm-hover flex items-center justify-center transition"
          style={
            displaySettingsOpen
              ? {
                  background: "var(--fm-accent-soft)",
                  color: "var(--fm-accent)",
                }
              : undefined
          }
        >
          <Type className="w-3.5 h-3.5" />
        </button>
        {updateStatus === "available" && availableVersion ? (
          <button
            type="button"
            onClick={onOpenUpdate}
            title={`发现新版本 v${availableVersion}，点击更新`}
            className="h-7 px-2 rounded-md flex items-center gap-1 text-[11px] font-medium transition hover:brightness-105"
            style={{
              background: "var(--fm-accent-soft)",
              color: "var(--fm-accent)",
            }}
          >
            <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
            <span>更新 v{availableVersion}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenUpdate}
            title={
              updateStatus === "checking" ||
              updateStatus === "downloading" ||
              updateStatus === "installing"
                ? "正在检查或安装更新..."
                : "检查更新"
            }
            className="w-8 h-7 rounded-md fm-hover flex items-center justify-center transition"
          >
            {updateStatus === "checking" ||
            updateStatus === "downloading" ||
            updateStatus === "installing" ? (
              <RefreshCw
                className="w-3.5 h-3.5 animate-spin"
                style={{ color: "var(--fm-accent)" }}
              />
            ) : (
              <ArrowUpCircle className="w-3.5 h-3.5" />
            )}
          </button>
        )}
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === "light" ? "切换到深色亚克力" : "切换到浅色通透"}
          className="w-8 h-7 rounded-md fm-hover flex items-center justify-center transition"
        >
          {theme === "light" ? (
            <Moon className="w-3.5 h-3.5" />
          ) : (
            <Sun className="w-3.5 h-3.5" />
          )}
        </button>
        <button
          type="button"
          onClick={handleMinimize}
          title="最小化"
          className="w-8 h-7 rounded-md fm-hover flex items-center justify-center transition"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleToggleMaximize}
          title={maximized ? "还原窗口" : "最大化"}
          className="w-8 h-7 rounded-md fm-hover flex items-center justify-center transition"
        >
          {maximized ? (
            <Copy className="w-3 h-3 -scale-x-100" />
          ) : (
            <Square className="w-3 h-3" />
          )}
        </button>
        <button
          type="button"
          onClick={handleClose}
          title="关闭"
          className="w-8 h-7 rounded-md hover:bg-red-500 hover:text-white flex items-center justify-center transition"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
}
