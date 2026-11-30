import { useEffect, useRef } from 'react';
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
export const useFrames = (datasetId: string, start = 0, limit = 5000, space = 'image_normalized') =>
  useQuery({
    queryKey: ['frames', datasetId, start, limit, space],
    queryFn: () => api.getFrames(datasetId, start, limit, space),
    enabled: !!datasetId,
  });
export const useUploadDataset = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      projectId,
      file,
      onProgress,
      autoProcess = true,
      configJson = '{}',
    }: {
      projectId: string;
      file: File;
      onProgress?: (p: number) => void;
      autoProcess?: boolean;
      configJson?: string;
    }) => api.uploadDataset(projectId, file, onProgress, autoProcess, configJson),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['datasets', v.projectId] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['runs'] });
    },
  });
};

// Runs
export const useAllRuns = (limit = 50) =>
  useQuery({
    queryKey: ['runs', 'all', limit],
    queryFn: () => api.listAllRuns(limit),
    refetchInterval: (query) => {
      const list = query.state.data?.runs;
      return list?.some(r => r.status === 'queued' || r.status === 'running') ? 1000 : false;
    },
  });
export const useDatasetRuns = (datasetId: string) =>
  useQuery({
    queryKey: ['runs', 'dataset', datasetId],
    queryFn: () => api.listDatasetRuns(datasetId),
    enabled: !!datasetId,
    refetchInterval: (query) => {
      const list = query.state.data?.runs;
      return list?.some(r => r.status === 'queued' || r.status === 'running') ? 1000 : false;
    },
  });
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
export const useRun = (id: string) => {
  const qc = useQueryClient();
  const prevStatusRef = useRef<string | undefined>(undefined);
  const query = useQuery({
    queryKey: ['run', id],
    queryFn: () => api.getRun(id),
    enabled: !!id,
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === 'queued' || s === 'running' ? 500 : false;
    },
  });
  useEffect(() => {
    const s = query.data?.status;
    if (
      prevStatusRef.current &&
      prevStatusRef.current !== s &&
      (s === 'succeeded' || s === 'failed' || s === 'cancelled')
    ) {
      qc.invalidateQueries({ queryKey: ['runs'] });
      qc.invalidateQueries({ queryKey: ['datasets'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
    }
    prevStatusRef.current = s;
  }, [query.data?.status, qc]);
  return query;
};
export const useRunFrames = (runId: string, start = 0, limit = 5000) =>
  useQuery({
    queryKey: ['run-frames', runId, start, limit],
    queryFn: () => api.getRunFrames(runId, start, limit),
    enabled: !!runId,
  });
export const useQuality = (runId: string) =>
  useQuery({ queryKey: ['quality', runId], queryFn: () => api.getQuality(runId), enabled: !!runId });
export const useRepairs = (runId: string, page = 1, pageSize = 50) =>
  useQuery({ queryKey: ['repairs', runId, page, pageSize], queryFn: () => api.getRepairs(runId, page, pageSize), enabled: !!runId });
export const useFeatures = (runId: string, featureId?: string) =>
  useQuery({
    queryKey: ['features', runId, featureId],
    queryFn: () => api.getFeatures(runId, featureId),
    enabled: !!runId,
  });
export const useRunReport = (runId: string) =>
  useQuery({
    queryKey: ['run-report', runId],
    queryFn: () => api.getRunReport(runId),
    enabled: !!runId,
  });
export const useCompareFrames = (runId: string, start = 0, limit = 5000) =>
  useQuery({
    queryKey: ['compare-frames', runId, start, limit],
    queryFn: () => api.getCompareFrames(runId, start, limit),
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
