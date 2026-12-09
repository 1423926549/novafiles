import type { ToastItem } from "../types/explorer";

export function ToastList({ toasts }: { toasts: ToastItem[] }) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-11 right-4 z-50 flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto fm-surface-solid px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-2 ${
            t.tone === "error" ? "text-red-500" : ""
          }`}
        >
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}
