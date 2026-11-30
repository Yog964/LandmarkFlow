import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Plot from 'react-plotly.js';
import { BarChart3 } from 'lucide-react';
import { useFeatures } from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';
import { RunPicker } from '../components/ResourceSelector';
import { EmptyState, PageHeader } from '../components/StatusPill';
import { getPlotlyTheme } from '../lib/landmarks';

const DEFAULT_FEATURE_IDS = [
  'left_elbow_angle', 'right_elbow_angle', 'left_knee_angle', 'right_knee_angle',
  'left_shoulder_angle', 'right_shoulder_angle', 'left_hip_angle', 'right_hip_angle',
  'left_upper_arm', 'right_upper_arm', 'left_forearm', 'right_forearm',
  'left_thigh', 'right_thigh', 'left_shin', 'right_shin',
  'shoulder_width', 'hip_width',
  'left_wrist_velocity', 'right_wrist_velocity', 'left_ankle_velocity', 'right_ankle_velocity', 'nose_velocity',
  'movement_intensity', 'stationary_jitter',
];

type Category = 'all' | 'angles' | 'distances' | 'kinematics' | 'symmetry';

function matchesCategory(name: string, cat: Category): boolean {
  if (cat === 'all') return true;
  if (cat === 'angles') return name.endsWith('_angle');
  if (cat === 'distances') {
    return (
      name.includes('arm') ||
      name.includes('forearm') ||
      name.includes('thigh') ||
      name.includes('shin') ||
      name.endsWith('_width')
    );
  }
  if (cat === 'kinematics') {
    return name.endsWith('_velocity') || name.endsWith('_acceleration') || name.endsWith('_jerk');
  }
  return name.startsWith('symmetry_') || name === 'movement_intensity' || name === 'stationary_jitter';
}

