import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Grid } from '@react-three/drei';
import { useFrames, useRunFrames } from '../hooks/useApi';
import Skeleton3D from '../components/Skeleton3D';
import { DatasetPicker, RunPicker } from '../components/ResourceSelector';
import { ChevronLeft, ChevronRight, Play, Pause, RotateCcw } from 'lucide-react';

export default function Studio3D() {
  const [searchParams] = useSearchParams();
  const [sourceMode, setSourceMode] = useState<'dataset' | 'run'>(searchParams.get('run') ? 'run' : 'dataset');
  const [activeDs, setActiveDs] = useState(searchParams.get('dataset') || '');
  const [activeRun, setActiveRun] = useState(searchParams.get('run') || '');
  const [space, setSpace] = useState<'image_normalized' | 'world'>('image_normalized');
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const timerRef = useRef<number | null>(null);

  const dsFrames = useFrames(sourceMode === 'dataset' ? activeDs : '', 0, 1000, space);
  const runFrames = useRunFrames(sourceMode === 'run' ? activeRun : '', 0, 1000);
  const activeQuery = sourceMode === 'dataset' ? dsFrames : runFrames;
  const frameList = activeQuery.data?.frames ?? [];
  const current = frameList[frameIdx];

  useEffect(() => {
    setFrameIdx(0);
    setPlaying(false);
  }, [activeDs, activeRun, sourceMode, space]);

  useEffect(() => {
    if (playing && frameList.length > 0) {
      timerRef.current = window.setInterval(() => {
        setFrameIdx(i => (i + 1) % frameList.length);
      }, 66);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [playing, frameList.length]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">3D Studio</h1>
        <p className="text-gray-500 text-sm mt-1">Interactive 3D skeleton viewer (Space: {sourceMode === 'run' ? 'enhanced' : space})</p>
      </div>

      <div className="card space-y-4">
        <div className="flex gap-2">
          <button
            className={sourceMode === 'dataset' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setSourceMode('dataset')}
          >
            Raw Dataset
          </button>
          <button
            className={sourceMode === 'run' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setSourceMode('run')}
          >
            Enhanced Run
          </button>
          {sourceMode === 'dataset' && (
            <select className="input-field w-44 ml-auto" value={space} onChange={e => setSpace(e.target.value as 'image_normalized' | 'world')}>
              <option value="image_normalized">image_normalized</option>
              <option value="world">world</option>
            </select>
          )}
        </div>

        {sourceMode === 'dataset' ? (
          <DatasetPicker value={activeDs} onChange={setActiveDs} />
        ) : (
          <RunPicker value={activeRun} onChange={setActiveRun} />
        )}
      </div>

      {activeQuery.isError && <p className="text-danger-500 text-sm">Failed to load frames.</p>}

      {current && (
        <div className="card p-0 overflow-hidden relative" style={{ height: 500 }}>
          <div className="absolute top-3 left-3 z-10 bg-gray-900/80 text-white text-xs px-3 py-1.5 rounded-lg flex items-center gap-3">
            <span>Frame {current.frame_id} · {current.timestamp_ms.toFixed(1)} ms</span>
            <span className="text-green-400">● High</span>
            <span className="text-yellow-400">● Moderate/Imputed</span>
            <span className="text-red-400">● Low</span>
          </div>
          <button
            onClick={() => setResetKey(k => k + 1)}
            className="absolute top-3 right-3 z-10 btn-secondary py-1 px-2 text-xs flex items-center gap-1"
          >
            <RotateCcw size={12} /> Reset View
          </button>
          <Canvas key={resetKey} camera={{ position: [0, 0, 3], fov: 50 }}>
            <ambientLight intensity={0.6} />
            <directionalLight position={[5, 5, 5]} intensity={0.8} />
            <axesHelper args={[1.2]} />
            <Skeleton3D landmarks={current.landmarks} />
            <OrbitControls enableDamping dampingFactor={0.1} />
            <Grid args={[10, 10]} position={[0, -1.5, 0]} cellColor="#444" sectionColor="#666" />
          </Canvas>
        </div>
      )}

      {frameList.length > 0 && (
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
            max={Math.max(0, frameList.length - 1)}
            value={frameIdx}
            onChange={e => { setFrameIdx(Number(e.target.value)); setPlaying(false); }}
            className="flex-1"
          />
          <button className="btn-secondary p-2" onClick={() => setFrameIdx(Math.min(frameList.length - 1, frameIdx + 1))} disabled={frameIdx >= frameList.length - 1}>
            <ChevronRight size={16} />
          </button>
          <span className="text-sm text-gray-400 w-24 text-right">Frame {frameIdx + 1} / {frameList.length}</span>
        </div>
      )}
    </div>
  );
}
