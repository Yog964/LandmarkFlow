import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Grid } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { Box, Layers, MoveRight, RotateCcw, Sparkles, TrendingUp } from 'lucide-react';
import { useCompareFrames, useFrames } from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';
import { WorkspaceSelector } from '../components/ResourceSelector';
import PlaybackBar from '../components/PlaybackBar';
import { EmptyState, PageHeader, StatusPill } from '../components/StatusPill';
import Skeleton3D, { computeShared3DTransform, to3D, type ExtendedLandmark } from '../components/Skeleton3D';
import {
  REASON_METADATA,
  describeLandmarkChange,
  fmtCoord,
  fmtNum,
  formatLandmarkName,
  formatMethodLabel,
} from '../lib/landmarks';
import type { CompareLandmark } from '../types';

export default function Studio3D() {
  const [searchParams] = useSearchParams();
  const { datasetId, runId, selectDatasetAndRun, isDark } = useWorkspace();

  const urlDs = searchParams.get('dataset');
  const urlRun = searchParams.get('run');
  useEffect(() => {
    if (urlDs && urlDs !== datasetId) {
      selectDatasetAndRun(urlDs, urlRun || undefined);
    }
  }, [urlDs, urlRun]);

  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [resetKey, setResetKey] = useState(0);
  const [selectedLandmark, setSelectedLandmark] = useState<number | null>(null);
  const [showOverlay, setShowOverlay] = useState(true);
  const [showVectors, setShowVectors] = useState(false);
  const [showTrajectory, setShowTrajectory] = useState(true);

  const timerRef = useRef<number | null>(null);
  const leftControlsRef = useRef<OrbitControlsImpl | null>(null);
  const rightControlsRef = useRef<OrbitControlsImpl | null>(null);
  const syncingCamRef = useRef<'left' | 'right' | null>(null);

  const compareQuery = useCompareFrames(runId, 0, 5000);
  const rawOnlyQuery = useFrames(!runId ? datasetId : '', 0, 5000);

  const compareFrames = compareQuery.data?.frames ?? [];
  const rawOnlyFrames = rawOnlyQuery.data?.frames ?? [];
  const totalFrames = runId ? compareFrames.length : rawOnlyFrames.length;

  useEffect(() => {
    setFrameIdx(0);
    setPlaying(false);
    setSelectedLandmark(null);
  }, [datasetId, runId]);

  useEffect(() => {
    if (playing && totalFrames > 0) {
      const intervalMs = Math.max(20, Math.round(66 / speed));
      timerRef.current = window.setInterval(() => {
        setFrameIdx(i => (i + 1) % totalFrames);
      }, intervalMs);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [playing, totalFrames, speed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (totalFrames === 0) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') {
        setPlaying(false);
        setFrameIdx(i => Math.min(totalFrames - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setPlaying(false);
        setFrameIdx(i => Math.max(0, i - 1));
      } else if (e.key === ' ') {
        e.preventDefault();
        setPlaying(p => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [totalFrames]);

  const currentCompare = compareFrames[frameIdx];
  const currentRawOnly = rawOnlyFrames[frameIdx];
  const frameHeader = currentCompare ?? currentRawOnly;

  const rawLandmarks: ExtendedLandmark[] = useMemo(() => {
    if (currentCompare) {
      return currentCompare.landmarks.map(lm => ({
        landmark_id: lm.landmark_id,
        x: lm.x_raw,
        y: lm.y_raw,
        z: lm.z_raw,
        valid: lm.valid_raw,
        visibility: lm.visibility,
        reliability: lm.reliability_before,
        status_category: !lm.valid_raw
          ? 'missing'
          : lm.reliability_before !== null && lm.reliability_before < 0.8
          ? 'unreliable'
          : 'retained',
      }));
    }
    if (currentRawOnly) {
      return currentRawOnly.landmarks.map(lm => ({
        ...lm,
        status_category: lm.valid ? 'retained' : 'missing',
      }));
    }
    return [];
  }, [currentCompare, currentRawOnly]);

  const cleanLandmarks: ExtendedLandmark[] = useMemo(() => {
    if (!currentCompare) return [];
    return currentCompare.landmarks.map(lm => ({
      landmark_id: lm.landmark_id,
      x: lm.x_clean,
      y: lm.y_clean,
      z: lm.z_clean,
      valid: lm.valid_clean,
      visibility: lm.visibility,
      reliability: lm.reliability_after ?? lm.reliability_before,
      is_imputed: lm.is_imputed,
      action: lm.action,
      status_category: lm.status_category,
    }));
  }, [currentCompare]);

  const frameStats = useMemo(() => {
    const rawValid = rawLandmarks.filter(l => l.valid).length;
    const cleanValid = cleanLandmarks.filter(l => l.valid).length;
    const modified = currentCompare ? currentCompare.landmarks.filter(l => l.is_modified).length : 0;
    return { rawValid, cleanValid, modified };
  }, [rawLandmarks, cleanLandmarks, currentCompare]);

  const sharedTransform = useMemo(() => {
    if (compareFrames.length > 0) return computeShared3DTransform(compareFrames);
    if (rawOnlyFrames.length > 0) return computeShared3DTransform(rawOnlyFrames);
    return null;
  }, [compareFrames, rawOnlyFrames]);

  const { rawTrajectory, cleanTrajectory } = useMemo(() => {
    if (selectedLandmark === null || !showTrajectory) {
      return { rawTrajectory: [] as [number, number, number][], cleanTrajectory: [] as [number, number, number][] };
    }
    const rt: [number, number, number][] = [];
    const ct: [number, number, number][] = [];
    if (compareFrames.length > 0) {
      for (const f of compareFrames) {
        const lm = f.landmarks[selectedLandmark];
        if (!lm) continue;
        if (lm.valid_raw && lm.x_raw !== null && lm.y_raw !== null) {
          rt.push(to3D(lm.x_raw, lm.y_raw, lm.z_raw, sharedTransform));
        }
        if (lm.valid_clean && lm.x_clean !== null && lm.y_clean !== null) {
          ct.push(to3D(lm.x_clean, lm.y_clean, lm.z_clean, sharedTransform));
        }
      }
    } else {
      for (const f of rawOnlyFrames) {
        const lm = f.landmarks[selectedLandmark];
        if (lm && lm.valid && lm.x !== null && lm.y !== null) {
          rt.push(to3D(lm.x, lm.y, lm.z, sharedTransform));
        }
      }
    }
    return { rawTrajectory: rt, cleanTrajectory: ct };
  }, [selectedLandmark, showTrajectory, compareFrames, rawOnlyFrames, sharedTransform]);

  const selectedDetail: CompareLandmark | null = useMemo(() => {
    if (selectedLandmark === null) return null;
    if (currentCompare) {
      return currentCompare.landmarks.find(l => l.landmark_id === selectedLandmark) ?? null;
    }
    if (currentRawOnly) {
      const lm = currentRawOnly.landmarks.find(l => l.landmark_id === selectedLandmark);
      if (!lm) return null;
      return {
        landmark_id: lm.landmark_id,
        name: formatLandmarkName(lm.landmark_id),
        x_raw: lm.x,
        y_raw: lm.y,
        z_raw: lm.z,
        valid_raw: lm.valid,
        visibility: lm.visibility,
        x_clean: null,
        y_clean: null,
        z_clean: null,
        valid_clean: false,
        dx: null,
        dy: null,
        dz: null,
        delta_magnitude: null,
        reliability_before: null,
        reliability_after: null,
        action: 'none',
        method: 'none',
        is_imputed: false,
        is_modified: false,
        status_category: lm.valid ? 'retained' : 'missing',
        reason_codes: [],
        residual: null,
        uncertainty: null,
      };
    }
    return null;
  }, [selectedLandmark, currentCompare, currentRawOnly]);

  const syncCamera = (source: 'left' | 'right') => {
    if (syncingCamRef.current && syncingCamRef.current !== source) return;
    const src = source === 'left' ? leftControlsRef.current : rightControlsRef.current;
    const dst = source === 'left' ? rightControlsRef.current : leftControlsRef.current;
    if (!src || !dst) return;

    syncingCamRef.current = source;
    dst.object.position.copy(src.object.position);
    dst.object.quaternion.copy(src.object.quaternion);
    dst.target.copy(src.target);
    dst.update();
    requestAnimationFrame(() => {
      syncingCamRef.current = null;
    });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="3D Studio — Synchronized Raw vs Processed"
        description="Interactive side-by-side 3D skeleton comparison with camera sync, raw overlay, and joint trajectories"
        actions={
          runId ? (
            <Link
              to={`/changes?dataset=${datasetId}&run=${runId}${frameHeader ? `&frame=${frameHeader.frame_id}` : ''}`}
              className="btn-secondary text-xs"
            >
              <Sparkles size={13} /> 2D Changes
            </Link>
          ) : undefined
        }
      />

      {/* Selector & Viewer Controls */}
      <div className="card space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex-1 min-w-[280px]">
            <WorkspaceSelector />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className={showOverlay ? 'btn-primary text-xs py-1.5 px-2.5' : 'btn-secondary text-xs py-1.5 px-2.5'}
              onClick={() => setShowOverlay(o => !o)}
              disabled={!runId}
            >
              <Layers size={13} /> Raw Ghost
            </button>
            <button
              type="button"
              className={showVectors ? 'btn-primary text-xs py-1.5 px-2.5' : 'btn-secondary text-xs py-1.5 px-2.5'}
              onClick={() => setShowVectors(v => !v)}
              disabled={!runId}
            >
              <MoveRight size={13} /> Vectors
            </button>
            <button
              type="button"
              className={showTrajectory ? 'btn-primary text-xs py-1.5 px-2.5' : 'btn-secondary text-xs py-1.5 px-2.5'}
              onClick={() => setShowTrajectory(t => !t)}
            >
              <TrendingUp size={13} /> Trajectory
            </button>
            <button
              type="button"
              onClick={() => setResetKey(k => k + 1)}
              className="btn-secondary py-1.5 px-2.5 text-xs"
            >
              <RotateCcw size={13} /> Reset Camera
            </button>
          </div>
        </div>

        {totalFrames > 0 && frameHeader && (
          <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800">
            <PlaybackBar
              frameIndex={frameIdx}
              totalFrames={totalFrames}
              frameId={frameHeader.frame_id}
              timestampMs={frameHeader.timestamp_ms}
              playing={playing}
              onTogglePlay={() => setPlaying(p => !p)}
              onChangeFrame={idx => { setPlaying(false); setFrameIdx(idx); }}
              speed={speed}
              onChangeSpeed={setSpeed}
            />
          </div>
        )}
      </div>

      {!datasetId && (
        <EmptyState
          icon={<Box size={20} />}
          title="No dataset selected"
          description="Select a dataset above or import a CSV/video file to inspect synchronized 3D poses."
          actionTo="/import"
          actionLabel="Import Dataset"
        />
      )}

      {(compareQuery.isError || rawOnlyQuery.isError) && (
        <div className="card text-sm text-red-600 dark:text-red-400">Failed to load 3D landmark frames.</div>
      )}

      {/* Dual Synchronized 3D Viewers */}
      {frameHeader && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Left: Raw 3D Skeleton */}
            <div className="card-flat">
              <div className="panel-header">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Before — Raw 3D Skeleton
                </span>
                <span className="text-[11px] mono-num text-slate-500">
                  Frame #{frameHeader.frame_id} · {frameStats.rawValid}/33 valid
                </span>
              </div>
              <div className="relative bg-[#0d1320]" style={{ height: 430 }}>
                <Canvas key={`left-${resetKey}`} camera={{ position: [0, 0.15, 3.6], fov: 48 }}>
                  <color attach="background" args={[isDark ? '#0d1320' : '#0f172a']} />
                  <ambientLight intensity={0.7} />
                  <directionalLight position={[5, 5, 5]} intensity={0.85} />
                  <axesHelper args={[0.9]} />
                  <Skeleton3D
                    landmarks={rawLandmarks}
                    selectedLandmark={selectedLandmark}
                    onSelectLandmark={id => setSelectedLandmark(selectedLandmark === id ? null : id)}
                    trajectory={rawTrajectory}
                    lineColor="#94a3b8"
                    transform={sharedTransform}
                  />
                  <OrbitControls
                    ref={leftControlsRef}
                    enableDamping
                    dampingFactor={0.1}
                    onChange={() => syncCamera('left')}
                  />
                  <Grid args={[10, 10]} position={[0, -1.35, 0]} cellColor="#1e293b" sectionColor="#334155" />
                </Canvas>
              </div>
            </div>

            {/* Right: LandmarkFlow Enhanced 3D Skeleton */}
            <div className="card-flat">
              <div className="panel-header bg-blue-50/60 dark:bg-blue-950/20">
                <span className="text-sm font-semibold text-blue-700 dark:text-blue-300">
                  After — LandmarkFlow Enhanced 3D
                </span>
                <span className="text-[11px] mono-num text-blue-600 dark:text-blue-300">
                  {runId
                    ? `${frameStats.cleanValid}/33 valid · ${frameStats.modified} modified`
                    : 'No processed run'}
                </span>
              </div>
              <div className="relative bg-[#0d1320]" style={{ height: 430 }}>
                {runId ? (
                  <Canvas key={`right-${resetKey}`} camera={{ position: [0, 0.15, 3.6], fov: 48 }}>
                    <color attach="background" args={[isDark ? '#0d1320' : '#0f172a']} />
                    <ambientLight intensity={0.7} />
                    <directionalLight position={[5, 5, 5]} intensity={0.85} />
                    <axesHelper args={[0.9]} />
                    <Skeleton3D
                      landmarks={cleanLandmarks}
                      selectedLandmark={selectedLandmark}
                      onSelectLandmark={id => setSelectedLandmark(selectedLandmark === id ? null : id)}
                      trajectory={cleanTrajectory}
                      overlayLandmarks={showOverlay ? rawLandmarks : undefined}
                      showVectors={showVectors}
                      lineColor="#60a5fa"
                      transform={sharedTransform}
                    />
                    <OrbitControls
                      ref={rightControlsRef}
                      enableDamping
                      dampingFactor={0.1}
                      onChange={() => syncCamera('right')}
                    />
                    <Grid args={[10, 10]} position={[0, -1.35, 0]} cellColor="#1e293b" sectionColor="#334155" />
                  </Canvas>
                ) : (
                  <div className="h-full flex items-center justify-center text-sm text-slate-400">
                    Select or run processing to compare enhanced 3D output.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Reliable / Retained</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-cyan-500 inline-block" /> Filtered</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block" /> Reconstructed</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Unreliable</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" /> Missing / Invalid</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-yellow-400 inline-block" /> Selected Joint</span>
            </div>
            <span className="text-[11px] text-slate-400">Click any 3D joint to inspect delta & trajectory</span>
          </div>
        </>
      )}

      {/* Selected Landmark 3D Inspector */}
      {selectedDetail && (
        <div className="card space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="mono-num text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                #{selectedDetail.landmark_id}
              </span>
              <h3 className="font-semibold text-sm">
                {formatLandmarkName(selectedDetail.landmark_id, selectedDetail.name)}
              </h3>
              <StatusPill status={selectedDetail.status_category} />
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Method: <strong>{formatMethodLabel(selectedDetail.method)}</strong>
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Original (X, Y, Z)</span>
              <span className="mono-num font-medium mt-0.5 block">
                ({fmtCoord(selectedDetail.x_raw)}, {fmtCoord(selectedDetail.y_raw)}, {fmtCoord(selectedDetail.z_raw)})
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Processed (X', Y', Z')</span>
              <span className="mono-num font-medium text-blue-600 dark:text-blue-400 mt-0.5 block">
                ({fmtCoord(selectedDetail.x_clean)}, {fmtCoord(selectedDetail.y_clean)}, {fmtCoord(selectedDetail.z_clean)})
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Correction ||Δ||</span>
              <span className="mono-num font-medium mt-0.5 block">
                {selectedDetail.delta_magnitude !== null
                  ? selectedDetail.delta_magnitude.toFixed(5)
                  : selectedDetail.is_imputed
                  ? 'Reconstructed'
                  : '—'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Reliability (Before → After)</span>
              <span className="mono-num font-medium mt-0.5 block">
                {fmtNum(selectedDetail.reliability_before, 3)} → {fmtNum(selectedDetail.reliability_after, 3)}
              </span>
            </div>
          </div>
          {selectedDetail.reason_codes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs pt-1">
              {selectedDetail.reason_codes.map(rc => (
                <span
                  key={rc}
                  className={`px-1.5 py-0.5 rounded border font-mono text-[10px] ${
                    REASON_METADATA[rc]?.tone || 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                  }`}
                >
                  {rc}
                </span>
              ))}
              <span className="text-slate-500 dark:text-slate-400 ml-1">
                {describeLandmarkChange(selectedDetail)}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
