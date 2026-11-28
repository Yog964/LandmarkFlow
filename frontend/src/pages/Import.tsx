import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useProjects, useUploadDataset, useDatasets } from '../hooks/useApi';
import { extractErrorMessage } from '../api/client';
import { Upload as UploadIcon, FileUp, CheckCircle, AlertCircle, Play, Eye } from 'lucide-react';

export default function Import() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const preselectedProject = searchParams.get('project') || '';
  const [projectId, setProjectId] = useState(preselectedProject);
  const [file, setFile] = useState<File | null>(null);
  const [uploadPct, setUploadPct] = useState(0);

  const projects = useProjects();
  const datasets = useDatasets(projectId);
  const upload = useUploadDataset();

  useEffect(() => {
    if (!projectId && projects.data?.projects.length) {
      setProjectId(projects.data.projects[0].id);
    }
  }, [projectId, projects.data]);

  const handleUpload = () => {
    if (!projectId || !file) return;
    setUploadPct(0);
    upload.mutate({ projectId, file, onProgress: setUploadPct });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Import Data</h1>
        <p className="text-gray-500 text-sm mt-1">Upload CSV landmark files, LFD archives, or MP4/AVI/MOV videos</p>
      </div>

      <div className="card max-w-xl">
        {/* Project selector */}
        <div className="mb-4">
          <label className="label">Project</label>
          <select className="input-field" value={projectId} onChange={e => setProjectId(e.target.value)}>
            <option value="">Select a project...</option>
            {(projects.data?.projects ?? []).map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>

        {/* File upload */}
        <div className="mb-4">
          <label className="label">File (.csv, .lfd, .mp4, .avi, .mov)</label>
          <div
            className="border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg p-8 text-center cursor-pointer hover:border-primary-400 transition"
            onClick={() => document.getElementById('file-input')?.click()}
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) setFile(f); }}
          >
            <FileUp className="mx-auto text-gray-400 mb-2" size={32} />
            <p className="text-sm text-gray-500">{file ? file.name : 'Click or drop a CSV / LFD / MP4 file'}</p>
            {file && <p className="text-xs text-gray-400 mt-1">{(file.size / 1024).toFixed(1)} KB</p>}
          </div>
          <input
            id="file-input"
            type="file"
            className="hidden"
            accept=".csv,.mp4,.avi,.mov,.lfd"
            onChange={e => { const f = e.target.files?.[0]; if (f) setFile(f); }}
          />
        </div>

        {upload.isPending && (
          <div className="mb-4">
            <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
              <div className="bg-primary-600 h-2 rounded-full transition-all" style={{ width: `${uploadPct}%` }} />
            </div>
            <p className="text-xs text-gray-400 mt-1 text-right">{uploadPct}% uploaded — extracting & validating...</p>
          </div>
        )}

        <button
          className="btn-primary w-full flex items-center justify-center gap-2"
          onClick={handleUpload}
          disabled={!projectId || !file || upload.isPending}
        >
          <UploadIcon size={16} />
          {upload.isPending ? 'Uploading & Validating...' : 'Upload & Validate'}
        </button>

        {upload.isSuccess && (
          <div className="mt-4 p-3 bg-green-50 dark:bg-green-900/20 rounded-lg flex items-center justify-between gap-2 text-green-700 dark:text-green-400 text-sm">
            <div className="flex items-center gap-2">
              <CheckCircle size={16} />
              <span>Imported <strong>{upload.data.name}</strong> — {upload.data.num_frames} frames</span>
            </div>
            <button className="btn-primary text-xs py-1 px-2" onClick={() => navigate(`/processing?dataset=${upload.data.id}`)}>
              Process
            </button>
          </div>
        )}
        {upload.isError && (
          <div className="mt-4 p-3 bg-red-50 dark:bg-red-900/20 rounded-lg flex items-center gap-2 text-danger-500 text-sm">
            <AlertCircle size={16} />
            <span>{extractErrorMessage(upload.error)}</span>
          </div>
        )}
      </div>

      {/* Existing datasets */}
      {projectId && datasets.data && datasets.data.datasets.length > 0 && (
        <div className="card">
          <h2 className="text-lg font-semibold mb-3">Datasets in Project</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b dark:border-gray-700 text-left text-gray-500">
                  <th className="pb-2">Name</th>
                  <th className="pb-2">Type</th>
                  <th className="pb-2">Frames</th>
                  <th className="pb-2">FPS</th>
                  <th className="pb-2">SHA-256 (prefix)</th>
                  <th className="pb-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {datasets.data.datasets.map(d => (
                  <tr key={d.id} className="border-b dark:border-gray-700/50">
                    <td className="py-2 font-medium">{d.name}</td>
                    <td className="py-2">{d.source_type}</td>
                    <td className="py-2">{d.num_frames}</td>
                    <td className="py-2">{d.fps?.toFixed(1) ?? '—'}</td>
                    <td className="py-2 font-mono text-xs text-gray-400">{d.source_hash.slice(0, 12)}...</td>
                    <td className="py-2 flex gap-2">
                      <button
                        className="btn-secondary text-xs py-1 px-2 flex items-center gap-1"
                        onClick={() => navigate(`/explorer?dataset=${d.id}`)}
                      >
                        <Eye size={12} /> Explore
                      </button>
                      <button
                        className="btn-primary text-xs py-1 px-2 flex items-center gap-1"
                        onClick={() => navigate(`/processing?dataset=${d.id}`)}
                      >
                        <Play size={12} /> Process
                      </button>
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
