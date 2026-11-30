import axios from 'axios';
import type {
  Health, Project, ProjectListResponse,
  Dataset, DatasetListResponse, FrameListResponse,
  Run, RunListResponse, QualitySummary, RepairListResponse, FeatureListResponse,
  Job, Benchmark, BenchmarkListResponse, ExportRecord, ExportListResponse,
  ProcessingReport, CompareFrameListResponse,
} from '../types';

const api = axios.create({ baseURL: '/api/v1' });

export function extractErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const detail = err.response?.data?.detail || err.response?.data?.message;
    if (typeof detail === 'string') return detail;
    if (detail) return JSON.stringify(detail);
  }
  return err instanceof Error ? err.message : String(err);
}

// Health
export const getHealth = () => api.get<Health>('/health').then(r => r.data);

// Projects
export const listProjects = () => api.get<ProjectListResponse>('/projects').then(r => r.data);
export const createProject = (data: { name: string; description: string }) =>
  api.post<Project>('/projects', data).then(r => r.data);
export const getProject = (id: string) => api.get<Project>(`/projects/${id}`).then(r => r.data);
export const updateProject = (id: string, data: { name?: string; description?: string }) =>
  api.patch<Project>(`/projects/${id}`, data).then(r => r.data);
export const deleteProject = (id: string) => api.delete(`/projects/${id}`);

// Datasets
export const uploadDataset = (
  projectId: string,
  file: File,
  onProgress?: (pct: number) => void,
  autoProcess = true,
  configJson = '{}',
) => {
  const form = new FormData();
  form.append('file', file);
  form.append('auto_process', String(autoProcess));
  form.append('config_json', configJson);
  return api.post<Dataset>(`/projects/${projectId}/datasets`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (e) => {
      if (onProgress && e.total) {
        onProgress(Math.round((e.loaded * 100) / e.total));
      }
    },
  }).then(r => r.data);
};
export const listDatasets = (projectId: string) =>
  api.get<DatasetListResponse>(`/projects/${projectId}/datasets`).then(r => r.data);
export const getDataset = (id: string) => api.get<Dataset>(`/datasets/${id}`).then(r => r.data);
export const getFrames = (datasetId: string, start = 0, limit = 100, space = 'image_normalized') =>
  api.get<FrameListResponse>(`/datasets/${datasetId}/frames`, { params: { start, limit, space } }).then(r => r.data);

// Runs
export const listAllRuns = (limit = 50) =>
  api.get<RunListResponse>('/runs', { params: { limit } }).then(r => r.data);
export const listDatasetRuns = (datasetId: string) =>
  api.get<RunListResponse>(`/datasets/${datasetId}/runs`).then(r => r.data);
export const createRun = (datasetId: string, config: Record<string, unknown> = {}) =>
  api.post<Run>(`/datasets/${datasetId}/runs`, { config }).then(r => r.data);
export const getRun = (id: string) => api.get<Run>(`/runs/${id}`).then(r => r.data);
export const getRunFrames = (runId: string, start = 0, limit = 100) =>
  api.get<FrameListResponse>(`/runs/${runId}/frames`, { params: { start, limit } }).then(r => r.data);
export const getQuality = (runId: string) => api.get<QualitySummary>(`/runs/${runId}/quality`).then(r => r.data);
export const getRepairs = (runId: string, page = 1, pageSize = 50) =>
  api.get<RepairListResponse>(`/runs/${runId}/repairs`, { params: { page, page_size: pageSize } }).then(r => r.data);
export const getFeatures = (runId: string, featureId?: string, start = 0, limit = 500) =>
  api.get<FeatureListResponse>(`/runs/${runId}/features`, { params: { feature_id: featureId, start, limit } }).then(r => r.data);
export const getRunReport = (runId: string) =>
  api.get<ProcessingReport>(`/runs/${runId}/report`).then(r => r.data);
export const getCompareFrames = (runId: string, start = 0, limit = 100) =>
  api.get<CompareFrameListResponse>(`/runs/${runId}/compare-frames`, { params: { start, limit } }).then(r => r.data);

function triggerBlobDownload(data: BlobPart, headers: Record<string, unknown>, fallbackName: string) {
  const url = window.URL.createObjectURL(new Blob([data]));
  const a = document.createElement('a');
  a.href = url;
  const disp = typeof headers['content-disposition'] === 'string' ? headers['content-disposition'] : '';
  a.download = disp ? disp.split('filename=')[1]?.replace(/"/g, '') || fallbackName : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

export const downloadRawCsv = (datasetId: string) =>
  api.get(`/datasets/${datasetId}/raw-csv`, { responseType: 'blob' }).then(r => {
    triggerBlobDownload(r.data, r.headers as Record<string, unknown>, 'raw_landmarks.csv');
  });

export const downloadProcessedCsv = (runId: string) =>
  api.get(`/runs/${runId}/processed-csv`, { responseType: 'blob' }).then(r => {
    triggerBlobDownload(r.data, r.headers as Record<string, unknown>, 'processed_landmarks.csv');
  });

export const downloadFeaturesCsv = (runId: string) =>
  api.get(`/runs/${runId}/features-csv`, { responseType: 'blob' }).then(r => {
    triggerBlobDownload(r.data, r.headers as Record<string, unknown>, 'derived_features.csv');
  });

// Benchmarks
export const createBenchmark = (
  datasetId: string,
  body: { corruption_configs: Record<string, unknown>[]; methods: string[]; seeds: number[] },
) => api.post<Benchmark>(`/datasets/${datasetId}/benchmarks`, body).then(r => r.data);
export const listBenchmarks = (datasetId: string) =>
  api.get<BenchmarkListResponse>(`/datasets/${datasetId}/benchmarks`).then(r => r.data);
export const getBenchmark = (id: string) =>
  api.get<Benchmark>(`/benchmarks/${id}`).then(r => r.data);

// Jobs
export const getJob = (id: string) => api.get<Job>(`/jobs/${id}`).then(r => r.data);
export const cancelJob = (id: string) => api.post<Job>(`/jobs/${id}/cancel`).then(r => r.data);

// Exports
export const listExports = (runId: string) =>
  api.get<ExportListResponse>(`/runs/${runId}/exports`).then(r => r.data);
export const createExport = (runId: string, format: string = 'lfd') =>
  api.post<ExportRecord>(`/runs/${runId}/exports`, { format }).then(r => r.data);
export const downloadExport = (exportId: string) =>
  api.get(`/exports/${exportId}/download`, { responseType: 'blob' }).then(r => {
    const url = window.URL.createObjectURL(new Blob([r.data]));
    const a = document.createElement('a');
    a.href = url;
    const disp = r.headers['content-disposition'];
    a.download = disp ? disp.split('filename=')[1]?.replace(/"/g, '') || 'export' : 'export';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  });
