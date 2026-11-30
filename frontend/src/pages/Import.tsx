import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Plot from 'react-plotly.js';
import {
  Activity,
  AlertCircle,
  Box,
  CheckCircle,
  Columns,
  Download,
  FileUp,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  Upload as UploadIcon,
} from 'lucide-react';
import { useDatasets, useRun, useRunReport, useUploadDataset } from '../hooks/useApi';
import {
  downloadFeaturesCsv,
  downloadProcessedCsv,
  downloadRawCsv,
  extractErrorMessage,
} from '../api/client';
import { useWorkspace } from '../context/WorkspaceContext';
import { MetricCompareTile, PageHeader, StatusPill } from '../components/StatusPill';
import { fmtNum, fmtPct, getPlotlyTheme } from '../lib/landmarks';

export default function Import() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    projectId,
    setProjectId,
    datasetId,
    runId,
    projects,
    selectDatasetAndRun,
    isDark,
  } = useWorkspace();

  const [file, setFile] = useState<File | null>(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [showConfig, setShowConfig] = useState(false);
  const [configJson, setConfigJson] = useState(() => localStorage.getItem('lf-config') || '{}');
  const [configError, setConfigError] = useState('');
  const [activeRunId, setActiveRunId] = useState<string>('');

  const preselectedProject = searchParams.get('project') || '';
  useEffect(() => {
    if (preselectedProject && preselectedProject !== projectId) {
      setProjectId(preselectedProject);
    }
  }, [preselectedProject]);

  const datasets = useDatasets(projectId);
  const upload = useUploadDataset();

  const trackedRunId = activeRunId || runId;
  const runQuery = useRun(trackedRunId);
  const currentRun = runQuery.data;
  const reportQuery = useRunReport(currentRun?.status === 'succeeded' ? currentRun.id : '');
  const report = reportQuery.data;
  const plotTheme = getPlotlyTheme(isDark);

  const handleUpload = () => {
    if (!projectId || !file) return;
    try {
      JSON.parse(configJson || '{}');
      setConfigError('');
    } catch {
      setConfigError('Invalid JSON configuration');
      return;
    }

    setUploadPct(0);
    setActiveRunId('');
    upload.mutate(
      { projectId, file, onProgress: setUploadPct, autoProcess: true, configJson },
      {
        onSuccess: ds => {
          const newRunId = ds.latest_run_id || '';
          setActiveRunId(newRunId);
          selectDatasetAndRun(ds.id, newRunId, ds.project_id);
        },
      },
    );
  };

  const isProcessing = currentRun?.status === 'queued' || currentRun?.status === 'running';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Import & Auto-Process"
        description="Upload MP4/AVI/MOV video, CSV landmarks, or LFD archives. Raw data is hashed immutably before ALRR processing."
      />

      {/* Upload Form */}
      <div className="card space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          <div className="space-y-3">
            <div>
              <label className="label">Target Project</label>
              <select className="input-field" value={projectId} onChange={e => setProjectId(e.target.value)}>
                <option value="">Select a project...</option>
                {projects.map(p => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowConfig(s => !s)}
                className="text-xs text-slate-500 hover:text-primary-600 flex items-center gap-1.5"
              >
                <SlidersHorizontal size={13} />
                {showConfig ? 'Hide pipeline JSON configuration' : 'Override ALRR configuration (optional)'}
              </button>
              {showConfig && (
                <div className="mt-2">
                  <textarea
                    className="input-field font-mono text-xs h-24"
                    value={configJson}
                    onChange={e => setConfigJson(e.target.value)}
                    placeholder='{"thresholds": {"reliability_high": 0.8, "reliability_low": 0.4}}'
                  />
                  {configError && <p className="text-xs text-red-500 mt-1">{configError}</p>}
                </div>
              )}
            </div>

            <button
              type="button"
              className="btn-primary w-full"
              onClick={handleUpload}
              disabled={!projectId || !file || upload.isPending}
            >
              <UploadIcon size={15} />
              {upload.isPending ? 'Uploading & Extracting...' : 'Upload & Run LandmarkFlow'}
            </button>
          </div>

          <div>
            <label className="label">Input File (.csv, .lfd, .mp4, .avi, .mov)</label>
            <div
              className="border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center cursor-pointer hover:border-primary-500 dark:hover:border-primary-500 transition-colors bg-slate-50/50 dark:bg-slate-900/40"
              onClick={() => document.getElementById('file-input')?.click()}
              onDragOver={e => e.preventDefault()}
              onDrop={e => {
                e.preventDefault();
                const f = e.dataTransfer.files[0];
                if (f) setFile(f);
              }}
            >
              <FileUp className="mx-auto text-slate-400 mb-2" size={28} />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                {file ? file.name : 'Click or drop a video / CSV / LFD file'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {file ? `${(file.size / 1024).toFixed(1)} KB ready to process` : 'Extracts 33 MediaPipe Pose landmarks and executes ALRR'}
              </p>
            </div>
            <input
              id="file-input"
              type="file"
              className="hidden"
              accept=".csv,.mp4,.avi,.mov,.lfd"
              onChange={e => {
                const f = e.target.files?.[0];
                if (f) setFile(f);
              }}
            />
          </div>
        </div>

        {upload.isPending && (
          <div className="space-y-1">
            <div className="w-full bg-slate-200 dark:bg-slate-800 rounded-full h-1.5">
              <div className="bg-primary-600 h-1.5 rounded-full transition-all" style={{ width: `${uploadPct}%` }} />
            </div>
            <p className="text-xs text-slate-500 text-right mono-num">
              {uploadPct}% uploaded — extracting raw landmarks & starting ALRR...
            </p>
          </div>
        )}

        {upload.isError && (
          <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg flex items-center gap-2 text-red-600 dark:text-red-400 text-sm">
            <AlertCircle size={15} />
            <span>{extractErrorMessage(upload.error)}</span>
          </div>
        )}

        {isProcessing && currentRun && (
          <div className="p-3.5 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 rounded-lg space-y-2">
            <div className="flex items-center justify-between text-xs text-blue-700 dark:text-blue-300">
              <span className="flex items-center gap-2 font-medium">
                <Loader2 size={14} className="animate-spin" />
                Running ALRR Pipeline ({currentRun.stage})
              </span>
              <span className="mono-num font-semibold">{currentRun.progress.toFixed(0)}%</span>
            </div>
            <div className="w-full bg-blue-200 dark:bg-blue-950 rounded-full h-1.5">
              <div className="bg-blue-600 h-1.5 rounded-full transition-all" style={{ width: `${currentRun.progress}%` }} />
            </div>
          </div>
        )}

        {currentRun?.status === 'failed' && (
          <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg text-red-600 dark:text-red-400 text-sm">
            <div className="flex items-center gap-2 font-medium">
              <AlertCircle size={15} />
              <span>Processing failed (raw dataset preserved safely)</span>
            </div>
            {currentRun.error_message && (
              <p className="text-xs mt-1 font-mono whitespace-pre-wrap">{currentRun.error_message.slice(0, 300)}</p>
            )}
          </div>
        )}
      </div>

      {/* Processing Results Summary */}
      {report && (
        <div className="card space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <CheckCircle className="text-emerald-500" size={20} />
              <div>
                <h2 className="text-base font-semibold">Processing Summary — Before vs After</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mono-num">
                  {report.total_frames} frames × {report.num_landmarks} landmarks ({report.total_points.toLocaleString()} pts) · {report.processing_time_s.toFixed(2)}s
                  {report.throughput_fps ? ` (${report.throughput_fps.toFixed(1)} fps)` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button type="button" className="btn-secondary text-xs py-1 px-2.5" onClick={() => downloadRawCsv(report.dataset_id)}>
                <Download size={13} /> Raw CSV
              </button>
              <button type="button" className="btn-secondary text-xs py-1 px-2.5" onClick={() => downloadProcessedCsv(report.run_id)}>
                <Download size={13} /> Processed CSV
              </button>
              <button type="button" className="btn-secondary text-xs py-1 px-2.5" onClick={() => downloadFeaturesCsv(report.run_id)}>
                <Download size={13} /> Features CSV
              </button>
              <button type="button" className="btn-primary text-xs py-1 px-2.5" onClick={() => navigate(`/changes?dataset=${report.dataset_id}&run=${report.run_id}`)}>
                <Sparkles size={13} /> 2D Changes
              </button>
              <button type="button" className="btn-secondary text-xs py-1 px-2.5" onClick={() => navigate(`/explorer?dataset=${report.dataset_id}&run=${report.run_id}`)}>
                <Columns size={13} /> Explorer
              </button>
              <button type="button" className="btn-secondary text-xs py-1 px-2.5" onClick={() => navigate(`/studio3d?dataset=${report.dataset_id}&run=${report.run_id}`)}>
                <Box size={13} /> 3D Studio
              </button>
              <button type="button" className="btn-secondary text-xs py-1 px-2.5" onClick={() => navigate(`/quality?run=${report.run_id}`)}>
                <Activity size={13} /> Quality
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <MetricCompareTile
              label="Coverage (Before → After)"
              before={fmtPct(report.coverage_before)}
              after={fmtPct(report.coverage_after)}
              delta={`+${((report.coverage_after - report.coverage_before) * 100).toFixed(1)}%`}
              subtext={`${report.valid_before} → ${report.valid_after} valid`}
            />
            <MetricCompareTile
              label="Mean Reliability (R)"
              before={fmtNum(report.reliability_before)}
              after={fmtNum(report.reliability_after)}
              delta={
                report.reliability_before !== null && report.reliability_after !== null
                  ? `${report.reliability_after - report.reliability_before >= 0 ? '+' : ''}${(
                      report.reliability_after - report.reliability_before
                    ).toFixed(3)}`
                  : null
              }
              subtext="4-signal composite"
            />
            <MetricCompareTile
              label="Noise / Jitter RMS"
              before={fmtNum(report.noise_jitter_before, 4)}
              after={fmtNum(report.noise_jitter_after, 4)}
              delta={
                report.noise_jitter_reduction_pct !== null
                  ? `-${report.noise_jitter_reduction_pct.toFixed(1)}%`
                  : null
              }
              subtext="Temporal jerk proxy"
            />
            <MetricCompareTile
              label="Anatomical Consistency"
              before={fmtPct(report.anatomical_consistency_before)}
              after={fmtPct(report.anatomical_consistency_after)}
              delta={report.motion_preservation !== null ? `Motion ${fmtPct(report.motion_preservation)}` : null}
              subtext={`${report.features_count} derived features`}
            />
          </div>

          {/* Compact Issue vs Action Bar Strip */}
          <div className="grid grid-cols-4 lg:grid-cols-8 gap-2 text-center text-xs">
            {[
              { label: 'Missing', val: report.missing_detected, cls: 'text-red-600 dark:text-red-400' },
              { label: 'Unreliable', val: report.unreliable_detected, cls: 'text-amber-600 dark:text-amber-400' },
              { label: 'Outliers', val: report.noise_outliers_detected, cls: 'text-orange-600 dark:text-orange-400' },
              { label: 'Retained', val: report.retained_count, cls: 'text-emerald-600 dark:text-emerald-400' },
              { label: 'Filtered', val: report.filtered_count, cls: 'text-sky-600 dark:text-sky-400' },
              { label: 'Reconstructed', val: report.repaired_count, cls: 'text-blue-600 dark:text-blue-400' },
              { label: 'Unresolved', val: report.unresolved_count, cls: 'text-slate-600 dark:text-slate-300' },
              { label: 'Features', val: report.features_count, cls: 'text-purple-600 dark:text-purple-400' },
            ].map(item => (
              <div key={item.label} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 py-2 px-1">
                <span className="text-[11px] text-slate-500 block">{item.label}</span>
                <span className={`text-sm font-semibold mono-num ${item.cls}`}>{item.val.toLocaleString()}</span>
              </div>
            ))}
          </div>

          {/* Comparison Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Plot
              data={[
                {
                  name: 'Before (Raw)',
                  type: 'bar',
                  x: ['Coverage', 'Reliability', 'Anatomical Consistency'],
                  y: [
                    report.coverage_before * 100,
                    (report.reliability_before ?? 0) * 100,
                    (report.anatomical_consistency_before ?? 0) * 100,
                  ],
                  marker: { color: '#94a3b8' },
                },
                {
                  name: 'After (Enhanced)',
                  type: 'bar',
                  x: ['Coverage', 'Reliability', 'Anatomical Consistency'],
                  y: [
                    report.coverage_after * 100,
                    (report.reliability_after ?? 0) * 100,
                    (report.anatomical_consistency_after ?? 0) * 100,
                  ],
                  marker: { color: '#2563eb' },
                },
              ]}
              layout={{
                title: { text: 'Before vs After Quality (%)', font: { size: 13 } },
                barmode: 'group',
                height: 260,
                margin: { t: 36, b: 36, l: 44, r: 16 },
                paper_bgcolor: plotTheme.paper_bgcolor,
                plot_bgcolor: plotTheme.plot_bgcolor,
                font: plotTheme.font,
                hoverlabel: plotTheme.hoverlabel,
                yaxis: { range: [0, 105], gridcolor: plotTheme.gridColor },
                legend: { orientation: 'h', y: 1.12 },
              }}
              config={{ displayModeBar: false, responsive: true }}
              style={{ width: '100%' }}
            />
            <Plot
              data={[
                {
                  type: 'bar',
                  x: ['Retained', 'Filtered', 'Reconstructed', 'Flagged'],
                  y: [
                    report.retained_count,
                    report.filtered_count,
                    report.repaired_count,
                    report.flagged_count,
                  ],
                  marker: { color: ['#10b981', '#0ea5e9', '#2563eb', '#f59e0b'] },
                },
              ]}
              layout={{
                title: { text: 'ALRR Action Distribution', font: { size: 13 } },
                height: 260,
                margin: { t: 36, b: 36, l: 52, r: 16 },
                paper_bgcolor: plotTheme.paper_bgcolor,
                plot_bgcolor: plotTheme.plot_bgcolor,
                font: plotTheme.font,
                hoverlabel: plotTheme.hoverlabel,
                yaxis: { gridcolor: plotTheme.gridColor },
              }}
              config={{ displayModeBar: false, responsive: true }}
              style={{ width: '100%' }}
            />
          </div>
        </div>
      )}

      {/* Project Datasets Table */}
      {projectId && datasets.data && datasets.data.datasets.length > 0 && (
        <div className="card-flat">
          <div className="panel-header">
            <h2 className="text-sm font-semibold">Datasets in Project ({datasets.data.datasets.length})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Source</th>
                  <th>Frames</th>
                  <th>FPS</th>
                  <th>Latest Run</th>
                  <th className="text-right">Quick Launch</th>
                </tr>
              </thead>
              <tbody>
                {datasets.data.datasets.map(d => (
                  <tr
                    key={d.id}
                    className={d.id === datasetId ? 'bg-primary-50/50 dark:bg-primary-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'}
                  >
                    <td className="font-medium text-slate-900 dark:text-slate-100">{d.name}</td>
                    <td className="uppercase text-[11px] mono-num text-slate-500">{d.source_type}</td>
                    <td className="mono-num">{d.num_frames}</td>
                    <td className="mono-num">{d.fps?.toFixed(1) ?? '—'}</td>
                    <td>
                      <div className="flex items-center gap-1.5">
                        <StatusPill status={d.latest_run_status || 'pending'} label={d.latest_run_status || 'none'} />
                        <span className="text-[11px] text-slate-400 mono-num">({d.runs_count ?? 0})</span>
                      </div>
                    </td>
                    <td className="text-right">
                      <div className="inline-flex flex-wrap gap-1.5 justify-end">
                        <button
                          type="button"
                          className="btn-primary text-[11px] py-1 px-2"
                          onClick={() => {
                            selectDatasetAndRun(d.id, d.latest_run_id || '', d.project_id);
                            navigate(`/changes?dataset=${d.id}`);
                          }}
                        >
                          <Sparkles size={11} /> 2D Changes
                        </button>
                        <button
                          type="button"
                          className="btn-secondary text-[11px] py-1 px-2"
                          onClick={() => {
                            selectDatasetAndRun(d.id, d.latest_run_id || '', d.project_id);
                            navigate(`/explorer?dataset=${d.id}`);
                          }}
                        >
                          <Columns size={11} /> Explorer
                        </button>
                        <button
                          type="button"
                          className="btn-secondary text-[11px] py-1 px-2"
                          onClick={() => {
                            selectDatasetAndRun(d.id, d.latest_run_id || '', d.project_id);
                            navigate(`/studio3d?dataset=${d.id}`);
                          }}
                        >
                          <Box size={11} /> 3D
                        </button>
                        <button
                          type="button"
                          className="btn-ghost text-[11px] py-1 px-2"
                          onClick={() => downloadRawCsv(d.id)}
                        >
                          <Download size={11} /> CSV
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
