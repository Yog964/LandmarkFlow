"""Pydantic schemas for API request/response models."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel, Field


# --- Error ---
class ErrorResponse(BaseModel):
    code: str
    message: str
    details: Optional[dict[str, Any]] = None


# --- Projects ---
class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    description: str = ""


class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None


class ProjectResponse(BaseModel):
    id: str
    name: str
    description: str
    created_at: datetime
    updated_at: datetime
    dataset_count: int = 0
    run_count: int = 0

    model_config = {"from_attributes": True}


class ProjectListResponse(BaseModel):
    projects: list[ProjectResponse]
    total: int


# --- Datasets ---
class DatasetResponse(BaseModel):
    id: str
    project_id: str
    name: str
    source_type: str
    source_hash: str
    coordinate_space: str
    num_frames: int
    num_landmarks: int
    fps: Optional[float]
    created_at: datetime
    latest_run_id: Optional[str] = None
    latest_run_status: Optional[str] = None
    runs_count: int = 0

    model_config = {"from_attributes": True}


class DatasetListResponse(BaseModel):
    datasets: list[DatasetResponse]
    total: int


class FrameData(BaseModel):
    frame_id: int
    timestamp_ms: float
    landmarks: list[dict[str, Any]]  # [{landmark_id, x, y, z, valid, visibility, ...}]


class FrameListResponse(BaseModel):
    frames: list[FrameData]
    total_frames: int
    start: int
    limit: int


# --- Runs ---
class RunCreate(BaseModel):
    config: dict[str, Any] = Field(default_factory=dict)


class RunResponse(BaseModel):
    id: str
    dataset_id: str
    job_id: Optional[str] = None
    status: str
    progress: float
    stage: str
    error_message: Optional[str]
    config_json: str
    created_at: datetime
    started_at: Optional[datetime]
    completed_at: Optional[datetime]
    total_points: int
    valid_before: int
    valid_after: int
    mean_reliability: Optional[float]
    repairs_count: int
    features_count: int

    model_config = {"from_attributes": True}


class RunListResponse(BaseModel):
    runs: list[RunResponse]
    total: int


class QualitySummary(BaseModel):
    mean_reliability: float
    mean_reliability_after: Optional[float] = None
    coverage_before: float
    coverage_after: float
    action_counts: dict[str, int]
    anomaly_counts: dict[str, int]
    frame_ids: list[int] = Field(default_factory=list)
    reliability_matrix: list[list[Optional[float]]] = Field(default_factory=list)
    reliability_after_matrix: list[list[Optional[float]]] = Field(default_factory=list)
    noise_jitter_before: Optional[float] = None
    noise_jitter_after: Optional[float] = None
    noise_jitter_reduction_pct: Optional[float] = None
    anatomical_consistency_before: Optional[float] = None
    anatomical_consistency_after: Optional[float] = None
    motion_preservation: Optional[float] = None


class RepairRecord(BaseModel):
    frame_id: int
    landmark_id: int
    method: str
    residual: Optional[float] = None
    uncertainty: Optional[float] = None
    reason_codes: list[str] = Field(default_factory=list)
    rejection_reason: Optional[str] = None
    x_raw: Optional[float] = None
    y_raw: Optional[float] = None
    z_raw: Optional[float] = None
    x_clean: Optional[float] = None
    y_clean: Optional[float] = None
    z_clean: Optional[float] = None


class RepairListResponse(BaseModel):
    repairs: list[RepairRecord]
    total: int
    page: int
    page_size: int


class FeatureRecord(BaseModel):
    frame_id: int
    timestamp_ms: float
    feature_id: str
    value: float
    unit: str
    reliability: Optional[float]
    is_imputed: Optional[bool] = None


class FeatureListResponse(BaseModel):
    features: list[FeatureRecord]
    total: int
    available_features: list[str] = Field(default_factory=list)


# --- Jobs ---
class JobResponse(BaseModel):
    id: str
    job_type: str
    status: str
    progress: float
    stage: str
    error_message: Optional[str]
    created_at: datetime
    started_at: Optional[datetime]
    completed_at: Optional[datetime]

    model_config = {"from_attributes": True}


# --- Benchmarks ---
class BenchmarkCreate(BaseModel):
    corruption_configs: list[dict[str, Any]] = Field(
        default_factory=lambda: [
            {"type": "gaussian_noise", "levels": [0.02, 0.05]},
            {"type": "random_masking", "levels": [0.1, 0.2]},
        ]
    )
    methods: list[str] = Field(default_factory=lambda: ["raw", "moving_average", "linear_interpolation", "alrr"])
    seeds: list[int] = Field(default_factory=lambda: [11, 22, 33])


class BenchmarkResponse(BaseModel):
    id: str
    dataset_id: str
    job_id: Optional[str] = None
    status: str
    config_json: str
    results_json: Optional[str]
    created_at: datetime
    completed_at: Optional[datetime]

    model_config = {"from_attributes": True}


class BenchmarkListResponse(BaseModel):
    benchmarks: list[BenchmarkResponse]
    total: int


# --- Exports ---
class ExportCreate(BaseModel):
    format: str = "lfd"  # "csv", "lfd", "report"


class ExportResponse(BaseModel):
    id: str
    run_id: str
    format: str
    status: str
    file_size: int
    created_at: datetime

    model_config = {"from_attributes": True}


class ExportListResponse(BaseModel):
    exports: list[ExportResponse]
    total: int


# --- Health ---
class HealthResponse(BaseModel):
    status: str = "healthy"
    version: str = "0.1.0"
    database: str = "connected"


# --- Processing Report & Side-by-Side Comparison ---
class ProcessingReport(BaseModel):
    run_id: str
    dataset_id: str
    raw_hash: str = ""
    total_frames: int
    num_landmarks: int
    total_points: int
    missing_detected: int
    unreliable_detected: int
    noise_outliers_detected: int
    retained_count: int
    filtered_count: int
    repaired_count: int
    flagged_count: int
    unresolved_count: int
    valid_before: int
    valid_after: int
    coverage_before: float
    coverage_after: float
    reliability_before: Optional[float] = None
    reliability_after: Optional[float] = None
    noise_jitter_before: Optional[float] = None
    noise_jitter_after: Optional[float] = None
    noise_jitter_reduction_pct: Optional[float] = None
    motion_preservation: Optional[float] = None
    anatomical_consistency_before: Optional[float] = None
    anatomical_consistency_after: Optional[float] = None
    features_count: int
    feature_names: list[str] = Field(default_factory=list)
    processing_time_s: float
    throughput_fps: Optional[float] = None
    throughput_points_per_s: Optional[float] = None
    action_counts: dict[str, int] = Field(default_factory=dict)
    anomaly_counts: dict[str, int] = Field(default_factory=dict)
    timing: dict[str, float] = Field(default_factory=dict)


class CompareLandmark(BaseModel):
    landmark_id: int
    name: str
    x_raw: Optional[float] = None
    y_raw: Optional[float] = None
    z_raw: Optional[float] = None
    valid_raw: bool
    visibility: Optional[float] = None
    x_clean: Optional[float] = None
    y_clean: Optional[float] = None
    z_clean: Optional[float] = None
    valid_clean: bool
    dx: Optional[float] = None
    dy: Optional[float] = None
    dz: Optional[float] = None
    delta_magnitude: Optional[float] = None
    reliability_before: Optional[float] = None
    reliability_after: Optional[float] = None
    action: str = "retain"
    method: str = "none"
    is_imputed: bool = False
    is_modified: bool = False
    status_category: str = "retained"  # retained | filtered | reconstructed | unreliable | unresolved | missing
    reason_codes: list[str] = Field(default_factory=list)
    residual: Optional[float] = None
    uncertainty: Optional[float] = None


class CompareFrameData(BaseModel):
    frame_id: int
    timestamp_ms: float
    landmarks: list[CompareLandmark]


class CompareFrameListResponse(BaseModel):
    frames: list[CompareFrameData]
    total_frames: int
    start: int
    limit: int
