import {
  AppWindow,
  ExternalLink,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useEffect } from "react";
import {
  BUILTIN_CATEGORIES_META,
  describeOpenTarget,
} from "../lib/builtinFormats";
import type {
  BuiltinViewerCategory,
  OpenWithPreferences,
} from "../types/explorer";

interface OpenWithSettingsModalProps {
  open: boolean;
  prefs: OpenWithPreferences;
  onChange: (next: OpenWithPreferences) => void;
  onResetAll: () => void;
  onClose: () => void;
}

export function OpenWithSettingsModal({
  open,
  prefs,
  onChange,
  onResetAll,
  onClose,
}: OpenWithSettingsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const customExtensions = Object.entries(prefs.extensions).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  const hasAnyCustomization =
    customExtensions.length > 0 ||
    Object.values(prefs.categories).some((v) => v && v !== "builtin");

  const setCategoryMode = (
    catId: BuiltinViewerCategory,
    mode: "builtin" | "system"
  ) => {
    const nextCats = { ...prefs.categories };
    if (mode === "builtin") {
      delete nextCats[catId];
    } else {
      nextCats[catId] = "system";
    }
    onChange({ ...prefs, categories: nextCats });
  };

  const removeExtRule = (extKey: string) => {
    const nextExts = { ...prefs.extensions };
    delete nextExts[extKey];
    onChange({ ...prefs, extensions: nextExts });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-2xl max-h-[84vh] rounded-2xl fm-surface-solid flex flex-col overflow-hidden text-xs">
        {/* Header */}
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between shrink-0"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <div className="flex items-center gap-2 font-semibold text-sm">
            <SlidersHorizontal
              className="w-4 h-4"
              style={{ color: "var(--fm-accent)" }}
            />
            <span>文件默认打开方式设置</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg fm-hover"
            style={{ color: "var(--fm-text-subtle)" }}
            title="关闭 (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto fm-scroll p-5 space-y-6">
          {/* Category defaults */}
          <section className="space-y-2.5">
            <div>
              <h3 className="font-semibold text-sm">内置格式默认打开方式</h3>
              <p
                className="text-[11px] mt-0.5"
                style={{ color: "var(--fm-text-subtle)" }}
              >
                双击文件时，若未对该扩展名单独设置“打开方式”，将按以下分类规则决定使用 NovaFiles 内置打开或系统默认程序。
              </p>
            </div>

            <div
              className="rounded-xl border divide-y overflow-hidden"
              style={{ borderColor: "var(--fm-border)" }}
            >
              {BUILTIN_CATEGORIES_META.map((cat) => {
                const mode = prefs.categories[cat.id] ?? "builtin";
                return (
                  <div
                    key={cat.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                    style={{ borderColor: "var(--fm-border)" }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{cat.label}</div>
                      <div
                        className="text-[11px] mt-0.5"
                        style={{ color: "var(--fm-text-subtle)" }}
                      >
                        {cat.desc}
                      </div>
                      <div
                        className="text-[10px] font-mono mt-0.5 truncate"
                        style={{ color: "var(--fm-text-subtle)" }}
                      >
                        {cat.examples}
                      </div>
                    </div>

                    <div
                      className="flex items-center p-0.5 rounded-lg border shrink-0"
                      style={{ borderColor: "var(--fm-border)" }}
                    >
                      <button
                        type="button"
                        onClick={() => setCategoryMode(cat.id, "builtin")}
                        className="px-2.5 py-1 rounded-md flex items-center gap-1 transition"
                        style={
                          mode === "builtin"
                            ? {
                                background: "var(--fm-accent-soft)",
                                color: "var(--fm-accent)",
                                fontWeight: 600,
                              }
                            : { color: "var(--fm-text-muted)" }
                        }
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>内置打开</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCategoryMode(cat.id, "system")}
                        className="px-2.5 py-1 rounded-md flex items-center gap-1 transition"
                        style={
                          mode === "system"
                            ? {
                                background: "var(--fm-accent-soft)",
                                color: "var(--fm-accent)",
                                fontWeight: 600,
                              }
                            : { color: "var(--fm-text-muted)" }
                        }
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>系统默认</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Custom per-extension rules */}
          <section className="space-y-2.5">
            <div>
              <h3 className="font-semibold text-sm">
                已自定义的扩展名默认打开方式 ({customExtensions.length})
              </h3>
              <p
                className="text-[11px] mt-0.5"
                style={{ color: "var(--fm-text-subtle)" }}
              >
                在任意文件上右键「打开方式 ▸ 设为默认」即可将特定扩展名绑定为指定软件（优先级高于上方分类设置）。
              </p>
            </div>

            {customExtensions.length === 0 ? (
              <div
                className="rounded-xl border p-4 text-center"
                style={{
                  borderColor: "var(--fm-border)",
                  color: "var(--fm-text-subtle)",
                }}
              >
                暂无单独设置的扩展名规则
              </div>
            ) : (
              <div
                className="rounded-xl border divide-y overflow-hidden"
                style={{ borderColor: "var(--fm-border)" }}
              >
                {customExtensions.map(([extKey, target]) => (
                  <div
                    key={extKey}
                    className="px-3.5 py-2 flex items-center justify-between gap-3"
                    style={{ borderColor: "var(--fm-border)" }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="px-2 py-0.5 rounded font-mono font-semibold uppercase shrink-0"
                        style={{
                          background: "var(--fm-accent-soft)",
                          color: "var(--fm-accent)",
                        }}
                      >
                        .{extKey}
                      </span>
                      <span className="flex items-center gap-1.5 truncate">
                        {target.mode === "builtin" ? (
                          <Sparkles className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                        ) : target.mode === "app" ? (
                          <AppWindow className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        ) : (
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="truncate">
                          {describeOpenTarget(target, null)}
                        </span>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => removeExtRule(extKey)}
                      className="px-2 py-1 rounded-lg border fm-hover text-red-500 flex items-center gap-1 shrink-0"
                      style={{ borderColor: "var(--fm-border)" }}
                      title="恢复默认规则"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>移除</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div
          className="px-5 py-3 border-t flex items-center justify-between gap-2 shrink-0"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <button
            type="button"
            disabled={!hasAnyCustomization}
            onClick={onResetAll}
            className="px-3 py-1.5 rounded-lg border fm-hover flex items-center gap-1.5 disabled:opacity-35"
            style={{ borderColor: "var(--fm-border-strong)" }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>全部恢复默认</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg fm-btn-primary font-medium"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
