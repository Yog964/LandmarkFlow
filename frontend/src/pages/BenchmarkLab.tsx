import { useEffect, useMemo, useState } from 'react';
import Plot from 'react-plotly.js';
import { FlaskConical, Loader2, Play } from 'lucide-react';
import { useBenchmark, useCreateBenchmark, useDatasetBenchmarks } from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';
import { extractErrorMessage } from '../api/client';
import { DatasetPicker } from '../components/ResourceSelector';
import { EmptyState, PageHeader, StatusPill } from '../components/StatusPill';
import { getPlotlyTheme } from '../lib/landmarks';

const CORRUPTION_DEFAULTS: Record<string, number[]> = {
  gaussian_noise: [0.01, 0.03],
  random_masking: [0.1, 0.2],
  contiguous_gaps: [0.1, 0.3],
  spikes: [0.3],
  full_frame_loss: [0.1],
  mixed: [0.02],
};

const METHOD_OPTIONS = [
  'raw',
  'moving_average',
  'fixed_ema',
  'median',
  'savitzky_golay',
  'one_euro',
  'kalman',
  'linear_interpolation',
  'alrr',
  'alrr_no_geometry',
  'alrr_no_adaptive_filter',
  'alrr_no_prediction',
];

interface ExperimentMethodEntry {
  method: string;
  elapsed_seconds: number;
  metrics: Record<string, number | null>;
}

interface ExperimentRecord {
  corruption_type: string;
  corruption_level: number;
  seed: number;
  methods: ExperimentMethodEntry[];
}

