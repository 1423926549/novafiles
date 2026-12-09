import {
  Disc3,
  ListMusic,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatBytes, toAssetUrl } from "../../lib/api";
import type { FileEntry } from "../../types/explorer";

interface AudioViewerProps {
  entry: FileEntry;
  siblings: FileEntry[];
  onSelectEntry: (entry: FileEntry) => void;
  onOpenExternal: () => void;
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function AudioViewer({
  entry,
  siblings,
  onSelectEntry,
  onOpenExternal,
}: AudioViewerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [loopMode, setLoopMode] = useState<"list" | "one" | "off">("list");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const curIndex = siblings.findIndex((s) => s.path === entry.path);
  const hasPrev = curIndex > 0;
  const hasNext = curIndex >= 0 && curIndex < siblings.length - 1;

  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setErrorMsg(null);
    setPlaying(false);
  }, [entry.path]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = muted ? 0 : volume;
    el.playbackRate = rate;
  }, [volume, muted, rate, entry.path]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const handleEnded = () => {
    const el = audioRef.current;
    if (loopMode === "one" && el) {
      el.currentTime = 0;
      el.play().catch(() => {});
      return;
    }
    if (loopMode === "list" && siblings.length > 1) {
      const nextIdx = hasNext ? curIndex + 1 : 0;
      onSelectEntry(siblings[nextIdx]);
      return;
    }
    setPlaying(false);
  };

  return (
    <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden text-xs">
      {/* Player Stage */}
      <div className="flex-1 flex flex-col items-center justify-center p-6 gap-5">
        <audio
          key={entry.path}
          ref={audioRef}
          src={toAssetUrl(entry.path)}
          autoPlay
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            setDuration(e.currentTarget.duration || 0);
            e.currentTarget.volume = muted ? 0 : volume;
            e.currentTarget.playbackRate = rate;
          }}
          onEnded={handleEnded}
          onError={() =>
            setErrorMsg("当前音频编码暂不被内置引擎支持，建议使用系统默认播放器。")
          }
        />

        {/* Disc graphic */}
        <div
          className="w-28 h-28 rounded-3xl flex items-center justify-center shadow-lg border"
          style={{
            background:
              "linear-gradient(135deg, var(--fm-accent-soft), transparent)",
            borderColor: "var(--fm-border-strong)",
          }}
        >
          <Disc3
            className={`w-14 h-14 ${playing ? "animate-spin" : ""}`}
            style={{
              color: "var(--fm-accent)",
              animationDuration: "6s",
            }}
          />
        </div>

        <div className="text-center max-w-md space-y-1">
          <div className="text-sm font-semibold break-all">{entry.name}</div>
          <div
            className="font-mono text-[11px]"
            style={{ color: "var(--fm-text-subtle)" }}
          >
            {(entry.ext || "AUDIO").toUpperCase()} · {formatBytes(entry.size)}
            {duration > 0 ? ` · ${formatDuration(duration)}` : ""}
          </div>
        </div>

        {errorMsg ? (
          <div className="flex flex-col items-center gap-2 text-center">
            <div className="text-amber-500">{errorMsg}</div>
            <button
              type="button"
              onClick={onOpenExternal}
              className="px-3.5 py-1.5 rounded-lg fm-btn-primary font-medium"
            >
              用系统默认播放器打开
            </button>
          </div>
        ) : (
          <div className="w-full max-w-md space-y-4">
            {/* Seek Bar */}
            <div className="space-y-1">
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.1}
                value={Math.min(currentTime, duration || 1)}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  setCurrentTime(t);
                  if (audioRef.current) audioRef.current.currentTime = t;
                }}
                className="w-full accent-[var(--fm-accent)] cursor-pointer"
              />
              <div
                className="flex justify-between font-mono text-[11px]"
                style={{ color: "var(--fm-text-subtle)" }}
              >
                <span>{formatDuration(currentTime)}</span>
                <span>{formatDuration(duration)}</span>
              </div>
            </div>

            {/* Transport controls */}
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() =>
                  setLoopMode((m) =>
                    m === "list" ? "one" : m === "one" ? "off" : "list"
                  )
                }
                className="p-2 rounded-lg border fm-hover"
                style={
                  loopMode !== "off"
                    ? {
                        borderColor: "var(--fm-accent)",
                        color: "var(--fm-accent)",
                      }
                    : { borderColor: "var(--fm-border)" }
                }
                title={
                  loopMode === "list"
                    ? "列表循环"
                    : loopMode === "one"
                    ? "单曲循环"
                    : "顺序播完停止"
                }
              >
                {loopMode === "one" ? (
                  <Repeat1 className="w-4 h-4" />
                ) : (
                  <Repeat className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                disabled={!hasPrev}
                onClick={() => hasPrev && onSelectEntry(siblings[curIndex - 1])}
                className="p-2 rounded-lg border fm-hover disabled:opacity-35"
                style={{ borderColor: "var(--fm-border)" }}
                title="上一首"
              >
                <SkipBack className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={togglePlay}
                className="w-11 h-11 rounded-full fm-btn-primary flex items-center justify-center shadow"
                title="播放 / 暂停 (Space)"
              >
                {playing ? (
                  <Pause className="w-5 h-5" />
                ) : (
                  <Play className="w-5 h-5 ml-0.5" />
                )}
              </button>

              <button
                type="button"
                disabled={!hasNext}
                onClick={() => hasNext && onSelectEntry(siblings[curIndex + 1])}
                className="p-2 rounded-lg border fm-hover disabled:opacity-35"
                style={{ borderColor: "var(--fm-border)" }}
                title="下一首"
              >
                <SkipForward className="w-4 h-4" />
              </button>

              <select
                value={rate}
                onChange={(e) => setRate(Number(e.target.value))}
                className="px-2 py-1.5 rounded-lg border font-mono text-[11px] outline-none cursor-pointer"
                style={{
                  borderColor: "var(--fm-border)",
                  background: "var(--fm-surface-solid)",
                }}
                title="播放倍速"
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                  <option key={r} value={r}>
                    {r}x
                  </option>
                ))}
              </select>
            </div>

            {/* Volume */}
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className="p-1.5 rounded-lg fm-hover"
                style={{ color: "var(--fm-text-muted)" }}
                title="静音"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  setMuted(false);
                  setVolume(Number(e.target.value));
                }}
                className="w-32 accent-[var(--fm-accent)] cursor-pointer"
              />
            </div>
          </div>
        )}
      </div>

      {/* Sibling Playlist */}
      {siblings.length > 1 && (
        <aside
          className="w-full md:w-64 max-h-48 md:max-h-none border-t md:border-t-0 md:border-l flex flex-col min-h-0"
          style={{
            borderColor: "var(--fm-border)",
            background: "var(--fm-surface)",
          }}
        >
          <div
            className="px-3 py-2 border-b flex items-center gap-1.5 font-semibold shrink-0"
            style={{ borderColor: "var(--fm-border)" }}
          >
            <ListMusic className="w-3.5 h-3.5" style={{ color: "var(--fm-accent)" }} />
            <span>同目录播放列表 ({siblings.length})</span>
          </div>
          <div className="flex-1 overflow-y-auto fm-scroll p-1.5 space-y-0.5">
            {siblings.map((item, idx) => {
              const active = item.path === entry.path;
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => onSelectEntry(item)}
                  className={`w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-left transition ${
                    active ? "fm-active font-semibold" : "fm-hover"
                  }`}
                >
                  <Music
                    className="w-3.5 h-3.5 shrink-0"
                    style={{
                      color: active ? "var(--fm-accent)" : "var(--fm-text-subtle)",
                    }}
                  />
                  <span className="truncate flex-1">{item.name}</span>
                  <span
                    className="font-mono text-[10px] shrink-0"
                    style={{ color: "var(--fm-text-subtle)" }}
                  >
                    #{idx + 1}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
      )}
    </div>
  );
}
