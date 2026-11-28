# LandmarkFlow Architecture

## System Overview

LandmarkFlow is a three-tier application with a local-first architecture.

```mermaid
flowchart TD
    subgraph Frontend["React Frontend (Port 5173)"]
        UI[13 Pages + 3D Studio]
        API_CLIENT[Axios API Client]
        RQ[TanStack React Query]
    end

    subgraph Backend["FastAPI Backend (Port 8000)"]
        ROUTES[23 REST Endpoints]
        SERVICES[Service Layer]
        MODELS[SQLAlchemy ORM]
        JOBS[Job Manager]
    end

    subgraph Core["Pipeline Core"]
        VAL[Validation]
        QUAL[Quality Scoring]
        ALRR[ALRR Decision]
        RECON[Reconstruction]
        FILT[Adaptive Filter]
        FEAT[Feature Engine]
        BENCH[Benchmark Lab]
    end

    subgraph Storage["Storage"]
        DB[(SQLite DB)]
        FS[File System]
        LFD[LFD Archives]
    end

    UI --> API_CLIENT --> ROUTES
    ROUTES --> SERVICES --> Core
    SERVICES --> MODELS --> DB
    SERVICES --> FS
    Core --> LFD
    RQ --> API_CLIENT
```

## Data Flow Pipeline

```
CSV/Video Input
     │
     ▼
┌─────────────┐
│  Validation  │  Schema check, coordinate bounds, timestamp order
│  (FR05)      │  Anomaly detection: MISSING, NONFINITE, SPIKE, GEOMETRY
└──────┬──────┘
       ▼
┌─────────────┐
│   Quality    │  C = confidence (metadata mean)
│   Scoring    │  T = temporal (median residual)
│   (FR06)     │  G = geometry (limb deviation)
│              │  M = motion prediction (velocity residual)
│              │  R = weighted composite
└──────┬──────┘
       ▼
┌─────────────┐
│    ALRR      │  R > 0.8  → RETAIN
│   Decision   │  R > 0.4  → FILTER
│   (FR07)     │  R > 0.1  → REPAIR
│              │  else     → FLAG
└──────┬──────┘
       ▼
┌─────────────┐
│  Reconstruct │  Candidate A: Temporal interpolation
│   (FR08)     │  Candidate B: Velocity prediction
│              │  Candidate C: Geometry optimization (least_squares)
│              │  Selection: lowest residual, abstention if > threshold
└──────┬──────┘
       ▼
┌─────────────┐
│   Filter     │  Motion-aware adaptive EMA
│   (FR09)     │  α_t = base × (1 + sensitivity × speed)
│              │  Gap reset for discontinuities
└──────┬──────┘
       ▼
┌─────────────┐
│   Features   │  41 features: 8 angles, 10 distances,
│   (FR11)     │  derivatives (vel/accel/jerk/speed) for 5 joints,
│              │  movement intensity, jitter, symmetry
└──────┬──────┘
       ▼
  LFD / CSV Export
```

## Module Descriptions

### `landmarkflow/adapters/`
- **csv_adapter.py** — Long CSV reader/writer (`read_long_csv`, `write_long_csv`, `write_enhanced_csv`), multi-space loader, and explicit wide CSV adapter (`read_wide_csv`)
- **video_adapter.py** — MediaPipe Pose extraction from MP4/AVI/MOV (`extract_video_landmarks`) producing both `image_normalized` and `world` coordinate streams
- **fixture_generator.py** — Deterministic synthetic dataset generator with known anomalies

### `landmarkflow/validation/`
- **validator.py** — Schema validation (required columns, dtypes, ranges) and anomaly detection (5 types)
- **post_repair.py** — Post-repair checks: finite values, correction magnitude limits, geometry preservation

### `landmarkflow/quality/`
- **scorer.py** — Computes 4 quality signals (C, T, G, M) and composite reliability R

### `landmarkflow/repair/`
- **decision.py** — Threshold-based ALRR action assignment with coherent motion override
- **reconstruction.py** — 3 candidate generators + residual-based selection + abstention logic

### `landmarkflow/filters/`
- **adaptive_ema.py** — Motion-aware EMA with per-axis smoothing and gap reset

### `landmarkflow/features/`
- **engine.py** — Primitive computations: distance, angle, velocity, acceleration, jerk (all timestamp-aware in seconds)
- **generator.py** — Generates all 41 standard features (8 angles, 10 distances, 15 derivatives across 5 key joints, movement intensity, stationary jitter, 6 symmetry ratios)
- **quality.py** — Reliability propagation to features and imputed flag tracking

### `landmarkflow/geometry/`
- **skeleton.py** — Limb lengths, robust reference lengths, body-centric normalization
- **constraints.py** — Limb constraint checking, geometry residuals

### `landmarkflow/benchmark/`
- **corruption.py** — 6 corruption types (gaussian, masking, gaps, spikes, full-frame, mixed)
- **baselines.py** — 7 baseline methods + raw passthrough
- **metrics.py** — 7 metrics (MAE, RMSE, Euclidean, coverage, jitter, motion preservation, limb deviation)
- **runner.py** — BenchmarkRunner orchestrator with multi-seed aggregation

### `landmarkflow/formats/`
- **lfd_writer.py** — LFD v1 ZIP export with SHA-256 hashes and atomic write (`replace`)
- **lfd_reader.py** — LFD import with hash verification, anti-traversal, ZIP bomb protection
- **report.py** — Standalone HTML evaluation & quality report generator

## Database Schema

| Table | Fields | Purpose |
|-------|--------|---------|
| **projects** | id, name, description, created_at, updated_at | Project containers |
| **datasets** | id, project_id, name, source_type, source_hash, num_frames, fps, file_path | Uploaded data files |
| **runs** | id, dataset_id, status, progress, stage, config_json, total_points, valid_before/after, mean_reliability, repairs_count, features_count, output_dir | Pipeline executions |
| **jobs** | id, job_type, status, progress, stage, error_message | Background tasks |
| **benchmarks** | id, dataset_id, status, config_json, results_json | Benchmark experiments |
| **exports** | id, run_id, format, status, file_size, file_path | Generated exports |

## API Architecture

All REST endpoints live under `/api/v1` prefix. The backend uses:
- **FastAPI** with Pydantic v2 for request/response validation
- **SQLAlchemy 2.0** with SQLite in WAL mode
- **CORS** enabled for local development (localhost origins)
- Persistent SQLite-backed `JobManager` executing processing and benchmark runs asynchronously (HTTP 202) with cooperative cancellation and interrupted-job recovery on startup