export default function BenchmarkLab() {
  const { datasetId: wsDatasetId, isDark } = useWorkspace();
  const [datasetId, setDatasetId] = useState(wsDatasetId || '');
  const [benchId, setBenchId] = useState('');
  const [corruptions, setCorruptions] = useState(['gaussian_noise', 'random_masking', 'contiguous_gaps']);
  const [methods, setMethods] = useState(['raw', 'moving_average', 'median', 'linear_interpolation', 'alrr']);
  const [seeds, setSeeds] = useState('11, 22, 33');
  const [corruptionFilter, setCorruptionFilter] = useState<string>('all');

  const createBench = useCreateBenchmark();
  const existingBenches = useDatasetBenchmarks(datasetId);
  const benchQuery = useBenchmark(benchId);
  const plotTheme = getPlotlyTheme(isDark);

  // Auto-select latest succeeded benchmark for the active dataset
  useEffect(() => {
    const list = existingBenches.data?.benchmarks ?? [];
    if (list.length === 0) {
      setBenchId('');
      return;
    }
    if (!benchId || !list.some(b => b.id === benchId)) {
      const succeeded = list.find(b => b.status === 'succeeded');
      setBenchId((succeeded || list[0]).id);
    }
  }, [datasetId, existingBenches.data?.benchmarks, benchId]);

  const toggleItem = (list: string[], item: string, setter: (v: string[]) => void) => {
    setter(list.includes(item) ? list.filter(x => x !== item) : [...list, item]);
  };

  const handleRun = () => {
    if (!datasetId.trim() || corruptions.length === 0 || methods.length === 0) return;
    const parsedSeeds = seeds
      .split(',')
      .map(s => parseInt(s.trim(), 10))
      .filter(n => !Number.isNaN(n));
    createBench.mutate(
      {
        datasetId: datasetId.trim(),
        corruption_configs: corruptions.map(type => ({
          type,
          levels: CORRUPTION_DEFAULTS[type] || [0.1],
        })),
        methods,
        seeds: parsedSeeds.length > 0 ? parsedSeeds : [42],
      },
      { onSuccess: b => setBenchId(b.id) },
    );
  };

  const bench = benchQuery.data;
  const isRunning = bench?.status === 'queued' || bench?.status === 'running';
  const parsedResults = useMemo(() => {
    if (!bench?.results_json) return null;
    try {
      return JSON.parse(bench.results_json);
    } catch {
      return null;
    }
  }, [bench?.results_json]);

  const experiments: ExperimentRecord[] = parsedResults?.experiments ?? [];
  const corruptionTypesInRun = useMemo(
    () => Array.from(new Set(experiments.map(e => e.corruption_type))),
    [experiments],
  );

  const summaryRows = useMemo(() => {
    if (corruptionFilter === 'all' && parsedResults?.summary) {
      const summary = parsedResults.summary as Record<
        string,
        Record<string, { mean: number | null; std: number | null }>
      >;
      return Object.entries(summary).map(([method, stats]) => ({
        method,
        mae: stats.mae_overall?.mean ?? null,
        rmse: stats.rmse_overall?.mean ?? null,
        maskedMae: stats.masked_mae?.mean ?? null,
        coverage: stats.coverage?.mean ?? null,
        limbDev: stats.limb_deviation?.mean ?? null,
        jitter: stats.jitter?.mean ?? null,
      }));
    }

    const filteredExps =
      corruptionFilter === 'all'
        ? experiments
        : experiments.filter(e => e.corruption_type === corruptionFilter);

    const accum = new Map<
      string,
      Record<'mae' | 'rmse' | 'maskedMae' | 'coverage' | 'limbDev' | 'jitter', number[]>
    >();

    for (const exp of filteredExps) {
      for (const mr of exp.methods) {
        if (!accum.has(mr.method)) {
          accum.set(mr.method, { mae: [], rmse: [], maskedMae: [], coverage: [], limbDev: [], jitter: [] });
        }
        const bucket = accum.get(mr.method)!;
        const m = mr.metrics;
        if (typeof m.mae_overall === 'number') bucket.mae.push(m.mae_overall);
        if (typeof m.rmse_overall === 'number') bucket.rmse.push(m.rmse_overall);
        if (typeof m.masked_mae === 'number') bucket.maskedMae.push(m.masked_mae);
        if (typeof m.coverage === 'number') bucket.coverage.push(m.coverage);
        if (typeof m.limb_deviation === 'number') bucket.limbDev.push(m.limb_deviation);
        if (typeof m.jitter === 'number') bucket.jitter.push(m.jitter);
      }
    }

    const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
    return Array.from(accum.entries()).map(([method, b]) => ({
      method,
      mae: avg(b.mae),
      rmse: avg(b.rmse),
      maskedMae: avg(b.maskedMae),
      coverage: avg(b.coverage),
      limbDev: avg(b.limbDev),
      jitter: avg(b.jitter),
    }));
  }, [parsedResults, experiments, corruptionFilter]);

  const bestMetrics = useMemo(() => {
    const minOf = (vals: (number | null)[]) => {
      const nums = vals.filter((v): v is number => v !== null && Number.isFinite(v));
      return nums.length ? Math.min(...nums) : null;
    };
    const maxOf = (vals: (number | null)[]) => {
      const nums = vals.filter((v): v is number => v !== null && Number.isFinite(v));
      return nums.length ? Math.max(...nums) : null;
    };
    return {
      mae: minOf(summaryRows.map(r => r.mae)),
      maskedMae: minOf(summaryRows.map(r => r.maskedMae)),
      rmse: minOf(summaryRows.map(r => r.rmse)),
      coverage: maxOf(summaryRows.map(r => r.coverage)),
      limbDev: minOf(summaryRows.map(r => r.limbDev)),
      jitter: minOf(summaryRows.map(r => r.jitter)),
    };
  }, [summaryRows]);

  const benchList = existingBenches.data?.benchmarks ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Benchmark Lab"
        description="Execute seeded corruption experiments, baseline comparisons, and ALRR component ablations"
      />

      <div className="card space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-8">
            <DatasetPicker value={datasetId} onChange={setDatasetId} label="Reference Dataset" />
          </div>
          <div className="lg:col-span-4">
            <label className="label">Saved Benchmarks ({benchList.length})</label>
            <select
              className="input-field"
              value={benchId}
              onChange={e => {
                setBenchId(e.target.value);
                setCorruptionFilter('all');
              }}
            >
              <option value="">{benchList.length === 0 ? 'No saved benchmarks' : 'Select benchmark...'}</option>
              {benchList.map(b => (
                <option key={b.id} value={b.id}>
                  {b.id.slice(0, 8)} · {b.status} · {new Date(b.created_at).toLocaleDateString()}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div>
            <label className="label">Corruption Types</label>
            <div className="flex flex-wrap gap-1.5 mt-1">
              {Object.keys(CORRUPTION_DEFAULTS).map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggleItem(corruptions, c, setCorruptions)}
                  className={`text-xs px-2.5 py-1 rounded-md border transition-colors ${
                    corruptions.includes(c)
                      ? 'bg-primary-600 text-white border-primary-600'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="label">Methods & Ablations</label>
            <div className="flex flex-wrap gap-1.5 mt-1">
              {METHOD_OPTIONS.map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => toggleItem(methods, m, setMethods)}
                  className={`text-xs px-2.5 py-1 rounded-md border transition-colors ${
                    methods.includes(m)
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="label">Seeds (comma-separated)</label>
              <input className="input-field w-44 mono-num" value={seeds} onChange={e => setSeeds(e.target.value)} />
            </div>
            <button
              type="button"
              className="btn-primary"
              onClick={handleRun}
              disabled={createBench.isPending || isRunning || !datasetId.trim()}
            >
              {createBench.isPending || isRunning ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
              {isRunning ? 'Running Benchmark...' : 'Run New Benchmark'}
            </button>
          </div>
          {bench && <StatusPill status={bench.status} />}
        </div>

        {createBench.isError && <p className="text-red-500 text-xs">{extractErrorMessage(createBench.error)}</p>}
        {parsedResults?.error && <p className="text-red-500 text-xs">{parsedResults.error}</p>}
      </div>

      {!bench && !isRunning && (
        <EmptyState
          icon={<FlaskConical size={20} />}
          title="No benchmark results loaded"
          description="Select a saved benchmark above or run a new experiment to compare ALRR against baseline filters."
        />
      )}

      {summaryRows.length > 0 && (
        <div className="space-y-4">
          <div className="card-flat">
            <div className="panel-header flex-wrap">
              <div>
                <h2 className="text-sm font-semibold">Aggregated Benchmark Results</h2>
                <p className="text-[11px] text-slate-500">
                  {parsedResults?.provenance
                    ? `${parsedResults.provenance.n_experiments} experiments · ${parsedResults.provenance.reference_frames} reference frames`
                    : 'Mean metrics across selected experiments'}
                </p>
              </div>
              {corruptionTypesInRun.length > 1 && (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCorruptionFilter('all')}
                    className={`px-2 py-1 rounded text-[11px] font-medium ${
                      corruptionFilter === 'all'
                        ? 'bg-primary-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    All Corruptions
                  </button>
                  {corruptionTypesInRun.map(c => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCorruptionFilter(c)}
                      className={`px-2 py-1 rounded text-[11px] font-medium ${
                        corruptionFilter === c
                          ? 'bg-primary-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Method</th>
                    <th>Overall MAE</th>
                    <th>Masked MAE</th>
                    <th>RMSE</th>
                    <th>Coverage</th>
                    <th>Limb Dev</th>
                    <th>Jitter</th>
                  </tr>
                </thead>
                <tbody>
                  {summaryRows.map(row => {
                    const isAlrr = row.method === 'alrr';
                    return (
                      <tr
                        key={row.method}
                        className={isAlrr ? 'bg-primary-50/70 dark:bg-primary-950/40 font-semibold' : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'}
                      >
                        <td className="font-mono text-xs">
                          {row.method}
                          {isAlrr && (
                            <span className="ml-2 text-[10px] font-sans px-1.5 py-0.5 rounded bg-primary-600 text-white">
                              Proposed
                            </span>
                          )}
                        </td>
                        <td className={`mono-num ${row.mae !== null && row.mae === bestMetrics.mae ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}`}>
                          {row.mae !== null ? row.mae.toFixed(6) : '—'}
                        </td>
                        <td className={`mono-num ${row.maskedMae !== null && row.maskedMae === bestMetrics.maskedMae ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}`}>
                          {row.maskedMae !== null ? row.maskedMae.toFixed(6) : '—'}
                        </td>
                        <td className={`mono-num ${row.rmse !== null && row.rmse === bestMetrics.rmse ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}`}>
                          {row.rmse !== null ? row.rmse.toFixed(6) : '—'}
                        </td>
                        <td className={`mono-num ${row.coverage !== null && row.coverage === bestMetrics.coverage ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}`}>
                          {row.coverage !== null ? `${(row.coverage * 100).toFixed(1)}%` : '—'}
                        </td>
                        <td className={`mono-num ${row.limbDev !== null && row.limbDev === bestMetrics.limbDev ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}`}>
                          {row.limbDev !== null ? row.limbDev.toFixed(6) : '—'}
                        </td>
                        <td className={`mono-num ${row.jitter !== null && row.jitter === bestMetrics.jitter ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}`}>
                          {row.jitter !== null ? row.jitter.toFixed(6) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card-flat">
              <div className="panel-header">
                <h2 className="text-sm font-semibold">Overall MAE vs Masked MAE</h2>
                <span className="text-[11px] text-slate-500">Lower is better</span>
              </div>
              <div className="p-4">
                <Plot
                  data={[
                    {
                      type: 'bar',
                      name: 'Overall MAE',
                      x: summaryRows.map(r => r.method),
                      y: summaryRows.map(r => r.mae ?? 0),
                      marker: { color: '#2563eb' },
                    },
                    {
                      type: 'bar',
                      name: 'Masked MAE',
                      x: summaryRows.map(r => r.method),
                      y: summaryRows.map(r => r.maskedMae ?? 0),
                      marker: { color: '#0ea5e9' },
                    },
                  ]}
                  layout={{
                    barmode: 'group',
                    height: 300,
                    margin: { t: 16, b: 68, l: 58, r: 16 },
                    paper_bgcolor: plotTheme.paper_bgcolor,
                    plot_bgcolor: plotTheme.plot_bgcolor,
                    font: plotTheme.font,
                    hoverlabel: plotTheme.hoverlabel,
                    xaxis: { tickangle: -20 },
                    yaxis: { title: { text: 'Error (MAE)' }, gridcolor: plotTheme.gridColor },
                    legend: { orientation: 'h', y: 1.12 },
                  }}
                  config={{ displayModeBar: false, responsive: true }}
                  style={{ width: '100%' }}
                />
              </div>
            </div>

            <div className="card-flat">
              <div className="panel-header">
                <h2 className="text-sm font-semibold">Anatomical Limb Deviation vs Coverage</h2>
                <span className="text-[11px] text-slate-500">Lower limb dev + higher coverage</span>
              </div>
              <div className="p-4">
                <Plot
                  data={[
                    {
                      type: 'bar',
                      name: 'Limb Deviation',
                      x: summaryRows.map(r => r.method),
                      y: summaryRows.map(r => r.limbDev ?? 0),
                      marker: { color: '#f59e0b' },
                    },
                    {
                      type: 'scatter',
                      mode: 'lines+markers',
                      name: 'Coverage (%)',
                      x: summaryRows.map(r => r.method),
                      y: summaryRows.map(r => (r.coverage ?? 0) * 100),
                      yaxis: 'y2',
                      line: { color: '#10b981', width: 2.2 },
                    },
                  ]}
                  layout={{
                    height: 300,
                    margin: { t: 16, b: 68, l: 58, r: 54 },
                    paper_bgcolor: plotTheme.paper_bgcolor,
                    plot_bgcolor: plotTheme.plot_bgcolor,
                    font: plotTheme.font,
                    hoverlabel: plotTheme.hoverlabel,
                    xaxis: { tickangle: -20 },
                    yaxis: { title: { text: 'Limb Deviation' }, gridcolor: plotTheme.gridColor },
                    yaxis2: { title: { text: 'Coverage (%)' }, overlaying: 'y', side: 'right', range: [0, 105] },
                    legend: { orientation: 'h', y: 1.12 },
                  }}
                  config={{ displayModeBar: false, responsive: true }}
                  style={{ width: '100%' }}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
