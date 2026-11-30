import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Plot from 'react-plotly.js';
import { Activity, Sparkles } from 'lucide-react';
import { useQuality } from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';
import { RunPicker } from '../components/ResourceSelector';
import { EmptyState, MetricCompareTile, PageHeader } from '../components/StatusPill';
import { LANDMARK_NAMES, fmtNum, fmtPct, formatLandmarkName, getPlotlyTheme } from '../lib/landmarks';

type HeatmapMode = 'side-by-side' | 'delta' | 'before-only';

function transposeMatrix(mat: (number | null)[][]): (number | null)[][] {
  if (!mat.length) return [];
  const nLm = mat[0].length;
  const out: (number | null)[][] = [];
  for (let lm = 0; lm < nLm; lm++) {
    out.push(mat.map(row => row[lm] ?? null));
  }
  return out;
}

function frameMeans(mat: (number | null)[][]): (number | null)[] {
  return mat.map(row => {
    let sum = 0;
    let cnt = 0;
    for (const v of row) {
      if (v !== null && Number.isFinite(v)) {
        sum += v;
        cnt += 1;
      }
    }
    return cnt > 0 ? sum / cnt : null;
  });
}

export default function QualityAnalyzer() {
  const [searchParams] = useSearchParams();
  const { runId, isDark } = useWorkspace();
  const [activeRun, setActiveRun] = useState(searchParams.get('run') || runId || '');
  const [heatmapMode, setHeatmapMode] = useState<HeatmapMode>('side-by-side');

  const quality = useQuality(activeRun);
  const data = quality.data;
  const plotTheme = getPlotlyTheme(isDark);

  const {
    heatmapBefore,
    heatmapAfter,
    heatmapDelta,
    landmarkLabels,
    meanCurveBefore,
    meanCurveAfter,
  } = useMemo(() => {
    if (!data || !data.reliability_matrix.length) {
      return {
        heatmapBefore: [] as (number | null)[][],
        heatmapAfter: [] as (number | null)[][],
        heatmapDelta: [] as (number | null)[][],
        landmarkLabels: [] as string[],
        meanCurveBefore: [] as (number | null)[],
        meanCurveAfter: [] as (number | null)[],
      };
    }

    const hb = transposeMatrix(data.reliability_matrix);
    const hasAfter = Boolean(data.reliability_after_matrix && data.reliability_after_matrix.length === data.reliability_matrix.length);
    const ha = hasAfter && data.reliability_after_matrix ? transposeMatrix(data.reliability_after_matrix) : [];
    const hd: (number | null)[][] = hasAfter
      ? hb.map((row, lm) =>
          row.map((val, fIdx) => {
            const aft = ha[lm]?.[fIdx] ?? null;
            if (val === null || aft === null) return null;
            return aft - val;
          }),
        )
      : [];

    const labels = Array.from({ length: hb.length }, (_, i) => {
      const slug = LANDMARK_NAMES[i] || `lm_${i}`;
      return `${i}: ${slug.replace(/_/g, ' ')}`;
    });

    return {
      heatmapBefore: hb,
      heatmapAfter: ha,
      heatmapDelta: hd,
      landmarkLabels: labels,
      meanCurveBefore: frameMeans(data.reliability_matrix),
      meanCurveAfter: hasAfter && data.reliability_after_matrix ? frameMeans(data.reliability_after_matrix) : [],
    };
  }, [data]);

  const coverageGainPct = data ? (data.coverage_after - data.coverage_before) * 100 : 0;
  const relGain =
    data && data.mean_reliability_after !== null && data.mean_reliability_after !== undefined
      ? data.mean_reliability_after - data.mean_reliability
      : null;
  const anatGainPct =
    data &&
    data.anatomical_consistency_before !== null &&
    data.anatomical_consistency_before !== undefined &&
    data.anatomical_consistency_after !== null &&
    data.anatomical_consistency_after !== undefined
      ? (data.anatomical_consistency_after - data.anatomical_consistency_before) * 100
      : null;

  const actionEntries = Object.entries(data?.action_counts ?? {});
  const anomalyEntries = Object.entries(data?.anomaly_counts ?? {}).sort((a, b) => b[1] - a[1]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Quality Analyzer — Raw vs Processed"
        description="Compare frame-by-landmark reliability, noise reduction, anatomical consistency, and detected anomalies"
        actions={
          activeRun ? (
            <Link to={`/changes?run=${activeRun}`} className="btn-secondary text-xs">
              <Sparkles size={13} /> Inspect 2D Changes
            </Link>
          ) : undefined
        }
      />

      <div className="card">
        <RunPicker value={activeRun} onChange={setActiveRun} />
      </div>

      {!activeRun && (
        <EmptyState
          icon={<Activity size={20} />}
          title="No run selected"
          description="Select a completed processing run above to compare raw vs LandmarkFlow reliability and quality metrics."
          actionTo="/import"
          actionLabel="Import & Run Pipeline"
        />
      )}

      {quality.isLoading && activeRun && (
        <div className="card text-sm text-slate-500 dark:text-slate-400">Loading synchronized quality metrics...</div>
      )}
      {quality.isError && (
        <div className="card text-sm text-red-600 dark:text-red-400">Failed to load quality data.</div>
      )}

      {data && (
        <>
          {/* Before vs After KPI Comparison Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <MetricCompareTile
              label="Valid Landmark Coverage"
              before={fmtPct(data.coverage_before)}
              after={fmtPct(data.coverage_after)}
              delta={`${coverageGainPct >= 0 ? '+' : ''}${coverageGainPct.toFixed(1)}%`}
              deltaPositive={coverageGainPct >= 0}
              subtext="Valid observations across sequence"
            />
            <MetricCompareTile
              label="Composite Reliability (R)"
              before={fmtNum(data.mean_reliability, 3)}
              after={fmtNum(data.mean_reliability_after ?? data.mean_reliability, 3)}
              delta={relGain !== null ? `${relGain >= 0 ? '+' : ''}${relGain.toFixed(3)}` : null}
              deltaPositive={relGain !== null ? relGain >= 0 : true}
              subtext="4-signal score (C, T, G, M)"
            />
            <MetricCompareTile
              label="Temporal Noise / Jitter RMS"
              before={fmtNum(data.noise_jitter_before, 4)}
              after={fmtNum(data.noise_jitter_after, 4)}
              delta={
                data.noise_jitter_reduction_pct !== null && data.noise_jitter_reduction_pct !== undefined
                  ? `-${data.noise_jitter_reduction_pct.toFixed(1)}%`
                  : null
              }
              deltaPositive={(data.noise_jitter_reduction_pct ?? 0) >= 0}
              subtext="Lower indicates smoother trajectories"
            />
            <MetricCompareTile
              label="Anatomical Limb Consistency"
              before={fmtPct(data.anatomical_consistency_before)}
              after={fmtPct(data.anatomical_consistency_after)}
              delta={anatGainPct !== null ? `${anatGainPct >= 0 ? '+' : ''}${anatGainPct.toFixed(1)}%` : null}
              deltaPositive={anatGainPct !== null ? anatGainPct >= 0 : true}
              subtext={`Motion preservation: ${fmtPct(data.motion_preservation)}`}
            />
          </div>

          {/* Synchronized Frame x Landmark Reliability Heatmaps */}
          {heatmapBefore.length > 0 && (
            <div className="card-flat">
              <div className="panel-header flex-wrap">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Frame × Landmark Reliability Comparison
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {heatmapAfter.length > 0
                      ? 'Synchronized Raw (Before) vs LandmarkFlow Enhanced (After) reliability across 33 joints'
                      : 'Raw observation reliability across 33 joints'}
                  </p>
                </div>
                {heatmapAfter.length > 0 && (
                  <div className="flex items-center gap-1">
                    {([
                      { id: 'side-by-side', label: 'Raw vs Processed' },
                      { id: 'delta', label: 'Reliability Gain (ΔR)' },
                      { id: 'before-only', label: 'Raw Only' },
                    ] as const).map(m => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setHeatmapMode(m.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                          heatmapMode === m.id
                            ? 'bg-primary-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4">
                {heatmapMode === 'side-by-side' && heatmapAfter.length > 0 ? (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Before Processing (Raw Input · Mean R = {fmtNum(data.mean_reliability, 3)})
                      </p>
                      <Plot
                        data={[
                          {
                            type: 'heatmap',
                            z: heatmapBefore,
                            x: data.frame_ids,
                            y: landmarkLabels,
                            colorscale: [
                              [0, '#ef4444'],
                              [0.4, '#f59e0b'],
                              [0.8, '#10b981'],
                              [1, '#047857'],
                            ],
                            zmin: 0,
                            zmax: 1,
                            hovertemplate: 'Frame %{x}<br>%{y}<br>Raw R: %{z:.3f}<extra></extra>',
                          },
                        ]}
                        layout={{
                          height: 410,
                          margin: { t: 8, b: 42, l: 115, r: 16 },
                          paper_bgcolor: plotTheme.paper_bgcolor,
                          plot_bgcolor: plotTheme.plot_bgcolor,
                          font: plotTheme.font,
                          hoverlabel: plotTheme.hoverlabel,
                          xaxis: { title: { text: 'Frame Index' }, gridcolor: plotTheme.gridColor },
                          yaxis: { tickfont: { size: 9 } },
                        }}
                        config={{ displayModeBar: false, responsive: true }}
                        style={{ width: '100%' }}
                      />
                    </div>
                    <div>
                      <p className="text-xs font-medium text-blue-600 dark:text-blue-400 mb-1">
                        After Processing (LandmarkFlow · Mean R = {fmtNum(data.mean_reliability_after, 3)})
                      </p>
                      <Plot
                        data={[
                          {
                            type: 'heatmap',
                            z: heatmapAfter,
                            x: data.frame_ids,
                            y: landmarkLabels,
                            colorscale: [
                              [0, '#ef4444'],
                              [0.4, '#f59e0b'],
                              [0.8, '#10b981'],
                              [1, '#047857'],
                            ],
                            zmin: 0,
                            zmax: 1,
                            hovertemplate: 'Frame %{x}<br>%{y}<br>Enhanced R: %{z:.3f}<extra></extra>',
                          },
                        ]}
                        layout={{
                          height: 410,
                          margin: { t: 8, b: 42, l: 115, r: 16 },
                          paper_bgcolor: plotTheme.paper_bgcolor,
                          plot_bgcolor: plotTheme.plot_bgcolor,
                          font: plotTheme.font,
                          hoverlabel: plotTheme.hoverlabel,
                          xaxis: { title: { text: 'Frame Index' }, gridcolor: plotTheme.gridColor },
                          yaxis: { tickfont: { size: 9 } },
                        }}
                        config={{ displayModeBar: false, responsive: true }}
                        style={{ width: '100%' }}
                      />
                    </div>
                  </div>
                ) : heatmapMode === 'delta' && heatmapDelta.length > 0 ? (
                  <Plot
                    data={[
                      {
                        type: 'heatmap',
                        z: heatmapDelta,
                        x: data.frame_ids,
                        y: landmarkLabels,
                        colorscale: [
                          [0, '#dc2626'],
                          [0.5, isDark ? '#1e293b' : '#f1f5f9'],
                          [1, '#10b981'],
                        ],
                        zmin: -0.4,
                        zmax: 0.4,
                        hovertemplate: 'Frame %{x}<br>%{y}<br>ΔR (After−Before): %{z:+.3f}<extra></extra>',
                      },
                    ]}
                    layout={{
                      height: 430,
                      margin: { t: 10, b: 45, l: 120, r: 24 },
                      paper_bgcolor: plotTheme.paper_bgcolor,
                      plot_bgcolor: plotTheme.plot_bgcolor,
                      font: plotTheme.font,
                      hoverlabel: plotTheme.hoverlabel,
                      xaxis: { title: { text: 'Frame Index' }, gridcolor: plotTheme.gridColor },
                      yaxis: { tickfont: { size: 9 } },
                    }}
                    config={{ displayModeBar: false, responsive: true }}
                    style={{ width: '100%' }}
                  />
                ) : (
                  <Plot
                    data={[
                      {
                        type: 'heatmap',
                        z: heatmapBefore,
                        x: data.frame_ids,
                        y: landmarkLabels,
                        colorscale: [
                          [0, '#ef4444'],
                          [0.4, '#f59e0b'],
                          [0.8, '#10b981'],
                          [1, '#047857'],
                        ],
                        zmin: 0,
                        zmax: 1,
                        hovertemplate: 'Frame %{x}<br>%{y}<br>R: %{z:.3f}<extra></extra>',
                      },
                    ]}
                    layout={{
                      height: 430,
                      margin: { t: 10, b: 45, l: 120, r: 24 },
                      paper_bgcolor: plotTheme.paper_bgcolor,
                      plot_bgcolor: plotTheme.plot_bgcolor,
                      font: plotTheme.font,
                      hoverlabel: plotTheme.hoverlabel,
                      xaxis: { title: { text: 'Frame Index' }, gridcolor: plotTheme.gridColor },
                      yaxis: { tickfont: { size: 9 } },
                    }}
                    config={{ displayModeBar: false, responsive: true }}
                    style={{ width: '100%' }}
                  />
                )}
              </div>
            </div>
          )}

          {/* Per-Frame Mean Reliability Curve (Before vs After) */}
          {meanCurveBefore.length > 0 && (
            <div className="card-flat">
              <div className="panel-header">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Per-Frame Mean Reliability (Before vs After)
                </h2>
                <span className="text-[11px] text-slate-500">Average R across 33 landmarks per frame</span>
              </div>
              <div className="p-4">
                <Plot
                  data={[
                    {
                      type: 'scatter',
                      mode: 'lines',
                      name: 'Before (Raw)',
                      x: data.frame_ids,
                      y: meanCurveBefore,
                      line: { color: '#94a3b8', width: 2 },
                    },
                    ...(meanCurveAfter.length > 0
                      ? [
                          {
                            type: 'scatter' as const,
                            mode: 'lines' as const,
                            name: 'After (Enhanced)',
                            x: data.frame_ids,
                            y: meanCurveAfter,
                            line: { color: '#2563eb', width: 2.2 },
                          },
                        ]
                      : []),
                  ]}
                  layout={{
                    height: 250,
                    margin: { t: 12, b: 40, l: 50, r: 16 },
                    paper_bgcolor: plotTheme.paper_bgcolor,
                    plot_bgcolor: plotTheme.plot_bgcolor,
                    font: plotTheme.font,
                    hoverlabel: plotTheme.hoverlabel,
                    xaxis: { title: { text: 'Frame Index' }, gridcolor: plotTheme.gridColor },
                    yaxis: { title: { text: 'Mean Reliability' }, range: [0, 1.02], gridcolor: plotTheme.gridColor },
                    legend: { orientation: 'h', y: 1.12 },
                  }}
                  config={{ displayModeBar: false, responsive: true }}
                  style={{ width: '100%' }}
                />
              </div>
            </div>
          )}

          {/* Action Breakdown + Anomaly Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card-flat">
              <div className="panel-header">
                <h2 className="text-sm font-semibold">ALRR Decision Distribution</h2>
                <span className="text-[11px] text-slate-500">Per-point engine actions</span>
              </div>
              <div className="p-4">
                {actionEntries.length > 0 ? (
                  <Plot
                    data={[
                      {
                        type: 'bar',
                        x: actionEntries.map(([k]) => k.toUpperCase()),
                        y: actionEntries.map(([, v]) => v),
                        marker: {
                          color: actionEntries.map(([k]) => {
                            const key = k.toUpperCase();
                            if (key === 'RETAIN') return '#10b981';
                            if (key === 'FILTER') return '#0ea5e9';
                            if (key === 'REPAIR') return '#2563eb';
                            return '#f59e0b';
                          }),
                        },
                        text: actionEntries.map(([, v]) => v.toLocaleString()),
                        textposition: 'outside',
                      },
                    ]}
                    layout={{
                      height: 270,
                      margin: { t: 24, b: 40, l: 52, r: 16 },
                      paper_bgcolor: plotTheme.paper_bgcolor,
                      plot_bgcolor: plotTheme.plot_bgcolor,
                      font: plotTheme.font,
                      hoverlabel: plotTheme.hoverlabel,
                      yaxis: { title: { text: 'Points' }, gridcolor: plotTheme.gridColor },
                    }}
                    config={{ displayModeBar: false, responsive: true }}
                    style={{ width: '100%' }}
                  />
                ) : (
                  <p className="text-slate-400 text-sm">No action counts available.</p>
                )}
              </div>
            </div>

            <div className="card-flat">
              <div className="panel-header">
                <h2 className="text-sm font-semibold">Detected Anomalies by Reason Code</h2>
                <span className="text-[11px] text-slate-500">Validation & diagnostic flags</span>
              </div>
              <div className="p-4">
                {anomalyEntries.length > 0 ? (
                  <Plot
                    data={[
                      {
                        type: 'bar',
                        x: anomalyEntries.map(([k]) => k),
                        y: anomalyEntries.map(([, v]) => v),
                        marker: { color: '#f59e0b' },
                        text: anomalyEntries.map(([, v]) => v.toLocaleString()),
                        textposition: 'outside',
                      },
                    ]}
                    layout={{
                      height: 270,
                      margin: { t: 24, b: 64, l: 52, r: 16 },
                      paper_bgcolor: plotTheme.paper_bgcolor,
                      plot_bgcolor: plotTheme.plot_bgcolor,
                      font: plotTheme.font,
                      hoverlabel: plotTheme.hoverlabel,
                      xaxis: { tickangle: -18 },
                      yaxis: { title: { text: 'Detections' }, gridcolor: plotTheme.gridColor },
                    }}
                    config={{ displayModeBar: false, responsive: true }}
                    style={{ width: '100%' }}
                  />
                ) : (
                  <p className="text-slate-400 text-sm">No anomalies flagged in this run.</p>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
