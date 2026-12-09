import {
  ChevronRight,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Type,
  X,
} from "lucide-react";
import { useEffect, useRef } from "react";
import type { DisplaySettings } from "../types/explorer";

interface DisplaySettingsPopoverProps {
  open: boolean;
  settings: DisplaySettings;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  onChange: (next: DisplaySettings) => void;
  onReset: () => void;
  onOpenWithSettings?: () => void;
  onClose: () => void;
}

const FONT_PRESETS = [
  { label: "紧凑", value: 12 },
  { label: "默认", value: 13 },
  { label: "舒适", value: 14 },
  { label: "大号", value: 16 },
];

const ICON_PRESETS = [
  { label: "小", value: 14 },
  { label: "标准", value: 16 },
  { label: "中大", value: 20 },
  { label: "大号", value: 24 },
  { label: "特大", value: 28 },
];

export function DisplaySettingsPopover({
  open,
  settings,
  triggerRef,
  onChange,
  onReset,
  onOpenWithSettings,
  onClose,
}: DisplaySettingsPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, triggerRef, onClose]);

  if (!open) return null;

  const isDefault = settings.fontSize === 13 && settings.iconSize === 16;

  const setFontSize = (val: number) => {
    const clamped = Math.max(11, Math.min(18, Math.round(val)));
    onChange({ ...settings, fontSize: clamped });
  };

  const setIconSize = (val: number) => {
    const clamped = Math.max(14, Math.min(28, Math.round(val)));
    onChange({ ...settings, iconSize: clamped });
  };

  return (
    <div
      ref={panelRef}
      onClick={(e) => e.stopPropagation()}
      className="fixed top-12 right-3 z-50 w-80 rounded-2xl p-4 fm-surface-solid text-xs select-none space-y-4"
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-semibold text-sm">
          <Type className="w-4 h-4" style={{ color: "var(--fm-accent)" }} />
          <span>字体与图标大小</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg fm-hover"
          style={{ color: "var(--fm-text-subtle)" }}
          title="关闭"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Font Size */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-medium" style={{ color: "var(--fm-text-muted)" }}>
            界面字号
          </span>
          <span
            className="font-mono text-[11px] px-1.5 py-0.5 rounded"
            style={{
              background: "var(--fm-accent-soft)",
              color: "var(--fm-accent)",
            }}
          >
            {settings.fontSize} px
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFontSize(settings.fontSize - 1)}
            disabled={settings.fontSize <= 11}
            className="w-7 h-7 rounded-lg border fm-hover flex items-center justify-center disabled:opacity-35 shrink-0"
            style={{ borderColor: "var(--fm-border)" }}
            title="减小字号"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={11}
            max={18}
            step={1}
            value={settings.fontSize}
            onChange={(e) => setFontSize(Number(e.target.value))}
            className="flex-1 accent-[var(--fm-accent)] cursor-pointer"
          />
          <button
            type="button"
            onClick={() => setFontSize(settings.fontSize + 1)}
            disabled={settings.fontSize >= 18}
            className="w-7 h-7 rounded-lg border fm-hover flex items-center justify-center disabled:opacity-35 shrink-0"
            style={{ borderColor: "var(--fm-border)" }}
            title="增大字号"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {FONT_PRESETS.map((p) => {
            const active = settings.fontSize === p.value;
            return (
              <button
                key={p.value}
                type="button"
                onClick={() => setFontSize(p.value)}
                className={`py-1 rounded-lg border text-[11px] transition ${
                  active ? "font-semibold" : "fm-hover"
                }`}
                style={
                  active
                    ? {
                        borderColor: "var(--fm-accent)",
                        background: "var(--fm-accent-soft)",
                        color: "var(--fm-accent)",
                      }
                    : {
                        borderColor: "var(--fm-border)",
                        color: "var(--fm-text-muted)",
                      }
                }
              >
                {p.label} {p.value}
              </button>
            );
          })}
        </div>
      </div>

      {/* Icon Size */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-medium" style={{ color: "var(--fm-text-muted)" }}>
            文件图标大小
          </span>
          <span
            className="font-mono text-[11px] px-1.5 py-0.5 rounded"
            style={{
              background: "var(--fm-accent-soft)",
              color: "var(--fm-accent)",
            }}
          >
            {settings.iconSize} px
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIconSize(settings.iconSize - 2)}
            disabled={settings.iconSize <= 14}
            className="w-7 h-7 rounded-lg border fm-hover flex items-center justify-center disabled:opacity-35 shrink-0"
            style={{ borderColor: "var(--fm-border)" }}
            title="减小图标"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={14}
            max={28}
            step={2}
            value={settings.iconSize}
            onChange={(e) => setIconSize(Number(e.target.value))}
            className="flex-1 accent-[var(--fm-accent)] cursor-pointer"
          />
          <button
            type="button"
            onClick={() => setIconSize(settings.iconSize + 2)}
            disabled={settings.iconSize >= 28}
            className="w-7 h-7 rounded-lg border fm-hover flex items-center justify-center disabled:opacity-35 shrink-0"
            style={{ borderColor: "var(--fm-border)" }}
            title="增大图标"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="grid grid-cols-5 gap-1">
          {ICON_PRESETS.map((p) => {
            const active = settings.iconSize === p.value;
            return (
              <button
                key={p.value}
                type="button"
                onClick={() => setIconSize(p.value)}
                className={`py-1 rounded-lg border text-[11px] transition ${
                  active ? "font-semibold" : "fm-hover"
                }`}
                style={
                  active
                    ? {
                        borderColor: "var(--fm-accent)",
                        background: "var(--fm-accent-soft)",
                        color: "var(--fm-accent)",
                      }
                    : {
                        borderColor: "var(--fm-border)",
                        color: "var(--fm-text-muted)",
                      }
                }
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Open-with preferences shortcut */}
      {onOpenWithSettings && (
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenWithSettings();
          }}
          className="w-full px-3 py-2 rounded-xl border fm-hover flex items-center justify-between text-left transition"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <span className="flex items-center gap-2 font-medium">
            <SlidersHorizontal
              className="w-3.5 h-3.5"
              style={{ color: "var(--fm-accent)" }}
            />
            <span>文件默认打开方式设置</span>
          </span>
          <ChevronRight
            className="w-3.5 h-3.5"
            style={{ color: "var(--fm-text-subtle)" }}
          />
        </button>
      )}

      {/* Footer */}
      <div
        className="pt-2.5 border-t flex items-center justify-between gap-2"
        style={{ borderColor: "var(--fm-border)" }}
      >
        <span
          className="text-[11px] font-mono"
          style={{ color: "var(--fm-text-subtle)" }}
        >
          Ctrl + / - / 0
        </span>
        <button
          type="button"
          onClick={onReset}
          disabled={isDefault}
          className="px-2.5 py-1 rounded-lg border fm-hover flex items-center gap-1.5 text-[11px] disabled:opacity-35"
          style={{ borderColor: "var(--fm-border-strong)" }}
        >
          <RotateCcw className="w-3 h-3" />
          <span>恢复默认</span>
        </button>
      </div>
    </div>
  );
}
