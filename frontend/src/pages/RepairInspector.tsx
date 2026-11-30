import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Search, Sparkles, Wrench } from 'lucide-react';
import { useRepairs } from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';
import { RunPicker } from '../components/ResourceSelector';
import { EmptyState, PageHeader } from '../components/StatusPill';
import {
  REASON_METADATA,
  fmtCoord,
  formatLandmarkName,
  formatMethodLabel,
} from '../lib/landmarks';

function fmtVec(x: number | null, y: number | null, z: number | null): string {
  if (x === null || y === null) return 'Missing (NaN)';
  return `(${fmtCoord(x, 3)}, ${fmtCoord(y, 3)}, ${fmtCoord(z ?? 0, 3)})`;
}

function delta3D(
  xr: number | null,
  yr: number | null,
  zr: number | null,
  xc: number | null,
  yc: number | null,
  zc: number | null,
): number | null {
  if (xr === null || yr === null || xc === null || yc === null) return null;
  return Math.hypot(xc - xr, yc - yr, (zc ?? 0) - (zr ?? 0));
}

export default function RepairInspector() {
  const [searchParams] = useSearchParams();
  const { runId } = useWorkspace();
  const [activeRun, setActiveRun] = useState(searchParams.get('run') || runId || '');
  const [page, setPage] = useState(1);
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const repairs = useRepairs(activeRun, page, 100);
  const data = repairs.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  const filteredRepairs = useMemo(() => {
    const items = data?.repairs ?? [];
    const q = search.trim().toLowerCase();
    return items.filter(r => {
      if (methodFilter !== 'all' && r.method !== methodFilter) return false;
      if (q) {
        const lmName = formatLandmarkName(r.landmark_id).toLowerCase();
        const reasons = r.reason_codes.join(' ').toLowerCase();
        if (
          !String(r.frame_id).includes(q) &&
          !String(r.landmark_id).includes(q) &&
          !lmName.includes(q) &&
          !reasons.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [data?.repairs, methodFilter, search]);

  const methodBadgeClass = (method: string) => {
    if (method === 'temporal_interp') return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-900';
    if (method === 'const_velocity') return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900';
    if (method === 'geometry_assisted') return 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-900';
    return 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Repair Inspector"
        description="Audit individual reconstruction decisions: candidate method, before/after coordinates, residual, and reason codes"
        actions={
          activeRun ? (
            <Link to={`/changes?run=${activeRun}`} className="btn-secondary text-xs">
              <Sparkles size={13} /> Open 2D Changes
            </Link>
          ) : undefined
        }
      />

      <div className="card space-y-3">
        <RunPicker
          value={activeRun}
          onChange={r => {
            setActiveRun(r);
            setPage(1);
          }}
        />
        {data && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'geometry_assisted', 'temporal_interp', 'const_velocity', 'abstain'] as const).map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethodFilter(m)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    methodFilter === m
                      ? 'bg-primary-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {m === 'all' ? 'All Methods' : formatMethodLabel(m)}
                </button>
              ))}
            </div>
            <div className="relative w-56">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                className="input-field pl-7 py-1 text-xs"
                placeholder="Filter frame, joint, or code..."
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
          </div>
        )}
      </div>

      {!activeRun && (
        <EmptyState
          icon={<Wrench size={20} />}
          title="No run selected"
          description="Select a completed processing run above to inspect candidate repairs and residuals."
        />
      )}

      {repairs.isLoading && activeRun && (
        <div className="card text-sm text-slate-500 dark:text-slate-400">Loading repair history...</div>
      )}
      {repairs.isError && (
        <div className="card text-sm text-red-600 dark:text-red-400">Failed to load repairs.</div>
      )}

      {data && data.repairs.length > 0 && (
        <div className="card-flat">
          <div className="panel-header">
            <div>
              <h2 className="font-semibold text-sm">
                Repair Log ({data.total.toLocaleString()} total records · {filteredRepairs.length} shown on page)
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn-secondary p-1.5"
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
              >
                <ChevronLeft size={14} />
              </button>
              <span className="text-xs mono-num text-slate-500">
                Page {page} / {totalPages}
              </span>
              <button
                type="button"
                className="btn-secondary p-1.5"
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Frame</th>
                  <th>Landmark</th>
                  <th>Method</th>
                  <th>Before (x, y, z)</th>
                  <th>After (x', y', z')</th>
                  <th>||Δ||</th>
                  <th>Residual</th>
                  <th>Reason Codes</th>
                  <th>2D</th>
                </tr>
              </thead>
              <tbody>
                {filteredRepairs.map((r, i) => {
                  const d = delta3D(r.x_raw, r.y_raw, r.z_raw, r.x_clean, r.y_clean, r.z_clean);
                  return (
                    <tr key={`${r.frame_id}-${r.landmark_id}-${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                      <td className="mono-num font-medium">#{r.frame_id}</td>
                      <td className="whitespace-nowrap">
                        <span className="mono-num text-slate-400 mr-1">#{r.landmark_id}</span>
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {formatLandmarkName(r.landmark_id)}
                        </span>
                      </td>
                      <td>
                        <span className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-medium ${methodBadgeClass(r.method)}`}>
                          {r.method}
                        </span>
                      </td>
                      <td className="mono-num text-slate-500 whitespace-nowrap">{fmtVec(r.x_raw, r.y_raw, r.z_raw)}</td>
                      <td className="mono-num text-blue-600 dark:text-blue-400 font-medium whitespace-nowrap">
                        {fmtVec(r.x_clean, r.y_clean, r.z_clean)}
                      </td>
                      <td className="mono-num whitespace-nowrap">
                        {d !== null ? d.toFixed(4) : r.method === 'abstain' ? '—' : 'Imputed'}
                      </td>
                      <td className="mono-num text-slate-500">
                        {r.residual !== null ? r.residual.toFixed(4) : '—'}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {r.reason_codes.length > 0 ? (
                            r.reason_codes.map(code => (
                              <span
                                key={code}
                                className={`px-1.5 py-0.5 rounded border font-mono text-[10px] ${
                                  REASON_METADATA[code]?.tone || 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                                }`}
                              >
                                {code}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-400">{r.rejection_reason || '—'}</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <Link
                          to={`/changes?run=${activeRun}&frame=${r.frame_id}`}
                          className="text-primary-600 dark:text-primary-400 hover:underline text-[11px] font-medium whitespace-nowrap"
                        >
                          Inspect
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {data && data.repairs.length === 0 && (
        <EmptyState
          icon={<Wrench size={20} />}
          title="No repairs needed"
          description="All landmarks in this run met reliability thresholds without triggering candidate reconstruction."
        />
      )}
    </div>
  );
}
