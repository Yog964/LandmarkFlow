// TypeScript interfaces matching backend Pydantic schemas

export interface Health {
  status: string;
  version: string;
  database: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  created_at: string;
  updated_at: string;
  dataset_count: number;
  run_count: number;
}

export interface ProjectListResponse {
  projects: Project[];
  total: number;
}

export interface Dataset {
  id: string;
  project_id: string;
  name: string;
  source_type: string;
  source_hash: string;
  coordinate_space: string;
  num_frames: number;
  num_landmarks: number;
  fps: number | null;
  created_at: string;
}

export interface DatasetListResponse {
  datasets: Dataset[];
  total: number;
}

export interface Landmark {
  landmark_id: number;
  x: number | null;
  y: number | null;
  z: number | null;
  valid: boolean;
  visibility: number | null;
  reliability?: number | null;
  is_imputed?: boolean;
  action?: string | null;
}

export interface FrameData {
  frame_id: number;
  timestamp_ms: number;
  landmarks: Landmark[];
}

export interface FrameListResponse {
  frames: FrameData[];
  total_frames: number;
  start: number;
  limit: number;
}

export interface Run {
  id: string;
  dataset_id: string;
  job_id: string | null;
  status: string;
  progress: number;
  stage: string;
  error_message: string | null;
  config_json: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  total_points: number;
  valid_before: number;
  valid_after: number;
  mean_reliability: number | null;
  repairs_count: number;
  features_count: number;
}

export interface RunListResponse {
  runs: Run[];
  total: number;
}

export interface QualitySummary {
  mean_reliability: number;
  coverage_before: number;
  coverage_after: number;
  action_counts: Record<string, number>;
  anomaly_counts: Record<string, number>;
  frame_ids: number[];
  reliability_matrix: (number | null)[][];
}

export interface RepairRecord {
  frame_id: number;
  landmark_id: number;
  method: string;
  residual: number | null;
  uncertainty: number | null;
  reason_codes: string[];
  rejection_reason: string | null;
  x_raw: number | null;
  y_raw: number | null;
  z_raw: number | null;
  x_clean: number | null;
  y_clean: number | null;
  z_clean: number | null;
}

export interface RepairListResponse {
  repairs: RepairRecord[];
  total: number;
  page: number;
  page_size: number;
}

export interface FeatureRecord {
  frame_id: number;
  timestamp_ms: number;
  feature_id: string;
  value: number;
  unit: string;
  reliability: number | null;
  is_imputed?: boolean | null;
}

export interface FeatureListResponse {
  features: FeatureRecord[];
  total: number;
  available_features: string[];
}

export interface Job {
  id: string;
  job_type: string;
  status: string;
  progress: number;
  stage: string;
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface Benchmark {
  id: string;
  dataset_id: string;
  job_id: string | null;
  status: string;
  config_json: string;
  results_json: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface BenchmarkListResponse {
  benchmarks: Benchmark[];
  total: number;
}

export interface ExportRecord {
  id: string;
  run_id: string;
  format: string;
  status: string;
  file_size: number;
  created_at: string;
}

export interface ExportListResponse {
  exports: ExportRecord[];
  total: number;
}
