import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { useEffect } from "react";
import { api, formatBytes } from "../lib/api";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "installing"
  | "error";

export interface UpdateInfo {
  version: string;
  date?: string;
  body?: string;
}

interface UpdateModalProps {
  open: boolean;
  currentVersion: string;
  status: UpdateStatus;
  updateInfo: UpdateInfo | null;
  downloadProgress: { downloaded: number; total: number | null };
  errorMessage: string | null;
  onClose: () => void;
  onCheck: () => void;
  onInstall: () => void;
}

const RELEASES_URL = "https://github.com/1423926549/novafiles/releases";

export function UpdateModal({
  open,
  currentVersion,
  status,
  updateInfo,
  downloadProgress,
  errorMessage,
  onClose,
  onCheck,
  onInstall,
}: UpdateModalProps) {
  const locked = status === "downloading" || status === "installing";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !locked) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, locked, onClose]);

  if (!open) return null;

  const pct =
    downloadProgress.total && downloadProgress.total > 0
      ? Math.min(
          100,
          Math.round((downloadProgress.downloaded / downloadProgress.total) * 100)
        )
      : null;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3">
      <div className="fm-surface-solid w-full max-w-lg rounded-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div
          className="px-4 py-3 border-b flex items-center justify-between"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <div>
            <h3 className="font-semibold text-sm">软件更新</h3>
            <p
              className="text-xs mt-0.5 font-mono"
              style={{ color: "var(--fm-text-muted)" }}
            >
              NovaFiles v{currentVersion} · github.com/1423926549/novafiles
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={locked}
            className="p-1.5 rounded-lg fm-hover disabled:opacity-35"
            title="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto fm-scroll text-xs">
          {status === "checking" && (
            <div className="py-6 flex flex-col items-center justify-center gap-2.5">
              <Loader2
                className="w-6 h-6 animate-spin"
                style={{ color: "var(--fm-accent)" }}
              />
              <span style={{ color: "var(--fm-text-muted)" }}>
                正在连接 GitHub 检查最新版本...
              </span>
            </div>
          )}

          {(status === "idle" || status === "up-to-date") && (
            <div className="py-5 flex flex-col items-center justify-center gap-2.5 text-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-500" />
              <div className="font-medium text-sm">
                当前已是最新版本 (v{currentVersion})
              </div>
              <p style={{ color: "var(--fm-text-muted)" }}>
                新版本发布到 GitHub Releases 后，可直接在应用内一键下载并更新。
              </p>
            </div>
          )}

          {status === "available" && updateInfo && (
            <div className="space-y-3">
              <div
                className="p-3 rounded-xl border flex items-center justify-between gap-2"
                style={{
                  borderColor: "var(--fm-accent)",
                  background: "var(--fm-accent-soft)",
                }}
              >
                <div className="flex items-center gap-2">
                  <ArrowUpCircle
                    className="w-5 h-5 shrink-0"
                    style={{ color: "var(--fm-accent)" }}
                  />
                  <div>
                    <div className="font-semibold text-sm">
                      发现新版本 v{updateInfo.version}
                    </div>
                    {updateInfo.date && (
                      <div
                        className="text-[11px] font-mono mt-0.5"
                        style={{ color: "var(--fm-text-muted)" }}
                      >
                        发布于 {updateInfo.date}
                      </div>
                    )}
                  </div>
                </div>
                <span
                  className="font-mono text-[11px] px-2 py-0.5 rounded"
                  style={{
                    background: "var(--fm-surface-solid)",
                    color: "var(--fm-accent)",
                  }}
                >
                  v{currentVersion} → v{updateInfo.version}
                </span>
              </div>

              {updateInfo.body && (
                <div>
                  <div
                    className="font-medium mb-1.5"
                    style={{ color: "var(--fm-text-muted)" }}
                  >
                    更新说明
                  </div>
                  <pre
                    className="p-3 rounded-xl border whitespace-pre-wrap break-words font-sans text-xs max-h-48 overflow-y-auto fm-scroll"
                    style={{
                      borderColor: "var(--fm-border)",
                      background: "var(--fm-window-bg)",
                    }}
                  >
                    {updateInfo.body}
                  </pre>
                </div>
              )}
            </div>
          )}

          {status === "downloading" && (
            <div className="py-4 space-y-3">
              <div className="flex items-center justify-between font-medium">
                <span className="flex items-center gap-2">
                  <Loader2
                    className="w-4 h-4 animate-spin"
                    style={{ color: "var(--fm-accent)" }}
                  />
                  <span>正在下载安装包并校验数字签名...</span>
                </span>
                <span
                  className="font-mono"
                  style={{ color: "var(--fm-accent)" }}
                >
                  {pct !== null ? `${pct}%` : formatBytes(downloadProgress.downloaded)}
                </span>
              </div>
              <div
                className="h-2.5 w-full rounded-full overflow-hidden relative"
                style={{ background: "var(--fm-bar-track)" }}
              >
                {pct !== null ? (
                  <div
                    className="h-full rounded-full transition-all duration-150"
                    style={{
                      width: `${pct}%`,
                      background: "var(--fm-accent)",
                    }}
                  />
                ) : (
                  <div
                    className="h-full rounded-full fm-indeterminate-bar"
                    style={{ background: "var(--fm-accent)" }}
                  />
                )}
              </div>
              <div
                className="flex items-center justify-between text-[11px] font-mono"
                style={{ color: "var(--fm-text-subtle)" }}
              >
                <span>已下载 {formatBytes(downloadProgress.downloaded)}</span>
                {downloadProgress.total !== null && (
                  <span>总大小 {formatBytes(downloadProgress.total)}</span>
                )}
              </div>
            </div>
          )}

          {status === "installing" && (
            <div className="py-6 flex flex-col items-center justify-center gap-2.5 text-center">
              <Loader2
                className="w-6 h-6 animate-spin"
                style={{ color: "var(--fm-accent)" }}
              />
              <div className="font-medium">
                下载完成，正在安装更新并重启 NovaFiles...
              </div>
            </div>
          )}

          {status === "error" && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-500 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="min-w-0 break-words">
                  <div className="font-medium">检查或安装更新失败</div>
                  <div className="mt-1 text-[11px] opacity-90">
                    {errorMessage || "未知错误，请稍后重试"}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div
          className="px-4 py-3 border-t flex items-center justify-between gap-2 text-xs"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <button
            type="button"
            onClick={() =>
              api.openWithDefault(RELEASES_URL).catch(() => {})
            }
            className="px-2.5 py-1.5 rounded-lg border fm-hover flex items-center gap-1.5"
            style={{
              borderColor: "var(--fm-border)",
              color: "var(--fm-text-muted)",
            }}
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>GitHub 发布页</span>
          </button>

          <div className="flex items-center gap-2">
            {!locked && (
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg border fm-hover"
                style={{ borderColor: "var(--fm-border-strong)" }}
              >
                关闭
              </button>
            )}

            {(status === "idle" || status === "up-to-date" || status === "error") && (
              <button
                type="button"
                onClick={onCheck}
                className="px-3.5 py-1.5 rounded-lg fm-btn-primary font-medium flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{status === "error" ? "重试" : "重新检查"}</span>
              </button>
            )}

            {status === "available" && (
              <button
                type="button"
                onClick={onInstall}
                className="px-4 py-1.5 rounded-lg fm-btn-primary font-medium flex items-center gap-1.5"
              >
                <ArrowUpCircle className="w-3.5 h-3.5" />
                <span>立即下载并更新</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
