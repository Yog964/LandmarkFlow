import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useFrames, useRun, useRunFrames } from '../hooks/useApi';
import Skeleton2D from '../components/Skeleton2D';
import { RunPicker } from '../components/ResourceSelector';
import { Play, Pause, ChevronLeft, ChevronRight } from 'lucide-react';

export default function ComparisonStudio() {
  const [searchParams] = useSearchParams();
  const [activeRun, setActiveRun] = useState(searchParams.get('run') || '');
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const timerRef = useRef<number | null>(null);

  const runQuery = useRun(activeRun);
  const datasetId = runQuery.data?.dataset_id || searchParams.get('dataset') || '';

  const rawFrames = useFrames(datasetId, 0, 1000);
  const enhFrames = useRunFrames(activeRun, 0, 1000);

  const rawList = rawFrames.data?.frames ?? [];
  const enhList = enhFrames.data?.frames ?? [];
  const maxFrames = rawList.length > 0 && enhList.length > 0 ? Math.min(rawList.length, enhList.length) : 0;

  useEffect(() => {
    setFrameIdx(0);
    setPlaying(false);
  }, [activeRun]);

  useEffect(() => {
    if (playing && maxFrames > 0) {
      timerRef.current = window.setInterval(() => {
        setFrameIdx(i => (i + 1) % maxFrames);
      }, 66);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [playing, maxFrames]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Comparison Studio</h1>
        <p className="text-gray-500 text-sm mt-1">Synchronized raw vs enhanced 2D skeleton comparison</p>
      </div>

      <div className="card">
        <RunPicker value={activeRun} onChange={setActiveRun} />
      </div>

      {(rawFrames.isError || enhFrames.isError) && (
        <p className="text-danger-500 text-sm">Failed to load frames for comparison.</p>
      )}

      {maxFrames > 0 && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="card flex flex-col items-center">
              <h2 className="font-semibold mb-3">Raw Observations (Frame {rawList[frameIdx]?.frame_id})</h2>
              {rawList[frameIdx] && <Skeleton2D landmarks={rawList[frameIdx].landmarks} width={380} height={380} />}
            </div>
            <div className="card flex flex-col items-center">
              <h2 className="font-semibold mb-3">ALRR Enhanced (Frame {enhList[frameIdx]?.frame_id})</h2>
              {enhList[frameIdx] && <Skeleton2D landmarks={enhList[frameIdx].landmarks} width={380} height={380} />}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button className="btn-secondary p-2" onClick={() => setFrameIdx(Math.max(0, frameIdx - 1))} disabled={frameIdx === 0}>
              <ChevronLeft size={16} />
            </button>
            <button className="btn-secondary p-2" onClick={() => setPlaying(!playing)}>
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(0, maxFrames - 1)}
              value={frameIdx}
              onChange={e => { setFrameIdx(Number(e.target.value)); setPlaying(false); }}
              className="flex-1"
            />
            <button className="btn-secondary p-2" onClick={() => setFrameIdx(Math.min(maxFrames - 1, frameIdx + 1))} disabled={frameIdx >= maxFrames - 1}>
              <ChevronRight size={16} />
            </button>
            <span className="text-sm text-gray-400 w-24 text-right">Frame {frameIdx + 1} / {maxFrames}</span>
          </div>
        </>
      )}
    </div>
  );
}
