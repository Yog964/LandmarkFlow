import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useProjects, useDatasets, useDatasetRuns } from '../hooks/useApi';
import type { Dataset, Project, Run } from '../types';

interface WorkspaceContextValue {
  projectId: string;
  setProjectId: (id: string) => void;
  datasetId: string;
  setDatasetId: (id: string) => void;
  runId: string;
  setRunId: (id: string) => void;
  projects: Project[];
  datasets: Dataset[];
  runs: Run[];
  activeProject: Project | null;
  activeDataset: Dataset | null;
  activeRun: Run | null;
  selectDatasetAndRun: (dsId: string, rId?: string, projId?: string) => void;
  isDark: boolean;
  setIsDark: (dark: boolean) => void;
  toggleDark: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [projectId, setProjectIdState] = useState<string>(() => localStorage.getItem('lf-project-id') || '');
  const [datasetId, setDatasetIdState] = useState<string>(() => localStorage.getItem('lf-dataset-id') || '');
  const [runId, setRunIdState] = useState<string>(() => localStorage.getItem('lf-run-id') || '');
  const [isDark, setIsDarkState] = useState<boolean>(() => {
    const stored = localStorage.getItem('lf-dark');
    return stored ? stored === 'true' : false;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem('lf-dark', String(isDark));
  }, [isDark]);

  const setIsDark = (dark: boolean) => setIsDarkState(dark);
  const toggleDark = () => setIsDarkState(prev => !prev);

  const projectsQuery = useProjects();
  const projects = projectsQuery.data?.projects ?? [];

  const setProjectId = (id: string) => {
    setProjectIdState(id);
    localStorage.setItem('lf-project-id', id);
  };

  const setDatasetId = (id: string) => {
    setDatasetIdState(id);
    localStorage.setItem('lf-dataset-id', id);
  };

  const setRunId = (id: string) => {
    setRunIdState(id);
    localStorage.setItem('lf-run-id', id);
  };

  // Auto-select richest project (with datasets/runs) if none selected or stale
  useEffect(() => {
    if (projects.length === 0) return;
    if (!projectId || !projects.some(p => p.id === projectId)) {
      const withRuns = projects.find(p => p.run_count > 0);
      const withDatasets = projects.find(p => p.dataset_count > 0);
      setProjectId((withRuns || withDatasets || projects[0]).id);
    }
  }, [projects, projectId]);

  const datasetsQuery = useDatasets(projectId);
  const datasets = datasetsQuery.data?.datasets ?? [];

  // Auto-select latest dataset with a succeeded run (or latest dataset) in active project
  useEffect(() => {
    if (!projectId || datasetsQuery.isLoading) return;
    if (datasets.length === 0) {
      if (datasetId) setDatasetId('');
      return;
    }
    if (!datasetId || !datasets.some(d => d.id === datasetId)) {
      const processedDs = datasets.find(d => d.latest_run_status === 'succeeded');
      setDatasetId((processedDs || datasets[0]).id);
    }
  }, [projectId, datasets, datasetsQuery.isLoading, datasetId]);

  const runsQuery = useDatasetRuns(datasetId);
  const runs = runsQuery.data?.runs ?? [];

  // Auto-select latest succeeded run (or latest run) for active dataset
  useEffect(() => {
    if (!datasetId) {
      if (runId) setRunId('');
      return;
    }
    if (runsQuery.isLoading) return;
    if (runs.length === 0) {
      if (runId) setRunId('');
      return;
    }
    if (!runId || !runs.some(r => r.id === runId)) {
      const succeeded = runs.find(r => r.status === 'succeeded');
      setRunId((succeeded || runs[0]).id);
    }
  }, [datasetId, runs, runsQuery.isLoading, runId]);

  const selectDatasetAndRun = (dsId: string, rId?: string, projId?: string) => {
    if (projId) setProjectId(projId);
    setDatasetId(dsId);
    if (rId !== undefined) {
      setRunId(rId);
    } else {
      setRunId('');
    }
  };

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      projectId,
      setProjectId,
      datasetId,
      setDatasetId,
      runId,
      setRunId,
      projects,
      datasets,
      runs,
      activeProject: projects.find(p => p.id === projectId) ?? null,
      activeDataset: datasets.find(d => d.id === datasetId) ?? null,
      activeRun: runs.find(r => r.id === runId) ?? null,
      selectDatasetAndRun,
      isDark,
      setIsDark,
      toggleDark,
    }),
    [projectId, datasetId, runId, projects, datasets, runs, isDark],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within WorkspaceProvider');
  }
  return ctx;
}
