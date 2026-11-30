import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Database, Download, Search, Sparkles } from 'lucide-react';
import { useCompareFrames, useFrames } from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';
import { WorkspaceSelector } from '../components/ResourceSelector';
import PlaybackBar from '../components/PlaybackBar';
import { EmptyState, PageHeader, StatusPill } from '../components/StatusPill';
import { downloadProcessedCsv, downloadRawCsv } from '../api/client';
import {
  REASON_METADATA,
  compute2DDelta,
  describeLandmarkChange,
  fmtCoord,
  fmtNum,
  formatLandmarkName,
  formatMethodLabel,
} from '../lib/landmarks';
import type { CompareLandmark } from '../types';

type FilterMode = 'all' | 'modified' | 'reconstructed' | 'filtered' | 'unreliable' | 'missing';

export default function DataExplorer() {
  const [searchParams] = useSearchParams();
  const { datasetId, runId, selectDatasetAndRun } = useWorkspace();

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
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLandmark, setSelectedLandmark] = useState<number | null>(null);

  const timerRef = useRef<number | null>(null);
  const leftScrollRef = useRef<HTMLDivElement | null>(null);
  const rightScrollRef = useRef<HTMLDivElement | null>(null);
  const syncingRef = useRef<'left' | 'right' | null>(null);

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

  const currentCompareFrame = compareFrames[frameIdx];
  const currentRawOnlyFrame = rawOnlyFrames[frameIdx];
  const frameHeader = currentCompareFrame ?? currentRawOnlyFrame;

  const allRows: CompareLandmark[] = useMemo(() => {
    if (currentCompareFrame) return currentCompareFrame.landmarks;
    if (currentRawOnlyFrame) {
      return currentRawOnlyFrame.landmarks.map(lm => ({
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
      }));
    }
    return [];
  }, [currentCompareFrame, currentRawOnlyFrame]);

  const frameCounts = useMemo(() => {
    let validRaw = 0;
    let validClean = 0;
    let modified = 0;
    let reconstructed = 0;
    let filtered = 0;
    for (const lm of allRows) {
      if (lm.valid_raw) validRaw += 1;
      if (lm.valid_clean) validClean += 1;
      if (lm.is_modified) modified += 1;
      if (lm.status_category === 'reconstructed') reconstructed += 1;
      if (lm.status_category === 'filtered') filtered += 1;
    }
    return { validRaw, validClean, modified, reconstructed, filtered };
  }, [allRows]);

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRows.filter(lm => {
      if (filterMode === 'modified' && !lm.is_modified) return false;
      if (filterMode === 'reconstructed' && lm.status_category !== 'reconstructed') return false;
      if (filterMode === 'filtered' && lm.status_category !== 'filtered') return false;
      if (
        filterMode === 'unreliable' &&
        lm.status_category !== 'unreliable' &&
        (lm.reliability_before === null || lm.reliability_before >= 0.8)
      ) {
        return false;
      }
      if (
        filterMode === 'missing' &&
        lm.valid_raw &&
        lm.status_category !== 'unresolved' &&
        lm.status_category !== 'missing'
      ) {
        return false;
      }
      if (q) {
        const displayName = formatLandmarkName(lm.landmark_id, lm.name).toLowerCase();
        if (
          !String(lm.landmark_id).includes(q) &&
          !lm.name.toLowerCase().includes(q) &&
          !displayName.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [allRows, filterMode, searchQuery]);

  const selectedRow = useMemo(
    () => allRows.find(r => r.landmark_id === selectedLandmark) ?? null,
    [allRows, selectedLandmark],
  );

  const syncScroll = (source: 'left' | 'right') => {
    if (syncingRef.current && syncingRef.current !== source) return;
    syncingRef.current = source;
    const srcEl = source === 'left' ? leftScrollRef.current : rightScrollRef.current;
    const dstEl = source === 'left' ? rightScrollRef.current : leftScrollRef.current;
    if (srcEl && dstEl) {
      dstEl.scrollTop = srcEl.scrollTop;
      dstEl.scrollLeft = srcEl.scrollLeft;
    }
    requestAnimationFrame(() => {
      syncingRef.current = null;
    });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Data Explorer — Raw vs Processed"
        description="Synchronized coordinate inspection across raw observations and LandmarkFlow-enhanced outputs"
        actions={
          <>
            {datasetId && (
              <button type="button" className="btn-secondary text-xs" onClick={() => downloadRawCsv(datasetId)}>
                <Download size={13} /> Raw CSV
              </button>
            )}
            {runId && (
              <>
                <button type="button" className="btn-secondary text-xs" onClick={() => downloadProcessedCsv(runId)}>
                  <Download size={13} /> Processed CSV
                </button>
                <Link
                  to={`/changes?dataset=${datasetId}&run=${runId}${frameHeader ? `&frame=${frameHeader.frame_id}` : ''}`}
                  className="btn-primary text-xs"
                >
                  <Sparkles size={13} /> 2D Changes
                </Link>
              </>
            )}
          </>
        }
      />

      {/* Unified Selector + Filter + Playback Bar */}
      <div className="card space-y-3">
        <WorkspaceSelector />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'all', label: `All (${allRows.length})` },
              { id: 'modified', label: `Modified (${frameCounts.modified})` },
              { id: 'reconstructed', label: `Reconstructed (${frameCounts.reconstructed})` },
              { id: 'filtered', label: `Filtered (${frameCounts.filtered})` },
              { id: 'unreliable', label: 'Unreliable' },
              { id: 'missing', label: 'Missing / Unresolved' },
            ] as const).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  filterMode === tab.id
                    ? 'bg-primary-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-52">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              className="input-field pl-7 py-1 text-xs"
              placeholder="Search landmark # or name..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        {frameHeader && (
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
          icon={<Database size={20} />}
          title="No dataset selected"
          description="Select a project dataset above or import a new CSV/video file to inspect synchronized landmark coordinates."
          actionTo="/import"
          actionLabel="Import Dataset"
        />
      )}

      {(compareQuery.isLoading || rawOnlyQuery.isLoading) && datasetId && (
        <div className="card text-sm text-slate-500 dark:text-slate-400">Loading synchronized landmark tables...</div>
      )}

      {(compareQuery.isError || rawOnlyQuery.isError) && (
        <div className="card text-sm text-red-600 dark:text-red-400">Failed to load frame comparison data.</div>
      )}

      {frameHeader && (
        <>
          {/* Side-by-side synchronized tables */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {/* Left Panel: Original / Raw */}
            <div className="card-flat">
              <div className="panel-header">
                <div>
                  <h2 className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                    Original / Raw Observations
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Immutable input coordinates · {frameCounts.validRaw}/33 valid
                  </p>
                </div>
                <span className="text-[11px] mono-num text-slate-500">{rows.length} shown</span>
              </div>
              <div
                ref={leftScrollRef}
                onScroll={() => syncScroll('left')}
                className="overflow-auto max-h-[480px]"
              >
                <table className="data-table">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th>ID</th>
                      <th>Landmark</th>
                      <th>X</th>
                      <th>Y</th>
                      <th>Z</th>
                      <th>Vis</th>
                      <th>Raw State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(lm => {
                      const isSel = selectedLandmark === lm.landmark_id;
                      const accent = !lm.valid_raw
                        ? 'border-l-2 border-l-red-500 bg-red-50/40 dark:bg-red-950/20'
                        : lm.is_modified
                        ? 'border-l-2 border-l-amber-500 bg-amber-50/30 dark:bg-amber-950/10'
                        : 'border-l-2 border-l-transparent';
                      return (
                        <tr
                          key={lm.landmark_id}
                          onClick={() => setSelectedLandmark(isSel ? null : lm.landmark_id)}
                          className={`cursor-pointer transition-colors ${
                            isSel
                              ? 'bg-primary-50/90 dark:bg-primary-950/50 border-l-2 border-l-primary-600'
                              : `${accent} hover:bg-slate-50 dark:hover:bg-slate-900/50`
                          }`}
                        >
                          <td className="mono-num text-slate-500">{lm.landmark_id}</td>
                          <td className="font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            {formatLandmarkName(lm.landmark_id, lm.name)}
                          </td>
                          <td className="mono-num">{fmtCoord(lm.x_raw)}</td>
                          <td className="mono-num">{fmtCoord(lm.y_raw)}</td>
                          <td className="mono-num">{fmtCoord(lm.z_raw)}</td>
                          <td className="mono-num text-slate-500">
                            {lm.visibility !== null ? lm.visibility.toFixed(2) : '—'}
                          </td>
                          <td>
                            <StatusPill status={lm.valid_raw ? 'retained' : 'missing'} label={lm.valid_raw ? 'Valid' : 'Missing'} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Right Panel: Processed / Enhanced */}
            <div className="card-flat">
              <div className="panel-header bg-blue-50/60 dark:bg-blue-950/20">
                <div>
                  <h2 className="font-semibold text-sm text-blue-700 dark:text-blue-300">
                    Processed / LandmarkFlow Enhanced
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {runId
                      ? `Run ${runId.slice(0, 8)} · ${frameCounts.validClean}/33 valid · ${frameCounts.modified} modified`
                      : 'Select a processed run to compare output'}
                  </p>
                </div>
                <span className="text-[11px] mono-num text-blue-600 dark:text-blue-300">
                  {frameCounts.reconstructed} repaired · {frameCounts.filtered} filtered
                </span>
              </div>
              <div
                ref={rightScrollRef}
                onScroll={() => syncScroll('right')}
                className="overflow-auto max-h-[480px]"
              >
                <table className="data-table">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th>ID</th>
                      <th>X'</th>
                      <th>Y'</th>
                      <th>Z'</th>
                      <th>||Δ||</th>
                      <th>R (Raw→Out)</th>
                      <th>State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(lm => {
                      const isSel = selectedLandmark === lm.landmark_id;
                      const accent =
                        lm.status_category === 'reconstructed'
                          ? 'border-l-2 border-l-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                          : lm.status_category === 'filtered'
                          ? 'border-l-2 border-l-cyan-500 bg-sky-50/40 dark:bg-sky-950/15'
                          : lm.status_category === 'unresolved' || lm.status_category === 'missing'
                          ? 'border-l-2 border-l-red-500 bg-red-50/40 dark:bg-red-950/20'
                          : 'border-l-2 border-l-transparent';
                      return (
                        <tr
                          key={lm.landmark_id}
                          onClick={() => setSelectedLandmark(isSel ? null : lm.landmark_id)}
                          className={`cursor-pointer transition-colors ${
                            isSel
                              ? 'bg-primary-50/90 dark:bg-primary-950/50 border-l-2 border-l-primary-600'
                              : `${accent} hover:bg-slate-50 dark:hover:bg-slate-900/50`
                          }`}
                        >
                          <td className="mono-num text-slate-500">{lm.landmark_id}</td>
                          <td className="mono-num font-medium text-slate-900 dark:text-slate-100">{fmtCoord(lm.x_clean)}</td>
                          <td className="mono-num font-medium text-slate-900 dark:text-slate-100">{fmtCoord(lm.y_clean)}</td>
                          <td className="mono-num font-medium text-slate-900 dark:text-slate-100">{fmtCoord(lm.z_clean)}</td>
                          <td className="mono-num">
                            {lm.delta_magnitude !== null ? (
                              <span className={lm.delta_magnitude > 1e-6 ? 'text-primary-600 dark:text-primary-400 font-medium' : 'text-slate-400'}>
                                {lm.delta_magnitude.toFixed(4)}
                              </span>
                            ) : lm.is_imputed ? (
                              <span className="text-blue-600 dark:text-blue-400">Imputed</span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="mono-num text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {fmtNum(lm.reliability_before, 2)} → {fmtNum(lm.reliability_after, 2)}
                          </td>
                          <td>
                            <StatusPill status={lm.status_category} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Selected Landmark Reason & Delta Inspector */}
          {selectedRow && (
            <div className="card space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="mono-num text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                    #{selectedRow.landmark_id}
                  </span>
                  <h3 className="font-semibold text-sm">
                    {formatLandmarkName(selectedRow.landmark_id, selectedRow.name)} — Frame #{frameHeader.frame_id}
                  </h3>
                  <StatusPill status={selectedRow.status_category} />
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Action: <strong className="uppercase">{selectedRow.action}</strong> · Method: <strong>{formatMethodLabel(selectedRow.method)}</strong>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Original (X, Y, Z)</span>
                  <span className="mono-num font-medium mt-0.5 block">
                    {selectedRow.valid_raw
                      ? `(${fmtCoord(selectedRow.x_raw)}, ${fmtCoord(selectedRow.y_raw)}, ${fmtCoord(selectedRow.z_raw)})`
                      : 'Missing (NaN)'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Processed (X', Y', Z')</span>
                  <span className="mono-num font-medium text-blue-600 dark:text-blue-400 mt-0.5 block">
                    ({fmtCoord(selectedRow.x_clean)}, {fmtCoord(selectedRow.y_clean)}, {fmtCoord(selectedRow.z_clean)})
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Coordinate Shift (Δx, Δy, Δz)</span>
                  <span className="mono-num font-medium mt-0.5 block">
                    {selectedRow.dx !== null
                      ? `(${selectedRow.dx.toFixed(4)}, ${selectedRow.dy?.toFixed(4)}, ${selectedRow.dz?.toFixed(4)}) · 2D=${fmtNum(compute2DDelta(selectedRow), 4)}`
                      : selectedRow.is_imputed
                      ? 'Reconstructed from missing'
                      : 'Unchanged'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Reliability & Residual</span>
                  <span className="mono-num font-medium mt-0.5 block">
                    {fmtNum(selectedRow.reliability_before, 3)} → {fmtNum(selectedRow.reliability_after, 3)}
                    {selectedRow.residual !== null ? ` · Res ${selectedRow.residual.toFixed(4)}` : ''}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Reason Codes:</span>
                {selectedRow.reason_codes.length > 0 ? (
                  <>
                    {selectedRow.reason_codes.map(rc => (
                      <span
                        key={rc}
                        className={`px-2 py-0.5 rounded border font-mono text-[11px] ${
                          REASON_METADATA[rc]?.tone || 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {rc}
                      </span>
                    ))}
                    <span className="text-slate-600 dark:text-slate-300">{describeLandmarkChange(selectedRow)}</span>
                  </>
                ) : (
                  <span className="text-slate-400">None (clean direct observation)</span>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
