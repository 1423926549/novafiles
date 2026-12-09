import { ExternalLink, RefreshCw } from "lucide-react";
import { useState } from "react";
import { formatBytes, toAssetUrl } from "../../lib/api";
import type { FileEntry } from "../../types/explorer";

interface PdfViewerProps {
  entry: FileEntry;
  onOpenExternal: () => void;
}

export function PdfViewer({ entry, onOpenExternal }: PdfViewerProps) {
  const [reloadToken, setReloadToken] = useState(0);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden text-xs">
      <div
        className="px-3 py-1.5 border-b flex items-center justify-between gap-2 shrink-0"
        style={{
          borderColor: "var(--fm-border)",
          background: "var(--fm-surface)",
          color: "var(--fm-text-muted)",
        }}
      >
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span>WebView2 原生 PDF 阅读器</span>
          <span>·</span>
          <span>{formatBytes(entry.size)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setReloadToken((n) => n + 1)}
            className="px-2 py-1 rounded-lg border fm-hover flex items-center gap-1"
            style={{ borderColor: "var(--fm-border)" }}
            title="重新加载 PDF"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>刷新</span>
          </button>
          <button
            type="button"
            onClick={onOpenExternal}
            className="px-2.5 py-1 rounded-lg border fm-hover flex items-center gap-1"
            style={{ borderColor: "var(--fm-border)" }}
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>外部阅读器打开</span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 bg-neutral-200 dark:bg-neutral-900">
        <iframe
          key={`${entry.path}-${reloadToken}`}
          src={toAssetUrl(entry.path)}
          title={entry.name}
          className="w-full h-full border-0 bg-white"
        />
      </div>
    </div>
  );
}
