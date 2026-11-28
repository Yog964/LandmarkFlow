import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useExports, useCreateExport, useDownloadExport } from '../hooks/useApi';
import { extractErrorMessage } from '../api/client';
import { RunPicker } from '../components/ResourceSelector';
import { Download, FileArchive, FileText, FileCode, Loader2, CheckCircle } from 'lucide-react';

export default function ExportCenter() {
  const [searchParams] = useSearchParams();
  const [runId, setRunId] = useState(searchParams.get('run') || '');
  const exportsQuery = useExports(runId);
  const createExport = useCreateExport();
  const downloadExport = useDownloadExport();

  const handleExport = (format: string) => {
    if (!runId.trim()) return;
    createExport.mutate({ runId: runId.trim(), format });
  };

  const exports = exportsQuery.data?.exports ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Export Center</h1>
        <p className="text-gray-500 text-sm mt-1">Generate and download verified LFD archives, enhanced CSVs, and HTML evaluation reports</p>
      </div>

      <div className="card space-y-4 max-w-3xl">
        <RunPicker value={runId} onChange={setRunId} />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
          <button className="btn-primary flex items-center justify-center gap-2" onClick={() => handleExport('lfd')} disabled={!runId.trim() || createExport.isPending}>
            <FileArchive size={16} /> Export LFD (.lfd)
          </button>
          <button className="btn-secondary flex items-center justify-center gap-2" onClick={() => handleExport('csv')} disabled={!runId.trim() || createExport.isPending}>
            <FileText size={16} /> Export CSV (.csv)
          </button>
          <button className="btn-secondary flex items-center justify-center gap-2" onClick={() => handleExport('report')} disabled={!runId.trim() || createExport.isPending}>
            <FileCode size={16} /> HTML Report (.html)
          </button>
        </div>

        {createExport.isPending && (
          <div className="flex items-center gap-2 text-sm text-gray-400">
            <Loader2 size={14} className="animate-spin" /> Generating export...
          </div>
        )}
        {createExport.isError && (
          <p className="text-danger-500 text-sm">{extractErrorMessage(createExport.error)}</p>
        )}
      </div>

      {/* Export list */}
      {runId && (
        <div className="card max-w-3xl">
          <h2 className="font-semibold mb-4">Generated Exports ({exports.length})</h2>
          {exports.length === 0 ? (
            <p className="text-gray-400 text-sm">No exports created for this run yet.</p>
          ) : (
            <div className="space-y-2">
              {exports.map(exp => (
                <div key={exp.id} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-700/30 rounded-lg">
                  <div className="flex items-center gap-3">
                    <CheckCircle size={16} className={exp.status === 'ready' ? 'text-green-500' : 'text-yellow-500'} />
                    <div>
                      <p className="text-sm font-medium">{exp.format.toUpperCase()} Export</p>
                      <p className="text-xs text-gray-400">
                        {exp.id.slice(0, 12)}... · {(exp.file_size / 1024).toFixed(1)} KB · {new Date(exp.created_at).toLocaleString()}
                      </p>
                    </div>
                  </div>
                  <button
                    className="btn-secondary flex items-center gap-1 text-xs"
                    onClick={() => downloadExport.mutate(exp.id)}
                    disabled={exp.status !== 'ready' || downloadExport.isPending}
                  >
                    <Download size={14} /> Download
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
