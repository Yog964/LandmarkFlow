import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useFeatures } from '../hooks/useApi';
import { RunPicker } from '../components/ResourceSelector';
import Plot from 'react-plotly.js';

const DEFAULT_FEATURE_IDS = [
  'left_elbow_angle', 'right_elbow_angle', 'left_knee_angle', 'right_knee_angle',
  'left_shoulder_angle', 'right_shoulder_angle', 'left_hip_angle', 'right_hip_angle',
  'left_upper_arm', 'right_upper_arm', 'left_forearm', 'right_forearm',
  'left_thigh', 'right_thigh', 'left_shin', 'right_shin',
  'shoulder_width', 'hip_width',
  'left_wrist_velocity', 'right_wrist_velocity', 'left_ankle_velocity', 'right_ankle_velocity', 'nose_velocity',
  'movement_intensity', 'stationary_jitter',
];

export default function FeatureExplorer() {
  const [searchParams] = useSearchParams();
  const [activeRun, setActiveRun] = useState(searchParams.get('run') || '');
  const [featureId, setFeatureId] = useState(DEFAULT_FEATURE_IDS[0]);

  const features = useFeatures(activeRun, featureId);
  const records = features.data?.features ?? [];
  const options = features.data?.available_features?.length
    ? features.data.available_features
    : DEFAULT_FEATURE_IDS;

  useEffect(() => {
    if (options.length > 0 && !options.includes(featureId)) {
      setFeatureId(options[0]);
    }
  }, [options, featureId]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Feature Explorer</h1>
        <p className="text-gray-500 text-sm mt-1">Visualize quality-aware kinematic & spatial features over time</p>
      </div>

      <div className="card">
        <RunPicker value={activeRun} onChange={setActiveRun} />
      </div>

      {activeRun && (
        <div className="card">
          <div className="flex items-center gap-4 mb-4 flex-wrap">
            <label className="label mb-0">Feature:</label>
            <select className="input-field w-72" value={featureId} onChange={e => setFeatureId(e.target.value)}>
              {options.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
            <span className="text-sm text-gray-400">{records.length} valid points</span>
          </div>

          {records.length > 0 ? (
            <Plot
              data={[
                {
                  type: 'scatter',
                  mode: 'lines+markers',
                  x: records.map(r => r.timestamp_ms),
                  y: records.map(r => r.value),
                  line: { color: '#3b82f6', width: 2 },
                  marker: {
                    size: 5,
                    color: records.map(r => (r.is_imputed ? '#f59e0b' : '#3b82f6')),
                  },
                  name: featureId,
                },
              ]}
              layout={{
                height: 380,
                margin: { t: 30, b: 50, l: 60, r: 20 },
                paper_bgcolor: 'transparent',
                plot_bgcolor: 'transparent',
                font: { color: '#9ca3af' },
                xaxis: { title: { text: 'Time (ms)' }, gridcolor: '#374151' },
                yaxis: { title: { text: records[0]?.unit || 'value' }, gridcolor: '#374151' },
                title: { text: `${featureId} (${records[0]?.unit || ''})`, font: { size: 14 } },
              }}
              config={{ displayModeBar: false }}
              style={{ width: '100%' }}
            />
          ) : (
            <p className="text-gray-400 text-sm">No valid data points for this feature (all frames invalid or stationary).</p>
          )}
        </div>
      )}
    </div>
  );
}
