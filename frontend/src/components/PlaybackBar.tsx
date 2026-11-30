import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';

interface PlaybackBarProps {
  frameIndex: number;
  totalFrames: number;
  frameId?: number;
  timestampMs?: number;
  playing: boolean;
  onTogglePlay: () => void;
  onChangeFrame: (index: number) => void;
  speed?: number;
  onChangeSpeed?: (speed: number) => void;
  stepLabel?: string;
}

export default function PlaybackBar({
  frameIndex,
  totalFrames,
  frameId,
  timestampMs,
  playing,
  onTogglePlay,
  onChangeFrame,
  speed,
  onChangeSpeed,
  stepLabel,
}: PlaybackBarProps) {
  if (totalFrames <= 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="btn-secondary px-2 py-1.5"
          onClick={() => onChangeFrame(0)}
          disabled={frameIndex === 0}
          title="First frame"
        >
          <SkipBack size={13} />
        </button>
        <button
          type="button"
          className="btn-secondary px-2 py-1.5"
          onClick={() => onChangeFrame(Math.max(0, frameIndex - 1))}
          disabled={frameIndex === 0}
          title="Previous frame (Left Arrow)"
        >
          <ChevronLeft size={14} />
        </button>
        <button
          type="button"
          className="btn-primary px-2.5 py-1.5"
          onClick={onTogglePlay}
          title="Play / Pause (Space)"
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <button
          type="button"
          className="btn-secondary px-2 py-1.5"
          onClick={() => onChangeFrame(Math.min(totalFrames - 1, frameIndex + 1))}
          disabled={frameIndex >= totalFrames - 1}
          title="Next frame (Right Arrow)"
        >
          <ChevronRight size={14} />
        </button>
        <button
          type="button"
          className="btn-secondary px-2 py-1.5"
          onClick={() => onChangeFrame(totalFrames - 1)}
          disabled={frameIndex >= totalFrames - 1}
          title="Last frame"
        >
          <SkipForward size={13} />
        </button>
        <button
          type="button"
          className="btn-ghost px-2 py-1.5"
          onClick={() => onChangeFrame(0)}
          title="Reset to start"
        >
          <RotateCcw size={13} />
        </button>
      </div>

      <input
        type="range"
        min={0}
        max={Math.max(0, totalFrames - 1)}
        value={frameIndex}
        onChange={e => onChangeFrame(Number(e.target.value))}
        className="flex-1 min-w-[140px]"
        aria-label="Frame scrubber"
      />

      {speed !== undefined && onChangeSpeed && (
        <select
          className="input-field w-20 py-1 px-2 text-xs mono-num"
          value={speed}
          onChange={e => onChangeSpeed(Number(e.target.value))}
          aria-label="Playback speed"
        >
          <option value={0.25}>0.25×</option>
          <option value={0.5}>0.5×</option>
          <option value={1}>1×</option>
          <option value={2}>2×</option>
        </select>
      )}

      <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 mono-num whitespace-nowrap">
        <span className="font-semibold">
          {stepLabel || `Frame ${frameId ?? frameIndex}`}
        </span>
        <span className="text-slate-400">
          ({frameIndex + 1}/{totalFrames})
        </span>
        {timestampMs !== undefined && (
          <span className="text-slate-400 hidden sm:inline">
            · {timestampMs.toFixed(0)} ms
          </span>
        )}
      </div>
    </div>
  );
}
