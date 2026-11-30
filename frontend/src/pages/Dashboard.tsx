import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Box,
  CheckCircle,
  Columns,
  Cpu,
  FolderOpen,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useAllRuns, useHealth, useProjects, useRunReport } from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';
import { MetricCompareTile, PageHeader, StatusPill } from '../components/StatusPill';
import { fmtNum, fmtPct } from '../lib/landmarks';

export default function Dashboard() {
  const navigate = useNavigate();
  const health = useHealth();
  const projects = useProjects();
  const runs = useAllRuns(10);
  const { activeDataset, activeRun, setProjectId, selectDatasetAndRun } = useWorkspace();

  const reportQuery = useRunReport(activeRun?.status === 'succeeded' ? activeRun.id : '');
  const report = reportQuery.data;

  const projectList = projects.data?.projects ?? [];
  const totalProjects = projects.data?.total ?? 0;
  const runList = runs.data?.runs ?? [];
  const succeededCount = runList.filter(r => r.status === 'succeeded').length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dashboard"
        description="LandmarkFlow pose quality diagnostics, reconstruction telemetry, and workspace overview"
        actions={
          <>
            <Link to="/import" className="btn-secondary text-xs">
              <Upload size={13} /> Import Data
            </Link>
            <Link to="/changes" className="btn-primary text-xs">
              <Sparkles size={13} /> 2D Change Comparison
            </Link>
          </>
        }
      />

      {/* Compact Top Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card flex items-center gap-3.5 py-3.5">
          <div className="p-2.5 rounded-lg bg-primary-50 dark:bg-primary-950/50 text-primary-600 dark:text-primary-400">
            <FolderOpen size={20} />
          </div>
          <div>
            <p className="text-xl font-semibold mono-num">{totalProjects}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">Projects</p>
          </div>
        </div>

        <div className="card flex items-center gap-3.5 py-3.5">
          <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400">
            <CheckCircle size={20} />
          </div>
          <div>
            <p className="text-xl font-semibold">{health.data?.status === 'healthy' ? 'Online' : 'Offline'}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Backend ({health.data?.database ?? '—'})
            </p>
          </div>
        </div>

        <div className="card flex items-center gap-3.5 py-3.5">
          <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400">
            <Cpu size={20} />
          </div>
          <div>
            <p className="text-xl font-semibold mono-num">
              {succeededCount}/{runList.length}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">Succeeded Runs</p>
          </div>
        </div>

        <div className="card flex items-center gap-3.5 py-3.5">
          <div className="p-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400">
            <Activity size={20} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">
              {activeDataset ? activeDataset.name : 'No active dataset'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mono-num">
              {activeDataset ? `${activeDataset.num_frames} frames` : 'Select dataset'}
            </p>
          </div>
        </div>
      </div>

      {/* Active Workspace Before vs After Summary */}
      {report && (
        <div className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Active Run Summary — Before vs After ({activeDataset?.name ?? report.dataset_id.slice(0, 8)})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mono-num mt-0.5">
                {report.total_frames} frames · {report.total_points.toLocaleString()} observations ·{' '}
                {report.processing_time_s.toFixed(2)}s
                {report.throughput_fps ? ` (${report.throughput_fps.toFixed(1)} fps)` : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/changes" className="btn-primary text-xs py-1.5">
                <Sparkles size={13} /> 2D Changes
              </Link>
              <Link to="/explorer" className="btn-secondary text-xs py-1.5">
                <Columns size={13} /> Data Explorer
              </Link>
              <Link to="/studio3d" className="btn-secondary text-xs py-1.5">
                <Box size={13} /> 3D Studio
              </Link>
              <Link to="/quality" className="btn-secondary text-xs py-1.5">
                <Activity size={13} /> Quality
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <MetricCompareTile
              label="Valid Landmark Coverage"
              before={fmtPct(report.coverage_before)}
              after={fmtPct(report.coverage_after)}
              delta={`+${((report.coverage_after - report.coverage_before) * 100).toFixed(1)}%`}
              subtext={`${report.valid_before} → ${report.valid_after} valid points`}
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
              subtext="4-signal composite score"
            />
            <MetricCompareTile
              label="Noise / Jitter Reduction"
              before={fmtNum(report.noise_jitter_before, 4)}
              after={fmtNum(report.noise_jitter_after, 4)}
              delta={
                report.noise_jitter_reduction_pct !== null
                  ? `-${report.noise_jitter_reduction_pct.toFixed(1)}%`
                  : null
              }
              subtext="RMS second-order temporal jerk"
            />
            <MetricCompareTile
              label="Anatomical Consistency"
              before={fmtPct(report.anatomical_consistency_before)}
              after={fmtPct(report.anatomical_consistency_after)}
              delta={report.motion_preservation !== null ? `Motion ${fmtPct(report.motion_preservation)}` : null}
              subtext={`${report.repaired_count.toLocaleString()} repaired · ${report.filtered_count} filtered`}
            />
          </div>
        </div>
      )}

      {/* Projects & Runs Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card-flat">
          <div className="panel-header">
            <h2 className="text-sm font-semibold">Recent Projects</h2>
            <Link to="/projects" className="text-xs text-primary-600 dark:text-primary-400 flex items-center gap-1 hover:underline">
              Manage <ArrowRight size={12} />
            </Link>
          </div>
          <div className="p-4">
            {projects.isLoading && <p className="text-slate-400 text-sm">Loading...</p>}
            {projects.isError && (
              <p className="text-red-500 text-sm">Failed to load projects. Check backend connection.</p>
            )}
            {projectList.length === 0 && !projects.isLoading && (
              <p className="text-slate-400 text-sm">No projects yet. Create one from the Projects page.</p>
            )}
            {projectList.length > 0 && (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Project</th>
                      <th>Datasets</th>
                      <th>Runs</th>
                      <th>Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {projectList.slice(0, 8).map(p => (
                      <tr
                        key={p.id}
                        onClick={() => {
                          setProjectId(p.id);
                          navigate(`/import?project=${p.id}`);
                        }}
                        className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/50"
                      >
                        <td className="font-medium text-slate-900 dark:text-slate-100">{p.name}</td>
                        <td className="mono-num">{p.dataset_count}</td>
                        <td className="mono-num">{p.run_count}</td>
                        <td className="text-slate-400 mono-num">{new Date(p.created_at).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="card-flat">
          <div className="panel-header">
            <h2 className="text-sm font-semibold">Recent Processing Runs</h2>
            <Link to="/processing" className="text-xs text-primary-600 dark:text-primary-400 flex items-center gap-1 hover:underline">
              New Run <ArrowRight size={12} />
            </Link>
          </div>
          <div className="p-4">
            {runs.isLoading && <p className="text-slate-400 text-sm">Loading...</p>}
            {runList.length === 0 && !runs.isLoading && (
              <p className="text-slate-400 text-sm">No runs recorded yet.</p>
            )}
            {runList.length > 0 && (
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Run ID</th>
                      <th>Status</th>
                      <th>Reliability</th>
                      <th>Repairs</th>
                      <th>Inspect</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runList.map(r => (
                      <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                        <td className="mono-num">
                          <button
                            type="button"
                            onClick={() => {
                              selectDatasetAndRun(r.dataset_id, r.id);
                              navigate(`/quality?run=${r.id}`);
                            }}
                            className="text-primary-600 dark:text-primary-400 hover:underline font-medium"
                          >
                            {r.id.slice(0, 8)}
                          </button>
                        </td>
                        <td>
                          <StatusPill status={r.status} />
                        </td>
                        <td className="mono-num">{r.mean_reliability != null ? r.mean_reliability.toFixed(3) : '—'}</td>
                        <td className="mono-num">{r.repairs_count.toLocaleString()}</td>
                        <td>
                          {r.status === 'succeeded' && (
                            <Link
                              to={`/changes?dataset=${r.dataset_id}&run=${r.id}`}
                              className="text-[11px] font-medium text-primary-600 dark:text-primary-400 hover:underline"
                            >
                              2D Changes
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
