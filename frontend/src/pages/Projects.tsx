import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProjects, useCreateProject, useUpdateProject, useDeleteProject } from '../hooks/useApi';
import { Plus, Trash2, Edit2, ChevronRight } from 'lucide-react';
import type { Project } from '../types';

export default function Projects() {
  const navigate = useNavigate();
  const projects = useProjects();
  const createMut = useCreateProject();
  const updateMut = useUpdateProject();
  const deleteMut = useDeleteProject();

  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState<Project | null>(null);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');

  const handleCreate = () => {
    if (!name.trim()) return;
    createMut.mutate({ name: name.trim(), description: desc.trim() }, {
      onSuccess: () => { setShowCreate(false); setName(''); setDesc(''); },
    });
  };

  const handleUpdate = () => {
    if (!editing || !name.trim()) return;
    updateMut.mutate({ id: editing.id, name: name.trim(), description: desc.trim() }, {
      onSuccess: () => { setEditing(null); setName(''); setDesc(''); },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Projects</h1>
          <p className="text-gray-500 text-sm mt-1">Manage your landmark analysis projects</p>
        </div>
        <button className="btn-primary flex items-center gap-2" onClick={() => { setName(''); setDesc(''); setShowCreate(true); }}>
          <Plus size={16} /> New Project
        </button>
      </div>

      {/* Create modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowCreate(false)}>
          <div className="card w-full max-w-md" onClick={e => e.stopPropagation()}>
            <h2 className="text-lg font-semibold mb-4">Create Project</h2>
            <div className="space-y-3">
              <div>
                <label className="label">Name</label>
                <input className="input-field" value={name} onChange={e => setName(e.target.value)} placeholder="My Project" autoFocus />
              </div>
              <div>
                <label className="label">Description</label>
                <textarea className="input-field" rows={3} value={desc} onChange={e => setDesc(e.target.value)} placeholder="Optional description" />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button className="btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
              <button className="btn-primary" onClick={handleCreate} disabled={createMut.isPending || !name.trim()}>
                {createMut.isPending ? 'Creating...' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename / Edit modal */}
      {editing && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setEditing(null)}>
          <div className="card w-full max-w-md" onClick={e => e.stopPropagation()}>
            <h2 className="text-lg font-semibold mb-4">Rename / Edit Project</h2>
            <div className="space-y-3">
              <div>
                <label className="label">Name</label>
                <input className="input-field" value={name} onChange={e => setName(e.target.value)} autoFocus />
              </div>
              <div>
                <label className="label">Description</label>
                <textarea className="input-field" rows={3} value={desc} onChange={e => setDesc(e.target.value)} />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
              <button className="btn-primary" onClick={handleUpdate} disabled={updateMut.isPending || !name.trim()}>
                {updateMut.isPending ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm delete modal (FR01: deletion requires confirmation) */}
      {deleting && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setDeleting(null)}>
          <div className="card w-full max-w-md" onClick={e => e.stopPropagation()}>
            <h2 className="text-lg font-semibold mb-2 text-danger-500">Confirm Deletion</h2>
            <p className="text-sm text-gray-500 dark:text-gray-300">
              Delete project <strong>{deleting.name}</strong> and all of its datasets, runs, and exports? This cannot be undone.
            </p>
            <div className="flex justify-end gap-2 mt-5">
              <button className="btn-secondary" onClick={() => setDeleting(null)}>Cancel</button>
              <button
                className="btn-danger"
                onClick={() => deleteMut.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
                disabled={deleteMut.isPending}
              >
                {deleteMut.isPending ? 'Deleting...' : 'Delete Project'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Project list */}
      {projects.isLoading && <p className="text-gray-400">Loading...</p>}
      {projects.isError && <p className="text-danger-500">Failed to load. Is the backend running at :8000?</p>}
      {!projects.isLoading && (projects.data?.projects ?? []).length === 0 && (
        <div className="card text-center text-gray-400 text-sm">No projects found. Click "New Project" to begin.</div>
      )}
      <div className="grid gap-3">
        {(projects.data?.projects ?? []).map(p => (
          <div
            key={p.id}
            className="card flex items-center justify-between hover:border-primary-400 transition cursor-pointer"
            onClick={() => navigate(`/import?project=${p.id}`)}
          >
            <div>
              <h3 className="font-semibold">{p.name}</h3>
              <p className="text-sm text-gray-500">{p.description || 'No description'}</p>
              <p className="text-xs text-gray-400 mt-1">
                {p.dataset_count} datasets · {p.run_count} runs · Created {new Date(p.created_at).toLocaleDateString()}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                title="Rename project"
                className="p-2 text-gray-400 hover:text-primary-500 transition"
                onClick={e => {
                  e.stopPropagation();
                  setEditing(p);
                  setName(p.name);
                  setDesc(p.description);
                }}
              >
                <Edit2 size={16} />
              </button>
              <button
                title="Delete project"
                className="p-2 text-gray-400 hover:text-danger-500 transition"
                onClick={e => { e.stopPropagation(); setDeleting(p); }}
              >
                <Trash2 size={16} />
              </button>
              <ChevronRight size={18} className="text-gray-400" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
