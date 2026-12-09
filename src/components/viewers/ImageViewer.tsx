import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useState } from "react";
import { formatBytes, toAssetUrl } from "../../lib/api";
import type { FileEntry } from "../../types/explorer";

interface ImageViewerProps {
  entry: FileEntry;
  siblings: FileEntry[];
  onSelectEntry: (entry: FileEntry) => void;
  onOpenExternal: () => void;
}

export function ImageViewer({
  entry,
  siblings,
  onSelectEntry,
  onOpenExternal,
}: ImageViewerProps) {
  const [scale, setScale] = useState(1);
  const [fitMode, setFitMode] = useState(true);
  const [rotation, setRotation] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOrigin, setDragOrigin] = useState({ x: 0, y: 0 });
  const [naturalSize, setNaturalSize] = useState<{
    w: number;
    h: number;
  } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const curIndex = siblings.findIndex((s) => s.path === entry.path);
  const hasPrev = curIndex > 0;
  const hasNext = curIndex >= 0 && curIndex < siblings.length - 1;

  useEffect(() => {
    setScale(1);
    setFitMode(true);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
    setNaturalSize(null);
    setLoadFailed(false);
  }, [entry.path]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && hasPrev) {
        e.preventDefault();
        onSelectEntry(siblings[curIndex - 1]);
      } else if (e.key === "ArrowRight" && hasNext) {
        e.preventDefault();
        onSelectEntry(siblings[curIndex + 1]);
      } else if (e.key === "+" || e.key === "=") {
        setFitMode(false);
        setScale((s) => Math.min(10, Number((s * 1.2).toFixed(2))));
      } else if (e.key === "-") {
        setFitMode(false);
        setScale((s) => Math.max(0.1, Number((s / 1.2).toFixed(2))));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [curIndex, hasNext, hasPrev, onSelectEntry, siblings]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setFitMode(false);
    setScale((prev) =>
      Math.max(0.1, Math.min(10, Number((prev * factor).toFixed(2))))
    );
  };

  const resetView = () => {
    setFitMode(true);
    setScale(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  };

  const toggleFitOrActual = () => {
    if (fitMode) {
      setFitMode(false);
      setScale(1);
      setOffset({ x: 0, y: 0 });
    } else {
      resetView();
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden text-xs select-none">
      {/* Canvas */}
      <div
        className="flex-1 relative overflow-hidden flex items-center justify-center"
        style={{
          backgroundColor: "#0f141e",
          backgroundImage:
            "radial-gradient(rgba(255,255,255,0.06) 1px, transparent 0)",
          backgroundSize: "18px 18px",
          cursor: dragging ? "grabbing" : !fitMode ? "grab" : "default",
        }}
        onWheel={handleWheel}
        onDoubleClick={toggleFitOrActual}
        onMouseDown={(e) => {
          if (fitMode && scale === 1) return;
          setDragging(true);
          setDragOrigin({ x: e.clientX - offset.x, y: e.clientY - offset.y });
        }}
        onMouseMove={(e) => {
          if (!dragging) return;
          setOffset({
            x: e.clientX - dragOrigin.x,
            y: e.clientY - dragOrigin.y,
          });
        }}
        onMouseUp={() => setDragging(false)}
        onMouseLeave={() => setDragging(false)}
      >
        {loadFailed ? (
          <div className="flex flex-col items-center gap-3 text-slate-300">
            <div className="text-sm font-medium">图片解码失败</div>
            <button
              type="button"
              onClick={onOpenExternal}
              className="px-3 py-1.5 rounded-lg fm-btn-primary font-medium"
            >
              用系统默认看图软件打开
            </button>
          </div>
        ) : (
          <img
            src={toAssetUrl(entry.path)}
            alt={entry.name}
            draggable={false}
            onLoad={(e) => {
              setNaturalSize({
                w: e.currentTarget.naturalWidth,
                h: e.currentTarget.naturalHeight,
              });
            }}
            onError={() => setLoadFailed(true)}
            style={{
              transform: `translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg) scale(${
                fitMode ? 1 : scale
              })`,
              maxWidth: fitMode ? "92%" : "none",
              maxHeight: fitMode ? "92%" : "none",
              transition: dragging ? "none" : "transform 120ms ease-out",
            }}
            className="object-contain shadow-2xl"
          />
        )}

        {hasPrev && (
          <button
            type="button"
            onClick={() => onSelectEntry(siblings[curIndex - 1])}
            className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center transition"
            title="上一张 (←)"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {hasNext && (
          <button
            type="button"
            onClick={() => onSelectEntry(siblings[curIndex + 1])}
            className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center transition"
            title="下一张 (→)"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Controls Bar */}
      <div
        className="px-4 py-2 border-t flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{
          borderColor: "var(--fm-border)",
          background: "var(--fm-surface)",
        }}
      >
        <div
          className="flex items-center gap-3 font-mono text-[11px]"
          style={{ color: "var(--fm-text-muted)" }}
        >
          {naturalSize && (
            <span>
              {naturalSize.w} × {naturalSize.h}
            </span>
          )}
          <span>{formatBytes(entry.size)}</span>
          {siblings.length > 1 && curIndex >= 0 && (
            <span>
              {curIndex + 1} / {siblings.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setFitMode(false);
              setScale((s) => Math.max(0.1, Number((s / 1.25).toFixed(2))));
            }}
            className="p-1.5 rounded-lg border fm-hover"
            style={{ borderColor: "var(--fm-border)" }}
            title="缩小 (-)"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono w-12 text-center">
            {fitMode ? "适应" : `${Math.round(scale * 100)}%`}
          </span>
          <button
            type="button"
            onClick={() => {
              setFitMode(false);
              setScale((s) => Math.min(10, Number((s * 1.25).toFixed(2))));
            }}
            className="p-1.5 rounded-lg border fm-hover"
            style={{ borderColor: "var(--fm-border)" }}
            title="放大 (+)"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleFitOrActual}
            className="px-2.5 py-1.5 rounded-lg border fm-hover flex items-center gap-1"
            style={{ borderColor: "var(--fm-border)" }}
            title="切换适应窗口 / 1:1 原始大小"
          >
            {fitMode ? (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>1:1</span>
              </>
            ) : (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>适应窗口</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setRotation((r) => r - 90)}
            className="p-1.5 rounded-lg border fm-hover"
            style={{ borderColor: "var(--fm-border)" }}
            title="逆时针旋转 90°"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => r + 90)}
            className="p-1.5 rounded-lg border fm-hover"
            style={{ borderColor: "var(--fm-border)" }}
            title="顺时针旋转 90°"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
