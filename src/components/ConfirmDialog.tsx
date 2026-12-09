import { AlertTriangle, X } from "lucide-react";
import { useEffect } from "react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "确认",
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3">
      <div className="fm-surface-solid w-full max-w-md rounded-2xl overflow-hidden flex flex-col">
        <div
          className="px-4 py-3 border-b flex items-center justify-between"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle
              className={`w-4 h-4 ${danger ? "text-red-500" : "text-amber-500"}`}
            />
            <h3 className="font-semibold text-sm">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1 rounded-lg fm-hover"
            title="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className="p-4 text-xs leading-relaxed whitespace-pre-line"
          style={{ color: "var(--fm-text-muted)" }}
        >
          {description}
        </div>

        <div
          className="px-4 py-3 border-t flex items-center justify-end gap-2 text-xs"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-1.5 rounded-lg border fm-hover"
            style={{ borderColor: "var(--fm-border-strong)" }}
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-1.5 rounded-lg font-medium ${
              danger
                ? "bg-red-500 hover:bg-red-600 text-white"
                : "fm-btn-primary"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
