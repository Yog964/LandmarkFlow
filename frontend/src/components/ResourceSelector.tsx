import { useEffect, useState } from 'react';
import { useProjects, useDatasets, useAllRuns } from '../hooks/useApi';

export function DatasetPicker({
  value,
  onChange,
  label = 'Dataset',
}: {
  value: string;
  onChange: (datasetId: string) => void;
  label?: string;
}) {
  const projects = useProjects();
  const projectList = projects.data?.projects ?? [];
  const [projectId, setProjectId] = useState('');

  useEffect(() => {
    if (!projectId && projectList.length > 0) {
      setProjectId(projectList[0].id);
    }
  }, [projectId, projectList]);

  const datasets = useDatasets(projectId);
  const dsList = datasets.data?.datasets ?? [];

  return (
    <div className="flex flex-wrap gap-2 items-end">
      <div>
        <label className="label">Project</label>
        <select className="input-field w-48" value={projectId} onChange={e => setProjectId(e.target.value)}>
          <option value="">Select project...</option>
          {projectList.map(p => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label">{label}</label>
        <select className="input-field w-56" value={value} onChange={e => onChange(e.target.value)}>
          <option value="">Select dataset...</option>
          {dsList.map(d => (
            <option key={d.id} value={d.id}>
              {d.name} ({d.num_frames} frames)
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label">Or paste ID</label>
        <input
          className="input-field w-56 font-mono text-xs"
          placeholder="Dataset UUID"
          value={value}
          onChange={e => onChange(e.target.value)}
        />
      </div>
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
  const runs = useAllRuns(50);
  const runList = (runs.data?.runs ?? []).filter(r => !succeededOnly || r.status === 'succeeded');

  return (
    <div className="flex flex-wrap gap-2 items-end">
      <div>
        <label className="label">{label}</label>
        <select className="input-field w-72" value={value} onChange={e => onChange(e.target.value)}>
          <option value="">Select run...</option>
          {runList.map(r => (
            <option key={r.id} value={r.id}>
              {r.id.slice(0, 8)}... · {r.status} · {r.repairs_count} repairs ({new Date(r.created_at).toLocaleTimeString()})
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label">Or paste Run ID</label>
        <input
          className="input-field w-56 font-mono text-xs"
          placeholder="Run UUID"
          value={value}
          onChange={e => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}
