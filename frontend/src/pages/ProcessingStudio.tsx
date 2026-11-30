import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle,
  Loader2,
  Play,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useCancelJob, useCreateRun, useRun, useRunReport } from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';
import { extractErrorMessage } from '../api/client';
import { DatasetPicker } from '../components/ResourceSelector';
import { MetricCompareTile, PageHeader, StatusPill } from '../components/StatusPill';
import { fmtNum, fmtPct } from '../lib/landmarks';

const PRESETS: Record<
  string,
  {
    label: string;
    high_threshold: number;
    low_threshold: number;
    alpha_min: number;
    alpha_max: number;
    max_interpolation_gap_seconds: number;
  }
> = {
  balanced: {
    label: 'Balanced Default',
    high_threshold: 0.8,
    low_threshold: 0.4,
    alpha_min: 0.2,
    alpha_max: 0.9,
    max_interpolation_gap_seconds: 0.2,
  },
  high_smoothing: {
    label: 'High Smoothing',
    high_threshold: 0.9,
    low_threshold: 0.45,
    alpha_min: 0.15,
    alpha_max: 0.75,
    max_interpolation_gap_seconds: 0.3,
  },
  rapid_motion: {
    label: 'Rapid Motion',
    high_threshold: 0.7,
    low_threshold: 0.35,
    alpha_min: 0.4,
    alpha_max: 0.95,
    max_interpolation_gap_seconds: 0.15,
  },
};

