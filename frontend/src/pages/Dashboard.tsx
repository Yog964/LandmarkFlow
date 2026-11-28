import { Link } from 'react-router-dom';
import { useProjects, useHealth, useAllRuns } from '../hooks/useApi';
import { Activity, FolderOpen, Cpu, CheckCircle, ArrowRight } from 'lucide-react';

export default function Dashboard() {
  const health = useHealth();
  const projects = useProjects();
  const runs = useAllRuns(10);

  const projectList = projects.data?.projects ?? [];
  const total = projects.data?.total ?? 0;
  const runList = runs.data?.runs ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Dashboard</h1>
        <p className="text-gray-500 dark:text-gray-400 text-sm mt-1">LandmarkFlow Studio overview</p>
      </div>

      {/* Status cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="card flex items-center gap-4">
          <div className="p-3 bg-primary-100 dark:bg-primary-900/30 rounded-lg">
            <FolderOpen className="text-primary-600" size={24} />
          </div>
          <div>
            <p className="text-2xl font-bold">{total}</p>
            <p className="text-sm text-gray-500">Projects</p>
          </div>
        </div>
        <div className="card flex items-center gap-4">
          <div className="p-3 bg-green-100 dark:bg-green-900/30 rounded-lg">
            <CheckCircle className="text-green-600" size={24} />
          </div>
          <div>
            <p className="text-2xl font-bold">{health.data?.status === 'healthy' ? 'Online' : 'Offline'}</p>
            <p className="text-sm text-gray-500">Backend</p>
          </div>
        </div>
        <div className="card flex items-center gap-4">
          <div className="p-3 bg-yellow-100 dark:bg-yellow-900/30 rounded-lg">
            <Cpu className="text-yellow-600" size={24} />
          </div>
          <div>
            <p className="text-2xl font-bold">{runList.length}</p>
            <p className="text-sm text-gray-500">Recent Runs</p>
          </div>
        </div>
        <div className="card flex items-center gap-4">
          <div className="p-3 bg-purple-100 dark:bg-purple-900/30 rounded-lg">
            <Activity className="text-purple-600" size={24} />
          </div>
          <div>
            <p className="text-2xl font-bold">{health.data?.database ?? '—'}</p>
            <p className="text-sm text-gray-500">Database ({health.data?.version ?? '—'})</p>
          </div>
        </div>
      </div>

      {/* Recent projects */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold">Recent Projects</h2>
            <Link to="/projects" className="text-xs text-primary-600 flex items-center gap-1 hover:underline">
              Manage <ArrowRight size={12} />
            </Link>
          </div>
          {projects.isLoading && <p className="text-gray-400 text-sm">Loading...</p>}
          {projects.isError && <p className="text-danger-500 text-sm">Failed to load projects. Is the backend running?</p>}
          {projectList.length === 0 && !projects.isLoading && (
            <p className="text-gray-400 text-sm">No projects yet. Create one from the Projects page.</p>
          )}
          {projectList.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b dark:border-gray-700 text-left text-gray-500">
                    <th className="pb-2 font-medium">Name</th>
                    <th className="pb-2 font-medium">Datasets</th>
                    <th className="pb-2 font-medium">Runs</th>
                    <th className="pb-2 font-medium">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {projectList.slice(0, 10).map(p => (
                    <tr key={p.id} className="border-b dark:border-gray-700/50">
                      <td className="py-2 font-medium">
                        <Link to={`/import?project=${p.id}`} className="hover:text-primary-500">{p.name}</Link>
                      </td>
                      <td className="py-2">{p.dataset_count}</td>
                      <td className="py-2">{p.run_count}</td>
                      <td className="py-2 text-gray-400">{new Date(p.created_at).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Recent runs */}
        <div className="card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold">Recent Processing Runs</h2>
            <Link to="/processing" className="text-xs text-primary-600 flex items-center gap-1 hover:underline">
              New Run <ArrowRight size={12} />
            </Link>
          </div>
          {runs.isLoading && <p className="text-gray-400 text-sm">Loading...</p>}
          {runList.length === 0 && !runs.isLoading && (
            <p className="text-gray-400 text-sm">No runs recorded yet.</p>
          )}
          {runList.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b dark:border-gray-700 text-left text-gray-500">
                    <th className="pb-2 font-medium">Run ID</th>
                    <th className="pb-2 font-medium">Status</th>
                    <th className="pb-2 font-medium">Reliability</th>
                    <th className="pb-2 font-medium">Repairs</th>
                  </tr>
                </thead>
                <tbody>
                  {runList.map(r => (
                    <tr key={r.id} className="border-b dark:border-gray-700/50">
                      <td className="py-2 font-mono text-xs">
                        <Link to={`/quality?run=${r.id}`} className="text-primary-500 hover:underline">
                          {r.id.slice(0, 8)}...
                        </Link>
                      </td>
                      <td className="py-2">
                        <span className={`px-2 py-0.5 rounded-full text-xs ${
                          r.status === 'succeeded' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                          r.status === 'failed' ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'
                        }`}>{r.status}</span>
                      </td>
                      <td className="py-2 font-mono">{r.mean_reliability != null ? r.mean_reliability.toFixed(3) : '—'}</td>
                      <td className="py-2 font-mono">{r.repairs_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
