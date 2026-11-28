import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useFrames } from '../hooks/useApi';
import Skeleton2D from '../components/Skeleton2D';
import { DatasetPicker } from '../components/ResourceSelector';
import { ChevronLeft, ChevronRight, Play, Pause } from 'lucide-react';

export default function DataExplorer() {
  const [searchParams] = useSearchParams();
  const [activeDs, setActiveDs] = useState(searchParams.get('dataset') || '');
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedLandmark, setSelectedLandmark] = useState<number | null>(null);
  const timerRef = useRef<number | null>(null);

  const frames = useFrames(activeDs, 0, 1000);
  const frameList = frames.data?.frames ?? [];
  const currentFrame = frameList[frameIdx];

  useEffect(() => {
    setFrameIdx(0);
    setPlaying(false);
  }, [activeDs]);

  useEffect(() => {
    if (playing && frameList.length > 0) {
      timerRef.current = window.setInterval(() => {
        setFrameIdx(i => (i + 1) % frameList.length);
      }, 66);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [playing, frameList.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (frameList.length === 0) return;
      if (e.key === 'ArrowRight') setFrameIdx(i => Math.min(frameList.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setFrameIdx(i => Math.max(0, i - 1));
      if (e.key === ' ' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault();
        setPlaying(p => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [frameList.length]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Data Explorer</h1>
        <p className="text-gray-500 text-sm mt-1">Browse raw landmarks frame by frame (arrow keys / spacebar supported)</p>
      </div>

      <div className="card">
        <DatasetPicker value={activeDs} onChange={setActiveDs} />
      </div>

      {!activeDs && <p className="text-gray-400 text-sm">Select or paste a dataset ID to explore frames.</p>}
      {frames.isLoading && activeDs && <p className="text-gray-400 text-sm">Loading frames...</p>}
      {frames.isError && <p className="text-danger-500 text-sm">Failed to load frames.</p>}

      {currentFrame && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* 2D Skeleton */}
          <div className="card">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold">2D Skeleton — Frame {currentFrame.frame_id}</h2>
              <span className="text-xs text-gray-400">{currentFrame.timestamp_ms.toFixed(1)} ms</span>
            </div>
            <Skeleton2D landmarks={currentFrame.landmarks} width={400} height={400} selectedLandmark={selectedLandmark} />

            {/* Controls */}
            <div className="flex items-center gap-3 mt-4">
              <button className="btn-secondary p-2" onClick={() => setFrameIdx(Math.max(0, frameIdx - 1))} disabled={frameIdx === 0}>
                <ChevronLeft size={16} />
              </button>
              <button className="btn-secondary p-2" onClick={() => setPlaying(!playing)}>
                {playing ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button className="btn-secondary p-2" onClick={() => setFrameIdx(Math.min(frameList.length - 1, frameIdx + 1))} disabled={frameIdx >= frameList.length - 1}>
                <ChevronRight size={16} />
              </button>
              <input
                type="range"
                min={0}
                max={Math.max(0, frameList.length - 1)}
                value={frameIdx}
                onChange={e => { setFrameIdx(Number(e.target.value)); setPlaying(false); }}
                className="flex-1"
              />
              <span className="text-sm text-gray-400 w-24 text-right">{frameIdx + 1} / {frameList.length}</span>
            </div>
          </div>

          {/* Landmark table */}
          <div className="card overflow-y-auto max-h-[560px]">
            <h2 className="font-semibold mb-3">Landmarks (click row to highlight)</h2>
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-white dark:bg-gray-800">
                <tr className="border-b dark:border-gray-700 text-left text-gray-500">
                  <th className="pb-1 pr-2">ID</th>
                  <th className="pb-1 pr-2">X</th>
                  <th className="pb-1 pr-2">Y</th>
                  <th className="pb-1 pr-2">Z</th>
                  <th className="pb-1 pr-2">Vis</th>
                  <th className="pb-1">Valid</th>
                </tr>
              </thead>
              <tbody>
                {currentFrame.landmarks.map(lm => (
                  <tr
                    key={lm.landmark_id}
                    onClick={() => setSelectedLandmark(selectedLandmark === lm.landmark_id ? null : lm.landmark_id)}
                    className={`border-b dark:border-gray-700/30 cursor-pointer ${
                      selectedLandmark === lm.landmark_id
                        ? 'bg-primary-50 dark:bg-primary-900/20'
                        : !lm.valid
                        ? 'text-danger-500 bg-red-50 dark:bg-red-900/10'
                        : ''
                    }`}
                  >
                    <td className="py-1 pr-2 font-mono">{lm.landmark_id}</td>
                    <td className="py-1 pr-2 font-mono">{lm.x !== null ? lm.x.toFixed(4) : 'NaN'}</td>
                    <td className="py-1 pr-2 font-mono">{lm.y !== null ? lm.y.toFixed(4) : 'NaN'}</td>
                    <td className="py-1 pr-2 font-mono">{lm.z !== null ? lm.z.toFixed(4) : 'NaN'}</td>
                    <td className="py-1 pr-2 font-mono">{lm.visibility !== null ? lm.visibility.toFixed(2) : '—'}</td>
                    <td className="py-1">{lm.valid ? '✓' : '✗'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
