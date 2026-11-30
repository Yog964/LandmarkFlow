# LandmarkFlow — Before/After Comparison Workflow Implementation Plan

## 1. Overview
This plan upgrades LandmarkFlow to provide a unified, end-to-end **Before vs After comparison workflow** across data import, automatic ALRR processing, dataset management, tabular inspection, and 3D skeleton visualization—reusing the existing FastAPI backend, SQLite ORM, `landmarkflow` core library, and React/Three.js frontend.

## 2. Architecture & Storage Changes

### 2.1 Backend File Storage
- **Raw Dataset Directory** (`data/projects/{project_id}/datasets/{dataset_id}/raw/`):
  - Preserves the original uploaded file (`.mp4`, `.avi`, `.mov`, `.csv`, `.lfd`) immutably with SHA-256 provenance.
  - Always writes canonical `raw_landmarks.csv` before any LandmarkFlow processing.
- **Run Output Directory** (`data/projects/{project_id}/runs/{run_id}/`):
  - `processed_landmarks.csv` (and `enhanced_landmarks.csv` for backward compatibility)
  - `derived_features.csv` (and `features.csv` for backward compatibility)
  - `processing_report.json` (and `summary.json` for backward compatibility)
  - `repair_history.json`, `enhanced_coords.npy`, `reliability.npy`, `is_imputed.npy`, `actions.npy`

### 2.2 Backend Processing & Metrics (`processing_service.py`)
Compute and persist real, non-fabricated before/after metrics in `processing_report.json`:
- Counts: `total_frames`, `num_landmarks`, `total_points`, `missing_detected`, `unreliable_detected`, `noise_outliers_detected`, `retained_count`, `filtered_count`, `repaired_count`, `flagged_count`, `unresolved_count`
- Validity & Coverage: `valid_before`, `valid_after`, `coverage_before`, `coverage_after`
- Reliability: `reliability_before` (raw valid-weighted mean), `reliability_after` (post-processing valid-weighted mean)
- Signal Quality: `noise_jitter_before`, `noise_jitter_after`, `noise_jitter_reduction_pct` (RMS second-order temporal difference on valid points)
- Motion & Anatomy: `motion_preservation` (velocity correlation/preservation on retained/filtered points, or `null` if insufficient frames), `anatomical_consistency_before`, `anatomical_consistency_after` (limb-length coefficient of variation across `STABLE_LIMB_PAIRS`)
- Features & Performance: `features_count`, `feature_names`, `processing_time_s`, `throughput_fps`, `throughput_points_per_s`

### 2.3 Backend API Endpoints (`routes.py` & `api_schemas.py`)
- `POST /api/v1/projects/{project_id}/datasets`:
  - Accepts optional `auto_process` (default `true`) and `config_json` form fields.
  - Saves `raw_landmarks.csv`, creates `Dataset`, and automatically queues a `Run` when `auto_process=true` (preserving raw data even if processing fails).
- `DatasetResponse`: includes `latest_run_id` and `runs_count`.
- `GET /api/v1/datasets/{dataset_id}/raw-csv`: downloads `raw_landmarks.csv`.
- `GET /api/v1/runs/{run_id}/processed-csv`: downloads `processed_landmarks.csv`.
- `GET /api/v1/runs/{run_id}/report`: returns `processing_report.json`.
- `GET /api/v1/runs/{run_id}/compare-frames`: returns synchronized raw + processed frames with coordinate deltas (`dx, dy, dz, delta_magnitude`), reliability, action, method, `is_imputed`, `reason_codes`, and status category (`retained`, `filtered`, `reconstructed`, `unreliable`, `unresolved`, `missing`).

## 3. Frontend Changes

### 3.1 Unified Dataset & Run Selection (`WorkspaceContext.tsx` & `ResourceSelector.tsx`)
- Global React context persisting `projectId`, `datasetId`, and `runId` (auto-selecting latest dataset and latest succeeded run when switching, while supporting multiple runs per dataset).
- Applied consistently across: Import, Data Explorer, 3D Studio, Quality Analyzer, Repair Inspector, Feature Explorer, Comparison Studio, and Export Center.

### 3.2 Import & Automatic Processing Summary (`Import.tsx`)
- Single-step upload + automatic ALRR processing with live progress polling.
- Displays full before/after summary metrics, improvement indicators, action/anomaly breakdown charts, and direct CSV download buttons (`raw_landmarks.csv`, `processed_landmarks.csv`, `derived_features.csv`).

### 3.3 Data Explorer — Side-by-Side Comparison (`DataExplorer.tsx`)
- Left panel: **Original / Raw Landmark Data**; Right panel: **Processed / LandmarkFlow Enhanced Data**.
- Synchronized frame selection, playback, pagination, scroll position, and landmark selection.
- Highlights modified, reconstructed, unchanged, and unresolved landmarks; shows `Δx, Δy, Δz` and `||Δ||`.
- Filters (`all`, `modified`, `reconstructed`, `unreliable`), reason-code inspector, and individual CSV downloads.

### 3.4 3D Studio — Synchronized Before/After Visualization (`Studio3D.tsx`, `Skeleton3D.tsx`)
- Side-by-side interactive Three.js canvases: **Left: Raw 3D Skeleton**, **Right: LandmarkFlow Enhanced 3D Skeleton**.
- Synchronized frame playback (play, pause, restart, speed `0.25x`–`2x`), synchronized camera orbit/zoom/pan, identical axis ranges.
- Consistent legend: Green (reliable/unchanged), Orange (unreliable), Red (missing/invalid), Blue (corrected/reconstructed).
- Clickable 3D landmarks, selected landmark trajectory visualization, optional raw/processed overlay, and detailed before/after inspector.

## 4. Verification Plan
- Backend: `python -m pytest tests/ -v` (all existing + new comparison/report/auto-process tests).
- Frontend: `npm run type-check`, `npm test`, and `npm run build`.
- End-to-end verification of upload -> auto-process -> report -> Data Explorer -> 3D Studio.
