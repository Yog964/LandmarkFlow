import { useEffect, useState } from 'react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useAllRuns } from '../hooks/useApi';
import { KeyRound } from 'lucide-react';

export function WorkspaceSelector({
  showRun = true,
  succeededOnly = true,
}: {
  showRun?: boolean;
  succeededOnly?: boolean;
}) {
  const {
    projectId,
    setProjectId,
    datasetId,
    setDatasetId,
    runId,
    setRunId,
    projects,
    datasets,
    runs,
  } = useWorkspace();

  const visibleRuns = succeededOnly ? runs.filter(r => r.status === 'succeeded') : runs;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
      <div>
        <label className="label">Project</label>
        <select
          className="input-field"
          value={projectId}
          onChange={e => setProjectId(e.target.value)}
        >
          <option value="">Select project...</option>
          {projects.map(p => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.dataset_count} ds)
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label">Dataset (Raw Source)</label>
        <select
          className="input-field"
          value={datasetId}
          onChange={e => setDatasetId(e.target.value)}
        >
          <option value="">Select dataset...</option>
          {datasets.map(d => (
            <option key={d.id} value={d.id}>
              {d.name} · {d.num_frames}f {d.fps ? `(${d.fps.toFixed(0)} fps)` : ''}
            </option>
          ))}
        </select>
      </div>
      {showRun && (
        <div>
          <label className="label">Processed Run</label>
          <select
            className="input-field"
            value={runId}
            onChange={e => setRunId(e.target.value)}
          >
            <option value="">{visibleRuns.length === 0 ? 'No processed runs yet' : 'Select run...'}</option>
            {visibleRuns.map((r, idx) => (
              <option key={r.id} value={r.id}>
                {idx === 0 ? 'Latest · ' : ''}{r.id.slice(0, 8)} · {r.status} · {r.repairs_count} repairs
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

export function DatasetPicker({
  value,
  onChange,
  label = 'Dataset',
}: {
  value: string;
  onChange: (datasetId: string) => void;
  label?: string;
}) {
  const { projectId, setProjectId, datasetId, setDatasetId, projects, datasets } = useWorkspace();
  const [showIdInput, setShowIdInput] = useState(false);

  useEffect(() => {
    if (!value && datasetId) {
      onChange(datasetId);
    }
  }, [value, datasetId, onChange]);

  const handleDatasetChange = (id: string) => {
    setDatasetId(id);
    onChange(id);
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
        <div>
          <label className="label">Project</label>
          <select className="input-field" value={projectId} onChange={e => setProjectId(e.target.value)}>
            <option value="">Select project...</option>
            {projects.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="label mb-0">{label}</label>
            <button
              type="button"
              onClick={() => setShowIdInput(s => !s)}
              className="text-[11px] text-slate-400 hover:text-primary-600 flex items-center gap-1"
            >
              <KeyRound size={11} /> {showIdInput ? 'Hide UUID' : 'Paste UUID'}
            </button>
          </div>
          <select className="input-field" value={value || datasetId} onChange={e => handleDatasetChange(e.target.value)}>
            <option value="">Select dataset...</option>
            {datasets.map(d => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.num_frames} frames)
              </option>
            ))}
          </select>
        </div>
      </div>
      {showIdInput && (
        <div>
          <input
            className="input-field font-mono text-xs"
            placeholder="Paste Dataset UUID..."
            value={value}
            onChange={e => handleDatasetChange(e.target.value)}
          />
        </div>
      )}
    </div>
  );
}

export function RunPicker({
  value,
  onChange,
  succeededOnly = true,
  label = 'Processing Run',
}: {
  value: string;
  onChange: (runId: string) => void;
  succeededOnly?: boolean;
  label?: string;
}) {
  const {
    projectId,
    setProjectId,
    datasetId,
    setDatasetId,
    runId,
    setRunId,
    projects,
    datasets,
    runs: datasetRuns,
  } = useWorkspace();
  const allRuns = useAllRuns(50);
  const [showIdInput, setShowIdInput] = useState(false);

  const sourceRuns = datasetId ? datasetRuns : (allRuns.data?.runs ?? []);
  const runList = sourceRuns.filter(r => !succeededOnly || r.status === 'succeeded');

  useEffect(() => {
    if (runId && (!value || !runList.some(r => r.id === value))) {
      if (runList.some(r => r.id === runId)) {
        onChange(runId);
      }
    }
  }, [value, runId, runList, onChange]);

  const handleRunChange = (id: string) => {
    setRunId(id);
    onChange(id);
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        <div>
          <label className="label">Project</label>
          <select className="input-field" value={projectId} onChange={e => setProjectId(e.target.value)}>
            <option value="">Select project...</option>
            {projects.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Dataset</label>
          <select className="input-field" value={datasetId} onChange={e => setDatasetId(e.target.value)}>
            <option value="">All datasets</option>
            {datasets.map(d => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.num_frames}f)
              </option>
            ))}
          </select>
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="label mb-0">{label}</label>
            <button
              type="button"
              onClick={() => setShowIdInput(s => !s)}
              className="text-[11px] text-slate-400 hover:text-primary-600 flex items-center gap-1"
            >
              <KeyRound size={11} /> {showIdInput ? 'Hide UUID' : 'Paste UUID'}
            </button>
          </div>
          <select className="input-field" value={value || runId} onChange={e => handleRunChange(e.target.value)}>
            <option value="">{runList.length === 0 ? 'No runs available' : 'Select run...'}</option>
            {runList.map((r, idx) => (
              <option key={r.id} value={r.id}>
                {idx === 0 ? 'Latest · ' : ''}{r.id.slice(0, 8)} · {r.status} · {r.repairs_count} repairs
              </option>
            ))}
          </select>
        </div>
      </div>
      {showIdInput && (
        <div>
          <input
            className="input-field font-mono text-xs"
            placeholder="Paste Run UUID..."
            value={value}
            onChange={e => handleRunChange(e.target.value)}
          />
        </div>
      )}
    </div>
  );
}
