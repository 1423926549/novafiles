import {
  ArrowRightLeft,
  Check,
  ChevronRight,
  ClipboardPaste,
  Columns2,
  Copy,
  ExternalLink,
  Eye,
  FileArchive,
  FilePlus2,
  FolderDown,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  HardDrive,
  LayoutGrid,
  Link,
  List,
  ListChecks,
  PackagePlus,
  Pencil,
  PieChart,
  Pin,
  RefreshCw,
  Rows3,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Star,
  Terminal,
  Trash2,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  api,
  getArchiveStem,
  isArchiveFile,
  NEW_FILE_PRESETS,
} from "../lib/api";
import {
  getBuiltinCategory,
  getFileExtensionKey,
  isSameOpenTarget,
  resolveOpenTarget,
} from "../lib/builtinFormats";
import type {
  DriveInfo,
  FileEntry,
  OpenTarget,
  OpenWithApp,
  OpenWithPreferences,
  SortDir,
  SortField,
  ViewMode,
} from "../types/explorer";

export type ContextMenuState =
  | {
      kind: "entry";
      x: number;
      y: number;
      entry: FileEntry;
    }
  | {
      kind: "drive";
      x: number;
      y: number;
      drive: DriveInfo;
    }
  | {
      kind: "background";
      x: number;
      y: number;
      path: string;
      isThisPc: boolean;
      viewMode: ViewMode;
      sortBy: SortField;
      sortDir: SortDir;
    };

interface ContextMenuProps {
  menu: ContextMenuState | null;
  hasClipboard: boolean;
  splitMode: boolean;
  showHidden: boolean;
  isFavorite: boolean;
  isCommonFolder: boolean;
  openWithPrefs: OpenWithPreferences;
  onClose: () => void;
  onAction: (action: string, menu: ContextMenuState) => void;
  onOpenWithApp: (entry: FileEntry, app: OpenWithApp) => void;
  onOpenBuiltin: (entry: FileEntry) => void;
  onSetDefaultOpenTarget: (extKey: string, target: OpenTarget) => void;
  onOpenWithSettings: () => void;
}

