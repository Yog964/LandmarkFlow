import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuality } from '../hooks/useApi';
import { RunPicker } from '../components/ResourceSelector';
import Plot from 'react-plotly.js';

export default function QualityAnalyzer() {
  const [searchParams] = useSearchParams();
  const [activeRun, setActiveRun] = useState(searchParams.get('run') || '');
  const quality = useQuality(activeRun);

  const data = quality.data;

  // Transpose [T, 33] -> [33, T] for Plotly heatmap
  const heatmapZ: (number | null)[][] = [];
  if (data && data.reliability_matrix.length > 0) {
    const nLm = data.reliability_matrix[0].length;
    for (let lm = 0; lm < nLm; lm++) {
      heatmapZ.push(data.reliability_matrix.map(row => row[lm] ?? null));
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Quality Analyzer</h1>
        <p className="text-gray-500 text-sm mt-1">Inspect reliability heatmap, coverage improvement, and anomaly counts</p>
      </div>

      <div className="card">
        <RunPicker value={activeRun} onChange={setActiveRun} />
      </div>

      {quality.isLoading && activeRun && <p className="text-gray-400 text-sm">Loading quality metrics...</p>}
      {quality.isError && <p className="text-danger-500 text-sm">Failed to load quality data.</p>}

      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Summary cards */}
          <div className="card">
            <h2 className="font-semibold mb-4">Quality Summary</h2>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-sm text-gray-500">Mean Reliability</p>
                <p className="text-2xl font-bold text-primary-600">{(data.mean_reliability * 100).toFixed(1)}%</p>
              </div>
              <div>
                <p className="text-sm text-gray-500">Coverage Before</p>
                <p className="text-2xl font-bold">{(data.coverage_before * 100).toFixed(1)}%</p>
              </div>
              <div>
                <p className="text-sm text-gray-500">Coverage After</p>
                <p className="text-2xl font-bold text-green-600">{(data.coverage_after * 100).toFixed(1)}%</p>
              </div>
              <div>
                <p className="text-sm text-gray-500">Coverage Gain</p>
                <p className="text-2xl font-bold text-green-600">
                  +{((data.coverage_after - data.coverage_before) * 100).toFixed(1)}%
                </p>
              </div>
            </div>
          </div>

          {/* Action distribution pie */}
          <div className="card">
            <h2 className="font-semibold mb-4">ALRR Action Distribution</h2>
            {Object.keys(data.action_counts).length > 0 ? (
              <Plot
                data={[{
                  type: 'pie',
                  labels: Object.keys(data.action_counts),
                  values: Object.values(data.action_counts),
                  marker: { colors: ['#22c55e', '#3b82f6', '#f59e0b', '#ef4444'] },
                  textinfo: 'label+value',
                }]}
                layout={{
                  height: 280,
                  margin: { t: 10, b: 10, l: 10, r: 10 },
                  paper_bgcolor: 'transparent',
                  font: { color: '#9ca3af' },
                  showlegend: true,
                }}
                config={{ displayModeBar: false }}
                style={{ width: '100%' }}
              />
            ) : (
              <p className="text-gray-400 text-sm">No action data available.</p>
            )}
          </div>

          {/* Frame x Landmark reliability heatmap */}
          {heatmapZ.length > 0 && (
            <div className="card lg:col-span-2">
              <h2 className="font-semibold mb-4">Frame × Landmark Reliability Heatmap</h2>
              <Plot
                data={[{
                  type: 'heatmap',
                  z: heatmapZ,
                  x: data.frame_ids,
                  y: Array.from({ length: heatmapZ.length }, (_, i) => `LM ${i}`),
                  colorscale: [
                    [0, '#ef4444'],
                    [0.4, '#f59e0b'],
                    [0.8, '#22c55e'],
                    [1, '#15803d'],
                  ],
                  zmin: 0,
                  zmax: 1,
                }]}
                layout={{
                  height: 420,
                  margin: { t: 10, b: 50, l: 60, r: 20 },
                  paper_bgcolor: 'transparent',
                  plot_bgcolor: 'transparent',
                  font: { color: '#9ca3af' },
                  xaxis: { title: { text: 'Frame Index' } },
                  yaxis: { title: { text: 'Landmark ID' } },
                }}
                config={{ displayModeBar: false }}
                style={{ width: '100%' }}
              />
            </div>
          )}

          {/* Anomaly bar chart */}
          <div className="card lg:col-span-2">
            <h2 className="font-semibold mb-4">Detected Anomalies by Reason Code</h2>
            {Object.keys(data.anomaly_counts).length > 0 ? (
              <Plot
                data={[{
                  type: 'bar',
                  x: Object.keys(data.anomaly_counts),
                  y: Object.values(data.anomaly_counts),
                  marker: { color: '#f59e0b' },
                }]}
                layout={{
                  height: 250,
                  margin: { t: 10, b: 60, l: 50, r: 10 },
                  paper_bgcolor: 'transparent',
                  plot_bgcolor: 'transparent',
                  font: { color: '#9ca3af' },
                  xaxis: { tickangle: -20 },
                  yaxis: { title: { text: 'Count' } },
                }}
                config={{ displayModeBar: false }}
                style={{ width: '100%' }}
              />
            ) : (
              <p className="text-gray-400 text-sm">No anomalies flagged in this run.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
