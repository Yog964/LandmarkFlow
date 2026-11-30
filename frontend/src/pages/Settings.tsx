import { useEffect, useState } from 'react';
import { Code, RotateCcw, Save, Sliders } from 'lucide-react';
import { PageHeader } from '../components/StatusPill';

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

type ConfigShape = typeof DEFAULT_CONFIG;

export default function SettingsPage() {
  const [cfg, setCfg] = useState<ConfigShape>(DEFAULT_CONFIG);
  const [rawMode, setRawMode] = useState(false);
  const [rawText, setRawText] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const stored = localStorage.getItem('lf-config');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        const merged: ConfigShape = {
          quality: {
            ...DEFAULT_CONFIG.quality,
            ...(parsed.quality || {}),
            weights: { ...DEFAULT_CONFIG.quality.weights, ...(parsed.quality?.weights || {}) },
          },
          thresholds: { ...DEFAULT_CONFIG.thresholds, ...(parsed.thresholds || {}) },
          reconstruction: { ...DEFAULT_CONFIG.reconstruction, ...(parsed.reconstruction || {}) },
          filtering: { ...DEFAULT_CONFIG.filtering, ...(parsed.filtering || {}) },
        };
        setCfg(merged);
        setRawText(JSON.stringify(merged, null, 2));
        return;
      } catch {
        // Fallback to defaults if stored value is malformed
      }
    }
    setRawText(JSON.stringify(DEFAULT_CONFIG, null, 2));
  }, []);

  const syncFromStruct = (next: ConfigShape) => {
    setCfg(next);
    setRawText(JSON.stringify(next, null, 2));
  };

  const handleSave = () => {
    try {
      const toSave = rawMode ? JSON.parse(rawText) : cfg;
      if (rawMode) setCfg(toSave);
      if (toSave.thresholds?.reliability_low >= toSave.thresholds?.reliability_high) {
        setError('Low reliability threshold must be strictly less than High reliability threshold.');
        return;
      }
      if (toSave.filtering?.alpha_min > toSave.filtering?.alpha_max) {
        setError('EMA Alpha Min cannot exceed EMA Alpha Max.');
        return;
      }
      localStorage.setItem('lf-config', JSON.stringify(toSave, null, 2));
      setError('');
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError(`Invalid JSON: ${(e as Error).message}`);
    }
  };

  const handleReset = () => {
    syncFromStruct(DEFAULT_CONFIG);
    localStorage.removeItem('lf-config');
    setError('');
  };

  const weightSum =
    cfg.quality.weights.confidence +
    cfg.quality.weights.temporal +
    cfg.quality.weights.geometry +
    cfg.quality.weights.motion_prediction;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Settings"
        description="Default ALRR pipeline configuration persisted locally and applied automatically on Import"
        actions={
          <button
            type="button"
            className="btn-secondary text-xs"
            onClick={() => {
              if (!rawMode) {
                setRawText(JSON.stringify(cfg, null, 2));
              } else {
                try {
                  setCfg(JSON.parse(rawText));
                  setError('');
                } catch (e) {
                  setError(`Invalid JSON: ${(e as Error).message}`);
                  return;
                }
              }
              setRawMode(r => !r);
            }}
          >
            {rawMode ? <Sliders size={13} /> : <Code size={13} />}
            {rawMode ? 'Structured View' : 'Raw JSON'}
          </button>
        }
      />

      {rawMode ? (
        <div className="card space-y-3">
          <textarea
            className="input-field font-mono text-xs"
            rows={22}
            value={rawText}
            onChange={e => setRawText(e.target.value)}
            spellCheck={false}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Quality Signal Weights */}
          <div className="card space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">Quality Signal Weights (C, T, G, M)</h2>
              <span className={`text-xs mono-num ${Math.abs(weightSum - 1) < 1e-3 ? 'text-emerald-600' : 'text-amber-600'}`}>
                Sum: {weightSum.toFixed(2)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {(['confidence', 'temporal', 'geometry', 'motion_prediction'] as const).map(k => (
                <div key={k}>
                  <label className="label">{k.replace('_', ' ')}</label>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    max="1"
                    className="input-field mono-num"
                    value={cfg.quality.weights[k]}
                    onChange={e =>
                      syncFromStruct({
                        ...cfg,
                        quality: {
                          ...cfg.quality,
                          weights: { ...cfg.quality.weights, [k]: Number(e.target.value) },
                        },
                      })
                    }
                  />
                </div>
              ))}
              <div>
                <label className="label">Scale Floor</label>
                <input
                  type="number"
                  step="0.000001"
                  className="input-field mono-num"
                  value={cfg.quality.scale_floor}
                  onChange={e =>
                    syncFromStruct({
                      ...cfg,
                      quality: { ...cfg.quality, scale_floor: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <label className="label">Min Geometry Samples</label>
                <input
                  type="number"
                  min="2"
                  className="input-field mono-num"
                  value={cfg.quality.geometry_min_reliable_samples}
                  onChange={e =>
                    syncFromStruct({
                      ...cfg,
                      quality: { ...cfg.quality, geometry_min_reliable_samples: Number(e.target.value) },
                    })
                  }
                />
              </div>
            </div>
          </div>

          {/* ALRR Decision Thresholds & Adaptive Filtering */}
          <div className="card space-y-3">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">ALRR Decision Thresholds & Adaptive EMA</h2>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Retain Threshold (R ≥)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.1"
                  max="1"
                  className="input-field mono-num"
                  value={cfg.thresholds.reliability_high}
                  onChange={e =>
                    syncFromStruct({
                      ...cfg,
                      thresholds: { ...cfg.thresholds, reliability_high: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <label className="label">Filter Floor (R ≥)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="0.95"
                  className="input-field mono-num"
                  value={cfg.thresholds.reliability_low}
                  onChange={e =>
                    syncFromStruct({
                      ...cfg,
                      thresholds: { ...cfg.thresholds, reliability_low: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <label className="label">Max Gap Horizon (s)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.05"
                  className="input-field mono-num"
                  value={cfg.thresholds.max_interpolation_gap_s}
                  onChange={e =>
                    syncFromStruct({
                      ...cfg,
                      thresholds: { ...cfg.thresholds, max_interpolation_gap_s: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <label className="label">Gap Reset (s)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.05"
                  className="input-field mono-num"
                  value={cfg.filtering.reset_after_gap_s}
                  onChange={e =>
                    syncFromStruct({
                      ...cfg,
                      filtering: { ...cfg.filtering, reset_after_gap_s: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <label className="label">EMA Alpha Min</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.05"
                  max="1"
                  className="input-field mono-num"
                  value={cfg.filtering.alpha_min}
                  onChange={e =>
                    syncFromStruct({
                      ...cfg,
                      filtering: { ...cfg.filtering, alpha_min: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <label className="label">EMA Alpha Max</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.05"
                  max="1"
                  className="input-field mono-num"
                  value={cfg.filtering.alpha_max}
                  onChange={e =>
                    syncFromStruct({
                      ...cfg,
                      filtering: { ...cfg.filtering, alpha_max: Number(e.target.value) },
                    })
                  }
                />
              </div>
            </div>
          </div>

          {/* Reconstruction Optimization */}
          <div className="card space-y-3 lg:col-span-2">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-2">
              <h2 className="text-sm font-semibold">Geometry-Assisted Reconstruction Solver</h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="label"><span className="normal-case">λ</span> Temporal</label>
                <input
                  type="number"
                  step="0.1"
                  className="input-field mono-num"
                  value={cfg.reconstruction.lambda_temporal}
                  onChange={e =>
                    syncFromStruct({
                      ...cfg,
                      reconstruction: { ...cfg.reconstruction, lambda_temporal: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <label className="label"><span className="normal-case">λ</span> Geometry</label>
                <input
                  type="number"
                  step="0.1"
                  className="input-field mono-num"
                  value={cfg.reconstruction.lambda_geometry}
                  onChange={e =>
                    syncFromStruct({
                      ...cfg,
                      reconstruction: { ...cfg.reconstruction, lambda_geometry: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <label className="label"><span className="normal-case">λ</span> Observation</label>
                <input
                  type="number"
                  step="0.1"
                  className="input-field mono-num"
                  value={cfg.reconstruction.lambda_observation}
                  onChange={e =>
                    syncFromStruct({
                      ...cfg,
                      reconstruction: { ...cfg.reconstruction, lambda_observation: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <label className="label">Max Iterations</label>
                <input
                  type="number"
                  step="10"
                  className="input-field mono-num"
                  value={cfg.reconstruction.max_iterations}
                  onChange={e =>
                    syncFromStruct({
                      ...cfg,
                      reconstruction: { ...cfg.reconstruction, max_iterations: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div>
                <label className="label">Max Disagreement</label>
                <input
                  type="number"
                  step="0.01"
                  className="input-field mono-num"
                  value={cfg.reconstruction.max_candidate_disagreement}
                  onChange={e =>
                    syncFromStruct({
                      ...cfg,
                      reconstruction: {
                        ...cfg.reconstruction,
                        max_candidate_disagreement: Number(e.target.value),
                      },
                    })
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {error && <p className="text-red-500 text-xs">{error}</p>}

      <div className="flex items-center gap-2">
        <button type="button" className="btn-primary" onClick={handleSave}>
          <Save size={15} /> {saved ? 'Configuration Saved ✓' : 'Save Configuration'}
        </button>
        <button type="button" className="btn-secondary" onClick={handleReset}>
          <RotateCcw size={14} /> Reset Defaults
        </button>
      </div>
    </div>
  );
}
