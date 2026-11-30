import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Eye,
  EyeOff,
  Maximize2,
  MoveRight,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
  Tag,
} from 'lucide-react';
import { useCompareFrames } from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';
import { WorkspaceSelector } from '../components/ResourceSelector';
import Skeleton2D, { computeSharedViewport, type Extended2DLandmark } from '../components/Skeleton2D';
import { EmptyState, PageHeader, StatusPill } from '../components/StatusPill';
import {
  REASON_METADATA,
  compute2DDelta,
  describeLandmarkChange,
  fmtCoord,
  fmtNum,
  formatLandmarkName,
  formatMethodLabel,
} from '../lib/landmarks';
import type { CompareFrameData, CompareLandmark } from '../types';

type ChangeTypeFilter = 'all' | 'reconstructed' | 'filtered';

interface ModifiedFrameEntry {
  originalIndex: number;
  frame: CompareFrameData;
  modifiedLandmarks: CompareLandmark[];
  reconstructedCount: number;
  filteredCount: number;
  maxDelta: number;
  maxDelta2D: number;
  peakLandmarkId: number | null;
}

function JointZoomLoupe({ lm }: { lm: CompareLandmark }) {
  const size = 132;
  const pad = 22;
  const drawSpan = size - pad * 2;
  const isRecon = lm.status_category === 'reconstructed' || lm.is_imputed;
  const cleanColor = isRecon ? '#3b82f6' : '#06b6d4';

  const hasRaw = lm.valid_raw && lm.x_raw !== null && lm.y_raw !== null;
  const hasClean = lm.valid_clean && lm.x_clean !== null && lm.y_clean !== null;

  if (!hasClean) {
    return (
      <div className="w-[132px] h-[132px] rounded-lg border border-slate-200 dark:border-slate-800 bg-[#0d1320] flex items-center justify-center text-[11px] text-slate-400 text-center p-2">
        Unresolved joint
      </div>
    );
  }

  const cxClean = lm.x_clean!;
  const cyClean = lm.y_clean!;
  const cxRaw = hasRaw ? lm.x_raw! : cxClean;
  const cyRaw = hasRaw ? lm.y_raw! : cyClean;

  const d2 = hasRaw ? Math.hypot(cxClean - cxRaw, cyClean - cyRaw) : 0;
  const half = Math.max(0.0035, d2 * 1.4);
  const midX = (cxRaw + cxClean) / 2;
  const midY = (cyRaw + cyClean) / 2;

  const mapPt = (x: number, y: number): [number, number] => [
    pad + ((x - (midX - half)) / (half * 2)) * drawSpan,
    pad + ((y - (midY - half)) / (half * 2)) * drawSpan,
  ];

  const [rx, ry] = mapPt(cxRaw, cyRaw);
  const [cx, cy] = mapPt(cxClean, cyClean);
  const pxDist = Math.hypot(cx - rx, cy - ry);
  const zOnly = hasRaw && d2 < 1e-4 && Math.abs(lm.dz ?? 0) >= 1e-4;
  const zoomLabel = hasRaw ? (d2 >= 1e-4 ? `${Math.round(1 / (half * 2))}× zoom` : 'Z-depth shift') : 'Reconstructed';

  return (
    <div className="flex-shrink-0 flex flex-col items-center gap-1">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-[#0d1320]"
        role="img"
        aria-label={`Zoomed view of ${formatLandmarkName(lm.landmark_id, lm.name)}`}
      >
        <line x1={size / 2} y1={0} x2={size / 2} y2={size} stroke="rgba(148,163,184,0.12)" strokeWidth={1} />
        <line x1={0} y1={size / 2} x2={size} y2={size / 2} stroke="rgba(148,163,184,0.12)" strokeWidth={1} />
        <rect x={pad} y={pad} width={drawSpan} height={drawSpan} fill="none" stroke="rgba(148,163,184,0.15)" strokeDasharray="3 3" />

        {hasRaw && pxDist >= 1.5 && (
          <>
            <line x1={rx} y1={ry} x2={cx} y2={cy} stroke="#facc15" strokeWidth={2} />
            <circle cx={rx} cy={ry} r={5.5} fill="#f59e0b" stroke="#fef3c7" strokeWidth={1.2} />
            <text x={rx} y={ry - 9} fill="#fcd34d" fontSize={9} textAnchor="middle" fontWeight={600}>
              Before
            </text>
          </>
        )}

        {!hasRaw && (
          <g stroke="#ef4444" strokeWidth={1.5}>
            <circle cx={size / 2} cy={size / 2} r={11} fill="none" strokeDasharray="3 2" />
            <line x1={size / 2 - 5} y1={size / 2 - 5} x2={size / 2 + 5} y2={size / 2 + 5} />
            <line x1={size / 2 + 5} y1={size / 2 - 5} x2={size / 2 - 5} y2={size / 2 + 5} />
          </g>
        )}

        <circle cx={cx} cy={cy} r={6} fill={cleanColor} stroke="#ffffff" strokeWidth={1.5} />
        <text x={cx} y={cy + 16} fill="#93c5fd" fontSize={9} textAnchor="middle" fontWeight={600}>
          After
        </text>

        <text x={6} y={13} fill="#cbd5e1" fontSize={9} fontWeight={600}>
          {zoomLabel}
        </text>
        {zOnly && (
          <text x={size / 2} y={size - 8} fill="#94a3b8" fontSize={8.5} textAnchor="middle">
            ΔZ={((lm.dz ?? 0) >= 0 ? '+' : '') + (lm.dz ?? 0).toFixed(4)}
          </text>
        )}
      </svg>
    </div>
  );
}

function matchesChangeFilter(lm: CompareLandmark, typeFilter: ChangeTypeFilter, minDelta: number): boolean {
  if (!lm.is_modified) return false;
  if (typeFilter === 'reconstructed' && lm.status_category !== 'reconstructed') return false;
  if (typeFilter === 'filtered' && lm.status_category !== 'filtered') return false;
  if (minDelta > 0) {
    // Always keep points reconstructed from missing raw observations
    if (!lm.valid_raw && lm.valid_clean) return true;
    const d2 = compute2DDelta(lm) ?? lm.delta_magnitude ?? 0;
    return d2 >= minDelta;
  }
  return true;
}

export default function ChangeComparison2D() {
  const [searchParams] = useSearchParams();
  const { datasetId, runId, selectDatasetAndRun } = useWorkspace();

  const urlDs = searchParams.get('dataset');
  const urlRun = searchParams.get('run');
  const urlFrameId = searchParams.get('frame');

  useEffect(() => {
    if (urlDs && urlDs !== datasetId) {
      selectDatasetAndRun(urlDs, urlRun || undefined);
    }
  }, [urlDs, urlRun]);

  const compareQuery = useCompareFrames(runId, 0, 5000);
  const allFrames = compareQuery.data?.frames ?? [];

  const [typeFilter, setTypeFilter] = useState<ChangeTypeFilter>('all');
  const [minDelta, setMinDelta] = useState<number>(0);
  const [modCursor, setModCursor] = useState<number>(0);
  const [playing, setPlaying] = useState(false);
  const [selectedLandmark, setSelectedLandmark] = useState<number | null>(null);
  const [showOverlay, setShowOverlay] = useState(true);
  const [showVectors, setShowVectors] = useState(true);
  const [vectorScale, setVectorScale] = useState<number>(5);
  const [muteUnchanged, setMuteUnchanged] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [autoFit, setAutoFit] = useState(true);
  const timerRef = useRef<number | null>(null);

  const modifiedFrames = useMemo<ModifiedFrameEntry[]>(() => {
    const out: ModifiedFrameEntry[] = [];
    allFrames.forEach((frame, idx) => {
      const mods = frame.landmarks.filter(lm => matchesChangeFilter(lm, typeFilter, minDelta));
      if (mods.length === 0) return;
      let recon = 0;
      let filt = 0;
      let maxD = 0;
      let maxD2 = 0;
      let peakId: number | null = mods[0]?.landmark_id ?? null;
      for (const m of mods) {
        if (m.status_category === 'reconstructed') recon += 1;
        else filt += 1;
        const d2 = compute2DDelta(m) ?? 0;
        const d3 = m.delta_magnitude ?? d2;
        if (d3 > maxD) maxD = d3;
        if (d2 > maxD2 || (!m.valid_raw && m.valid_clean && maxD2 === 0)) {
          maxD2 = d2;
          peakId = m.landmark_id;
        }
      }
      out.push({
        originalIndex: idx,
        frame,
        modifiedLandmarks: mods,
        reconstructedCount: recon,
        filteredCount: filt,
        maxDelta: maxD,
        maxDelta2D: maxD2,
        peakLandmarkId: peakId,
      });
    });
    return out;
  }, [allFrames, typeFilter, minDelta]);

  const runChangeTotals = useMemo(() => {
    let totalModPoints = 0;
    let totalReconstructed = 0;
    let totalFiltered = 0;
    let sumDelta2D = 0;
    let countDelta2D = 0;
    let maxDelta2D = 0;
    let maxDelta3D = 0;
    let peakCursor = 0;
    let peakFrameMax2D = -1;

    modifiedFrames.forEach((entry, cursorIdx) => {
      totalModPoints += entry.modifiedLandmarks.length;
      totalReconstructed += entry.reconstructedCount;
      totalFiltered += entry.filteredCount;
      if (entry.maxDelta2D > peakFrameMax2D) {
        peakFrameMax2D = entry.maxDelta2D;
        peakCursor = cursorIdx;
      }
      for (const lm of entry.modifiedLandmarks) {
        const d2 = compute2DDelta(lm);
        const d3 = lm.delta_magnitude ?? d2;
        if (d2 !== null && Number.isFinite(d2)) {
          sumDelta2D += d2;
          countDelta2D += 1;
          if (d2 > maxDelta2D) maxDelta2D = d2;
        }
        if (d3 !== null && Number.isFinite(d3) && d3 > maxDelta3D) {
          maxDelta3D = d3;
        }
      }
    });

    return {
      totalFrames: allFrames.length,
      modifiedFrameCount: modifiedFrames.length,
      skippedFrames: Math.max(0, allFrames.length - modifiedFrames.length),
      totalModPoints,
      totalReconstructed,
      totalFiltered,
      meanDelta2D: countDelta2D > 0 ? sumDelta2D / countDelta2D : null,
      maxDelta2D: countDelta2D > 0 ? maxDelta2D : null,
      maxDelta3D: maxDelta3D > 0 ? maxDelta3D : null,
      peakCursor,
    };
  }, [allFrames.length, modifiedFrames]);

  // Reset cursor or jump to ?frame=<frame_id>
  useEffect(() => {
    setPlaying(false);
    setSelectedLandmark(null);
    if (urlFrameId && modifiedFrames.length > 0) {
      const targetId = Number(urlFrameId);
      const found = modifiedFrames.findIndex(m => m.frame.frame_id === targetId);
      if (found >= 0) {
        setModCursor(found);
        return;
      }
    }
    setModCursor(0);
  }, [runId, typeFilter, minDelta, urlFrameId, modifiedFrames.length]);

  useEffect(() => {
    if (modCursor >= modifiedFrames.length && modifiedFrames.length > 0) {
      setModCursor(modifiedFrames.length - 1);
    }
  }, [modCursor, modifiedFrames.length]);

  useEffect(() => {
    if (playing && modifiedFrames.length > 1) {
      timerRef.current = window.setInterval(() => {
        setModCursor(c => (c + 1) % modifiedFrames.length);
      }, 450);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [playing, modifiedFrames.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modifiedFrames.length === 0) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') {
        setPlaying(false);
        setModCursor(c => Math.min(modifiedFrames.length - 1, c + 1));
      } else if (e.key === 'ArrowLeft') {
        setPlaying(false);
        setModCursor(c => Math.max(0, c - 1));
      } else if (e.key === ' ') {
        e.preventDefault();
        setPlaying(p => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modifiedFrames.length]);

  const activeEntry = modifiedFrames[modCursor] ?? null;

  // Automatically pick peak-change modified landmark if current selection is not modified in this frame
  useEffect(() => {
    if (!activeEntry) return;
    if (
      selectedLandmark === null ||
      !activeEntry.modifiedLandmarks.some(m => m.landmark_id === selectedLandmark)
    ) {
      setSelectedLandmark(activeEntry.peakLandmarkId ?? activeEntry.modifiedLandmarks[0]?.landmark_id ?? null);
    }
  }, [activeEntry, selectedLandmark]);

  const { raw2D, clean2D, viewport } = useMemo(() => {
    if (!activeEntry) {
      return {
        raw2D: [] as Extended2DLandmark[],
        clean2D: [] as Extended2DLandmark[],
        viewport: null,
      };
    }
    const modSet = new Set(activeEntry.modifiedLandmarks.map(m => m.landmark_id));
    const rawArr: Extended2DLandmark[] = activeEntry.frame.landmarks.map(lm => ({
      landmark_id: lm.landmark_id,
      name: lm.name,
      x: lm.x_raw,
      y: lm.y_raw,
      z: lm.z_raw,
      valid: lm.valid_raw,
      visibility: lm.visibility,
      reliability: lm.reliability_before,
      is_modified: modSet.has(lm.landmark_id),
      status_category: lm.valid_raw ? (modSet.has(lm.landmark_id) ? 'unreliable' : 'retained') : 'missing',
    }));
    const cleanArr: Extended2DLandmark[] = activeEntry.frame.landmarks.map(lm => ({
      landmark_id: lm.landmark_id,
      name: lm.name,
      x: lm.x_clean,
      y: lm.y_clean,
      z: lm.z_clean,
      valid: lm.valid_clean,
      visibility: lm.visibility,
      reliability: lm.reliability_after ?? lm.reliability_before,
      is_imputed: lm.is_imputed,
      is_modified: modSet.has(lm.landmark_id),
      status_category: lm.status_category,
      delta_magnitude: lm.delta_magnitude,
    }));

    return {
      raw2D: rawArr,
      clean2D: cleanArr,
      viewport: autoFit ? computeSharedViewport([rawArr, cleanArr]) : null,
    };
  }, [activeEntry, autoFit]);

  const selectedModLandmark = useMemo(() => {
    if (!activeEntry || selectedLandmark === null) return null;
    return activeEntry.modifiedLandmarks.find(m => m.landmark_id === selectedLandmark) ?? null;
  }, [activeEntry, selectedLandmark]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="2D Change Comparison"
        description="Inspect only frames and landmarks modified by the LandmarkFlow engine — skipping unchanged frames"
      />

      {/* Unified Selector + Filter Controls */}
      <div className="card space-y-3">
        <WorkspaceSelector />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">Change Type:</span>
            {([
              { id: 'all', label: 'All Modified' },
              { id: 'reconstructed', label: 'Reconstructed' },
              { id: 'filtered', label: 'Corrected / Filtered' },
            ] as const).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  typeFilter === tab.id
                    ? 'bg-primary-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}

            <select
              className="input-field w-44 py-1 px-2 text-xs ml-1"
              value={minDelta}
              onChange={e => setMinDelta(Number(e.target.value))}
              aria-label="Minimum correction magnitude"
            >
              <option value={0}>Any change (2D/3D)</option>
              <option value={0.001}>||Δ||₂D ≥ 0.001 (~0.4px)</option>
              <option value={0.0025}>||Δ||₂D ≥ 0.0025 (~1px)</option>
              <option value={0.005}>||Δ||₂D ≥ 0.005 (~2px)</option>
              <option value={0.01}>||Δ||₂D ≥ 0.010 (~4px)</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowOverlay(v => !v)}
              className={showOverlay ? 'btn-primary text-xs py-1 px-2.5' : 'btn-secondary text-xs py-1 px-2.5'}
            >
              <Eye size={13} /> Raw Ghost
            </button>
            <button
              type="button"
              onClick={() => setShowVectors(v => !v)}
              className={showVectors ? 'btn-primary text-xs py-1 px-2.5' : 'btn-secondary text-xs py-1 px-2.5'}
            >
              <MoveRight size={13} /> Vectors
            </button>
            {showVectors && (
              <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px]">
                {([1, 5, 10] as const).map(s => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setVectorScale(s)}
                    className={`px-1.5 py-1 font-medium transition-colors ${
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
              onClick={() => setMuteUnchanged(v => !v)}
              className={!muteUnchanged ? 'btn-primary text-xs py-1 px-2.5' : 'btn-secondary text-xs py-1 px-2.5'}
              title="Toggle full-body skeleton visibility vs muting unchanged joints"
            >
              {muteUnchanged ? <EyeOff size={13} /> : <Eye size={13} />} {muteUnchanged ? 'Muted Body' : 'Full Body'}
            </button>
            <button
              type="button"
              onClick={() => setShowLabels(v => !v)}
              className={showLabels ? 'btn-primary text-xs py-1 px-2.5' : 'btn-secondary text-xs py-1 px-2.5'}
            >
              <Tag size={13} /> IDs
            </button>
            <button
              type="button"
              onClick={() => setAutoFit(v => !v)}
              className={autoFit ? 'btn-primary text-xs py-1 px-2.5' : 'btn-secondary text-xs py-1 px-2.5'}
            >
              <Maximize2 size={13} /> {autoFit ? 'Auto-Fit' : 'Normalized [0,1]'}
            </button>
          </div>
        </div>
      </div>

      {!runId && (
        <EmptyState
          icon={<Sparkles size={20} />}
          title="No processed run selected"
          description="Select a processed dataset run above or import a dataset to inspect LandmarkFlow's 2D modifications."
          actionTo="/import"
          actionLabel="Import & Run Pipeline"
        />
      )}

      {runId && compareQuery.isLoading && (
        <div className="card text-sm text-slate-500 dark:text-slate-400">Loading frame-by-frame comparison...</div>
      )}

      {runId && compareQuery.isError && (
        <div className="card text-sm text-red-600 dark:text-red-400">
          Failed to load comparison frames for run {runId.slice(0, 8)}.
        </div>
      )}

      {runId && !compareQuery.isLoading && allFrames.length > 0 && modifiedFrames.length === 0 && (
        <EmptyState
          icon={<Sparkles size={20} />}
          title="No modified frames match the current filter"
          description={`Scanned ${allFrames.length} frames — 0 landmarks matched this change filter. Lower the magnitude threshold or switch to All Modified.`}
        />
      )}

      {activeEntry && (
        <>
          {/* Compact Run Change Summary + Modified Frame Navigation */}
          <div className="card space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 px-3 py-2">
                <span className="text-slate-500 dark:text-slate-400 block">Modified Frames</span>
                <span className="text-base font-semibold mono-num text-slate-900 dark:text-slate-50">
                  {runChangeTotals.modifiedFrameCount} / {runChangeTotals.totalFrames}
                </span>
                <span className="text-[11px] text-slate-400 block">
                  {runChangeTotals.skippedFrames} unchanged skipped
                </span>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 px-3 py-2">
                <span className="text-slate-500 dark:text-slate-400 block">Modified Landmarks</span>
                <span className="text-base font-semibold mono-num text-slate-900 dark:text-slate-50">
                  {runChangeTotals.totalModPoints.toLocaleString()}
                </span>
                <span className="text-[11px] text-slate-400 block">Across modified frames</span>
              </div>
              <div className="rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 px-3 py-2">
                <span className="text-blue-700 dark:text-blue-300 block">Reconstructed</span>
                <span className="text-base font-semibold mono-num text-blue-700 dark:text-blue-300">
                  {runChangeTotals.totalReconstructed.toLocaleString()}
                </span>
                <span className="text-[11px] text-blue-600/70 dark:text-blue-400/70 block">REPAIR pass</span>
              </div>
              <div className="rounded-lg bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/60 px-3 py-2">
                <span className="text-sky-700 dark:text-sky-300 block">Corrected / Filtered</span>
                <span className="text-base font-semibold mono-num text-sky-700 dark:text-sky-300">
                  {runChangeTotals.totalFiltered.toLocaleString()}
                </span>
                <span className="text-[11px] text-sky-600/70 dark:text-sky-400/70 block">FILTER pass</span>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 px-3 py-2">
                <span className="text-slate-500 dark:text-slate-400 block">2D Correction ||Δ||₂D</span>
                <span className="text-base font-semibold mono-num text-slate-900 dark:text-slate-50">
                  {runChangeTotals.meanDelta2D !== null ? runChangeTotals.meanDelta2D.toFixed(4) : '—'}
                </span>
                <span className="text-[11px] text-slate-400 mono-num block">
                  Max 2D: {runChangeTotals.maxDelta2D !== null ? runChangeTotals.maxDelta2D.toFixed(4) : '—'}
                  {runChangeTotals.maxDelta3D !== null ? ` · 3D: ${runChangeTotals.maxDelta3D.toFixed(4)}` : ''}
                </span>
              </div>
            </div>

            {/* Direct Modified-Frame Navigation Bar */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className="btn-secondary px-2 py-1.5"
                    onClick={() => { setPlaying(false); setModCursor(0); }}
                    disabled={modCursor === 0}
                    title="First modified frame"
                  >
                    <SkipBack size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn-secondary px-2.5 py-1.5 text-xs"
                    onClick={() => { setPlaying(false); setModCursor(c => Math.max(0, c - 1)); }}
                    disabled={modCursor === 0}
                  >
                    <ChevronLeft size={14} /> Prev Modified
                  </button>
                  <button
                    type="button"
                    className="btn-primary px-2.5 py-1.5 text-xs"
                    onClick={() => setPlaying(p => !p)}
                    disabled={modifiedFrames.length <= 1}
                    title="Auto-step modified frames (Space)"
                  >
                    {playing ? <Pause size={13} /> : <Play size={13} />}
                    {playing ? 'Pause' : 'Step'}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary px-2.5 py-1.5 text-xs"
                    onClick={() => { setPlaying(false); setModCursor(c => Math.min(modifiedFrames.length - 1, c + 1)); }}
                    disabled={modCursor >= modifiedFrames.length - 1}
                  >
                    Next Modified <ChevronRight size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn-secondary px-2 py-1.5"
                    onClick={() => { setPlaying(false); setModCursor(modifiedFrames.length - 1); }}
                    disabled={modCursor >= modifiedFrames.length - 1}
                    title="Last modified frame"
                  >
                    <SkipForward size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn-secondary px-2.5 py-1.5 text-xs ml-1"
                    onClick={() => {
                      setPlaying(false);
                      const target = modifiedFrames[runChangeTotals.peakCursor];
                      setModCursor(runChangeTotals.peakCursor);
                      if (target?.peakLandmarkId !== null && target?.peakLandmarkId !== undefined) {
                        setSelectedLandmark(target.peakLandmarkId);
                      }
                    }}
                    disabled={modifiedFrames.length === 0}
                    title="Jump to frame with largest visible 2D correction"
                  >
                    <Crosshair size={13} /> Peak 2D Change
                  </button>
                </div>

                <input
                  type="range"
                  min={0}
                  max={Math.max(0, modifiedFrames.length - 1)}
                  value={modCursor}
                  onChange={e => { setPlaying(false); setModCursor(Number(e.target.value)); }}
                  className="flex-1 min-w-[140px]"
                  aria-label="Modified frame selector"
                />

                <div className="text-xs mono-num text-slate-700 dark:text-slate-200 whitespace-nowrap">
                  <span className="font-semibold">
                    Modified {modCursor + 1} / {modifiedFrames.length}
                  </span>
                  <span className="text-slate-400 mx-1.5">·</span>
                  <span className="text-primary-600 dark:text-primary-400 font-semibold">
                    Original Frame #{activeEntry.frame.frame_id}
                  </span>
                  <span className="text-slate-400 ml-1.5">
                    ({activeEntry.frame.timestamp_ms.toFixed(0)} ms)
                  </span>
                </div>
              </div>

              {/* Quick-jump Modified Frame Pills Strip */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <span className="text-[11px] font-medium text-slate-400 flex-shrink-0 mr-1">
                  Jump to frame:
                </span>
                {modifiedFrames.map((entry, idx) => {
                  const isActive = idx === modCursor;
                  return (
                    <button
                      key={entry.frame.frame_id}
                      type="button"
                      onClick={() => { setPlaying(false); setModCursor(idx); }}
                      className={`flex-shrink-0 px-2 py-1 rounded-md border text-[11px] mono-num transition-colors ${
                        isActive
                          ? 'bg-primary-600 text-white border-primary-600 font-semibold'
                          : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-primary-400'
                      }`}
                      title={`Frame #${entry.frame.frame_id}: ${entry.modifiedLandmarks.length} modified (${entry.reconstructedCount} reconstructed, ${entry.filteredCount} filtered)`}
                    >
                      F{entry.frame.frame_id}
                      <span className={`ml-1 ${isActive ? 'text-primary-100' : 'text-slate-400'}`}>
                        ({entry.modifiedLandmarks.length})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Synchronized Before vs After 2D Skeletons */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card-flat">
              <div className="panel-header">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Before — Raw Observation (Frame #{activeEntry.frame.frame_id})
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Amber joints indicate modified raw detections; red crosshairs show missing landmarks
                  </p>
                </div>
                <span className="text-[11px] mono-num text-amber-600 dark:text-amber-400 font-medium">
                  {activeEntry.modifiedLandmarks.length} flagged
                </span>
              </div>
              <div className="p-4">
                <Skeleton2D
                  landmarks={raw2D}
                  targetLandmarks={clean2D}
                  width={440}
                  height={400}
                  mode="before-diff"
                  muteUnchanged={muteUnchanged}
                  selectedLandmark={selectedLandmark}
                  onSelectLandmark={setSelectedLandmark}
                  showLabels={showLabels}
                  viewport={viewport}
                />
              </div>
            </div>

            <div className="card-flat">
              <div className="panel-header bg-blue-50/60 dark:bg-blue-950/20">
                <div>
                  <h2 className="text-sm font-semibold text-blue-700 dark:text-blue-300">
                    After — LandmarkFlow Engine (Frame #{activeEntry.frame.frame_id})
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Blue joints are reconstructed; cyan joints are adaptive-filtered; {muteUnchanged ? 'unchanged joints muted' : 'full body retained for context'}
                  </p>
                </div>
                <span className="text-[11px] mono-num text-blue-600 dark:text-blue-300 font-medium">
                  {activeEntry.reconstructedCount} repaired · {activeEntry.filteredCount} filtered
                </span>
              </div>
              <div className="p-4">
                <Skeleton2D
                  landmarks={clean2D}
                  overlayLandmarks={showOverlay ? raw2D : undefined}
                  width={440}
                  height={400}
                  mode="after-diff"
                  muteUnchanged={muteUnchanged}
                  selectedLandmark={selectedLandmark}
                  onSelectLandmark={setSelectedLandmark}
                  showVectors={showVectors}
                  vectorScale={vectorScale}
                  showLabels={showLabels}
                  viewport={viewport}
                />
              </div>
            </div>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-1 text-xs text-slate-600 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Modified Raw Observation
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full border-2 border-dashed border-red-500 inline-block" /> Missing in Raw
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block" /> Reconstructed (REPAIR)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-500 inline-block" /> Filtered / Smoothed (FILTER)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-yellow-400 inline-block" /> Displacement Vector (Raw → Clean)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-slate-500 opacity-50 inline-block" /> Unchanged (Skipped in Table)
            </span>
          </div>

          {/* Focused Selected Landmark Change Detail */}
          {selectedModLandmark && (
            <div className="card">
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                <JointZoomLoupe lm={selectedModLandmark} />
                <div className="flex-1 min-w-0 space-y-3 w-full">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="mono-num text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        #{selectedModLandmark.landmark_id}
                      </span>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {formatLandmarkName(selectedModLandmark.landmark_id, selectedModLandmark.name)}
                      </h3>
                      <StatusPill status={selectedModLandmark.status_category} />
                    </div>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Method: <strong className="text-slate-800 dark:text-slate-200">{formatMethodLabel(selectedModLandmark.method)}</strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Original Position (X, Y, Z)</span>
                      <span className="mono-num font-medium text-slate-800 dark:text-slate-200 mt-0.5 block">
                        {selectedModLandmark.valid_raw
                          ? `(${fmtCoord(selectedModLandmark.x_raw)}, ${fmtCoord(selectedModLandmark.y_raw)}, ${fmtCoord(selectedModLandmark.z_raw)})`
                          : 'Missing (NaN)'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Updated Position (X', Y', Z')</span>
                      <span className="mono-num font-medium text-blue-600 dark:text-blue-400 mt-0.5 block">
                        ({fmtCoord(selectedModLandmark.x_clean)}, {fmtCoord(selectedModLandmark.y_clean)}, {fmtCoord(selectedModLandmark.z_clean)})
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Correction Magnitude</span>
                      <span className="mono-num font-medium text-slate-800 dark:text-slate-200 mt-0.5 block">
                        {selectedModLandmark.valid_raw
                          ? `2D: ${fmtNum(compute2DDelta(selectedModLandmark), 4)} · 3D: ${fmtNum(selectedModLandmark.delta_magnitude, 4)}`
                          : 'Imputed from missing'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">Reliability (Before → After)</span>
                      <span className="mono-num font-medium text-slate-800 dark:text-slate-200 mt-0.5 block">
                        {fmtNum(selectedModLandmark.reliability_before, 3)} → {fmtNum(selectedModLandmark.reliability_after, 3)}
                        {selectedModLandmark.residual !== null ? ` · Res: ${selectedModLandmark.residual.toFixed(4)}` : ''}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Reason:</span>
                    {selectedModLandmark.reason_codes.map(code => (
                      <span
                        key={code}
                        className={`px-2 py-0.5 rounded border font-mono text-[11px] ${
                          REASON_METADATA[code]?.tone || 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {code}
                      </span>
                    ))}
                    <span className="text-slate-600 dark:text-slate-300">
                      {describeLandmarkChange(selectedModLandmark)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Modified Landmarks Only Table */}
          <div className="card-flat">
            <div className="panel-header">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Modified Landmarks in Frame #{activeEntry.frame.frame_id}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Showing {activeEntry.modifiedLandmarks.length} modified landmarks · {33 - activeEntry.modifiedLandmarks.length} unchanged landmarks omitted
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Landmark</th>
                    <th>Change / Method</th>
                    <th>Original (X, Y)</th>
                    <th>Updated (X', Y')</th>
                    <th>||Δ|| (2D / 3D)</th>
                    <th>Reliability</th>
                    <th>Reason for Change</th>
                  </tr>
                </thead>
                <tbody>
                  {activeEntry.modifiedLandmarks.map(lm => {
                    const isSel = selectedLandmark === lm.landmark_id;
                    const d2 = compute2DDelta(lm);
                    return (
                      <tr
                        key={lm.landmark_id}
                        onClick={() => setSelectedLandmark(lm.landmark_id)}
                        className={`cursor-pointer transition-colors ${
                          isSel
                            ? 'bg-primary-50/90 dark:bg-primary-950/50'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
                        }`}
                      >
                        <td className="whitespace-nowrap">
                          <span className="mono-num text-slate-400 mr-1.5">#{lm.landmark_id}</span>
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {formatLandmarkName(lm.landmark_id, lm.name)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <StatusPill status={lm.status_category} />
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              {formatMethodLabel(lm.method)}
                            </span>
                          </div>
                        </td>
                        <td className="mono-num whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {lm.valid_raw ? `(${fmtCoord(lm.x_raw)}, ${fmtCoord(lm.y_raw)})` : (
                            <span className="text-red-600 dark:text-red-400 font-medium">Missing (NaN)</span>
                          )}
                        </td>
                        <td className="mono-num whitespace-nowrap font-medium text-blue-600 dark:text-blue-400">
                          ({fmtCoord(lm.x_clean)}, {fmtCoord(lm.y_clean)})
                        </td>
                        <td className="mono-num whitespace-nowrap">
                          {d2 !== null ? (
                            <span className="inline-flex items-center gap-1.5">
                              <span>
                                {d2.toFixed(4)}
                                <span className="text-slate-400 ml-1">/ {fmtNum(lm.delta_magnitude, 4)}</span>
                              </span>
                              {d2 < 0.0002 && Math.abs(lm.dz ?? 0) >= 0.0005 && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[10px]">
                                  Z-only
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="text-blue-600 dark:text-blue-400">Imputed</span>
                          )}
                        </td>
                        <td className="mono-num whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {fmtNum(lm.reliability_before, 2)} → {fmtNum(lm.reliability_after, 2)}
                        </td>
                        <td className="min-w-[240px]">
                          <div className="flex flex-wrap gap-1 mb-0.5">
                            {lm.reason_codes.map(code => (
                              <span
                                key={code}
                                className={`px-1.5 py-0.5 rounded border font-mono text-[10px] ${
                                  REASON_METADATA[code]?.tone || 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                                }`}
                              >
                                {code}
                              </span>
                            ))}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {describeLandmarkChange(lm)}
                          </p>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
