import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Edit2, FolderOpen, Plus, Trash2, Upload } from 'lucide-react';
import { useCreateProject, useDeleteProject, useProjects, useUpdateProject } from '../hooks/useApi';
import { useWorkspace } from '../context/WorkspaceContext';
import { EmptyState, PageHeader } from '../components/StatusPill';
import type { Project } from '../types';

export default function Projects() {
  const navigate = useNavigate();
  const { projectId, setProjectId } = useWorkspace();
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
    createMut.mutate(
      { name: name.trim(), description: desc.trim() },
      {
        onSuccess: created => {
          setShowCreate(false);
          setName('');
          setDesc('');
          setProjectId(created.id);
        },
      },
    );
  };

  const handleUpdate = () => {
    if (!editing || !name.trim()) return;
    updateMut.mutate(
      { id: editing.id, name: name.trim(), description: desc.trim() },
      {
        onSuccess: () => {
          setEditing(null);
          setName('');
          setDesc('');
        },
      },
    );
  };

  const list = projects.data?.projects ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Projects"
        description="Organize datasets, processing runs, benchmarks, and exports into isolated workspaces"
        actions={
          <button
            type="button"
            className="btn-primary text-xs"
            onClick={() => {
              setName('');
              setDesc('');
              setShowCreate(true);
            }}
          >
            <Plus size={14} /> New Project
          </button>
        }
      />

      {projects.isLoading && <div className="card text-sm text-slate-400">Loading projects...</div>}
      {projects.isError && <div className="card text-sm text-red-500">Failed to load projects from backend.</div>}

      {!projects.isLoading && list.length === 0 && (
        <EmptyState
          icon={<FolderOpen size={20} />}
          title="No projects found"
          description="Create your first project workspace to upload videos or CSV landmark sequences."
        />
      )}

      {list.length > 0 && (
        <div className="card-flat">
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Description</th>
                  <th>Datasets</th>
                  <th>Runs</th>
                  <th>Created</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.map(p => {
                  const isActive = p.id === projectId;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => {
                        setProjectId(p.id);
                        navigate(`/import?project=${p.id}`);
                      }}
                      className={`cursor-pointer transition-colors ${
                        isActive ? 'bg-primary-50/60 dark:bg-primary-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
                      }`}
                    >
                      <td className="font-semibold text-slate-900 dark:text-slate-100">
                        <div className="flex items-center gap-2">
                          <span>{p.name}</span>
                          {isActive && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-primary-100 text-primary-700 dark:bg-primary-900/60 dark:text-primary-300">
                              Active
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="text-slate-500 dark:text-slate-400 max-w-md truncate">
                        {p.description || '—'}
                      </td>
                      <td className="mono-num">{p.dataset_count}</td>
                      <td className="mono-num">{p.run_count}</td>
                      <td className="mono-num text-slate-400">{new Date(p.created_at).toLocaleDateString()}</td>
                      <td className="text-right">
                        <div className="inline-flex items-center gap-1" onClick={e => e.stopPropagation()}>
                          <button
                            type="button"
                            className="btn-ghost text-xs px-2 py-1"
                            onClick={() => {
                              setProjectId(p.id);
                              navigate(`/import?project=${p.id}`);
                            }}
                          >
                            <Upload size={13} /> Import
                          </button>
                          <button
                            type="button"
                            title="Rename project"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-primary-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                            onClick={() => {
                              setEditing(p);
                              setName(p.name);
                              setDesc(p.description);
                            }}
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            type="button"
                            title="Delete project"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                            onClick={() => setDeleting(p)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create modal */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setShowCreate(false)}>
          <div className="card w-full max-w-md space-y-4" onClick={e => e.stopPropagation()}>
            <h2 className="text-base font-semibold">Create Project</h2>
            <div className="space-y-3">
              <div>
                <label className="label">Name</label>
                <input
                  className="input-field"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="Motion Quality Study"
                  autoFocus
                />
              </div>
              <div>
                <label className="label">Description</label>
                <textarea
                  className="input-field"
                  rows={3}
                  value={desc}
                  onChange={e => setDesc(e.target.value)}
                  placeholder="Optional project notes"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
              <button type="button" className="btn-primary" onClick={handleCreate} disabled={createMut.isPending || !name.trim()}>
                {createMut.isPending ? 'Creating...' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit modal */}
      {editing && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setEditing(null)}>
          <div className="card w-full max-w-md space-y-4" onClick={e => e.stopPropagation()}>
            <h2 className="text-base font-semibold">Edit Project</h2>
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
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
              <button type="button" className="btn-primary" onClick={handleUpdate} disabled={updateMut.isPending || !name.trim()}>
                {updateMut.isPending ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation modal */}
      {deleting && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setDeleting(null)}>
          <div className="card w-full max-w-md space-y-4" onClick={e => e.stopPropagation()}>
            <h2 className="text-base font-semibold text-red-600 dark:text-red-400">Confirm Deletion</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Delete project <strong>{deleting.name}</strong> and all of its datasets, runs, and exports? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setDeleting(null)}>Cancel</button>
              <button
                type="button"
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
    </div>
  );
}
