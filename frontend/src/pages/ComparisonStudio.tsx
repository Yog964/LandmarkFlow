import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Eye, GitCompare, Maximize2, MoveRight, Sparkles } from 'lucide-react';
import { useCompareFrames, useFrames } from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';
import Skeleton2D, { computeSharedViewport, type Extended2DLandmark } from '../components/Skeleton2D';
import { RunPicker } from '../components/ResourceSelector';
import PlaybackBar from '../components/PlaybackBar';
import { EmptyState, PageHeader, StatusPill } from '../components/StatusPill';
import {
  compute2DDelta,
  describeLandmarkChange,
  fmtCoord,
  fmtNum,
  formatLandmarkName,
  formatMethodLabel,
} from '../lib/landmarks';

export default function ComparisonStudio() {
  const [searchParams] = useSearchParams();
  const { datasetId, runId } = useWorkspace();
  const [activeRun, setActiveRun] = useState(searchParams.get('run') || runId || '');
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [selectedLandmark, setSelectedLandmark] = useState<number | null>(null);
  const [showOverlay, setShowOverlay] = useState(true);
  const [showVectors, setShowVectors] = useState(false);
  const [vectorScale, setVectorScale] = useState<number>(5);
  const [autoFit, setAutoFit] = useState(true);
  const timerRef = useRef<number | null>(null);

  const compareQuery = useCompareFrames(activeRun, 0, 5000);
  const rawOnlyQuery = useFrames(!activeRun ? datasetId : '', 0, 5000);

  const compareFrames = compareQuery.data?.frames ?? [];
  const rawOnlyFrames = rawOnlyQuery.data?.frames ?? [];
  const totalFrames = activeRun ? compareFrames.length : rawOnlyFrames.length;

  useEffect(() => {
    setFrameIdx(0);
    setPlaying(false);
    setSelectedLandmark(null);
  }, [activeRun]);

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

  const { raw2D, clean2D, viewport, stats } = useMemo(() => {
    if (currentCompare) {
      const r: Extended2DLandmark[] = currentCompare.landmarks.map(lm => ({
        landmark_id: lm.landmark_id,
        name: lm.name,
        x: lm.x_raw,
        y: lm.y_raw,
        z: lm.z_raw,
        valid: lm.valid_raw,
        visibility: lm.visibility,
        reliability: lm.reliability_before,
        status_category: lm.valid_raw ? 'retained' : 'missing',
      }));
      const c: Extended2DLandmark[] = currentCompare.landmarks.map(lm => ({
        landmark_id: lm.landmark_id,
        name: lm.name,
        x: lm.x_clean,
        y: lm.y_clean,
        z: lm.z_clean,
        valid: lm.valid_clean,
        visibility: lm.visibility,
        reliability: lm.reliability_after ?? lm.reliability_before,
        is_imputed: lm.is_imputed,
        is_modified: lm.is_modified,
        status_category: lm.status_category,
      }));
      const modCount = currentCompare.landmarks.filter(l => l.is_modified).length;
      return {
        raw2D: r,
        clean2D: c,
        viewport: autoFit ? computeSharedViewport([r, c]) : null,
        stats: {
          rawValid: r.filter(x => x.valid).length,
          cleanValid: c.filter(x => x.valid).length,
          modCount,
        },
      };
    }
    if (currentRawOnly) {
      const r: Extended2DLandmark[] = currentRawOnly.landmarks.map(lm => ({ ...lm }));
      return {
        raw2D: r,
        clean2D: [] as Extended2DLandmark[],
        viewport: autoFit ? computeSharedViewport([r]) : null,
        stats: { rawValid: r.filter(x => x.valid).length, cleanValid: 0, modCount: 0 },
      };
    }
    return {
      raw2D: [] as Extended2DLandmark[],
      clean2D: [] as Extended2DLandmark[],
      viewport: null,
      stats: { rawValid: 0, cleanValid: 0, modCount: 0 },
    };
  }, [currentCompare, currentRawOnly, autoFit]);

  const selectedDetail = useMemo(() => {
    if (selectedLandmark === null || !currentCompare) return null;
    return currentCompare.landmarks.find(l => l.landmark_id === selectedLandmark) ?? null;
  }, [selectedLandmark, currentCompare]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Compare 2D — Full Sequence Playback"
        description="Synchronized raw vs LandmarkFlow-enhanced 2D skeleton playback across every frame"
        actions={
          activeRun ? (
            <Link to={`/changes?run=${activeRun}`} className="btn-primary text-xs">
              <Sparkles size={13} /> Modified Frames Only
            </Link>
          ) : undefined
        }
      />

      <div className="card space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex-1 min-w-[280px]">
            <RunPicker value={activeRun} onChange={setActiveRun} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowOverlay(v => !v)}
              className={showOverlay ? 'btn-primary text-xs py-1.5 px-2.5' : 'btn-secondary text-xs py-1.5 px-2.5'}
              disabled={!activeRun}
            >
              <Eye size={13} /> Raw Ghost
            </button>
            <button
              type="button"
              onClick={() => setShowVectors(v => !v)}
              className={showVectors ? 'btn-primary text-xs py-1.5 px-2.5' : 'btn-secondary text-xs py-1.5 px-2.5'}
              disabled={!activeRun}
            >
              <MoveRight size={13} /> Vectors
            </button>
            {showVectors && activeRun && (
              <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px]">
                {([1, 5, 10] as const).map(s => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setVectorScale(s)}
                    className={`px-1.5 py-1.5 font-medium transition-colors ${
                      vectorScale === s
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                    title={`Magnify 2D displacement vectors ${s}×`}
                  >
                    {s}×
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setAutoFit(v => !v)}
              className={autoFit ? 'btn-primary text-xs py-1.5 px-2.5' : 'btn-secondary text-xs py-1.5 px-2.5'}
            >
              <Maximize2 size={13} /> {autoFit ? 'Auto-Fit' : 'Normalized'}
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

      {!activeRun && (
        <EmptyState
          icon={<GitCompare size={20} />}
          title="No processed run selected"
          description="Select a succeeded run above to view synchronized Raw vs Enhanced 2D skeletons."
          actionTo="/import"
          actionLabel="Import & Run"
        />
      )}

      {compareQuery.isError && (
        <div className="card text-sm text-red-600 dark:text-red-400">Failed to load frames for comparison.</div>
      )}

      {totalFrames > 0 && frameHeader && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card-flat">
              <div className="panel-header">
                <h2 className="font-semibold text-sm">Raw Observations (Frame #{frameHeader.frame_id})</h2>
                <span className="text-[11px] mono-num text-slate-500">{stats.rawValid}/33 valid</span>
              </div>
              <div className="p-4">
                <Skeleton2D
                  landmarks={raw2D}
                  width={440}
                  height={400}
                  selectedLandmark={selectedLandmark}
                  onSelectLandmark={setSelectedLandmark}
                  viewport={viewport}
                />
              </div>
            </div>

            <div className="card-flat">
              <div className="panel-header bg-blue-50/60 dark:bg-blue-950/20">
                <h2 className="font-semibold text-sm text-blue-700 dark:text-blue-300">
                  ALRR Enhanced (Frame #{frameHeader.frame_id})
                </h2>
                <span className="text-[11px] mono-num text-blue-600 dark:text-blue-300">
                  {stats.cleanValid}/33 valid · {stats.modCount} modified
                </span>
              </div>
              <div className="p-4">
                <Skeleton2D
                  landmarks={clean2D}
                  overlayLandmarks={showOverlay ? raw2D : undefined}
                  showVectors={showVectors}
                  vectorScale={vectorScale}
                  width={440}
                  height={400}
                  selectedLandmark={selectedLandmark}
                  onSelectLandmark={setSelectedLandmark}
                  viewport={viewport}
                />
              </div>
            </div>
          </div>

          {selectedDetail && (
            <div className="card flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="mono-num font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                  #{selectedDetail.landmark_id}
                </span>
                <span className="font-semibold text-sm">
                  {formatLandmarkName(selectedDetail.landmark_id, selectedDetail.name)}
                </span>
                <StatusPill status={selectedDetail.status_category} />
              </div>
              <div className="mono-num text-slate-600 dark:text-slate-300">
                Raw: ({fmtCoord(selectedDetail.x_raw)}, {fmtCoord(selectedDetail.y_raw)}) → Clean: ({fmtCoord(selectedDetail.x_clean)}, {fmtCoord(selectedDetail.y_clean)})
                {selectedDetail.valid_raw && ` · ||Δ||₂D = ${fmtNum(compute2DDelta(selectedDetail), 4)}`}
              </div>
              <div className="text-slate-500 dark:text-slate-400">
                {formatMethodLabel(selectedDetail.method)} · {describeLandmarkChange(selectedDetail)}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