export default function FeatureExplorer() {
  const [searchParams] = useSearchParams();
  const { runId, isDark } = useWorkspace();
  const [activeRun, setActiveRun] = useState(searchParams.get('run') || runId || '');
  const [category, setCategory] = useState<Category>('all');
  const [featureId, setFeatureId] = useState(DEFAULT_FEATURE_IDS[0]);

  const features = useFeatures(activeRun, featureId);
  const records = features.data?.features ?? [];
  const allOptions = features.data?.available_features?.length
    ? features.data.available_features
    : DEFAULT_FEATURE_IDS;

  const filteredOptions = useMemo(() => {
    const list = allOptions.filter(f => matchesCategory(f, category));
    return list.length > 0 ? list : allOptions;
  }, [allOptions, category]);

  useEffect(() => {
    if (filteredOptions.length > 0 && !filteredOptions.includes(featureId)) {
      setFeatureId(filteredOptions[0]);
    }
  }, [filteredOptions, featureId]);

  const stats = useMemo(() => {
    if (!records.length) return null;
    const vals = records.map(r => r.value);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const imputedCount = records.filter(r => r.is_imputed).length;
    const rels = records.map(r => r.reliability).filter((r): r is number => r !== null && Number.isFinite(r));
    const meanRel = rels.length > 0 ? rels.reduce((a, b) => a + b, 0) / rels.length : null;
    return {
      mean,
      std: Math.sqrt(variance),
      min,
      max,
      imputedCount,
      meanRel,
      unit: records[0]?.unit || '',
    };
  }, [records]);

  const plotTheme = getPlotlyTheme(isDark);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Feature Explorer"
        description="Inspect quality-aware kinematic & spatial features with imputed-dependency reliability propagation"
      />

      <div className="card space-y-3">
        <RunPicker value={activeRun} onChange={setActiveRun} />

        {activeRun && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                { id: 'all', label: `All (${allOptions.length})` },
                { id: 'angles', label: 'Joint Angles' },
                { id: 'distances', label: 'Limb Lengths' },
                { id: 'kinematics', label: 'Vel / Acc / Jerk' },
                { id: 'symmetry', label: 'Symmetry & Global' },
              ] as const).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategory(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    category === tab.id
                      ? 'bg-primary-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-slate-500">Feature:</label>
              <select
                className="input-field w-64 py-1 text-xs"
                value={featureId}
                onChange={e => setFeatureId(e.target.value)}
              >
                {filteredOptions.map(f => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {!activeRun && (
        <EmptyState
          icon={<BarChart3 size={20} />}
          title="No run selected"
          description="Select a completed processing run above to inspect derived biomechanical features and reliability."
        />
      )}

      {activeRun && stats && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2">
            <span className="text-[11px] text-slate-500 block">Mean ({stats.unit})</span>
            <span className="text-sm font-semibold mono-num">{stats.mean.toFixed(3)}</span>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2">
            <span className="text-[11px] text-slate-500 block">Std Dev</span>
            <span className="text-sm font-semibold mono-num">{stats.std.toFixed(3)}</span>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2">
            <span className="text-[11px] text-slate-500 block">Min / Max</span>
            <span className="text-sm font-semibold mono-num">{stats.min.toFixed(2)} / {stats.max.toFixed(2)}</span>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2">
            <span className="text-[11px] text-slate-500 block">Valid Frames</span>
            <span className="text-sm font-semibold mono-num">{records.length}</span>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2">
            <span className="text-[11px] text-slate-500 block">Imputed-Derived</span>
            <span className="text-sm font-semibold mono-num text-amber-600 dark:text-amber-400">{stats.imputedCount}</span>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2">
            <span className="text-[11px] text-slate-500 block">Mean Reliability</span>
            <span className="text-sm font-semibold mono-num text-primary-600 dark:text-primary-400">
              {stats.meanRel !== null ? stats.meanRel.toFixed(3) : '—'}
            </span>
          </div>
        </div>
      )}

      {activeRun && (
        <div className="card-flat">
          <div className="panel-header">
            <div>
              <h2 className="text-sm font-semibold">{featureId}</h2>
              <p className="text-[11px] text-slate-500">
                Blue markers: directly observed dependencies · Amber markers: derived using repaired/imputed landmarks
              </p>
            </div>
            <span className="text-xs mono-num text-slate-500">{records.length} points</span>
          </div>
          <div className="p-4">
            {records.length > 0 ? (
              <div className="space-y-4">
                <Plot
                  data={[
                    {
                      type: 'scatter',
                      mode: 'lines+markers',
                      x: records.map(r => r.timestamp_ms),
                      y: records.map(r => r.value),
                      line: { color: '#2563eb', width: 2 },
                      marker: {
                        size: 5,
                        color: records.map(r => (r.is_imputed ? '#f59e0b' : '#2563eb')),
                      },
                      name: featureId,
                    },
                  ]}
                  layout={{
                    height: 310,
                    margin: { t: 12, b: 42, l: 58, r: 16 },
                    paper_bgcolor: plotTheme.paper_bgcolor,
                    plot_bgcolor: plotTheme.plot_bgcolor,
                    font: plotTheme.font,
                    hoverlabel: plotTheme.hoverlabel,
                    xaxis: { title: { text: 'Time (ms)' }, gridcolor: plotTheme.gridColor },
                    yaxis: { title: { text: records[0]?.unit || 'value' }, gridcolor: plotTheme.gridColor },
                  }}
                  config={{ displayModeBar: false, responsive: true }}
                  style={{ width: '100%' }}
                />

                <Plot
                  data={[
                    {
                      type: 'scatter',
                      mode: 'lines',
                      fill: 'tozeroy',
                      x: records.map(r => r.timestamp_ms),
                      y: records.map(r => r.reliability),
                      line: { color: '#10b981', width: 1.8 },
                      fillcolor: 'rgba(16, 185, 129, 0.12)',
                      name: 'Feature Reliability',
                    },
                  ]}
                  layout={{
                    height: 170,
                    margin: { t: 10, b: 38, l: 58, r: 16 },
                    paper_bgcolor: plotTheme.paper_bgcolor,
                    plot_bgcolor: plotTheme.plot_bgcolor,
                    font: plotTheme.font,
                    hoverlabel: plotTheme.hoverlabel,
                    xaxis: { title: { text: 'Time (ms)' }, gridcolor: plotTheme.gridColor },
                    yaxis: { title: { text: 'Min Dep. R' }, range: [0, 1.05], gridcolor: plotTheme.gridColor },
                  }}
                  config={{ displayModeBar: false, responsive: true }}
                  style={{ width: '100%' }}
                />
              </div>
            ) : (
              <p className="text-slate-400 text-sm">
                No valid observations for {featureId} in this run (e.g. stationary jitter only populates on low-motion frames).
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
