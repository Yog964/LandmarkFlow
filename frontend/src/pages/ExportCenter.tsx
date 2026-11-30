import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle,
  Download,
  FileArchive,
  FileCode,
  FileSpreadsheet,
  FileText,
  Loader2,
} from 'lucide-react';
import { useCreateExport, useDownloadExport, useExports, useRunReport } from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  downloadFeaturesCsv,
  downloadProcessedCsv,
  downloadRawCsv,
  extractErrorMessage,
} from '../api/client';
import { RunPicker } from '../components/ResourceSelector';
import { EmptyState, PageHeader, StatusPill } from '../components/StatusPill';

export default function ExportCenter() {
  const [searchParams] = useSearchParams();
  const { runId: wsRunId, datasetId } = useWorkspace();
  const [runId, setRunId] = useState(searchParams.get('run') || wsRunId || '');
  const exportsQuery = useExports(runId);
  const reportQuery = useRunReport(runId);
  const createExport = useCreateExport();
  const downloadExport = useDownloadExport();

  const handleExport = (format: string) => {
    if (!runId.trim()) return;
    createExport.mutate({ runId: runId.trim(), format });
  };

  const exports = exportsQuery.data?.exports ?? [];
  const report = reportQuery.data;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Export Center"
        description="Package verified .lfd archives, enhanced coordinate CSVs, derived biomechanical features, and HTML evaluation reports"
      />

      <div className="card space-y-4">
        <RunPicker value={runId} onChange={setRunId} />

        {report && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 px-3 py-2">
              <span className="text-slate-500 block">Frames × Landmarks</span>
              <span className="font-semibold mono-num">
                {report.total_frames} × {report.num_landmarks}
              </span>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 px-3 py-2">
              <span className="text-slate-500 block">Valid Before → After</span>
              <span className="font-semibold mono-num">
                {report.valid_before} → {report.valid_after}
              </span>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 px-3 py-2">
              <span className="text-slate-500 block">Repairs / Features</span>
              <span className="font-semibold mono-num">
                {report.repaired_count} / {report.features_count}
              </span>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 px-3 py-2">
              <span className="text-slate-500 block">Raw SHA-256</span>
              <span className="font-mono text-[11px] truncate block" title={report.raw_hash}>
                {report.raw_hash ? `${report.raw_hash.slice(0, 14)}…` : '—'}
              </span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          <button
            type="button"
            className="btn-primary justify-start px-4 py-3"
            onClick={() => handleExport('lfd')}
            disabled={!runId.trim() || createExport.isPending}
          >
            <FileArchive size={17} />
            <div className="text-left">
              <div className="text-xs font-semibold">Generate LFD Archive (.lfd)</div>
              <div className="text-[11px] opacity-80 font-normal">Raw + Enhanced + Features + Provenance</div>
            </div>
          </button>

          <button
            type="button"
            className="btn-secondary justify-start px-4 py-3"
            onClick={() => handleExport('csv')}
            disabled={!runId.trim() || createExport.isPending}
          >
            <FileText size={17} />
            <div className="text-left">
              <div className="text-xs font-semibold">Generate Enhanced CSV (.csv)</div>
              <div className="text-[11px] text-slate-400 font-normal">Full PRD §8 coordinate & quality schema</div>
            </div>
          </button>

          <button
            type="button"
            className="btn-secondary justify-start px-4 py-3"
            onClick={() => handleExport('report')}
            disabled={!runId.trim() || createExport.isPending}
          >
            <FileCode size={17} />
            <div className="text-left">
              <div className="text-xs font-semibold">Generate HTML Report (.html)</div>
              <div className="text-[11px] text-slate-400 font-normal">Standalone evaluation summary</div>
            </div>
          </button>
        </div>

        {(datasetId || runId) && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <span className="text-xs text-slate-500 mr-1">Direct CSV downloads:</span>
            {datasetId && (
              <button type="button" className="btn-ghost text-xs py-1 px-2" onClick={() => downloadRawCsv(datasetId)}>
                <FileSpreadsheet size={13} /> raw_landmarks.csv
              </button>
            )}
            {runId && (
              <>
                <button type="button" className="btn-ghost text-xs py-1 px-2" onClick={() => downloadProcessedCsv(runId)}>
                  <FileSpreadsheet size={13} /> processed_landmarks.csv
                </button>
                <button type="button" className="btn-ghost text-xs py-1 px-2" onClick={() => downloadFeaturesCsv(runId)}>
                  <FileSpreadsheet size={13} /> derived_features.csv
                </button>
              </>
            )}
          </div>
        )}

        {createExport.isPending && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 size={14} className="animate-spin" /> Packaging export artifact...
          </div>
        )}
        {createExport.isError && <p className="text-red-500 text-xs">{extractErrorMessage(createExport.error)}</p>}
      </div>

      {!runId && (
        <EmptyState
          icon={<Download size={20} />}
          title="No run selected"
          description="Select a succeeded run above to generate and download verified export packages."
        />
      )}

      {runId && (
        <div className="card-flat">
          <div className="panel-header">
            <h2 className="text-sm font-semibold">Generated Exports ({exports.length})</h2>
          </div>
          {exports.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400">
              No export artifacts generated for this run yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Format</th>
                    <th>Export ID</th>
                    <th>Status</th>
                    <th>Size</th>
                    <th>Created</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {exports.map(exp => (
                    <tr key={exp.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                      <td className="font-semibold uppercase text-xs flex items-center gap-1.5">
                        <CheckCircle size={14} className={exp.status === 'ready' ? 'text-emerald-500' : 'text-amber-500'} />
                        {exp.format}
                      </td>
                      <td className="mono-num text-slate-500">{exp.id.slice(0, 12)}…</td>
                      <td>
                        <StatusPill status={exp.status} />
                      </td>
                      <td className="mono-num">{(exp.file_size / 1024).toFixed(1)} KB</td>
                      <td className="mono-num text-slate-400">{new Date(exp.created_at).toLocaleString()}</td>
                      <td className="text-right">
                        <button
                          type="button"
                          className="btn-secondary text-xs py-1 px-2.5"
                          onClick={() => downloadExport.mutate(exp.id)}
                          disabled={exp.status !== 'ready' || downloadExport.isPending}
                        >
                          <Download size={13} /> Download
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
