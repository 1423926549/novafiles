import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArchiveModal } from "./components/ArchiveModal";
import {
  BatchRenameModal,
} from "./components/BatchRenameModal";
import {
  BuiltinViewerModal,
  type ViewerModalCategory,
} from "./components/BuiltinViewerModal";
import {
  CommandPalette,
  type PaletteCommand,
} from "./components/CommandPalette";
import { CommonFoldersModal } from "./components/CommonFoldersModal";
import { CompressModal } from "./components/CompressModal";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ContextMenu, type ContextMenuState } from "./components/ContextMenu";
import { DisplaySettingsPopover } from "./components/DisplaySettingsPopover";
import { FileOpProgressCard } from "./components/FileOpProgressCard";
import { FilePane } from "./components/FilePane";
import { InputDialog } from "./components/InputDialog";
import { OpenWithSettingsModal } from "./components/OpenWithSettingsModal";
import { PreviewPanel } from "./components/PreviewPanel";
import { Sidebar } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { TitleBar } from "./components/TitleBar";
import { ToastList } from "./components/ToastList";
import { Toolbar } from "./components/Toolbar";
import {
  UpdateModal,
  type UpdateInfo,
  type UpdateStatus,
} from "./components/UpdateModal";
import {
  api,
  formatBytes,
  getArchiveStem,
  getFolderTitle,
  getParentPath,
  NEW_FILE_PRESETS,
  suggestUniqueName,
  THIS_PC,
} from "./lib/api";
import {
  DEFAULT_OPEN_WITH_PREFS,
  describeOpenTarget,
  getBuiltinCategory,
  resolveOpenTarget,
} from "./lib/builtinFormats";
import type {
  ClipboardState,
  ColumnWidths,
  DisplaySettings,
  DriveInfo,
  FavoriteItem,
  FileEntry,
  FileOpProgress,
  FilterKind,
  OpenTarget,
  OpenWithPreferences,
  PaneState,
  QuickFolder,
  SearchProgress,
  SearchStatus,
  SortField,
  TabState,
  ToastItem,
  ViewMode,
} from "./types/explorer";

const FAVORITES_KEY = "novafiles.favorites.v1";
const COMMON_FOLDERS_KEY = "novafiles.commonFolders.v1";
const THEME_KEY = "novafiles.theme.v1";
const COL_WIDTHS_KEY = "novafiles.colWidths.v1";
const PREVIEW_OPEN_KEY = "novafiles.previewOpen.v1";
const SHOW_HIDDEN_KEY = "novafiles.showHidden.v1";
const DISPLAY_SETTINGS_KEY = "novafiles.displaySettings.v1";
const OPEN_WITH_PREFS_KEY = "novafiles.openWithPrefs.v1";

const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  fontSize: 13,
  iconSize: 16,
};

const DEFAULT_COL_WIDTHS: ColumnWidths = {
  name: 360,
  modified: 156,
  kind: 112,
  size: 112,
};

function makePane(initialPath = THIS_PC): PaneState {
  return {
    path: initialPath,
    history: [initialPath],
    historyIndex: 0,
    entries: [],
    loading: false,
    error: null,
    elapsedMs: 0,
    selectedPaths: [],
    lastClickedPath: null,
    filterKind: "all",
    sortBy: "name",
    sortDir: "asc",
    viewMode: "list",
    analyzerMode: false,
  };
}

function makeTab(id: string, path = THIS_PC, title = "此电脑"): TabState {
  return {
    id,
    title,
    splitMode: false,
    activePaneIdx: 0,
    panes: [makePane(path), makePane(THIS_PC)],
  };
}

