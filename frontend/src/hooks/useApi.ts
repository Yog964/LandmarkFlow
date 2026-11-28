import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import * as api from '../api/client';

// Health
export const useHealth = () => useQuery({ queryKey: ['health'], queryFn: api.getHealth });

// Projects
export const useProjects = () => useQuery({ queryKey: ['projects'], queryFn: api.listProjects });
export const useProject = (id: string) =>
  useQuery({ queryKey: ['project', id], queryFn: () => api.getProject(id), enabled: !!id });

export const useCreateProject = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { name: string; description: string }) => api.createProject(data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] }),
  });
};
export const useUpdateProject = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: { id: string; name?: string; description?: string }) => api.updateProject(id, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] }),
  });
};
export const useDeleteProject = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteProject(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] }),
  });
};

// Datasets
export const useDatasets = (projectId: string) =>
  useQuery({ queryKey: ['datasets', projectId], queryFn: () => api.listDatasets(projectId), enabled: !!projectId });
export const useDataset = (id: string) =>
  useQuery({ queryKey: ['dataset', id], queryFn: () => api.getDataset(id), enabled: !!id });
export const useFrames = (datasetId: string, start = 0, limit = 100, space = 'image_normalized') =>
  useQuery({
    queryKey: ['frames', datasetId, start, limit, space],
    queryFn: () => api.getFrames(datasetId, start, limit, space),
    enabled: !!datasetId,
  });
export const useUploadDataset = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, file, onProgress }: { projectId: string; file: File; onProgress?: (p: number) => void }) =>
      api.uploadDataset(projectId, file, onProgress),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['datasets', v.projectId] });
      qc.invalidateQueries({ queryKey: ['projects'] });
    },
  });
};

// Runs
export const useAllRuns = (limit = 50) =>
  useQuery({ queryKey: ['runs', 'all', limit], queryFn: () => api.listAllRuns(limit) });
export const useDatasetRuns = (datasetId: string) =>
  useQuery({ queryKey: ['runs', 'dataset', datasetId], queryFn: () => api.listDatasetRuns(datasetId), enabled: !!datasetId });
export const useCreateRun = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ datasetId, config }: { datasetId: string; config?: Record<string, unknown> }) =>
      api.createRun(datasetId, config),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['runs'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
    },
  });
};
export const useRun = (id: string) =>
  useQuery({
    queryKey: ['run', id],
    queryFn: () => api.getRun(id),
    enabled: !!id,
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      return s === 'queued' || s === 'running' ? 500 : false;
    },
  });
export const useRunFrames = (runId: string, start = 0, limit = 100) =>
  useQuery({
    queryKey: ['run-frames', runId, start, limit],
    queryFn: () => api.getRunFrames(runId, start, limit),
    enabled: !!runId,
  });
export const useQuality = (runId: string) =>
  useQuery({ queryKey: ['quality', runId], queryFn: () => api.getQuality(runId), enabled: !!runId });
export const useRepairs = (runId: string, page = 1) =>
  useQuery({ queryKey: ['repairs', runId, page], queryFn: () => api.getRepairs(runId, page), enabled: !!runId });
export const useFeatures = (runId: string, featureId?: string) =>
  useQuery({
    queryKey: ['features', runId, featureId],
    queryFn: () => api.getFeatures(runId, featureId),
    enabled: !!runId,
  });

// Benchmarks
export const useCreateBenchmark = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      datasetId,
      ...body
    }: {
      datasetId: string;
      corruption_configs: Record<string, unknown>[];
      methods: string[];
      seeds: number[];
    }) => api.createBenchmark(datasetId, body),
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: ['benchmarks', v.datasetId] }),
  });
};
export const useDatasetBenchmarks = (datasetId: string) =>
  useQuery({ queryKey: ['benchmarks', datasetId], queryFn: () => api.listBenchmarks(datasetId), enabled: !!datasetId });
export const useBenchmark = (id: string) =>
  useQuery({
    queryKey: ['benchmark', id],
    queryFn: () => api.getBenchmark(id),
    enabled: !!id,
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      return s === 'queued' || s === 'running' ? 500 : false;
    },
  });

// Jobs
export const useJob = (id: string) =>
  useQuery({
    queryKey: ['job', id],
    queryFn: () => api.getJob(id),
    enabled: !!id,
    refetchInterval: (query) => {
      const s = query.state.data?.status;
      return s === 'queued' || s === 'running' ? 500 : false;
    },
  });
export const useCancelJob = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.cancelJob(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['runs'] });
      qc.invalidateQueries({ queryKey: ['run'] });
      qc.invalidateQueries({ queryKey: ['job'] });
    },
  });
};

// Exports
export const useExports = (runId: string) =>
  useQuery({ queryKey: ['exports', runId], queryFn: () => api.listExports(runId), enabled: !!runId });
export const useCreateExport = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ runId, format }: { runId: string; format: string }) => api.createExport(runId, format),
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: ['exports', v.runId] }),
  });
};
export const useDownloadExport = () =>
  useMutation({ mutationFn: (exportId: string) => api.downloadExport(exportId) });
