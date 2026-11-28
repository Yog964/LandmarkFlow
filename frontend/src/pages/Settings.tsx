import { useState, useEffect } from 'react';
import { Save } from 'lucide-react';

const DEFAULT_CONFIG = {
  quality: {
    weights: { confidence: 0.25, temporal: 0.25, geometry: 0.25, motion_prediction: 0.25 },
    scale_floor: 1e-6,
    geometry_min_reliable_samples: 10,
  },
  thresholds: {
    reliability_high: 0.8,
    reliability_low: 0.4,
    max_interpolation_gap_s: 0.2,
  },
  reconstruction: {
    lambda_temporal: 1.0,
    lambda_geometry: 1.0,
    lambda_observation: 1.0,
    max_iterations: 100,
    max_candidate_disagreement: 0.1,
  },
  filtering: {
    alpha_min: 0.2,
    alpha_max: 0.9,
    reset_after_gap_s: 0.5,
  },
};

export default function SettingsPage() {
  const [config, setConfig] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const stored = localStorage.getItem('lf-config');
    setConfig(stored || JSON.stringify(DEFAULT_CONFIG, null, 2));
  }, []);

  const handleSave = () => {
    try {
      JSON.parse(config);
      localStorage.setItem('lf-config', config);
      setError('');
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError(`Invalid JSON: ${(e as Error).message}`);
    }
  };

  const handleReset = () => {
    setConfig(JSON.stringify(DEFAULT_CONFIG, null, 2));
    localStorage.removeItem('lf-config');
    setError('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-gray-500 text-sm mt-1">Default ALRR pipeline configuration (stored locally)</p>
      </div>

      <div className="card">
        <textarea
          className="input-field font-mono text-xs"
          rows={24}
          value={config}
          onChange={e => setConfig(e.target.value)}
          spellCheck={false}
        />
        {error && <p className="text-danger-500 text-xs mt-2">{error}</p>}
        <div className="flex gap-2 mt-4">
          <button className="btn-primary flex items-center gap-2" onClick={handleSave}>
            <Save size={16} /> {saved ? 'Saved ✓' : 'Save'}
          </button>
          <button className="btn-secondary" onClick={handleReset}>Reset to defaults</button>
        </div>
      </div>
    </div>
  );
}