export function App() {
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === "dark" ? "dark" : "light";
  });

  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [quickFolders, setQuickFolders] = useState<QuickFolder[]>([]);
  const [commonFolders, setCommonFolders] = useState<QuickFolder[] | null>(() => {
    try {
      const raw = localStorage.getItem(COMMON_FOLDERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as QuickFolder[];
      }
    } catch {
      // ignore invalid storage
    }
    return null;
  });
  const [commonFoldersModalOpen, setCommonFoldersModalOpen] = useState(false);
  const [favorites, setFavorites] = useState<FavoriteItem[]>(() => {
    try {
      const raw = localStorage.getItem(FAVORITES_KEY);
      if (raw) return JSON.parse(raw) as FavoriteItem[];
    } catch {
      // ignore
    }
    return [];
  });

  const [tabs, setTabs] = useState<TabState[]>(() => [
    makeTab("tab-1", THIS_PC, "此电脑"),
  ]);
  const [colWidths, setColWidths] = useState<ColumnWidths>(() => {
    try {
      const raw = localStorage.getItem(COL_WIDTHS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ColumnWidths>;
        return {
          name: typeof parsed.name === "number" ? parsed.name : DEFAULT_COL_WIDTHS.name,
          modified: typeof parsed.modified === "number" ? parsed.modified : DEFAULT_COL_WIDTHS.modified,
          kind: typeof parsed.kind === "number" ? parsed.kind : DEFAULT_COL_WIDTHS.kind,
          size: typeof parsed.size === "number" ? parsed.size : DEFAULT_COL_WIDTHS.size,
        };
      }
    } catch {
      // ignore invalid storage
    }
    return DEFAULT_COL_WIDTHS;
  });
  const [activeTabId, setActiveTabId] = useState("tab-1");
  const [previewOpen, setPreviewOpen] = useState(() => {
    try {
      return localStorage.getItem(PREVIEW_OPEN_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [showHidden, setShowHidden] = useState(() => {
    try {
      return localStorage.getItem(SHOW_HIDDEN_KEY) === "true";
    } catch {
      return false;
    }
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [searchRecursive, setSearchRecursive] = useState(true);
  const [searchEntries, setSearchEntries] = useState<FileEntry[] | null>(null);
  const [searchStatus, setSearchStatus] = useState<SearchStatus>({
    searching: false,
    scannedCount: 0,
    matchCount: 0,
    elapsedMs: null,
    truncated: false,
  });
  const activeSearchIdRef = useRef(0);

  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [batchTargets, setBatchTargets] = useState<FileEntry[] | null>(null);
  const [archiveViewPath, setArchiveViewPath] = useState<string | null>(null);
  const [compressTargets, setCompressTargets] = useState<FileEntry[] | null>(null);
  const [viewerState, setViewerState] = useState<{
    entry: FileEntry;
    category: ViewerModalCategory;
    siblings: FileEntry[];
  } | null>(null);
  const [openWithPrefs, setOpenWithPrefs] = useState<OpenWithPreferences>(() => {
    try {
      const raw = localStorage.getItem(OPEN_WITH_PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<OpenWithPreferences>;
        return {
          extensions: parsed.extensions ?? {},
          categories: parsed.categories ?? {},
        };
      }
    } catch {
      // ignore invalid storage
    }
    return DEFAULT_OPEN_WITH_PREFS;
  });
  const [openWithSettingsOpen, setOpenWithSettingsOpen] = useState(false);
  const [inputDialog, setInputDialog] = useState<{
    title: string;
    initialValue: string;
    confirmLabel: string;
    onConfirm: (val: string) => Promise<void> | void;
  } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [activeFileOp, setActiveFileOp] = useState<FileOpProgress | null>(null);
  const [fileOpStartedAt, setFileOpStartedAt] = useState<number | null>(null);
  const nextFileOpIdRef = useRef(1);
  const activeFileOpIdRef = useRef<number | null>(null);
  const fileOpCancelledRef = useRef(false);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => void;
  } | null>(null);
  const [displaySettings, setDisplaySettings] = useState<DisplaySettings>(() => {
    try {
      const raw = localStorage.getItem(DISPLAY_SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DisplaySettings>;
        const fontSize =
          typeof parsed.fontSize === "number"
            ? Math.max(11, Math.min(18, Math.round(parsed.fontSize)))
            : DEFAULT_DISPLAY_SETTINGS.fontSize;
        const iconSize =
          typeof parsed.iconSize === "number"
            ? Math.max(14, Math.min(28, Math.round(parsed.iconSize)))
            : DEFAULT_DISPLAY_SETTINGS.iconSize;
        return { fontSize, iconSize };
      }
    } catch {
      // ignore invalid storage
    }
    return DEFAULT_DISPLAY_SETTINGS;
  });
  const [displaySettingsOpen, setDisplaySettingsOpen] = useState(false);
  const displayTriggerRef = useRef<HTMLButtonElement | null>(null);

  const [appVersion, setAppVersion] = useState("0.1.0");
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>("idle");
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<{
    downloaded: number;
    total: number | null;
  }>({ downloaded: 0, total: null });
  const [updateError, setUpdateError] = useState<string | null>(null);
  const pendingUpdateRef = useRef<Update | null>(null);
  const updateStatusRef = useRef<UpdateStatus>("idle");
  updateStatusRef.current = updateStatus;

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const pushToast = useCallback(
    (message: string, tone: ToastItem["tone"] = "info") => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    []
  );

  useEffect(() => {
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(COL_WIDTHS_KEY, JSON.stringify(colWidths));
  }, [colWidths]);

  useEffect(() => {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
  }, [favorites]);

  useEffect(() => {
    try {
      localStorage.setItem(PREVIEW_OPEN_KEY, String(previewOpen));
    } catch {
      // ignore storage errors
    }
  }, [previewOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(SHOW_HIDDEN_KEY, String(showHidden));
    } catch {
      // ignore storage errors
    }
  }, [showHidden]);

  useEffect(() => {
    document.documentElement.style.fontSize = `${displaySettings.fontSize}px`;
    try {
      localStorage.setItem(DISPLAY_SETTINGS_KEY, JSON.stringify(displaySettings));
    } catch {
      // ignore storage errors
    }
  }, [displaySettings]);

  useEffect(() => {
    try {
      localStorage.setItem(OPEN_WITH_PREFS_KEY, JSON.stringify(openWithPrefs));
    } catch {
      // ignore storage errors
    }
  }, [openWithPrefs]);

  useEffect(() => {
    if (commonFolders === null) {
      localStorage.removeItem(COMMON_FOLDERS_KEY);
    } else {
      localStorage.setItem(COMMON_FOLDERS_KEY, JSON.stringify(commonFolders));
    }
  }, [commonFolders]);

  const refreshSystemRoots = useCallback(async () => {
    try {
      const [drv, qf] = await Promise.all([
        api.listDrives(),
        api.listQuickFolders(),
      ]);
      setDrives(drv);
      setQuickFolders(qf);
    } catch (err) {
      pushToast(`读取磁盘列表失败: ${String(err)}`, "error");
    }
  }, [pushToast]);

  useEffect(() => {
    refreshSystemRoots();
  }, [refreshSystemRoots]);

  useEffect(() => {
    getVersion()
      .then((v) => setAppVersion(v))
      .catch(() => {});
  }, []);

  const checkForUpdates = useCallback(
    async (opts?: { silent?: boolean }) => {
      const cur = updateStatusRef.current;
      if (cur === "checking" || cur === "downloading" || cur === "installing") {
        return;
      }
      if (!opts?.silent) {
        setUpdateError(null);
      }
      setUpdateStatus("checking");
      try {
        const update = await check();
        if (update) {
          pendingUpdateRef.current = update;
          setUpdateInfo({
            version: update.version,
            date: update.date,
            body: update.body,
          });
          setUpdateStatus("available");
          if (opts?.silent) {
            pushToast(
              `发现新版本 v${update.version}，点击右上角更新按钮即可升级`,
              "info"
            );
          }
        } else {
          pendingUpdateRef.current = null;
          setUpdateInfo(null);
          setUpdateStatus("up-to-date");
        }
      } catch (err) {
        if (opts?.silent) {
          setUpdateStatus("idle");
        } else {
          setUpdateError(String(err));
          setUpdateStatus("error");
        }
      }
    },
    [pushToast]
  );

  const handleInstallUpdate = useCallback(async () => {
    if (
      updateStatusRef.current === "downloading" ||
      updateStatusRef.current === "installing"
    ) {
      return;
    }
    try {
      setUpdateError(null);
      let update = pendingUpdateRef.current;
      if (!update) {
        setUpdateStatus("checking");
        update = await check();
        if (!update) {
          setUpdateStatus("up-to-date");
          return;
        }
        pendingUpdateRef.current = update;
        setUpdateInfo({
          version: update.version,
          date: update.date,
          body: update.body,
        });
      }

      setUpdateStatus("downloading");
      setDownloadProgress({ downloaded: 0, total: null });
      let downloadedBytes = 0;

      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          downloadedBytes = 0;
          setDownloadProgress({
            downloaded: 0,
            total: event.data.contentLength ?? null,
          });
        } else if (event.event === "Progress") {
          downloadedBytes += event.data.chunkLength;
          setDownloadProgress((prev) => ({
            ...prev,
            downloaded: downloadedBytes,
          }));
        } else if (event.event === "Finished") {
          setUpdateStatus("installing");
        }
      });

      setUpdateStatus("installing");
      await relaunch();
    } catch (err) {
      setUpdateError(String(err));
      setUpdateStatus("error");
    }
  }, []);

  const handleOpenUpdateModal = useCallback(() => {
    setUpdateModalOpen(true);
    const cur = updateStatusRef.current;
    if (cur === "idle" || cur === "up-to-date" || cur === "error") {
      checkForUpdates();
    }
  }, [checkForUpdates]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      checkForUpdates({ silent: true });
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [checkForUpdates]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || tabs[0],
    [tabs, activeTabId]
  );
  const activePane = activeTab.panes[activeTab.activePaneIdx];

  const updateTab = useCallback(
    (tabId: string, updater: (t: TabState) => TabState) => {
      setTabs((prev) => prev.map((t) => (t.id === tabId ? updater(t) : t)));
    },
    []
  );

  const updatePane = useCallback(
    (tabId: string, paneIdx: 0 | 1, updater: (p: PaneState) => PaneState) => {
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== tabId) return t;
          const nextPanes: [PaneState, PaneState] = [
            paneIdx === 0 ? updater(t.panes[0]) : t.panes[0],
            paneIdx === 1 ? updater(t.panes[1]) : t.panes[1],
          ];
          return { ...t, panes: nextPanes };
        })
      );
    },
    []
  );

  const loadPaneDirectory = useCallback(
    async (
      tabId: string,
      paneIdx: 0 | 1,
      targetPath: string,
      opts?: { skipHistory?: boolean; clearAnalyzer?: boolean }
    ) => {
      if (targetPath === THIS_PC) {
        updateTab(tabId, (t) => {
          const p = t.panes[paneIdx];
          const nextHistory = opts?.skipHistory
            ? p.history
            : [...p.history.slice(0, p.historyIndex + 1), THIS_PC];
          const nextIdx = opts?.skipHistory
            ? p.historyIndex
            : nextHistory.length - 1;
          const nextPane: PaneState = {
            ...p,
            path: THIS_PC,
            history: nextHistory,
            historyIndex: nextIdx,
            entries: [],
            loading: false,
            error: null,
            elapsedMs: 0,
            selectedPaths: [],
            lastClickedPath: null,
            analyzerMode: opts?.clearAnalyzer ? false : p.analyzerMode,
          };
          const nextPanes: [PaneState, PaneState] = [
            paneIdx === 0 ? nextPane : t.panes[0],
            paneIdx === 1 ? nextPane : t.panes[1],
          ];
          return {
            ...t,
            title: paneIdx === 0 ? "此电脑" : t.title,
            panes: nextPanes,
          };
        });
        return;
      }

      updatePane(tabId, paneIdx, (p) => {
        const nextHistory =
          opts?.skipHistory || p.path === targetPath
            ? p.history
            : [...p.history.slice(0, p.historyIndex + 1), targetPath];
        const nextIdx =
          opts?.skipHistory || p.path === targetPath
            ? p.historyIndex
            : nextHistory.length - 1;
        return {
          ...p,
          path: targetPath,
          history: nextHistory,
          historyIndex: nextIdx,
          loading: true,
          error: null,
          selectedPaths: [],
          lastClickedPath: null,
          analyzerMode: opts?.clearAnalyzer ? false : p.analyzerMode,
        };
      });

      if (paneIdx === 0) {
        updateTab(tabId, (t) => ({
          ...t,
          title: getFolderTitle(targetPath, drives),
        }));
      }

      try {
        const snap = await api.readDirFast(targetPath, showHidden);
        updatePane(tabId, paneIdx, (p) => {
          if (p.path.toLowerCase() !== targetPath.toLowerCase()) return p;
          return {
            ...p,
            path: snap.path,
            entries: snap.entries,
            loading: false,
            error: null,
            elapsedMs: snap.elapsedMs,
          };
        });
      } catch (err) {
        updatePane(tabId, paneIdx, (p) => ({
          ...p,
          loading: false,
          error: String(err),
          entries: [],
        }));
      }
    },
    [drives, showHidden, updatePane, updateTab]
  );

  // Reload visible folder panes when showHidden changes
  useEffect(() => {
    tabs.forEach((t) => {
      ([0, 1] as const).forEach((idx) => {
        const p = t.panes[idx];
        if (p.path !== THIS_PC && (idx === 0 || t.splitMode)) {
          loadPaneDirectory(t.id, idx, p.path, { skipHistory: true });
        }
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHidden]);

  // Subscribe to live Rust search progress events
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let mounted = true;

    listen<SearchProgress>("search-progress", (event) => {
      if (!mounted) return;
      const p = event.payload;
      if (p.searchId !== activeSearchIdRef.current) return;
      setSearchEntries(p.entries);
      setSearchStatus({
        searching: !p.done,
        scannedCount: p.scannedCount,
        matchCount: p.matchCount,
        elapsedMs: p.elapsedMs,
        truncated: p.truncated,
      });
    }).then((fn) => {
      if (mounted) unlisten = fn;
      else fn();
    });

    return () => {
      mounted = false;
      if (unlisten) unlisten();
    };
  }, []);

  // Subscribe to live Rust file operation (delete / trash / copy / move) progress
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let mounted = true;

    listen<FileOpProgress>("file-op-progress", (event) => {
      if (!mounted) return;
      const p = event.payload;
      if (p.opId !== activeFileOpIdRef.current) return;
      if (p.cancelled) fileOpCancelledRef.current = true;
      setActiveFileOp(p);
    }).then((fn) => {
      if (mounted) unlisten = fn;
      else fn();
    });

    return () => {
      mounted = false;
      if (unlisten) unlisten();
    };
  }, []);

  // Debounced Rust concurrent search when recursive is enabled
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      activeSearchIdRef.current++;
      api.cancelSearch().catch(() => {});
      setSearchEntries(null);
      setSearchStatus({
        searching: false,
        scannedCount: 0,
        matchCount: 0,
        elapsedMs: null,
        truncated: false,
      });
      return;
    }

    if (!searchRecursive) {
      activeSearchIdRef.current++;
      api.cancelSearch().catch(() => {});
      setSearchEntries(null);
      setSearchStatus({
        searching: false,
        scannedCount: activePane.entries.length,
        matchCount: activePane.entries.filter((e) =>
          e.name.toLowerCase().includes(q.toLowerCase())
        ).length,
        elapsedMs: 0.2,
        truncated: false,
      });
      return;
    }

    const sid = ++activeSearchIdRef.current;
    setSearchEntries([]);
    setSearchStatus({
      searching: true,
      scannedCount: 0,
      matchCount: 0,
      elapsedMs: 0,
      truncated: false,
    });

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await api.searchFiles(
          activePane.path,
          q,
          true,
          showHidden,
          1000,
          sid
        );
        if (!cancelled && activeSearchIdRef.current === sid) {
          setSearchEntries(res.entries);
          setSearchStatus({
            searching: false,
            scannedCount: res.scannedCount,
            matchCount: res.entries.length,
            elapsedMs: res.elapsedMs,
            truncated: res.truncated,
          });
        }
      } catch {
        if (!cancelled && activeSearchIdRef.current === sid) {
          setSearchStatus((prev) => ({ ...prev, searching: false }));
        }
      }
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      api.cancelSearch().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, searchRecursive, activePane.path, showHidden]);

  const handleCancelSearch = useCallback(() => {
    activeSearchIdRef.current++;
    api.cancelSearch().catch(() => {});
    setSearchStatus((prev) => ({ ...prev, searching: false }));
  }, []);

  const refreshActivePane = useCallback(() => {
    if (activePane.path === THIS_PC) {
      refreshSystemRoots();
    } else {
      loadPaneDirectory(activeTab.id, activeTab.activePaneIdx, activePane.path, {
        skipHistory: true,
      });
    }
  }, [activePane.path, activeTab.activePaneIdx, activeTab.id, loadPaneDirectory, refreshSystemRoots]);

  const refreshBothPanesIfNeeded = useCallback(() => {
    ([0, 1] as const).forEach((idx) => {
      const p = activeTab.panes[idx];
      if ((idx === 0 || activeTab.splitMode) && p.path !== THIS_PC) {
        loadPaneDirectory(activeTab.id, idx, p.path, { skipHistory: true });
      }
    });
  }, [activeTab.id, activeTab.panes, activeTab.splitMode, loadPaneDirectory]);

  const navigateActivePane = useCallback(
    (targetPath: string) => {
      setSearchQuery("");
      loadPaneDirectory(activeTab.id, activeTab.activePaneIdx, targetPath, {
        clearAnalyzer: true,
      });
    },
    [activeTab.activePaneIdx, activeTab.id, loadPaneDirectory]
  );

  const openBuiltinViewer = useCallback(
    (paneIdx: 0 | 1, entry: FileEntry) => {
      const cat = getBuiltinCategory(entry);
      if (!cat) {
        api.openWithDefault(entry.path).catch((err) =>
          pushToast(`打开失败: ${String(err)}`, "error")
        );
        return;
      }
      if (cat === "archive") {
        setArchiveViewPath(entry.path);
        return;
      }
      const list =
        searchEntries && searchQuery.trim()
          ? searchEntries
          : activeTab.panes[paneIdx]?.entries || [];
      const siblings = list.filter((e) => getBuiltinCategory(e) === cat);
      setViewerState({
        entry,
        category: cat,
        siblings: siblings.length > 0 ? siblings : [entry],
      });
    },
    [activeTab.panes, pushToast, searchEntries, searchQuery]
  );

  const handleOpenEntry = useCallback(
    async (paneIdx: 0 | 1, entry: FileEntry) => {
      if (entry.isDir) {
        setSearchQuery("");
        loadPaneDirectory(activeTab.id, paneIdx, entry.path, {
          clearAnalyzer: true,
        });
        return;
      }
      const target = resolveOpenTarget(entry, openWithPrefs);
      if (target.mode === "builtin") {
        openBuiltinViewer(paneIdx, entry);
        return;
      }
      try {
        if (target.mode === "app") {
          await api.openWithApp(entry.path, target.exePath, target.command);
        } else {
          await api.openWithDefault(entry.path);
        }
      } catch (err) {
        pushToast(`打开失败: ${String(err)}`, "error");
      }
    },
    [
      activeTab.id,
      loadPaneDirectory,
      openBuiltinViewer,
      openWithPrefs,
      pushToast,
    ]
  );

  const handleSetDefaultOpenTarget = useCallback(
    (extKey: string, target: OpenTarget) => {
      if (!extKey) return;
      setOpenWithPrefs((prev) => ({
        ...prev,
        extensions: {
          ...prev.extensions,
          [extKey]: target,
        },
      }));
      pushToast(
        `已将 .${extKey} 默认打开方式设为「${describeOpenTarget(target, null)}」`,
        "success"
      );
    },
    [pushToast]
  );

  const handleViewerFileSaved = useCallback(
    (updated: FileEntry) => {
      const replaceEntry = (list: FileEntry[]) =>
        list.map((item) =>
          item.path.toLowerCase() === updated.path.toLowerCase() ? updated : item
        );
      setTabs((prev) =>
        prev.map((t) => ({
          ...t,
          panes: [
            { ...t.panes[0], entries: replaceEntry(t.panes[0].entries) },
            { ...t.panes[1], entries: replaceEntry(t.panes[1].entries) },
          ],
        }))
      );
      setSearchEntries((prev) => (prev ? replaceEntry(prev) : null));
      setViewerState((prev) =>
        prev
          ? {
              ...prev,
              entry:
                prev.entry.path.toLowerCase() === updated.path.toLowerCase()
                  ? updated
                  : prev.entry,
              siblings: replaceEntry(prev.siblings),
            }
          : null
      );
    },
    []
  );

  const selectedEntries = useMemo(() => {
    const map = new Map<string, FileEntry>();
    (searchEntries && searchQuery.trim() ? searchEntries : activePane.entries).forEach(
      (e) => map.set(e.path, e)
    );
    return activePane.selectedPaths
      .map((p) => map.get(p))
      .filter((x): x is FileEntry => Boolean(x));
  }, [activePane.entries, activePane.selectedPaths, searchEntries, searchQuery]);

  const primarySelected = selectedEntries[0] || null;

  const isFavoritePath = useCallback(
    (path: string) =>
      favorites.some((f) => f.path.toLowerCase() === path.toLowerCase()),
    [favorites]
  );

  const effectiveCommonFolders = useMemo(
    () => commonFolders ?? quickFolders,
    [commonFolders, quickFolders]
  );

  const isCommonFolderPath = useCallback(
    (path: string) =>
      effectiveCommonFolders.some(
        (f) => f.path.toLowerCase() === path.toLowerCase()
      ),
    [effectiveCommonFolders]
  );

  const toggleCommonFolder = useCallback(
    (entry: FileEntry) => {
      if (!entry.isDir) return;
      setCommonFolders((prev) => {
        const base = prev ?? quickFolders;
        const exists = base.some(
          (f) => f.path.toLowerCase() === entry.path.toLowerCase()
        );
        if (exists) {
          pushToast(`已从「此电脑」常用文件夹移除「${entry.name}」`);
          return base.filter(
            (f) => f.path.toLowerCase() !== entry.path.toLowerCase()
          );
        }
        pushToast(`已添加到「此电脑」常用文件夹「${entry.name}」`, "success");
        return [...base, { label: entry.name, path: entry.path, icon: "folder" }];
      });
    },
    [pushToast, quickFolders]
  );

  const toggleFavorite = useCallback(
    (entry: FileEntry) => {
      if (!entry.isDir) return;
      setFavorites((prev) => {
        const exists = prev.some(
          (f) => f.path.toLowerCase() === entry.path.toLowerCase()
        );
        if (exists) {
          pushToast(`已从收藏夹移除「${entry.name}」`);
          return prev.filter(
            (f) => f.path.toLowerCase() !== entry.path.toLowerCase()
          );
        }
        pushToast(`已收藏「${entry.name}」`, "success");
        return [...prev, { label: entry.name, path: entry.path }];
      });
    },
    [pushToast]
  );

  const handleCreateFolder = useCallback(() => {
    if (activePane.path === THIS_PC) return;
    const defaultName = suggestUniqueName(
      "新建文件夹",
      activePane.entries.map((e) => e.name)
    );
    setInputDialog({
      title: "新建文件夹",
      initialValue: defaultName,
      confirmLabel: "创建",
      onConfirm: async (name) => {
        try {
          await api.createFolder(activePane.path, name);
          pushToast(`已创建文件夹「${name}」`, "success");
          refreshActivePane();
        } catch (err) {
          pushToast(String(err), "error");
        }
      },
    });
  }, [activePane.entries, activePane.path, pushToast, refreshActivePane]);

  const handleCreateFile = useCallback(
    (presetId: string) => {
      if (activePane.path === THIS_PC) return;
      const preset =
        NEW_FILE_PRESETS.find((p) => p.id === presetId) || NEW_FILE_PRESETS[0];
      const defaultName = suggestUniqueName(
        preset.defaultName,
        activePane.entries.map((e) => e.name)
      );
      setInputDialog({
        title: `新建${preset.label.replace("...", "")}`,
        initialValue: defaultName,
        confirmLabel: "创建",
        onConfirm: async (name) => {
          try {
            const created = await api.createFile(
              activePane.path,
              name,
              preset.content
            );
            pushToast(`已创建文件「${created.name}」`, "success");
            await loadPaneDirectory(
              activeTab.id,
              activeTab.activePaneIdx,
              activePane.path,
              { skipHistory: true }
            );
            updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
              ...p,
              selectedPaths: [created.path],
              lastClickedPath: created.path,
            }));
          } catch (err) {
            pushToast(String(err), "error");
          }
        },
      });
    },
    [
      activePane.entries,
      activePane.path,
      activeTab.activePaneIdx,
      activeTab.id,
      loadPaneDirectory,
      pushToast,
      updatePane,
    ]
  );

  const handleRenameEntry = useCallback((entry: FileEntry) => {
    setRenamingPath(entry.path);
  }, []);

  const handleCommitInlineRename = useCallback(
    async (entry: FileEntry, newName: string) => {
      setRenamingPath(null);
      const clean = newName.trim();
      if (!clean || clean === entry.name) return;
      try {
        const renamed = await api.renameEntry(entry.path, clean);
        pushToast(`已重命名为「${renamed.name}」`, "success");
        await loadPaneDirectory(
          activeTab.id,
          activeTab.activePaneIdx,
          activePane.path,
          { skipHistory: true }
        );
        updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
          ...p,
          selectedPaths: [renamed.path],
          lastClickedPath: renamed.path,
        }));
      } catch (err) {
        pushToast(String(err), "error");
      }
    },
    [
      activePane.path,
      activeTab.activePaneIdx,
      activeTab.id,
      loadPaneDirectory,
      pushToast,
      updatePane,
    ]
  );

  const beginTrackedFileOp = useCallback(
    (
      kind: FileOpProgress["kind"],
      phase: string,
      paths: string[]
    ): number => {
      const opId = nextFileOpIdRef.current++;
      activeFileOpIdRef.current = opId;
      fileOpCancelledRef.current = false;
      const firstPath = paths[0] || "";
      const firstName =
        firstPath.replace(/\\+$/, "").split("\\").pop() || firstPath;
      setFileOpStartedAt(Date.now());
      setActiveFileOp({
        opId,
        kind,
        phase,
        currentName: firstName,
        completedItems: 0,
        totalItems: paths.length,
        completedBytes: 0,
        totalBytes: 0,
        indeterminate: true,
        elapsedMs: 0,
        cancelled: false,
        done: false,
      });
      return opId;
    },
    []
  );

  const finishTrackedFileOp = useCallback((opId: number, immediate = false) => {
    if (immediate) {
      if (activeFileOpIdRef.current === opId) {
        activeFileOpIdRef.current = null;
        setActiveFileOp(null);
      }
      return;
    }
    window.setTimeout(() => {
      if (activeFileOpIdRef.current === opId) {
        activeFileOpIdRef.current = null;
        setActiveFileOp(null);
      }
    }, 350);
  }, []);

  const handleTrashPaths = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return;
      const opId = beginTrackedFileOp("trash", "正在移至回收站", paths);
      try {
        const count = await api.trashEntries(paths, opId);
        if (fileOpCancelledRef.current) {
          pushToast(`已取消，部分处理完成 (${count} 项)`);
        } else {
          pushToast(`已将 ${count} 项移至系统回收站`, "success");
        }
        finishTrackedFileOp(opId);
        refreshBothPanesIfNeeded();
      } catch (err) {
        finishTrackedFileOp(opId, true);
        pushToast(String(err), "error");
      }
    },
    [beginTrackedFileOp, finishTrackedFileOp, pushToast, refreshBothPanesIfNeeded]
  );

  const handlePermanentDeletePaths = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return;
      const opId = beginTrackedFileOp("delete", "正在统计待删除项...", paths);
      try {
        const count = await api.deleteEntriesPermanently(paths, opId);
        if (fileOpCancelledRef.current) {
          pushToast(`已取消彻底删除（已删除 ${count} 项）`);
        } else {
          pushToast(`已彻底删除 ${count} 项`, "success");
        }
        finishTrackedFileOp(opId);
        refreshBothPanesIfNeeded();
      } catch (err) {
        finishTrackedFileOp(opId, true);
        pushToast(String(err), "error");
      }
    },
    [beginTrackedFileOp, finishTrackedFileOp, pushToast, refreshBothPanesIfNeeded]
  );

  const requestPermanentDelete = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) return;
      const firstName =
        paths[0].replace(/\\+$/, "").split("\\").pop() || paths[0];
      const summary =
        paths.length === 1
          ? `确定要彻底删除「${firstName}」吗？`
          : `确定要彻底删除选中的 ${paths.length} 个项目吗？`;
      setConfirmDialog({
        title: "彻底删除（不经过回收站）",
        description: `${summary}\n此操作会直接从磁盘移除文件且无法恢复，删除过程将显示实时进度。`,
        confirmLabel: "彻底删除",
        danger: true,
        onConfirm: () => {
          setConfirmDialog(null);
          handlePermanentDeletePaths(paths);
        },
      });
    },
    [handlePermanentDeletePaths]
  );

  const handlePaste = useCallback(
    async (destDir: string) => {
      if (!clipboard || destDir === THIS_PC) return;
      const isCopy = clipboard.mode === "copy";
      const opId = beginTrackedFileOp(
        isCopy ? "copy" : "move",
        isCopy ? "正在复制文件" : "正在移动文件",
        clipboard.paths
      );
      try {
        if (isCopy) {
          const count = await api.copyEntries(clipboard.paths, destDir, opId);
          pushToast(
            fileOpCancelledRef.current
              ? `已取消复制（已完成 ${count} 项）`
              : `已复制 ${count} 项到当前目录`,
            fileOpCancelledRef.current ? "info" : "success"
          );
        } else {
          const count = await api.moveEntries(clipboard.paths, destDir, opId);
          setClipboard(null);
          pushToast(
            fileOpCancelledRef.current
              ? `已取消移动（已完成 ${count} 项）`
              : `已移动 ${count} 项到当前目录`,
            fileOpCancelledRef.current ? "info" : "success"
          );
        }
        finishTrackedFileOp(opId);
        refreshBothPanesIfNeeded();
      } catch (err) {
        finishTrackedFileOp(opId, true);
        pushToast(String(err), "error");
      }
    },
    [
      beginTrackedFileOp,
      clipboard,
      finishTrackedFileOp,
      pushToast,
      refreshBothPanesIfNeeded,
    ]
  );

  const handleDropEntries = useCallback(
    async (sourcePaths: string[], destDir: string, isMove: boolean) => {
      const opId = beginTrackedFileOp(
        isMove ? "move" : "copy",
        isMove ? "正在移动文件" : "正在复制文件",
        sourcePaths
      );
      try {
        const count = isMove
          ? await api.moveEntries(sourcePaths, destDir, opId)
          : await api.copyEntries(sourcePaths, destDir, opId);
        pushToast(
          fileOpCancelledRef.current
            ? `已取消操作（已完成 ${count} 项）`
            : `${isMove ? "已移动" : "已复制"} ${count} 项`,
          fileOpCancelledRef.current ? "info" : "success"
        );
        finishTrackedFileOp(opId);
        refreshBothPanesIfNeeded();
      } catch (err) {
        finishTrackedFileOp(opId, true);
        pushToast(String(err), "error");
      }
    },
    [beginTrackedFileOp, finishTrackedFileOp, pushToast, refreshBothPanesIfNeeded]
  );

  const handleTransferToOtherPane = useCallback(
    async (mode: "copy" | "move") => {
      if (!activeTab.splitMode || activePane.selectedPaths.length === 0) return;
      const otherIdx: 0 | 1 = activeTab.activePaneIdx === 0 ? 1 : 0;
      const destDir = activeTab.panes[otherIdx].path;
      if (destDir === THIS_PC) {
        pushToast("请先在另一栏打开具体磁盘或目录", "error");
        return;
      }
      await handleDropEntries(
        activePane.selectedPaths,
        destDir,
        mode === "move"
      );
    },
    [activePane.selectedPaths, activeTab, handleDropEntries, pushToast]
  );

  const openBatchRename = useCallback(() => {
    const targets =
      selectedEntries.length >= 1
        ? selectedEntries
        : activePane.entries.slice(0, 20);
    if (targets.length === 0) {
      pushToast("当前没有可批量重命名的项目");
      return;
    }
    setBatchTargets(targets);
  }, [activePane.entries, pushToast, selectedEntries]);

  const handleExtractHere = useCallback(
    async (entry: FileEntry) => {
      try {
        pushToast(`正在解压「${entry.name}」...`);
        const res = await api.extractArchive(entry.path, entry.parentPath);
        pushToast(
          `已解压 ${res.processedCount} 个文件到当前目录 (${res.elapsedMs.toFixed(0)} ms)`,
          "success"
        );
        refreshActivePane();
      } catch (err) {
        pushToast(`解压失败: ${String(err)}`, "error");
      }
    },
    [pushToast, refreshActivePane]
  );

  const handleExtractToSubfolder = useCallback(
    async (entry: FileEntry) => {
      const destDir = `${entry.parentPath.replace(/\\+$/, "")}\\${getArchiveStem(entry.name)}`;
      try {
        pushToast(`正在解压到「${getArchiveStem(entry.name)}」...`);
        const res = await api.extractArchive(entry.path, destDir);
        pushToast(
          `已解压 ${res.processedCount} 个文件 (${res.elapsedMs.toFixed(0)} ms)`,
          "success"
        );
        refreshActivePane();
      } catch (err) {
        pushToast(`解压失败: ${String(err)}`, "error");
      }
    },
    [pushToast, refreshActivePane]
  );

  const handleExtractToPicked = useCallback(
    async (entry: FileEntry) => {
      try {
        const picked = await api.pickFolder("选择解压目标目录");
        if (!picked) return;
        pushToast(`正在解压「${entry.name}」...`);
        const res = await api.extractArchive(entry.path, picked);
        pushToast(
          `已解压 ${res.processedCount} 个文件到 ${picked}`,
          "success"
        );
        refreshActivePane();
      } catch (err) {
        pushToast(`解压失败: ${String(err)}`, "error");
      }
    },
    [pushToast, refreshActivePane]
  );

  const resolveArchiveSources = useCallback(
    (fallbackEntry?: FileEntry): FileEntry[] => {
      if (fallbackEntry) {
        if (
          selectedEntries.length > 0 &&
          selectedEntries.some((s) => s.path === fallbackEntry.path)
        ) {
          return selectedEntries;
        }
        return [fallbackEntry];
      }
      return selectedEntries;
    },
    [selectedEntries]
  );

  const handleOpenCompressModal = useCallback(
    (fallbackEntry?: FileEntry) => {
      const targets = resolveArchiveSources(fallbackEntry);
      if (targets.length === 0) {
        pushToast("请先选择要压缩的文件或文件夹");
        return;
      }
      setCompressTargets(targets);
    },
    [pushToast, resolveArchiveSources]
  );

  const handleQuickZip = useCallback(
    async (fallbackEntry?: FileEntry) => {
      const targets = resolveArchiveSources(fallbackEntry);
      if (targets.length === 0) {
        pushToast("请先选择要压缩的文件或文件夹");
        return;
      }
      const parentDir =
        activePane.path !== THIS_PC ? activePane.path : targets[0].parentPath;
      const stem =
        targets.length === 1
          ? targets[0].isDir
            ? targets[0].name
            : getArchiveStem(targets[0].name)
          : getFolderTitle(parentDir) || "归档";
      const fileName = suggestUniqueName(
        `${stem}.zip`,
        activePane.entries.map((e) => e.name)
      );
      const outPath = `${parentDir.replace(/\\+$/, "")}\\${fileName}`;
      try {
        pushToast(`正在压缩生成「${fileName}」...`);
        const res = await api.compressEntries(
          targets.map((t) => t.path),
          outPath,
          "zip"
        );
        pushToast(
          `压缩完成：${fileName}（${res.processedCount} 个文件，原始 ${formatBytes(res.totalBytes)}）`,
          "success"
        );
        refreshActivePane();
      } catch (err) {
        pushToast(`压缩失败: ${String(err)}`, "error");
      }
    },
    [activePane.entries, activePane.path, pushToast, refreshActivePane, resolveArchiveSources]
  );

  const handleNewTab = useCallback((initialPath = THIS_PC) => {
    const id = `tab-${Date.now()}`;
    const title =
      initialPath === THIS_PC ? "此电脑" : getFolderTitle(initialPath, drives);
    const tab = makeTab(id, initialPath, title);
    setTabs((prev) => [...prev, tab]);
    setActiveTabId(id);
    if (initialPath !== THIS_PC) {
      setTimeout(() => {
        loadPaneDirectory(id, 0, initialPath, { skipHistory: true });
      }, 0);
    }
  }, [drives, loadPaneDirectory]);

  const handleCloseTab = useCallback(
    (id: string) => {
      setTabs((prev) => {
        if (prev.length <= 1) return prev;
        const idx = prev.findIndex((t) => t.id === id);
        const next = prev.filter((t) => t.id !== id);
        if (activeTabId === id) {
          setActiveTabId(next[Math.max(0, idx - 1)].id);
        }
        return next;
      });
    },
    [activeTabId]
  );

  const handleToggleSplit = useCallback(() => {
    const nextSplit = !activeTab.splitMode;
    updateTab(activeTab.id, (t) => ({
      ...t,
      splitMode: nextSplit,
      activePaneIdx: nextSplit ? t.activePaneIdx : 0,
    }));
    if (nextSplit && activeTab.panes[1].path !== THIS_PC) {
      loadPaneDirectory(activeTab.id, 1, activeTab.panes[1].path, {
        skipHistory: true,
      });
    }
  }, [activeTab.id, activeTab.panes, activeTab.splitMode, loadPaneDirectory, updateTab]);

  const handleContextAction = useCallback(
    async (action: string, menu: ContextMenuState) => {
      if (menu.kind === "entry") {
        const entry = menu.entry;
        const targetPaths =
          activePane.selectedPaths.length > 0 &&
          activePane.selectedPaths.includes(entry.path)
            ? activePane.selectedPaths
            : [entry.path];

        if (action.startsWith("new-file:")) {
        handleCreateFile(action.slice(9));
        return;
      }
      switch (action) {
          case "open":
            await handleOpenEntry(activeTab.activePaneIdx, entry);
            break;
          case "open-builtin":
            openBuiltinViewer(activeTab.activePaneIdx, entry);
            break;
          case "view-archive":
            setArchiveViewPath(entry.path);
            break;
          case "open-default":
            api.openWithDefault(entry.path).catch((e) => pushToast(String(e), "error"));
            break;
          case "extract-here":
            await handleExtractHere(entry);
            break;
          case "extract-folder":
            await handleExtractToSubfolder(entry);
            break;
          case "extract-to":
            await handleExtractToPicked(entry);
            break;
          case "compress-dialog":
            handleOpenCompressModal(entry);
            break;
          case "compress-zip-quick":
            await handleQuickZip(entry);
            break;
          case "open-with-dialog":
            api.openWithDialog(entry.path).catch((e) => pushToast(String(e), "error"));
            break;
          case "newtab":
            handleNewTab(entry.path);
            break;
          case "preview":
            setPreviewOpen(true);
            break;
          case "terminal":
            api.openInTerminal(entry.path).catch((e) => pushToast(String(e), "error"));
            break;
          case "reveal":
            api.revealInExplorer(entry.path).catch((e) => pushToast(String(e), "error"));
            break;
          case "copy":
            setClipboard({ mode: "copy", paths: targetPaths });
            pushToast(`已复制 ${targetPaths.length} 项`);
            break;
          case "cut":
            setClipboard({ mode: "cut", paths: targetPaths });
            pushToast(`已剪切 ${targetPaths.length} 项`);
            break;
          case "paste":
            await handlePaste(entry.isDir ? entry.path : activePane.path);
            break;
          case "move-other":
            await handleTransferToOtherPane("move");
            break;
          case "copy-other":
            await handleTransferToOtherPane("copy");
            break;
          case "rename":
            handleRenameEntry(entry);
            break;
          case "batch-rename":
            openBatchRename();
            break;
          case "favorite":
            toggleFavorite(entry);
            break;
          case "common-folder":
            toggleCommonFolder(entry);
            break;
          case "copypath":
            navigator.clipboard?.writeText(entry.path).catch(() => {});
            pushToast(`已复制路径: ${entry.path}`);
            break;
          case "trash":
            await handleTrashPaths(targetPaths);
            break;
          case "delete-permanent":
            requestPermanentDelete(targetPaths);
            break;
        }
        return;
      }

      if (menu.kind === "drive") {
        const drive = menu.drive;
        if (action.startsWith("new-file:")) {
        handleCreateFile(action.slice(9));
        return;
      }
      switch (action) {
          case "open":
            navigateActivePane(drive.path);
            break;
          case "newtab":
            handleNewTab(drive.path);
            break;
          case "split-open": {
            const otherIdx: 0 | 1 = activeTab.activePaneIdx === 0 ? 1 : 0;
            updateTab(activeTab.id, (t) => ({ ...t, splitMode: true }));
            loadPaneDirectory(activeTab.id, otherIdx, drive.path, {
              clearAnalyzer: true,
            });
            break;
          }
          case "analyzer":
            loadPaneDirectory(activeTab.id, activeTab.activePaneIdx, drive.path, {
              clearAnalyzer: false,
            });
            updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
              ...p,
              analyzerMode: true,
            }));
            break;
          case "terminal":
            api.openInTerminal(drive.path).catch((e) => pushToast(String(e), "error"));
            break;
          case "reveal":
            api.revealInExplorer(drive.path).catch((e) => pushToast(String(e), "error"));
            break;
          case "copypath":
            navigator.clipboard?.writeText(drive.path).catch(() => {});
            pushToast(`已复制路径: ${drive.path}`);
            break;
          case "refresh":
            refreshSystemRoots();
            break;
        }
        return;
      }

      // Blank-area background context menu
      if (action.startsWith("view:")) {
        const mode = action.slice(5) as ViewMode;
        updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
          ...p,
          viewMode: mode,
          analyzerMode: false,
        }));
        return;
      }
      if (action.startsWith("sort:")) {
        const col = action.slice(5) as SortField;
        updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
          ...p,
          sortBy: col,
          sortDir: p.sortBy === col && p.sortDir === "asc" ? "desc" : "asc",
        }));
        return;
      }
      if (action.startsWith("new-file:")) {
        handleCreateFile(action.slice(9));
        return;
      }
      switch (action) {
        case "refresh":
          refreshActivePane();
          break;
        case "paste":
          await handlePaste(menu.path);
          break;
        case "new-folder":
          handleCreateFolder();
          break;
        case "analyzer":
          updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
            ...p,
            analyzerMode: !p.analyzerMode,
          }));
          break;
        case "terminal":
          api.openInTerminal(menu.path).catch((e) => pushToast(String(e), "error"));
          break;
        case "reveal":
          api.revealInExplorer(menu.path).catch((e) => pushToast(String(e), "error"));
          break;
        case "copypath":
          navigator.clipboard?.writeText(menu.path).catch(() => {});
          pushToast(`已复制路径: ${menu.path}`);
          break;
        case "toggle-hidden":
          setShowHidden((v) => !v);
          break;
        case "toggle-split":
          handleToggleSplit();
          break;
      }
    },
    [
      activePane.path,
      activePane.selectedPaths,
      activeTab.activePaneIdx,
      activeTab.id,
      handleCreateFile,
      handleCreateFolder,
      handleExtractHere,
      handleExtractToPicked,
      handleExtractToSubfolder,
      handleNewTab,
      handleOpenCompressModal,
      handleOpenEntry,
      handlePaste,
      handleQuickZip,
      handleRenameEntry,
      handleToggleSplit,
      handleTransferToOtherPane,
      handleTrashPaths,
      loadPaneDirectory,
      navigateActivePane,
      openBatchRename,
      openBuiltinViewer,
      pushToast,
      refreshActivePane,
      refreshSystemRoots,
      requestPermanentDelete,
      toggleCommonFolder,
      toggleFavorite,
      updatePane,
      updateTab,
    ]
  );

  // Suppress WebView2/browser default context menu outside text inputs
  useEffect(() => {
    const suppressBrowserMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (!isEditable) {
        e.preventDefault();
      }
    };
    window.addEventListener("contextmenu", suppressBrowserMenu);
    return () => window.removeEventListener("contextmenu", suppressBrowserMenu);
  }, []);

  const openFolderCardContextMenu = useCallback(
    (e: React.MouseEvent, path: string, label: string) => {
      const synthetic: FileEntry = {
        id: path,
        name: label,
        path,
        parentPath: getParentPath(path),
        isDir: true,
        isHidden: false,
        isReadonly: false,
        size: 0,
        modifiedMs: 0,
        modifiedStr: "--",
        createdStr: "--",
        ext: "",
        kind: "folder",
      };
      setContextMenu({ kind: "entry", x: e.clientX, y: e.clientY, entry: synthetic });
    },
    []
  );

  const openBackgroundContextMenu = useCallback(
    (e: React.MouseEvent, paneIdx: 0 | 1) => {
      const p = activeTab.panes[paneIdx];
      setContextMenu({
        kind: "background",
        x: e.clientX,
        y: e.clientY,
        path: p.path,
        isThisPc: p.path === THIS_PC,
        viewMode: p.viewMode,
        sortBy: p.sortBy,
        sortDir: p.sortDir,
      });
    },
    [activeTab.panes]
  );

  const modalActive = Boolean(
    viewerState ||
      openWithSettingsOpen ||
      archiveViewPath ||
      compressTargets ||
      batchTargets ||
      commonFoldersModalOpen ||
      updateModalOpen ||
      inputDialog ||
      confirmDialog ||
      commandOpen
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName || "";
      const typing = tag === "INPUT" || tag === "TEXTAREA";

      if (modalActive) {
        if (e.key === "Escape" && commandOpen) {
          setCommandOpen(false);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((v) => !v);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "t") {
        e.preventDefault();
        handleNewTab(THIS_PC);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "w") {
        e.preventDefault();
        handleCloseTab(activeTab.id);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        handleCreateFolder();
        return;
      }
      if (e.key === "Escape") {
        setContextMenu(null);
        setCommandOpen(false);
        return;
      }
      if (typing) return;

      if ((e.ctrlKey || e.metaKey) && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        setDisplaySettings((prev) => ({
          ...prev,
          fontSize: Math.min(18, prev.fontSize + 1),
        }));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "-") {
        e.preventDefault();
        setDisplaySettings((prev) => ({
          ...prev,
          fontSize: Math.max(11, prev.fontSize - 1),
        }));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "0") {
        e.preventDefault();
        setDisplaySettings(DEFAULT_DISPLAY_SETTINGS);
        pushToast("已恢复默认字体与图标大小");
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        setPreviewOpen((v) => !v);
      } else if (e.key === "F5") {
        e.preventDefault();
        refreshActivePane();
      } else if (e.key === "F2" && primarySelected) {
        e.preventDefault();
        handleRenameEntry(primarySelected);
      } else if (e.key === "Delete" && activePane.selectedPaths.length > 0) {
        e.preventDefault();
        if (e.shiftKey) {
          requestPermanentDelete(activePane.selectedPaths);
        } else {
          handleTrashPaths(activePane.selectedPaths);
        }
      } else if (e.key === "Backspace" && activePane.path !== THIS_PC) {
        e.preventDefault();
        navigateActivePane(getParentPath(activePane.path));
      } else if (e.altKey && e.key === "ArrowLeft" && activePane.historyIndex > 0) {
        e.preventDefault();
        const idx = activePane.historyIndex - 1;
        updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
          ...p,
          historyIndex: idx,
        }));
        loadPaneDirectory(activeTab.id, activeTab.activePaneIdx, activePane.history[idx], {
          skipHistory: true,
        });
      } else if (
        e.altKey &&
        e.key === "ArrowRight" &&
        activePane.historyIndex < activePane.history.length - 1
      ) {
        e.preventDefault();
        const idx = activePane.historyIndex + 1;
        updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
          ...p,
          historyIndex: idx,
        }));
        loadPaneDirectory(activeTab.id, activeTab.activePaneIdx, activePane.history[idx], {
          skipHistory: true,
        });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
          ...p,
          selectedPaths: p.entries.map((x) => x.path),
        }));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        if (activePane.selectedPaths.length > 0) {
          setClipboard({ mode: "copy", paths: activePane.selectedPaths });
          pushToast(`已复制 ${activePane.selectedPaths.length} 项`);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "x") {
        if (activePane.selectedPaths.length > 0) {
          setClipboard({ mode: "cut", paths: activePane.selectedPaths });
          pushToast(`已剪切 ${activePane.selectedPaths.length} 项`);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        handlePaste(activePane.path);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activePane.entries,
    activePane.history,
    activePane.historyIndex,
    activePane.path,
    activePane.selectedPaths,
    activeTab.activePaneIdx,
    activeTab.id,
    handleCloseTab,
    handleCreateFolder,
    handleNewTab,
    handlePaste,
    handleRenameEntry,
    handleTrashPaths,
    loadPaneDirectory,
    modalActive,
    commandOpen,
    navigateActivePane,
    primarySelected,
    pushToast,
    refreshActivePane,
    updatePane,
  ]);

  const paletteCommands: PaletteCommand[] = useMemo(
    () => [
      {
        id: "split",
        label: activeTab.splitMode ? "关闭双栏分屏" : "开启双栏分屏",
        hint: "Split View",
        run: handleToggleSplit,
      },
      {
        id: "preview",
        label: previewOpen ? "收起快速预览面板" : "打开快速预览面板",
        hint: "Space",
        run: () => setPreviewOpen((v) => !v),
      },
      {
        id: "analyzer",
        label: "切换目录空间分析",
        hint: "Storage Analyzer",
        run: () => {
          if (activePane.path !== THIS_PC) {
            updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
              ...p,
              analyzerMode: !p.analyzerMode,
            }));
          }
        },
      },
      {
        id: "theme",
        label:
          theme === "light"
            ? "切换到 Fluent 深色亚克力"
            : "切换到 Fluent 浅色通透",
        hint: "Theme",
        run: () => setTheme((t) => (t === "light" ? "dark" : "light")),
      },
      {
        id: "new-folder",
        label: "新建文件夹",
        hint: "Ctrl+Shift+N",
        run: handleCreateFolder,
      },
      {
        id: "batch-rename",
        label: "批量重命名",
        hint: "Batch Rename",
        run: openBatchRename,
      },
      {
        id: "common-folders",
        label: "自定义「此电脑」常用文件夹",
        hint: "Common Folders",
        run: () => setCommonFoldersModalOpen(true),
      },
      {
        id: "new-tab",
        label: "新建标签页",
        hint: "Ctrl+T",
        run: () => handleNewTab(THIS_PC),
      },
      {
        id: "check-update",
        label: "检查应用更新",
        hint: "Update",
        run: handleOpenUpdateModal,
      },
      {
        id: "display-settings",
        label: "字体与图标大小设置",
        hint: "Display",
        run: () => setDisplaySettingsOpen(true),
      },
      {
        id: "open-with-settings",
        label: "文件默认打开方式设置",
        hint: "Open With",
        run: () => setOpenWithSettingsOpen(true),
      },
    ],
    [
      activePane.path,
      activeTab.activePaneIdx,
      activeTab.id,
      activeTab.splitMode,
      handleCreateFolder,
      handleNewTab,
      handleOpenUpdateModal,
      handleToggleSplit,
      openBatchRename,
      previewOpen,
      theme,
      updatePane,
    ]
  );

  const themeClass =
    theme === "light" ? "theme-fluent-light" : "theme-fluent-dark";

  return (
    <div
      onClick={() => setContextMenu(null)}
      className={`${themeClass} fm-shell h-screen w-screen flex flex-col overflow-hidden`}
    >
      <TitleBar
        tabs={tabs}
        activeTabId={activeTab.id}
        theme={theme}
        updateStatus={updateStatus}
        availableVersion={updateInfo?.version ?? null}
        displaySettingsOpen={displaySettingsOpen}
        displayTriggerRef={displayTriggerRef}
        onSelectTab={setActiveTabId}
        onCloseTab={handleCloseTab}
        onNewTab={() => handleNewTab(THIS_PC)}
        onToggleTheme={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
        onOpenUpdate={handleOpenUpdateModal}
        onToggleDisplaySettings={() => setDisplaySettingsOpen((v) => !v)}
      />

      <Toolbar
        pane={activePane}
        splitMode={activeTab.splitMode}
        previewOpen={previewOpen}
        showHidden={showHidden}
        searchQuery={searchQuery}
        searchRecursive={searchRecursive}
        searchStatus={searchStatus}
        searchInputRef={searchInputRef}
        onBack={() => {
          if (activePane.historyIndex > 0) {
            const idx = activePane.historyIndex - 1;
            updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
              ...p,
              historyIndex: idx,
            }));
            loadPaneDirectory(
              activeTab.id,
              activeTab.activePaneIdx,
              activePane.history[idx],
              { skipHistory: true, clearAnalyzer: true }
            );
          }
        }}
        onForward={() => {
          if (activePane.historyIndex < activePane.history.length - 1) {
            const idx = activePane.historyIndex + 1;
            updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
              ...p,
              historyIndex: idx,
            }));
            loadPaneDirectory(
              activeTab.id,
              activeTab.activePaneIdx,
              activePane.history[idx],
              { skipHistory: true, clearAnalyzer: true }
            );
          }
        }}
        onUp={() => navigateActivePane(getParentPath(activePane.path))}
        onRefresh={refreshActivePane}
        onNavigate={navigateActivePane}
        onSearchChange={setSearchQuery}
        onToggleSearchScope={() => setSearchRecursive((v) => !v)}
        onCreateFolder={handleCreateFolder}
        onCreateFile={handleCreateFile}
        onToggleSplit={handleToggleSplit}
        onChangeView={(mode: ViewMode) =>
          updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
            ...p,
            viewMode: mode,
            analyzerMode: false,
          }))
        }
        onTogglePreview={() => setPreviewOpen((v) => !v)}
        onToggleAnalyzer={() =>
          updatePane(activeTab.id, activeTab.activePaneIdx, (p) => ({
            ...p,
            analyzerMode: !p.analyzerMode,
          }))
        }
        onToggleHidden={() => setShowHidden((v) => !v)}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar
          currentPath={activePane.path}
          drives={drives}
          quickFolders={quickFolders}
          favorites={favorites}
          onNavigate={navigateActivePane}
          onRemoveFavorite={(path) =>
            setFavorites((prev) =>
              prev.filter((f) => f.path.toLowerCase() !== path.toLowerCase())
            )
          }
        />

        <main className="flex-1 flex flex-col md:flex-row min-w-0 min-h-0 overflow-hidden">
          <FilePane
            paneIndex={0}
            pane={activeTab.panes[0]}
            isActive={activeTab.activePaneIdx === 0}
            splitMode={activeTab.splitMode}
            searchQuery={searchQuery}
            searchRecursive={searchRecursive}
            searchStatus={searchStatus}
            searchEntries={searchEntries}
            onCancelSearch={handleCancelSearch}
            onClearSearch={() => setSearchQuery("")}
            drives={drives}
            commonFolders={effectiveCommonFolders}
            favorites={favorites}
            displaySettings={displaySettings}
            colWidths={colWidths}
            onColWidthsChange={setColWidths}
            renamingPath={renamingPath}
            onStartInlineRename={(path) => setRenamingPath(path)}
            onCommitInlineRename={handleCommitInlineRename}
            onCancelInlineRename={() => setRenamingPath(null)}
            onFocusPane={() => {
              setRenamingPath(null);
              updateTab(activeTab.id, (t) => ({ ...t, activePaneIdx: 0 }));
            }}
            onNavigate={(path) => {
              setRenamingPath(null);
              setSearchQuery("");
              loadPaneDirectory(activeTab.id, 0, path, { clearAnalyzer: true });
            }}
            onOpenInNewTab={(path) => handleNewTab(path)}
            onExitAnalyzer={() =>
              updatePane(activeTab.id, 0, (p) => ({ ...p, analyzerMode: false }))
            }
            onFilterChange={(f: FilterKind) =>
              updatePane(activeTab.id, 0, (p) => ({ ...p, filterKind: f }))
            }
            onSortChange={(col: SortField) =>
              updatePane(activeTab.id, 0, (p) => ({
                ...p,
                sortBy: col,
                sortDir:
                  p.sortBy === col && p.sortDir === "asc" ? "desc" : "asc",
              }))
            }
            onSelectPaths={(paths, lastClicked) =>
              updatePane(activeTab.id, 0, (p) => ({
                ...p,
                selectedPaths: paths,
                lastClickedPath: lastClicked,
              }))
            }
            onOpenEntry={(entry) => handleOpenEntry(0, entry)}
            onContextMenu={(e, entry) =>
              setContextMenu({
                kind: "entry",
                x: e.clientX,
                y: e.clientY,
                entry,
              })
            }
            onDriveContextMenu={(e, drive) =>
              setContextMenu({
                kind: "drive",
                x: e.clientX,
                y: e.clientY,
                drive,
              })
            }
            onFolderContextMenu={openFolderCardContextMenu}
            onOpenCommonFoldersSettings={() => setCommonFoldersModalOpen(true)}
            onBackgroundContextMenu={(e) => openBackgroundContextMenu(e, 0)}
            onTransferToOtherPane={handleTransferToOtherPane}
            onDropEntries={handleDropEntries}
          />

          {activeTab.splitMode && (
            <FilePane
              paneIndex={1}
              pane={activeTab.panes[1]}
              isActive={activeTab.activePaneIdx === 1}
              splitMode={activeTab.splitMode}
              searchQuery={searchQuery}
              searchRecursive={searchRecursive}
              searchStatus={searchStatus}
              searchEntries={searchEntries}
              onCancelSearch={handleCancelSearch}
              onClearSearch={() => setSearchQuery("")}
              drives={drives}
              commonFolders={effectiveCommonFolders}
              favorites={favorites}
              displaySettings={displaySettings}
              colWidths={colWidths}
              onColWidthsChange={setColWidths}
              renamingPath={renamingPath}
              onStartInlineRename={(path) => setRenamingPath(path)}
              onCommitInlineRename={handleCommitInlineRename}
              onCancelInlineRename={() => setRenamingPath(null)}
              onFocusPane={() => {
                setRenamingPath(null);
                updateTab(activeTab.id, (t) => ({ ...t, activePaneIdx: 1 }));
              }}
              onNavigate={(path) => {
                setRenamingPath(null);
                setSearchQuery("");
                loadPaneDirectory(activeTab.id, 1, path, { clearAnalyzer: true });
              }}
              onOpenInNewTab={(path) => handleNewTab(path)}
              onExitAnalyzer={() =>
                updatePane(activeTab.id, 1, (p) => ({
                  ...p,
                  analyzerMode: false,
                }))
              }
              onFilterChange={(f: FilterKind) =>
                updatePane(activeTab.id, 1, (p) => ({ ...p, filterKind: f }))
              }
              onSortChange={(col: SortField) =>
                updatePane(activeTab.id, 1, (p) => ({
                  ...p,
                  sortBy: col,
                  sortDir:
                    p.sortBy === col && p.sortDir === "asc" ? "desc" : "asc",
                }))
              }
              onSelectPaths={(paths, lastClicked) =>
                updatePane(activeTab.id, 1, (p) => ({
                  ...p,
                  selectedPaths: paths,
                  lastClickedPath: lastClicked,
                }))
              }
              onOpenEntry={(entry) => handleOpenEntry(1, entry)}
              onContextMenu={(e, entry) =>
                setContextMenu({
                  kind: "entry",
                  x: e.clientX,
                  y: e.clientY,
                  entry,
                })
              }
              onDriveContextMenu={(e, drive) =>
                setContextMenu({
                  kind: "drive",
                  x: e.clientX,
                  y: e.clientY,
                  drive,
                })
              }
              onFolderContextMenu={openFolderCardContextMenu}
              onOpenCommonFoldersSettings={() => setCommonFoldersModalOpen(true)}
              onBackgroundContextMenu={(e) => openBackgroundContextMenu(e, 1)}
              onTransferToOtherPane={handleTransferToOtherPane}
              onDropEntries={handleDropEntries}
            />
          )}
        </main>

        <PreviewPanel
          open={previewOpen}
          entry={previewOpen ? primarySelected : null}
          isFavorite={
            primarySelected ? isFavoritePath(primarySelected.path) : false
          }
          onClose={() => setPreviewOpen(false)}
          onOpenDefault={(entry) =>
            handleOpenEntry(activeTab.activePaneIdx, entry)
          }
          onOpenWithDialog={(entry) =>
            api
              .openWithDialog(entry.path)
              .catch((err) => pushToast(String(err), "error"))
          }
          onOpenTerminal={(entry) =>
            api
              .openInTerminal(entry.path)
              .catch((err) => pushToast(String(err), "error"))
          }
          onRevealExplorer={(entry) =>
            api
              .revealInExplorer(entry.path)
              .catch((err) => pushToast(String(err), "error"))
          }
          onCopyPath={(entry) => {
            navigator.clipboard?.writeText(entry.path).catch(() => {});
            pushToast(`已复制路径: ${entry.path}`);
          }}
          onToggleFavorite={toggleFavorite}
          onViewArchive={(entry) => setArchiveViewPath(entry.path)}
          onExtractArchive={(entry) => handleExtractToSubfolder(entry)}
        />
      </div>

      <StatusBar
        totalCount={
          activePane.path === THIS_PC
            ? drives.length
            : searchQuery.trim() && searchEntries
            ? searchEntries.length
            : activePane.entries.length
        }
        selectedEntries={selectedEntries}
        elapsedMs={
          searchQuery.trim() && searchStatus.elapsedMs !== null
            ? searchStatus.elapsedMs
            : activePane.elapsedMs
        }
        isSearch={Boolean(searchQuery.trim() && searchRecursive)}
        searching={searchStatus.searching}
        scannedCount={searchStatus.scannedCount}
      />

      <ContextMenu
        menu={contextMenu}
        hasClipboard={Boolean(clipboard)}
        splitMode={activeTab.splitMode}
        showHidden={showHidden}
        isFavorite={
          contextMenu?.kind === "entry"
            ? isFavoritePath(contextMenu.entry.path)
            : false
        }
        isCommonFolder={
          contextMenu?.kind === "entry"
            ? isCommonFolderPath(contextMenu.entry.path)
            : false
        }
        openWithPrefs={openWithPrefs}
        onClose={() => setContextMenu(null)}
        onAction={handleContextAction}
        onOpenWithApp={(entry, app) => {
          api
            .openWithApp(entry.path, app.exePath, app.command)
            .catch((err) => pushToast(String(err), "error"));
        }}
        onOpenBuiltin={(entry) =>
          openBuiltinViewer(activeTab.activePaneIdx, entry)
        }
        onSetDefaultOpenTarget={handleSetDefaultOpenTarget}
        onOpenWithSettings={() => setOpenWithSettingsOpen(true)}
      />

      <BuiltinViewerModal
        open={Boolean(viewerState)}
        entry={viewerState?.entry ?? null}
        category={viewerState?.category ?? null}
        siblings={viewerState?.siblings ?? []}
        onSelectEntry={(nextEntry) =>
          setViewerState((prev) => (prev ? { ...prev, entry: nextEntry } : null))
        }
        onClose={() => setViewerState(null)}
        onOpenExternal={(entry) => {
          api.openWithDefault(entry.path).catch((err) =>
            pushToast(`外部程序打开失败: ${String(err)}`, "error")
          );
        }}
        onSaved={handleViewerFileSaved}
        onToast={pushToast}
      />

      <OpenWithSettingsModal
        open={openWithSettingsOpen}
        prefs={openWithPrefs}
        onChange={setOpenWithPrefs}
        onResetAll={() => {
          setOpenWithPrefs(DEFAULT_OPEN_WITH_PREFS);
          pushToast("已恢复所有文件默认打开方式设置", "success");
        }}
        onClose={() => setOpenWithSettingsOpen(false)}
      />

      <BatchRenameModal
        open={Boolean(batchTargets)}
        targets={batchTargets || []}
        onClose={() => setBatchTargets(null)}
        onApplied={(count, errors) => {
          if (errors.length > 0) {
            pushToast(`重命名完成 ${count} 项，${errors.length} 项失败`, "error");
          } else {
            pushToast(`已批量重命名 ${count} 项`, "success");
          }
          refreshActivePane();
        }}
      />

      <ArchiveModal
        open={Boolean(archiveViewPath)}
        archivePath={archiveViewPath}
        onClose={() => setArchiveViewPath(null)}
        onExtracted={(destDir, res) => {
          pushToast(
            `已解压 ${res.processedCount} 个文件到 ${destDir}`,
            "success"
          );
          refreshActivePane();
        }}
        onError={(msg) => pushToast(msg, "error")}
        onInfo={(msg) => pushToast(msg, "info")}
      />

      <CompressModal
        open={Boolean(compressTargets)}
        sources={compressTargets || []}
        defaultDir={
          activePane.path !== THIS_PC
            ? activePane.path
            : compressTargets?.[0]?.parentPath || ""
        }
        existingNames={activePane.entries.map((e) => e.name)}
        onClose={() => setCompressTargets(null)}
        onCompressed={(res) => {
          pushToast(
            `已生成压缩包（共 ${res.processedCount} 个文件，${res.elapsedMs.toFixed(0)} ms）`,
            "success"
          );
          refreshActivePane();
        }}
      />

      <CommonFoldersModal
        open={commonFoldersModalOpen}
        items={effectiveCommonFolders}
        defaultItems={quickFolders}
        onClose={() => setCommonFoldersModalOpen(false)}
        onSave={(next) => {
          setCommonFolders(next);
          pushToast("已保存常用文件夹设置", "success");
        }}
        onResetDefault={() => {
          setCommonFolders(null);
          pushToast("已恢复默认常用文件夹", "success");
        }}
      />

      <CommandPalette
        open={commandOpen}
        commands={paletteCommands}
        drives={drives}
        quickFolders={quickFolders}
        favorites={favorites}
        currentEntries={activePane.entries}
        onClose={() => setCommandOpen(false)}
        onNavigate={navigateActivePane}
        onOpenEntry={(entry) => handleOpenEntry(activeTab.activePaneIdx, entry)}
      />

      <InputDialog
        open={Boolean(inputDialog)}
        title={inputDialog?.title || ""}
        initialValue={inputDialog?.initialValue || ""}
        confirmLabel={inputDialog?.confirmLabel}
        onCancel={() => setInputDialog(null)}
        onConfirm={async (val) => {
          const cb = inputDialog?.onConfirm;
          setInputDialog(null);
          if (cb) await cb(val);
        }}
      />

      <UpdateModal
        open={updateModalOpen}
        currentVersion={appVersion}
        status={updateStatus}
        updateInfo={updateInfo}
        downloadProgress={downloadProgress}
        errorMessage={updateError}
        onClose={() => setUpdateModalOpen(false)}
        onCheck={() => checkForUpdates()}
        onInstall={handleInstallUpdate}
      />

      <DisplaySettingsPopover
        open={displaySettingsOpen}
        settings={displaySettings}
        triggerRef={displayTriggerRef}
        onChange={setDisplaySettings}
        onReset={() => {
          setDisplaySettings(DEFAULT_DISPLAY_SETTINGS);
          pushToast("已恢复默认字体与图标大小");
        }}
        onOpenWithSettings={() => setOpenWithSettingsOpen(true)}
        onClose={() => setDisplaySettingsOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(confirmDialog)}
        title={confirmDialog?.title || ""}
        description={confirmDialog?.description || ""}
        confirmLabel={confirmDialog?.confirmLabel}
        danger={confirmDialog?.danger}
        onConfirm={() => confirmDialog?.onConfirm()}
        onCancel={() => setConfirmDialog(null)}
      />

      <div className="fixed bottom-11 right-4 z-50 flex flex-col items-end gap-2 pointer-events-none">
        <FileOpProgressCard
          progress={activeFileOp}
          startedAt={fileOpStartedAt}
          onCancel={(opId) => {
            api.cancelFileOp(opId).catch(() => {});
          }}
        />
        <ToastList toasts={toasts} inline />
      </div>
    </div>
  );
}
