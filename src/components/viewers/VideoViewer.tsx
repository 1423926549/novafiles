import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatBytes, toAssetUrl } from "../../lib/api";
import type { FileEntry } from "../../types/explorer";

interface VideoViewerProps {
  entry: FileEntry;
  siblings: FileEntry[];
  onSelectEntry: (entry: FileEntry) => void;
  onOpenExternal: () => void;
}

export function VideoViewer({
  entry,
  siblings,
  onSelectEntry,
  onOpenExternal,
}: VideoViewerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [rate, setRate] = useState(1);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [codecWarning, setCodecWarning] = useState<string | null>(null);

  const curIndex = siblings.findIndex((s) => s.path === entry.path);
  const hasPrev = curIndex > 0;
  const hasNext = curIndex >= 0 && curIndex < siblings.length - 1;

  useEffect(() => {
    setDims(null);
    setCodecWarning(null);
  }, [entry.path]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
  }, [rate, entry.path]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const vid = videoRef.current;
      if (!vid) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (vid.paused) vid.play().catch(() => {});
        else vid.pause();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        vid.currentTime = Math.max(0, vid.currentTime - 5);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        vid.currentTime = Math.min(vid.duration || vid.currentTime + 5, vid.currentTime + 5);
      } else if (e.key.toLowerCase() === "m") {
        vid.muted = !vid.muted;
      } else if (e.key.toLowerCase() === "f") {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          vid.requestFullscreen?.().catch(() => {});
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden text-xs">
      {/* Video stage */}
      <div className="flex-1 bg-black relative flex items-center justify-center min-h-0 overflow-hidden">
        {codecWarning ? (
          <div className="p-6 text-center max-w-md space-y-3 text-slate-200">
            <AlertTriangle className="w-10 h-10 text-amber-400 mx-auto" />
            <div className="text-sm font-semibold">无法使用内置引擎完整播放</div>
            <div className="text-slate-400 leading-relaxed">{codecWarning}</div>
            <button
              type="button"
              onClick={onOpenExternal}
              className="px-4 py-2 rounded-lg fm-btn-primary font-medium inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>用系统默认播放器打开</span>
            </button>
          </div>
        ) : (
          <video
            key={entry.path}
            ref={videoRef}
            src={toAssetUrl(entry.path)}
            controls
            autoPlay
            onLoadedData={(e) => {
              const v = e.currentTarget;
              v.playbackRate = rate;
              setDims({ w: v.videoWidth, h: v.videoHeight });
              if (v.videoWidth === 0) {
                setCodecWarning(
                  "当前视频轨道编码（如 HEVC/Dolby 等）暂不被内置 WebView2 渲染引擎支持。"
                );
              }
            }}
            onError={() =>
              setCodecWarning(
                "当前视频格式或音视频编码暂不被 WebView2 原生支持，请改用系统外部播放器。"
              )
            }
            className="w-full h-full max-h-full object-contain outline-none"
          />
        )}
      </div>

      {/* Footer Bar */}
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
          <span>{(entry.ext || "VIDEO").toUpperCase()}</span>
          <span>{formatBytes(entry.size)}</span>
          {dims && dims.w > 0 && (
            <span>
              {dims.w} × {dims.h}
            </span>
          )}
          <span className="hidden sm:inline" style={{ color: "var(--fm-text-subtle)" }}>
            Space 暂停 · ←/→ 快退/快进5秒 · F 全屏
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {[0.5, 1, 1.25, 1.5, 2].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRate(r)}
              className="px-2 py-1 rounded-md border font-mono text-[11px] transition"
              style={
                rate === r
                  ? {
                      borderColor: "var(--fm-accent)",
                      background: "var(--fm-accent-soft)",
                      color: "var(--fm-accent)",
                      fontWeight: 600,
                    }
                  : { borderColor: "var(--fm-border)", color: "var(--fm-text-muted)" }
              }
            >
              {r}x
            </button>
          ))}

          {siblings.length > 1 && (
            <div className="flex items-center gap-1 ml-1">
              <button
                type="button"
                disabled={!hasPrev}
                onClick={() => hasPrev && onSelectEntry(siblings[curIndex - 1])}
                className="p-1.5 rounded-lg border fm-hover disabled:opacity-35"
                style={{ borderColor: "var(--fm-border)" }}
                title="上一个视频"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[11px] px-1">
                {curIndex + 1}/{siblings.length}
              </span>
              <button
                type="button"
                disabled={!hasNext}
                onClick={() => hasNext && onSelectEntry(siblings[curIndex + 1])}
                className="p-1.5 rounded-lg border fm-hover disabled:opacity-35"
                style={{ borderColor: "var(--fm-border)" }}
                title="下一个视频"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
