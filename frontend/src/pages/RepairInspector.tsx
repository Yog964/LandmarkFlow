import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useRepairs } from '../hooks/useApi';
import { RunPicker } from '../components/ResourceSelector';
import { ChevronLeft, ChevronRight } from 'lucide-react';

function fmtCoord(x: number | null, y: number | null, z: number | null): string {
  if (x === null || y === null) return 'NaN';
  return `(${x.toFixed(3)}, ${y.toFixed(3)}, ${(z ?? 0).toFixed(3)})`;
}

export default function RepairInspector() {
  const [searchParams] = useSearchParams();
  const [activeRun, setActiveRun] = useState(searchParams.get('run') || '');
  const [page, setPage] = useState(1);
  const repairs = useRepairs(activeRun, page);

  const data = repairs.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Repair Inspector</h1>
        <p className="text-gray-500 text-sm mt-1">Examine individual point repairs: before/after coordinates, method, residual, and reason codes</p>
      </div>

      <div className="card">
        <RunPicker value={activeRun} onChange={(r) => { setActiveRun(r); setPage(1); }} />
      </div>

      {repairs.isLoading && activeRun && <p className="text-gray-400 text-sm">Loading repair records...</p>}
      {repairs.isError && <p className="text-danger-500 text-sm">Failed to load repairs.</p>}

      {data && data.repairs.length > 0 && (
        <div className="card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold">Repairs ({data.total} total)</h2>
            <div className="flex items-center gap-2">
              <button className="btn-secondary p-1.5" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>
                <ChevronLeft size={14} />
              </button>
              <span className="text-sm text-gray-400">Page {page} / {totalPages}</span>
              <button className="btn-secondary p-1.5" onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b dark:border-gray-700 text-left text-gray-500">
                  <th className="pb-2 pr-3">Frame</th>
                  <th className="pb-2 pr-3">LM</th>
                  <th className="pb-2 pr-3">Method</th>
                  <th className="pb-2 pr-3">Before (x, y, z)</th>
                  <th className="pb-2 pr-3">After (x, y, z)</th>
                  <th className="pb-2 pr-3">Residual</th>
                  <th className="pb-2">Reasons</th>
                </tr>
              </thead>
              <tbody>
                {data.repairs.map((r, i) => (
                  <tr key={i} className="border-b dark:border-gray-700/30">
                    <td className="py-2 pr-3 font-mono">{r.frame_id}</td>
                    <td className="py-2 pr-3 font-mono">{r.landmark_id}</td>
                    <td className="py-2 pr-3">
                      <span className={`px-2 py-0.5 rounded text-xs ${
                        r.method === 'temporal_interp' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' :
                        r.method === 'const_velocity' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                        r.method === 'geometry_assisted' ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400' :
                        'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300'
                      }`}>{r.method}</span>
                    </td>
                    <td className="py-2 pr-3 font-mono text-gray-400">{fmtCoord(r.x_raw, r.y_raw, r.z_raw)}</td>
                    <td className="py-2 pr-3 font-mono text-green-600 dark:text-green-400">{fmtCoord(r.x_clean, r.y_clean, r.z_clean)}</td>
                    <td className="py-2 pr-3 font-mono text-gray-400">{r.residual !== null ? r.residual.toFixed(4) : '—'}</td>
                    <td className="py-2">
                      {r.reason_codes.length > 0 ? r.reason_codes.join(', ') : (r.rejection_reason || '—')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {data && data.repairs.length === 0 && (
        <p className="text-gray-400 text-sm">No repairs found for this run.</p>
      )}
    </div>
  );
}
