import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useCreateRun, useRun, useCancelJob } from '../hooks/useApi';
import { extractErrorMessage } from '../api/client';
import { DatasetPicker } from '../components/ResourceSelector';
import { Play, Loader2, CheckCircle, AlertCircle, XCircle, ArrowRight } from 'lucide-react';

const PRESETS: Record<string, { high_threshold: number; low_threshold: number; alpha_min: number; alpha_max: number; max_interpolation_gap_seconds: number }> = {
  balanced: { high_threshold: 0.8, low_threshold: 0.4, alpha_min: 0.2, alpha_max: 0.9, max_interpolation_gap_seconds: 0.2 },
  high_smoothing: { high_threshold: 0.9, low_threshold: 0.45, alpha_min: 0.15, alpha_max: 0.75, max_interpolation_gap_seconds: 0.3 },
  rapid_motion: { high_threshold: 0.7, low_threshold: 0.35, alpha_min: 0.4, alpha_max: 0.95, max_interpolation_gap_seconds: 0.15 },
};

export default function ProcessingStudio() {
  const [searchParams] = useSearchParams();
  const [datasetId, setDatasetId] = useState(searchParams.get('dataset') || '');
  const [runId, setRunId] = useState('');
  const [highThreshold, setHighThreshold] = useState(0.8);
  const [lowThreshold, setLowThreshold] = useState(0.4);
  const [alphaMin, setAlphaMin] = useState(0.2);
  const [alphaMax, setAlphaMax] = useState(0.9);
  const [maxGap, setMaxGap] = useState(0.2);

  const createRun = useCreateRun();
  const cancelJob = useCancelJob();
  const run = useRun(runId);

  const applyPreset = (key: string) => {
    const p = PRESETS[key];
    if (!p) return;
    setHighThreshold(p.high_threshold);
    setLowThreshold(p.low_threshold);
    setAlphaMin(p.alpha_min);
    setAlphaMax(p.alpha_max);
    setMaxGap(p.max_interpolation_gap_seconds);
  };

  const handleProcess = () => {
    if (!datasetId.trim()) return;
    createRun.mutate(
      {
        datasetId: datasetId.trim(),
        config: {
          high_threshold: highThreshold,
          low_threshold: lowThreshold,
          alpha_min: alphaMin,
          alpha_max: alphaMax,
          max_interpolation_gap_seconds: maxGap,
        },
      },
      { onSuccess: (data) => setRunId(data.id) },
    );
  };

  const r = run.data;
  const isRunning = r?.status === 'queued' || r?.status === 'running';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Processing Studio</h1>
        <p className="text-gray-500 text-sm mt-1">Configure ALRR thresholds, execute asynchronous processing, and monitor progress</p>
      </div>

      <div className="card space-y-5 max-w-3xl">
        <DatasetPicker value={datasetId} onChange={setDatasetId} />

        {/* Presets */}
        <div>
          <label className="label">Parameter Presets</label>
          <div className="flex gap-2">
            <button className="btn-secondary text-xs" onClick={() => applyPreset('balanced')}>Balanced Default</button>
            <button className="btn-secondary text-xs" onClick={() => applyPreset('high_smoothing')}>High Smoothing</button>
            <button className="btn-secondary text-xs" onClick={() => applyPreset('rapid_motion')}>Rapid Motion</button>
          </div>
        </div>

        {/* Editable Parameters */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="label">High Threshold (Retain ≥)</label>
            <input type="number" step="0.05" min="0.1" max="1" className="input-field" value={highThreshold} onChange={e => setHighThreshold(Number(e.target.value))} />
          </div>
          <div>
            <label className="label">Low Threshold (Filter ≥)</label>
            <input type="number" step="0.05" min="0" max="0.9" className="input-field" value={lowThreshold} onChange={e => setLowThreshold(Number(e.target.value))} />
          </div>
          <div>
            <label className="label">Max Gap (seconds)</label>
            <input type="number" step="0.05" min="0.05" max="2" className="input-field" value={maxGap} onChange={e => setMaxGap(Number(e.target.value))} />
          </div>
          <div>
            <label className="label">EMA Alpha Min</label>
            <input type="number" step="0.05" min="0.05" max="1" className="input-field" value={alphaMin} onChange={e => setAlphaMin(Number(e.target.value))} />
          </div>
          <div>
            <label className="label">EMA Alpha Max</label>
            <input type="number" step="0.05" min="0.1" max="1" className="input-field" value={alphaMax} onChange={e => setAlphaMax(Number(e.target.value))} />
          </div>
        </div>

        <div className="flex gap-3">
          <button
            className="btn-primary flex-1 flex items-center justify-center gap-2"
            onClick={handleProcess}
            disabled={!datasetId.trim() || createRun.isPending || isRunning}
          >
            {createRun.isPending || isRunning ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
            {isRunning ? `Running (${r?.stage})...` : createRun.isPending ? 'Starting...' : 'Start ALRR Pipeline'}
          </button>

          {isRunning && r?.job_id && (
            <button
              className="btn-danger flex items-center gap-1"
              onClick={() => r.job_id && cancelJob.mutate(r.job_id)}
              disabled={cancelJob.isPending}
            >
              <XCircle size={16} /> Cancel
            </button>
          )}
        </div>

        {createRun.isError && (
          <div className="p-3 bg-red-50 dark:bg-red-900/20 rounded-lg flex items-center gap-2 text-danger-500 text-sm">
            <AlertCircle size={16} />
            {extractErrorMessage(createRun.error)}
          </div>
        )}
      </div>

      {/* Run result */}
      {r && (
        <div className="card max-w-3xl">
          <div className="flex items-center gap-2 mb-4">
            {r.status === 'succeeded' ? <CheckCircle className="text-green-500" size={20} /> :
             r.status === 'failed' || r.status === 'cancelled' ? <AlertCircle className="text-danger-500" size={20} /> :
             <Loader2 className="text-primary-500 animate-spin" size={20} />}
            <h2 className="font-semibold">Run {r.id.slice(0, 8)}...</h2>
            <span className={`text-xs px-2 py-0.5 rounded-full ${
              r.status === 'succeeded' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
              r.status === 'failed' || r.status === 'cancelled' ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'
            }`}>{r.status}</span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
            <div><span className="text-gray-500">Total Points:</span> <span className="font-mono">{r.total_points}</span></div>
            <div><span className="text-gray-500">Valid Before:</span> <span className="font-mono">{r.valid_before}</span></div>
            <div><span className="text-gray-500">Valid After:</span> <span className="font-mono text-green-600">{r.valid_after}</span></div>
            <div><span className="text-gray-500">Mean Reliability:</span> <span className="font-mono">{r.mean_reliability?.toFixed(3) ?? '—'}</span></div>
            <div><span className="text-gray-500">Repairs:</span> <span className="font-mono">{r.repairs_count}</span></div>
            <div><span className="text-gray-500">Features:</span> <span className="font-mono">{r.features_count}</span></div>
            <div><span className="text-gray-500">Stage:</span> <span className="font-mono">{r.stage}</span></div>
          </div>

          {r.error_message && <pre className="mt-3 text-xs text-danger-500 whitespace-pre-wrap">{r.error_message}</pre>}

          {/* Progress bar */}
          <div className="mt-4">
            <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
              <div className="bg-primary-600 h-2 rounded-full transition-all" style={{ width: `${r.progress}%` }} />
            </div>
            <p className="text-xs text-gray-400 mt-1 text-right">{r.progress.toFixed(0)}%</p>
          </div>

          {r.status === 'succeeded' && (
            <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t dark:border-gray-700">
              <Link to={`/quality?run=${r.id}`} className="btn-secondary text-xs flex items-center gap-1">Quality <ArrowRight size={12} /></Link>
              <Link to={`/repairs?run=${r.id}`} className="btn-secondary text-xs flex items-center gap-1">Repairs <ArrowRight size={12} /></Link>
              <Link to={`/compare?run=${r.id}&dataset=${r.dataset_id}`} className="btn-secondary text-xs flex items-center gap-1">Compare <ArrowRight size={12} /></Link>
              <Link to={`/features?run=${r.id}`} className="btn-secondary text-xs flex items-center gap-1">Features <ArrowRight size={12} /></Link>
              <Link to={`/exports?run=${r.id}`} className="btn-primary text-xs flex items-center gap-1">Export <ArrowRight size={12} /></Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