export default function ProcessingStudio() {
  const [searchParams] = useSearchParams();
  const { datasetId: wsDatasetId, runId: wsRunId, setRunId: setWsRunId } = useWorkspace();
  const [datasetId, setDatasetId] = useState(searchParams.get('dataset') || wsDatasetId || '');
  const [runId, setRunId] = useState(wsRunId || '');
  const [activePreset, setActivePreset] = useState('balanced');
  const [highThreshold, setHighThreshold] = useState(0.8);
  const [lowThreshold, setLowThreshold] = useState(0.4);
  const [alphaMin, setAlphaMin] = useState(0.2);
  const [alphaMax, setAlphaMax] = useState(0.9);
  const [maxGap, setMaxGap] = useState(0.2);

  const createRun = useCreateRun();
  const cancelJob = useCancelJob();
  const run = useRun(runId);
  const r = run.data;
  const reportQuery = useRunReport(r?.status === 'succeeded' ? r.id : '');
  const report = reportQuery.data;

  const applyPreset = (key: string) => {
    const p = PRESETS[key];
    if (!p) return;
    setActivePreset(key);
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
      {
        onSuccess: data => {
          setRunId(data.id);
          setWsRunId(data.id);
        },
      },
    );
  };

  const isRunning = r?.status === 'queued' || r?.status === 'running';

  return (
    <div className="space-y-4">
      <PageHeader
        title="Processing Studio"
        description="Configure ALRR gating thresholds, launch asynchronous pipeline jobs, and inspect Before vs After results"
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Config & Execute */}
        <div className="card space-y-4 lg:col-span-5">
          <DatasetPicker value={datasetId} onChange={setDatasetId} />

          <div>
            <label className="label">Parameter Presets</label>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(PRESETS).map(([key, p]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyPreset(key)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    activePreset === key
                      ? 'bg-primary-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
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
                value={highThreshold}
                onChange={e => { setActivePreset('custom'); setHighThreshold(Number(e.target.value)); }}
              />
            </div>
            <div>
              <label className="label">Filter Floor (R ≥)</label>
              <input
                type="number"
                step="0.05"
                min="0"
                max="0.9"
                className="input-field mono-num"
                value={lowThreshold}
                onChange={e => { setActivePreset('custom'); setLowThreshold(Number(e.target.value)); }}
              />
            </div>
            <div>
              <label className="label">Max Gap Horizon (s)</label>
              <input
                type="number"
                step="0.05"
                min="0.05"
                max="2"
                className="input-field mono-num"
                value={maxGap}
                onChange={e => { setActivePreset('custom'); setMaxGap(Number(e.target.value)); }}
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
                value={alphaMin}
                onChange={e => { setActivePreset('custom'); setAlphaMin(Number(e.target.value)); }}
              />
            </div>
            <div className="col-span-2">
              <label className="label">EMA Alpha Max</label>
              <input
                type="number"
                step="0.05"
                min="0.1"
                max="1"
                className="input-field mono-num"
                value={alphaMax}
                onChange={e => { setActivePreset('custom'); setAlphaMax(Number(e.target.value)); }}
              />
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              className="btn-primary flex-1"
              onClick={handleProcess}
              disabled={!datasetId.trim() || createRun.isPending || isRunning}
            >
              {createRun.isPending || isRunning ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
              {isRunning ? `Running (${r?.stage})...` : createRun.isPending ? 'Starting...' : 'Run ALRR Pipeline'}
            </button>

            {isRunning && r?.job_id && (
              <button
                type="button"
                className="btn-danger"
                onClick={() => r.job_id && cancelJob.mutate(r.job_id)}
                disabled={cancelJob.isPending}
              >
                <XCircle size={15} /> Cancel
              </button>
            )}
          </div>

          {createRun.isError && (
            <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg flex items-center gap-2 text-red-600 dark:text-red-400 text-xs">
              <AlertCircle size={14} />
              {extractErrorMessage(createRun.error)}
            </div>
          )}
        </div>

        {/* Right: Run Status & Before/After Metrics */}
        <div className="lg:col-span-7 space-y-4">
          {r ? (
            <div className="card space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  {r.status === 'succeeded' ? (
                    <CheckCircle className="text-emerald-500" size={18} />
                  ) : r.status === 'failed' || r.status === 'cancelled' ? (
                    <AlertCircle className="text-red-500" size={18} />
                  ) : (
                    <Loader2 className="text-primary-500 animate-spin" size={18} />
                  )}
                  <h2 className="font-semibold text-sm mono-num">Run {r.id.slice(0, 8)}</h2>
                  <StatusPill status={r.status} />
                </div>
                <span className="text-xs mono-num text-slate-400">Stage: {r.stage}</span>
              </div>

              <div className="space-y-1">
                <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-1.5">
                  <div className="bg-primary-600 h-1.5 rounded-full transition-all" style={{ width: `${r.progress}%` }} />
                </div>
                <p className="text-[11px] text-slate-400 text-right mono-num">{r.progress.toFixed(0)}%</p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-3 py-2">
                  <span className="text-slate-500 block">Valid Before → After</span>
                  <span className="text-sm font-semibold mono-num">
                    {r.valid_before} → <span className="text-emerald-600 dark:text-emerald-400">{r.valid_after}</span>
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-3 py-2">
                  <span className="text-slate-500 block">Repairs Applied</span>
                  <span className="text-sm font-semibold mono-num text-blue-600 dark:text-blue-400">
                    {r.repairs_count.toLocaleString()}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-3 py-2">
                  <span className="text-slate-500 block">Features Computed</span>
                  <span className="text-sm font-semibold mono-num">{r.features_count}</span>
                </div>
              </div>

              {report && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <MetricCompareTile
                    label="Reliability (Before → After)"
                    before={fmtNum(report.reliability_before)}
                    after={fmtNum(report.reliability_after)}
                  />
                  <MetricCompareTile
                    label="Jitter RMS (Before → After)"
                    before={fmtNum(report.noise_jitter_before, 4)}
                    after={fmtNum(report.noise_jitter_after, 4)}
                    delta={report.noise_jitter_reduction_pct !== null ? `-${report.noise_jitter_reduction_pct.toFixed(1)}%` : null}
                  />
                  <MetricCompareTile
                    label="Anatomical Consistency"
                    before={fmtPct(report.anatomical_consistency_before)}
                    after={fmtPct(report.anatomical_consistency_after)}
                  />
                  <MetricCompareTile
                    label="Coverage"
                    before={fmtPct(report.coverage_before)}
                    after={fmtPct(report.coverage_after)}
                  />
                </div>
              )}

              {r.error_message && (
                <pre className="text-xs text-red-500 whitespace-pre-wrap font-mono bg-red-50 dark:bg-red-950/30 p-2.5 rounded-lg">
                  {r.error_message}
                </pre>
              )}

              {r.status === 'succeeded' && (
                <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <Link to={`/changes?run=${r.id}&dataset=${r.dataset_id}`} className="btn-primary text-xs py-1.5">
                    <Sparkles size={13} /> 2D Changes
                  </Link>
                  <Link to={`/explorer?run=${r.id}&dataset=${r.dataset_id}`} className="btn-secondary text-xs py-1.5">
                    Explorer <ArrowRight size={12} />
                  </Link>
                  <Link to={`/studio3d?run=${r.id}&dataset=${r.dataset_id}`} className="btn-secondary text-xs py-1.5">
                    3D Studio <ArrowRight size={12} />
                  </Link>
                  <Link to={`/quality?run=${r.id}`} className="btn-secondary text-xs py-1.5">
                    Quality <ArrowRight size={12} />
                  </Link>
                  <Link to={`/repairs?run=${r.id}`} className="btn-secondary text-xs py-1.5">
                    Repairs <ArrowRight size={12} />
                  </Link>
                  <Link to={`/exports?run=${r.id}`} className="btn-secondary text-xs py-1.5">
                    Export <ArrowRight size={12} />
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <div className="card text-sm text-slate-500 dark:text-slate-400">
              Select a dataset and click <strong>Run ALRR Pipeline</strong> to execute custom threshold processing.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
