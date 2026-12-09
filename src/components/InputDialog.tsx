import { useEffect, useRef, useState } from "react";

interface InputDialogProps {
  open: boolean;
  title: string;
  initialValue: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: (value: string) => void;
}

export function InputDialog({
  open,
  title,
  initialValue,
  confirmLabel = "确定",
  onCancel,
  onConfirm,
}: InputDialogProps) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setValue(initialValue);
      setTimeout(() => {
        inputRef.current?.focus();
        const dotIdx = initialValue.lastIndexOf(".");
        if (dotIdx > 0) {
          inputRef.current?.setSelectionRange(0, dotIdx);
        } else {
          inputRef.current?.select();
        }
      }, 15);
    }
  }, [open, initialValue]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3">
      <div className="fm-surface-solid w-full max-w-md rounded-2xl overflow-hidden">
        <div
          className="px-4 py-3 border-b font-semibold text-sm"
          style={{ borderColor: "var(--fm-border)" }}
        >
          {title}
        </div>
        <div className="p-4">
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && value.trim()) onConfirm(value.trim());
              if (e.key === "Escape") onCancel();
            }}
            className="w-full h-9 px-3 rounded-lg border bg-transparent outline-none text-xs"
            style={{ borderColor: "var(--fm-border-strong)" }}
          />
        </div>
        <div
          className="px-4 py-2.5 border-t flex justify-end gap-2 text-xs"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded-lg border fm-hover"
            style={{ borderColor: "var(--fm-border)" }}
          >
            取消
          </button>
          <button
            type="button"
            disabled={!value.trim()}
            onClick={() => onConfirm(value.trim())}
            className="px-4 py-1.5 rounded-lg fm-btn-primary font-medium disabled:opacity-45"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
