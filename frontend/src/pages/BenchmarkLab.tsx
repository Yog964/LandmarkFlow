import { useState } from 'react';
import { useCreateBenchmark, useBenchmark } from '../hooks/useApi';
import { extractErrorMessage } from '../api/client';
import { DatasetPicker } from '../components/ResourceSelector';
import Plot from 'react-plotly.js';
import { FlaskConical, Play, Loader2 } from 'lucide-react';

const CORRUPTION_DEFAULTS: Record<string, number[]> = {
  gaussian_noise: [0.01, 0.03],
  random_masking: [0.1, 0.2],
  contiguous_gaps: [0.1, 0.3],
  spikes: [0.3],
  full_frame_loss: [0.1],
  mixed: [0.02],
};

const METHOD_OPTIONS = [
  'raw', 'moving_average', 'fixed_ema', 'median', 'savitzky_golay',
  'one_euro', 'kalman', 'linear_interpolation', 'alrr',
  'alrr_no_geometry', 'alrr_no_adaptive_filter', 'alrr_no_prediction',
];

export default function BenchmarkLab() {
  const [datasetId, setDatasetId] = useState('');
  const [benchId, setBenchId] = useState('');
  const [corruptions, setCorruptions] = useState(['gaussian_noise', 'random_masking', 'contiguous_gaps']);
  const [methods, setMethods] = useState(['raw', 'moving_average', 'median', 'linear_interpolation', 'alrr']);
  const [seeds, setSeeds] = useState('11, 22, 33');

  const createBench = useCreateBenchmark();
  const benchQuery = useBenchmark(benchId);

  const toggleItem = (list: string[], item: string, setter: (v: string[]) => void) => {
    setter(list.includes(item) ? list.filter(x => x !== item) : [...list, item]);
  };

  const handleRun = () => {
    if (!datasetId.trim() || corruptions.length === 0 || methods.length === 0) return;
    const parsedSeeds = seeds.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !Number.isNaN(n));
    createBench.mutate(
      {
        datasetId: datasetId.trim(),
        corruption_configs: corruptions.map(type => ({ type, levels: CORRUPTION_DEFAULTS[type] || [0.1] })),
        methods,
        seeds: parsedSeeds.length > 0 ? parsedSeeds : [42],
      },
      { onSuccess: (b) => setBenchId(b.id) },
    );
  };

  const bench = benchQuery.data;
  const isRunning = bench?.status === 'queued' || bench?.status === 'running';
  const parsedResults = bench?.results_json ? JSON.parse(bench.results_json) : null;
  const summary: Record<string, Record<string, { mean: number | null; std: number | null }>> | null =
    parsedResults?.summary ?? null;

  const summaryRows = summary
    ? Object.entries(summary).map(([method, stats]) => ({
        method,
        mae: stats.mae_overall?.mean ?? null,
        rmse: stats.rmse_overall?.mean ?? null,
        maskedMae: stats.masked_mae?.mean ?? null,
        coverage: stats.coverage?.mean ?? null,
        limbDev: stats.limb_deviation?.mean ?? null,
        jitter: stats.jitter?.mean ?? null,
      }))
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2"><FlaskConical size={24} /> Benchmark Lab</h1>
        <p className="text-gray-500 text-sm mt-1">Run reproducible corruption experiments, baseline comparisons, and ALRR ablations</p>
      </div>

      <div className="card space-y-4">
        <DatasetPicker value={datasetId} onChange={setDatasetId} label="Reference Dataset" />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
          <div>
            <label className="label">Corruption Types</label>
            <div className="flex flex-wrap gap-2 mt-1">
              {Object.keys(CORRUPTION_DEFAULTS).map(c => (
                <button
                  key={c}
                  onClick={() => toggleItem(corruptions, c, setCorruptions)}
                  className={`text-xs px-3 py-1.5 rounded-full transition ${
                    corruptions.includes(c) ? 'bg-primary-600 text-white' : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >{c}</button>
              ))}
            </div>
          </div>

          <div>
            <label className="label">Methods & Ablations</label>
            <div className="flex flex-wrap gap-2 mt-1">
              {METHOD_OPTIONS.map(m => (
                <button
                  key={m}
                  onClick={() => toggleItem(methods, m, setMethods)}
                  className={`text-xs px-3 py-1.5 rounded-full transition ${
                    methods.includes(m) ? 'bg-green-600 text-white' : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >{m}</button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="label">Seeds (comma-separated)</label>
            <input className="input-field w-48" value={seeds} onChange={e => setSeeds(e.target.value)} />
          </div>
          <button
            className="btn-primary flex items-center gap-2"
            onClick={handleRun}
            disabled={createBench.isPending || isRunning || !datasetId.trim()}
          >
            {createBench.isPending || isRunning ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
            {isRunning ? 'Benchmark Running...' : 'Run Benchmark'}
          </button>
        </div>

        {createBench.isError && <p className="text-danger-500 text-sm">{extractErrorMessage(createBench.error)}</p>}
        {parsedResults?.error && <p className="text-danger-500 text-sm">{parsedResults.error}</p>}
      </div>

      {summaryRows.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Summary Table */}
          <div className="card lg:col-span-2 overflow-x-auto">
            <h2 className="font-semibold mb-4">Aggregated Benchmark Results</h2>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b dark:border-gray-700 text-left text-gray-500">
                  <th className="pb-2">Method</th>
                  <th className="pb-2">Overall MAE</th>
                  <th className="pb-2">Masked MAE</th>
                  <th className="pb-2">RMSE</th>
                  <th className="pb-2">Coverage</th>
                  <th className="pb-2">Limb Dev</th>
                  <th className="pb-2">Jitter</th>
                </tr>
              </thead>
              <tbody>
                {summaryRows.map(row => (
                  <tr key={row.method} className="border-b dark:border-gray-700/30">
                    <td className="py-2 font-medium">{row.method}</td>
                    <td className="py-2 font-mono">{row.mae !== null ? row.mae.toFixed(6) : '—'}</td>
                    <td className="py-2 font-mono">{row.maskedMae !== null ? row.maskedMae.toFixed(6) : '—'}</td>
                    <td className="py-2 font-mono">{row.rmse !== null ? row.rmse.toFixed(6) : '—'}</td>
                    <td className="py-2 font-mono text-green-600">{row.coverage !== null ? `${(row.coverage * 100).toFixed(1)}%` : '—'}</td>
                    <td className="py-2 font-mono">{row.limbDev !== null ? row.limbDev.toFixed(6) : '—'}</td>
                    <td className="py-2 font-mono">{row.jitter !== null ? row.jitter.toFixed(6) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Error vs Coverage Chart */}
          <div className="card lg:col-span-2">
            <h2 className="font-semibold mb-4">MAE vs Coverage Comparison</h2>
            <Plot
              data={[{
                type: 'bar',
                x: summaryRows.map(r => r.method),
                y: summaryRows.map(r => r.mae ?? 0),
                name: 'Overall MAE',
                marker: { color: '#3b82f6' },
              }, {
                type: 'scatter',
                mode: 'lines+markers',
                x: summaryRows.map(r => r.method),
                y: summaryRows.map(r => (r.coverage ?? 0) * 100),
                yaxis: 'y2',
                name: 'Coverage (%)',
                line: { color: '#22c55e', width: 2 },
              }]}
              layout={{
                height: 340,
                margin: { t: 20, b: 80, l: 60, r: 60 },
                paper_bgcolor: 'transparent',
                plot_bgcolor: 'transparent',
                font: { color: '#9ca3af' },
                xaxis: { tickangle: -25 },
                yaxis: { title: { text: 'MAE (lower better)' } },
                yaxis2: { title: { text: 'Coverage (%)' }, overlaying: 'y', side: 'right', range: [0, 105] },
              }}
              config={{ displayModeBar: false }}
              style={{ width: '100%' }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