export function ContextMenu({
  menu,
  hasClipboard,
  splitMode,
  showHidden,
  isFavorite,
  isCommonFolder,
  openWithPrefs,
  onClose,
  onAction,
  onOpenWithApp,
  onOpenBuiltin,
  onSetDefaultOpenTarget,
  onOpenWithSettings,
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [newSubOpen, setNewSubOpen] = useState(false);
  const [openWithSubOpen, setOpenWithSubOpen] = useState(false);
  const [openWithApps, setOpenWithApps] = useState<OpenWithApp[]>([]);
  const [openWithLoading, setOpenWithLoading] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number }>({
    left: 0,
    top: 0,
  });

  useLayoutEffect(() => {
    setNewSubOpen(false);
    setOpenWithSubOpen(false);
  }, [menu]);

  useEffect(() => {
    if (!menu || menu.kind !== "entry" || menu.entry.isDir) {
      setOpenWithApps([]);
      setOpenWithLoading(false);
      return;
    }
    let cancelled = false;
    setOpenWithLoading(true);
    api
      .listOpenWithApps(menu.entry.path)
      .then((list) => {
        if (!cancelled) setOpenWithApps(list);
      })
      .catch(() => {
        if (!cancelled) setOpenWithApps([]);
      })
      .finally(() => {
        if (!cancelled) setOpenWithLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [menu]);

  // Guaranteed dismiss on outside pointerdown (capture phase beats stopPropagation),
  // window blur, resize, or wheel outside the menu.
  useLayoutEffect(() => {
    if (!menu) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleWheel = (e: WheelEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleBlurOrResize = () => onClose();

    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("wheel", handleWheel, true);
    window.addEventListener("blur", handleBlurOrResize);
    window.addEventListener("resize", handleBlurOrResize);

    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("wheel", handleWheel, true);
      window.removeEventListener("blur", handleBlurOrResize);
      window.removeEventListener("resize", handleBlurOrResize);
    };
  }, [menu, onClose]);

  // Clamp coordinates cleanly inside viewport after measuring actual menu size
  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    if (!el) {
      setPos({ left: menu.x, top: menu.y });
      return;
    }
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    setPos({
      left: Math.max(8, Math.min(menu.x, maxLeft)),
      top: Math.max(8, Math.min(menu.y, maxTop)),
    });
  }, [menu]);

  if (!menu) return null;

  const flipSubLeft =
    pos.left + (menuRef.current?.offsetWidth ?? 216) + 268 > window.innerWidth;

  const trigger = (action: string) => {
    onClose();
    onAction(action, menu);
  };

  if (menu.kind === "entry") {
    const { entry } = menu;
    const isArchive = isArchiveFile(entry);
    const archiveStem = isArchive ? getArchiveStem(entry.name) : "";
    const builtinCat = getBuiltinCategory(entry);
    const extKey = getFileExtensionKey(entry);
    const resolvedTarget = resolveOpenTarget(entry, openWithPrefs);

    const primaryLabel = entry.isDir
      ? "打开"
      : resolvedTarget.mode === "builtin"
      ? builtinCat === "archive"
        ? "查看压缩包内容"
        : builtinCat === "text" ||
          builtinCat === "markdown" ||
          builtinCat === "table"
        ? "内置查看 / 编辑"
        : "内置打开"
      : resolvedTarget.mode === "app"
      ? `用 ${resolvedTarget.appName} 打开`
      : "默认程序打开";

    const primaryIcon = entry.isDir ? (
      <FolderOpen className="w-4 h-4 text-amber-500" />
    ) : resolvedTarget.mode === "builtin" ? (
      isArchive ? (
        <FileArchive className="w-4 h-4 text-orange-500" />
      ) : (
        <Sparkles className="w-4 h-4 text-sky-500" />
      )
    ) : (
      <ExternalLink className="w-4 h-4 text-sky-500" />
    );

    const rows: Array<
      | { sep: true }
      | {
          id: string;
          label: string;
          kbd?: string;
          icon: React.ReactNode;
          danger?: boolean;
        }
    > = [
      {
        id: "open",
        label: primaryLabel,
        kbd: "Enter",
        icon: primaryIcon,
      },
      ...(!entry.isDir && resolvedTarget.mode === "builtin"
        ? [
            {
              id: "open-default",
              label: "用系统默认程序打开",
              icon: <ExternalLink className="w-4 h-4 text-sky-500" />,
            },
          ]
        : !entry.isDir && builtinCat
        ? [
            {
              id: "open-builtin",
              label: isArchive ? "查看压缩包内容" : "用 NovaFiles 内置打开",
              icon: <Sparkles className="w-4 h-4 text-sky-500" />,
            },
          ]
        : []),
      ...(entry.isDir
        ? [
            {
              id: "newtab",
              label: "在新标签页中打开",
              icon: <Sparkles className="w-4 h-4 text-indigo-500" />,
            },
          ]
        : []),
      {
        id: "preview",
        label: "快速预览",
        kbd: "Space",
        icon: <Eye className="w-4 h-4" />,
      },
      {
        id: "terminal",
        label: "在终端中打开",
        icon: <Terminal className="w-4 h-4" />,
      },
      {
        id: "reveal",
        label: "在资源管理器中显示",
        icon: <FolderSearch className="w-4 h-4" />,
      },
      ...(splitMode
        ? [
            { sep: true as const },
            {
              id: "move-other",
              label: "移动到另一栏",
              icon: <ArrowRightLeft className="w-4 h-4 text-sky-500" />,
            },
            {
              id: "copy-other",
              label: "复制到另一栏",
              icon: <Copy className="w-4 h-4" />,
            },
          ]
        : []),
      { sep: true },
      ...(isArchive
        ? [
            {
              id: "extract-here",
              label: "解压到当前文件夹",
              icon: <FolderDown className="w-4 h-4 text-emerald-500" />,
            },
            {
              id: "extract-folder",
              label: `解压到 "${archiveStem}\\"`,
              icon: <FolderDown className="w-4 h-4 text-sky-500" />,
            },
            {
              id: "extract-to",
              label: "解压到指定目录...",
              icon: <FolderOpen className="w-4 h-4" />,
            },
            { sep: true as const },
          ]
        : []),
      {
        id: "compress-dialog",
        label: "添加到压缩包...",
        icon: <PackagePlus className="w-4 h-4 text-orange-500" />,
      },
      {
        id: "compress-zip-quick",
        label: "快速压缩为 .zip",
        icon: <FileArchive className="w-4 h-4 text-amber-500" />,
      },
      { sep: true },
      {
        id: "batch-rename",
        label: "批量重命名...",
        icon: <ListChecks className="w-4 h-4" />,
      },
      ...(entry.isDir
        ? [
            {
              id: "favorite",
              label: isFavorite ? "从收藏夹移除" : "固定到收藏夹",
              icon: (
                <Star
                  className={`w-4 h-4 ${
                    isFavorite ? "text-amber-500 fill-amber-400" : ""
                  }`}
                />
              ),
            },
            {
              id: "common-folder",
              label: isCommonFolder ? "从常用文件夹移除" : "添加到常用文件夹",
              icon: (
                <Pin
                  className={`w-4 h-4 ${
                    isCommonFolder ? "text-sky-500 fill-sky-400/30" : ""
                  }`}
                />
              ),
            },
          ]
        : []),
      {
        id: "copypath",
        label: "复制文件地址",
        icon: <Link className="w-4 h-4" />,
      },
      { sep: true },
      {
        id: "delete-permanent",
        label: "彻底删除",
        kbd: "Shift+Del",
        icon: <Trash2 className="w-4 h-4 text-red-500" />,
        danger: true,
      },
    ];

    return (
      <div
        ref={menuRef}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
        className="fixed z-50 w-64 rounded-xl p-1.5 fm-surface-solid text-xs select-none"
      >
        {/* Windows 11 Explorer Quick Action Icon Strip */}
        <div
          className="flex items-center justify-around gap-1 px-1 pb-1.5 mb-1 border-b"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <button
            type="button"
            onClick={() => trigger("cut")}
            title="剪切 (Ctrl+X)"
            className="flex-1 py-1.5 rounded-lg fm-hover flex flex-col items-center gap-0.5 transition"
          >
            <Scissors className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => trigger("copy")}
            title="复制 (Ctrl+C)"
            className="flex-1 py-1.5 rounded-lg fm-hover flex flex-col items-center gap-0.5 transition"
          >
            <Copy className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={!hasClipboard}
            onClick={() => trigger("paste")}
            title="粘贴 (Ctrl+V)"
            className="flex-1 py-1.5 rounded-lg fm-hover disabled:opacity-35 flex flex-col items-center gap-0.5 transition"
          >
            <ClipboardPaste className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => trigger("rename")}
            title="重命名 (F2)"
            className="flex-1 py-1.5 rounded-lg fm-hover flex flex-col items-center gap-0.5 transition"
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => trigger("trash")}
            title="移至回收站 (Delete)"
            className="flex-1 py-1.5 rounded-lg hover:bg-red-500/12 text-red-500 flex flex-col items-center gap-0.5 transition"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        {rows.map((item, idx) => {
          if ("sep" in item) {
            return (
              <div
                key={`sep-${idx}`}
                className="my-1 border-t"
                style={{ borderColor: "var(--fm-border)" }}
              />
            );
          }

          const rowBtn = (
            <button
              key={item.id}
              type="button"
              onClick={() => trigger(item.id)}
              className={`w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center justify-between text-left transition ${
                item.danger ? "text-red-500" : ""
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="shrink-0" style={{ color: "var(--fm-text-muted)" }}>
                  {item.icon}
                </span>
                <span className="truncate">{item.label}</span>
              </span>
              {item.kbd && <span className="fm-kbd shrink-0">{item.kbd}</span>}
            </button>
          );

          if (item.id === "open" && !entry.isDir) {
            const isBuiltinActive = isSameOpenTarget(resolvedTarget, {
              mode: "builtin",
            });
            const isSystemActive = isSameOpenTarget(resolvedTarget, {
              mode: "system",
            });

            return (
              <div key="open-with-group">
                {rowBtn}
                <div
                  className="relative"
                  onMouseEnter={() => setOpenWithSubOpen(true)}
                  onMouseLeave={() => setOpenWithSubOpen(false)}
                >
                  <button
                    type="button"
                    onClick={() => setOpenWithSubOpen((v) => !v)}
                    className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center justify-between text-left transition"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="shrink-0"
                        style={{ color: "var(--fm-text-muted)" }}
                      >
                        <Sparkles className="w-4 h-4 text-indigo-500" />
                      </span>
                      <span className="truncate">打开方式</span>
                    </span>
                    <ChevronRight
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: "var(--fm-text-subtle)" }}
                    />
                  </button>

                  {openWithSubOpen && (
                    <div
                      style={
                        flipSubLeft
                          ? { right: "100%", top: "-6px" }
                          : { left: "100%", top: "-6px" }
                      }
                      className={`absolute z-50 ${flipSubLeft ? "pr-1" : "pl-1"}`}
                    >
                      <div className="w-64 rounded-xl p-1.5 fm-surface-solid text-xs select-none">
                        {builtinCat && (
                          <div className="group flex items-center gap-1 rounded-lg fm-hover px-1.5 py-1">
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenBuiltin(entry);
                              }}
                              className="flex-1 min-w-0 flex items-center gap-2 text-left py-0.5"
                            >
                              <Sparkles className="w-3.5 h-3.5 shrink-0 text-sky-500" />
                              <span className="truncate font-medium">
                                NovaFiles 内置打开
                              </span>
                            </button>
                            {extKey && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSetDefaultOpenTarget(extKey, {
                                    mode: "builtin",
                                  });
                                }}
                                className={`px-1.5 py-0.5 rounded text-[10px] shrink-0 transition ${
                                  isBuiltinActive
                                    ? "font-semibold"
                                    : "opacity-0 group-hover:opacity-100 border"
                                }`}
                                style={
                                  isBuiltinActive
                                    ? {
                                        background: "var(--fm-accent-soft)",
                                        color: "var(--fm-accent)",
                                      }
                                    : { borderColor: "var(--fm-border-strong)" }
                                }
                              >
                                {isBuiltinActive ? "默认" : "设为默认"}
                              </button>
                            )}
                          </div>
                        )}

                        <div className="group flex items-center gap-1 rounded-lg fm-hover px-1.5 py-1">
                          <button
                            type="button"
                            onClick={() => trigger("open-default")}
                            className="flex-1 min-w-0 flex items-center gap-2 text-left py-0.5"
                          >
                            <ExternalLink
                              className="w-3.5 h-3.5 shrink-0"
                              style={{ color: "var(--fm-text-muted)" }}
                            />
                            <span className="truncate">系统默认程序</span>
                          </button>
                          {extKey && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSetDefaultOpenTarget(extKey, {
                                  mode: "system",
                                });
                              }}
                              className={`px-1.5 py-0.5 rounded text-[10px] shrink-0 transition ${
                                isSystemActive
                                  ? "font-semibold"
                                  : "opacity-0 group-hover:opacity-100 border"
                              }`}
                              style={
                                isSystemActive
                                  ? {
                                      background: "var(--fm-accent-soft)",
                                      color: "var(--fm-accent)",
                                    }
                                  : { borderColor: "var(--fm-border-strong)" }
                              }
                            >
                              {isSystemActive ? "默认" : "设为默认"}
                            </button>
                          )}
                        </div>

                        <div
                          className="my-1 border-t"
                          style={{ borderColor: "var(--fm-border)" }}
                        />

                        {openWithLoading ? (
                          <div
                            className="px-2.5 py-1.5"
                            style={{ color: "var(--fm-text-subtle)" }}
                          >
                            读取已注册应用...
                          </div>
                        ) : openWithApps.length === 0 ? (
                          <div
                            className="px-2.5 py-1.5"
                            style={{ color: "var(--fm-text-subtle)" }}
                          >
                            无其他关联应用
                          </div>
                        ) : (
                          openWithApps.map((app) => {
                            const appTarget: OpenTarget = {
                              mode: "app",
                              appName: app.name,
                              exePath: app.exePath,
                              command: app.command,
                            };
                            const isAppDefault = isSameOpenTarget(
                              resolvedTarget,
                              appTarget
                            );
                            return (
                              <div
                                key={app.exePath}
                                className="group flex items-center gap-1 rounded-lg fm-hover px-1.5 py-1"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onOpenWithApp(entry, app);
                                  }}
                                  title={app.exePath}
                                  className="flex-1 min-w-0 flex items-center gap-2 text-left py-0.5"
                                >
                                  {app.iconDataUrl ? (
                                    <img
                                      src={app.iconDataUrl}
                                      alt=""
                                      className="w-4 h-4 shrink-0 object-contain"
                                    />
                                  ) : (
                                    <ExternalLink
                                      className="w-3.5 h-3.5 shrink-0"
                                      style={{ color: "var(--fm-accent)" }}
                                    />
                                  )}
                                  <span className="truncate">{app.name}</span>
                                </button>
                                {extKey && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onSetDefaultOpenTarget(extKey, appTarget);
                                    }}
                                    className={`px-1.5 py-0.5 rounded text-[10px] shrink-0 transition ${
                                      isAppDefault
                                        ? "font-semibold"
                                        : "opacity-0 group-hover:opacity-100 border"
                                    }`}
                                    style={
                                      isAppDefault
                                        ? {
                                            background: "var(--fm-accent-soft)",
                                            color: "var(--fm-accent)",
                                          }
                                        : { borderColor: "var(--fm-border-strong)" }
                                    }
                                    title={`双击 .${extKey} 文件时默认用 ${app.name} 打开`}
                                  >
                                    {isAppDefault ? "默认" : "设为默认"}
                                  </button>
                                )}
                              </div>
                            );
                          })
                        )}

                        <div
                          className="my-1 border-t"
                          style={{ borderColor: "var(--fm-border)" }}
                        />

                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenWithSettings();
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center gap-2 text-left transition"
                        >
                          <SlidersHorizontal
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: "var(--fm-accent)" }}
                          />
                          <span>默认打开方式设置...</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => trigger("open-with-dialog")}
                          className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center gap-2 text-left font-medium transition"
                        >
                          <FolderSearch
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: "var(--fm-text-muted)" }}
                          />
                          <span>选择其他应用...</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          }

          return rowBtn;
        })}
      </div>
    );
  }

  if (menu.kind === "drive") {
    const driveRows = [
      {
        id: "open",
        label: "打开",
        kbd: "Enter",
        icon: <HardDrive className="w-4 h-4 text-sky-500" />,
      },
      {
        id: "newtab",
        label: "在新标签页中打开",
        icon: <Sparkles className="w-4 h-4 text-indigo-500" />,
      },
      {
        id: "split-open",
        label: "在分屏另一栏中打开",
        icon: <Columns2 className="w-4 h-4" />,
      },
      { sep: true as const },
      {
        id: "analyzer",
        label: "空间占用分析",
        icon: <PieChart className="w-4 h-4 text-emerald-500" />,
      },
      {
        id: "terminal",
        label: "在终端中打开",
        icon: <Terminal className="w-4 h-4" />,
      },
      {
        id: "reveal",
        label: "在资源管理器中打开",
        icon: <FolderSearch className="w-4 h-4" />,
      },
      {
        id: "copypath",
        label: "复制驱动器路径",
        icon: <Link className="w-4 h-4" />,
      },
      { sep: true as const },
      {
        id: "refresh",
        label: "刷新驱动器",
        kbd: "F5",
        icon: <RefreshCw className="w-4 h-4" />,
      },
    ];

    return (
      <div
        ref={menuRef}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
        className="fixed z-50 w-60 rounded-xl p-1.5 fm-surface-solid text-xs select-none"
      >
        <div
          className="px-2.5 py-1.5 mb-1 border-b font-semibold truncate"
          style={{ borderColor: "var(--fm-border)", color: "var(--fm-text-muted)" }}
        >
          {menu.drive.name}
        </div>
        {driveRows.map((item, idx) =>
          "sep" in item ? (
            <div
              key={`sep-${idx}`}
              className="my-1 border-t"
              style={{ borderColor: "var(--fm-border)" }}
            />
          ) : (
            <button
              key={item.id}
              type="button"
              onClick={() => trigger(item.id)}
              className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center justify-between text-left transition"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="shrink-0" style={{ color: "var(--fm-text-muted)" }}>
                  {item.icon}
                </span>
                <span className="truncate">{item.label}</span>
              </span>
              {"kbd" in item && item.kbd && (
                <span className="fm-kbd shrink-0">{item.kbd}</span>
              )}
            </button>
          )
        )}
      </div>
    );
  }

  // Blank-area Windows Explorer background context menu
  return (
    <div
      ref={menuRef}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      className="fixed z-50 w-64 rounded-xl p-1.5 fm-surface-solid text-xs select-none"
    >
      {!menu.isThisPc && (
        <>
          {/* View mode strip */}
          <div className="px-2 py-1.5 flex items-center justify-between gap-2">
            <span style={{ color: "var(--fm-text-muted)" }}>查看</span>
            <div
              className="flex items-center gap-0.5 p-0.5 rounded-lg border"
              style={{ borderColor: "var(--fm-border)" }}
            >
              {(
                [
                  { id: "list", label: "列表", icon: List },
                  { id: "grid", label: "图标", icon: LayoutGrid },
                  { id: "compact", label: "紧凑", icon: Rows3 },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const active = menu.viewMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    title={label}
                    onClick={() => trigger(`view:${id}`)}
                    className="px-2 py-1 rounded flex items-center gap-1 transition"
                    style={
                      active
                        ? {
                            background: "var(--fm-accent-soft)",
                            color: "var(--fm-accent)",
                          }
                        : { color: "var(--fm-text-muted)" }
                    }
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sort strip */}
          <div className="px-2 py-1 flex items-center justify-between gap-1">
            <span style={{ color: "var(--fm-text-muted)" }}>排序</span>
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "name", label: "名称" },
                  { id: "modified", label: "日期" },
                  { id: "kind", label: "类型" },
                  { id: "size", label: "大小" },
                ] as const
              ).map((s) => {
                const active = menu.sortBy === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => trigger(`sort:${s.id}`)}
                    className="px-1.5 py-0.5 rounded fm-hover transition"
                    style={
                      active
                        ? {
                            background: "var(--fm-accent-soft)",
                            color: "var(--fm-accent)",
                            fontWeight: 600,
                          }
                        : { color: "var(--fm-text-muted)" }
                    }
                  >
                    {s.label}
                    {active ? (menu.sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="my-1 border-t"
            style={{ borderColor: "var(--fm-border)" }}
          />
        </>
      )}

      <button
        type="button"
        onClick={() => trigger("refresh")}
        className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center justify-between text-left transition"
      >
        <span className="flex items-center gap-2.5">
          <RefreshCw className="w-4 h-4" style={{ color: "var(--fm-text-muted)" }} />
          <span>刷新</span>
        </span>
        <span className="fm-kbd">F5</span>
      </button>

      {!menu.isThisPc && (
        <>
          <button
            type="button"
            disabled={!hasClipboard}
            onClick={() => trigger("paste")}
            className="w-full px-2.5 py-1.5 rounded-lg fm-hover disabled:opacity-40 flex items-center justify-between text-left transition"
          >
            <span className="flex items-center gap-2.5">
              <ClipboardPaste
                className="w-4 h-4"
                style={{ color: "var(--fm-text-muted)" }}
              />
              <span>粘贴</span>
            </span>
            <span className="fm-kbd">Ctrl+V</span>
          </button>

          <div
            className="relative"
            onMouseEnter={() => setNewSubOpen(true)}
            onMouseLeave={() => setNewSubOpen(false)}
          >
            <button
              type="button"
              onClick={() => setNewSubOpen((v) => !v)}
              className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center justify-between text-left transition"
            >
              <span className="flex items-center gap-2.5">
                <FolderPlus className="w-4 h-4 text-amber-500" />
                <span>新建</span>
              </span>
              <ChevronRight
                className="w-3.5 h-3.5"
                style={{ color: "var(--fm-text-subtle)" }}
              />
            </button>

            {newSubOpen && (
              <div
                style={
                  flipSubLeft
                    ? { right: "100%", top: "-6px" }
                    : { left: "100%", top: "-6px" }
                }
                className={`absolute z-50 ${flipSubLeft ? "pr-1" : "pl-1"}`}
              >
                <div className="w-52 rounded-xl p-1.5 fm-surface-solid text-xs select-none">
                  <button
                    type="button"
                    onClick={() => trigger("new-folder")}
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
                      onClick={() => trigger(`new-file:${preset.id}`)}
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
              </div>
            )}
          </div>

          <div
            className="my-1 border-t"
            style={{ borderColor: "var(--fm-border)" }}
          />

          <button
            type="button"
            onClick={() => trigger("analyzer")}
            className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center gap-2.5 text-left transition"
          >
            <PieChart className="w-4 h-4 text-emerald-500" />
            <span>分析当前目录空间</span>
          </button>

          <button
            type="button"
            onClick={() => trigger("terminal")}
            className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center gap-2.5 text-left transition"
          >
            <Terminal className="w-4 h-4" style={{ color: "var(--fm-text-muted)" }} />
            <span>在终端中打开</span>
          </button>

          <button
            type="button"
            onClick={() => trigger("reveal")}
            className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center gap-2.5 text-left transition"
          >
            <FolderSearch
              className="w-4 h-4"
              style={{ color: "var(--fm-text-muted)" }}
            />
            <span>在资源管理器中打开</span>
          </button>

          <button
            type="button"
            onClick={() => trigger("copypath")}
            className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center gap-2.5 text-left transition"
          >
            <Link className="w-4 h-4" style={{ color: "var(--fm-text-muted)" }} />
            <span>复制当前路径</span>
          </button>
        </>
      )}

      <div
        className="my-1 border-t"
        style={{ borderColor: "var(--fm-border)" }}
      />

      <button
        type="button"
        onClick={() => trigger("toggle-hidden")}
        className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center justify-between text-left transition"
      >
        <span>显示隐藏的项目</span>
        {showHidden && <Check className="w-3.5 h-3.5" style={{ color: "var(--fm-accent)" }} />}
      </button>

      <button
        type="button"
        onClick={() => trigger("toggle-split")}
        className="w-full px-2.5 py-1.5 rounded-lg fm-hover flex items-center justify-between text-left transition"
      >
        <span>双栏分屏模式</span>
        {splitMode && <Check className="w-3.5 h-3.5" style={{ color: "var(--fm-accent)" }} />}
      </button>
    </div>
  );
}
