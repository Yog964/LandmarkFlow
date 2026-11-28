# LandmarkFlow

**Adaptive Spatiotemporal Landmark Reconstruction, Quality Intelligence & Data Engineering Framework**

LandmarkFlow is a local-first full-stack platform for validating, scoring, repairing, filtering, visualizing, and benchmarking human pose landmark sequences from MediaPipe Pose (33 landmarks). It implements the **ALRR** (Assess → Label → Reconstruct → Refine) pipeline, portable hash-verified `.lfd` dataset packaging, a scientific benchmarking laboratory, a FastAPI REST backend with SQLite persistence, and a React + TypeScript + Three.js Studio UI.

> See [implementationStatus.md](implementationStatus.md) for the complete phase-by-phase build tracker, FR01–FR19 traceability matrix, and file inventory.

---

## Key Capabilities

- **Multi-Source Ingestion (`FR02`, `FR03`, `FR04`):** Import long CSVs, explicit wide CSVs (`read_wide_csv`), verified `.lfd` archives, or recorded `.mp4` / `.avi` / `.mov` videos via MediaPipe Pose (`image_normalized` and `world` coordinate streams). Original files and raw observations remain immutable with SHA-256 provenance digests.
- **Validation & 4-Signal Quality Assessment (`FR05`, `FR06`):** Detects schema violations and per-point anomalies (`MISSING`, `NONFINITE`, `LOW_METADATA`, `TEMPORAL_SPIKE`, `GEOMETRY_RESIDUAL`). Computes composite reliability `R` in `[0, 1]` from Confidence (`C`), Temporal (`T`), Geometry (`G`), and Motion Prediction (`M`) signals with dynamic weight redistribution for unavailable signals.
- **ALRR Decision Engine & Reconstruction (`FR07`, `FR08`):** Assigns per-landmark `RETAIN` / `FILTER` / `REPAIR` / `FLAG` actions with coherent-motion preservation. Generates three candidates—temporal interpolation, constant-velocity prediction, and `soft_l1` geometry-assisted optimization—selecting the lowest-residual consistent candidate or abstaining when unsupported.
- **Motion-Aware Filtering & Post-Validation (`FR09`, `FR10`):** Applies velocity-modulated Adaptive EMA selectively to `FILTER` points with automatic gap resets, then post-validates finiteness, correction magnitude, and limb proportions.
- **41 Quality-Aware Features (`FR11`):** Computes 8 joint angles, 10 limb distances, 15 derivative series (velocity, acceleration, jerk across 5 key joints), 2 movement aggregates (`movement_intensity`, `stationary_jitter`), and 6 bilateral symmetry ratios using actual elapsed millisecond timestamps, propagating conservative `min`-dependency reliability and `is_imputed` flags.
- **LandmarkFlow Dataset Format `.lfd` (`FR15`):** Self-contained deflated ZIP container storing `manifest.json`, `raw_landmarks.csv`, `enhanced_landmarks.csv`, `reliability_map.csv`, `derived_features.csv`, `repair_history.csv`, `skeleton.json`, `configuration.json`, `metadata.json`, and optional `evaluation.json`, verified by SHA-256 checksums, ZIP-bomb bounds, and path-traversal checks.
- **Benchmark Laboratory (`FR16`, `FR17`):** Evaluates `raw`, 7 baselines (`moving_average`, `fixed_ema`, `median`, `savitzky_golay`, `one_euro`, `kalman`, `linear_interpolation`), full `alrr`, and 4 ALRR ablations across 6 seeded corruption suites.
- **LandmarkFlow Studio UI (`FR12`–`FR15`):** 13 interactive views for project CRUD, drag-and-drop upload, frame-by-frame exploration, 3D Three.js inspection, Plotly quality heatmaps, async processing + cancellation, before/after repair inspection, synchronized side-by-side comparison, feature plotting, benchmarking, exports, and local config management.

---

## System Architecture

```text
┌────────────────────────────────────┐
│  LandmarkFlow Studio (React/Vite)  │  13 Pages · Canvas 2D · Three.js 3D · Plotly
└─────────────────┬──────────────────┘
                  │ /api/v1 (REST + Axios + TanStack Query)
┌─────────────────▼──────────────────┐
│     FastAPI Server + JobManager    │  22+ Endpoints · Async HTTP 202 · Cancel/Recover
└────────┬──────────────────┬────────┘
         │                  │
┌────────▼────────┐ ┌───────▼────────────────────────┐
│ SQLite (WAL DB) │ │    LandmarkFlow Core Library    │
│ 6 ORM Tables    │ │ validate → assess → decide →    │
└─────────────────┘ │ repair → filter → features →    │
                    │ report / .lfd / benchmark       │
                    └────────────────────────────────┘
```

---

## Functional Requirements Coverage (`PRD.md` §7)

| ID | Requirement | Core / API / UI Implementation |
|----|-------------|--------------------------------|
| **FR01** | Create, rename, list, delete projects with confirmation | `project_service.py`, `/projects`, `Projects.tsx` |
| **FR02** | Import video, CSV, LFD; validate type, schema, size | `csv_adapter.py`, `lfd_reader.py`, `routes.py`, `Import.tsx` |
| **FR03** | Extract 33 pose landmarks/frame; preserve timestamps & gaps | `video_adapter.py`, `/projects/{id}/datasets` |
| **FR04** | Preserve immutable raw observations & SHA-256 hashes | `pipeline.py`, `routes.py`, `metadata.json` |
| **FR05** | Detect missing, non-finite, low-metadata, spike, geometry anomalies | `validator.py` (`run_full_validation`) |
| **FR06** | Compute 4-signal reliability with unavailable-signal handling | `scorer.py` (`assess_quality`) |
| **FR07** | Select retain/filter/repair/flag & record decisions/params | `decision.py` (`make_decisions`) |
| **FR08** | Bounded temporal & geometry repair with abstention | `reconstruction.py` (`reconstruct`) |
| **FR09** | Coherent-motion adaptive filtering | `adaptive_ema.py` (`adaptive_ema`) |
| **FR10** | Post-repair validation & unresolved missingness preservation | `post_repair.py` (`post_validate`) |
| **FR11** | Compute documented spatial, temporal, reliability-aware features | `engine.py`, `generator.py`, `quality.py`, `FeatureExplorer.tsx` |
| **FR12** | Synchronized 2D/3D skeleton views & frame playback | `DataExplorer.tsx`, `Studio3D.tsx`, `ComparisonStudio.tsx` |
| **FR13** | Inspect point reliability, reasons, before/after & residuals | `QualityAnalyzer.tsx`, `RepairInspector.tsx` |
| **FR14** | Threshold config, async jobs, progress & cancellation | `ProcessingStudio.tsx`, `manager.py`, `/jobs/{id}/cancel` |
| **FR15** | Export CSV, LFD, HTML reports; verified LFD reimport | `lfd_writer.py`, `lfd_reader.py`, `report.py`, `ExportCenter.tsx` |
| **FR16** | Seeded corruption tests, baselines & ablations | `corruption.py`, `baselines.py`, `runner.py`, `BenchmarkLab.tsx` |
| **FR17** | Error, coverage, motion, limb & latency metrics | `metrics.py`, `experiments.md`, `BenchmarkLab.tsx` |
| **FR18** | Save configs, software versions, logs & provenance | `Run`/`Benchmark` DB tables, `configuration.json`, `summary.json` |
| **FR19** | API docs, setup guide, specs & reproducible benchmark scripts | `README.md`, `docs/*`, FastAPI `/docs`, `scripts/*` |

---

## Quick Start (Windows PowerShell)

### Prerequisites
- Python 3.11+
- Node.js 18+

### 1. Environment Setup (optional)
```powershell
Copy-Item .env.example .env
```
Environment variables supported (`.env.example`): `LANDMARKFLOW_DATA_DIR`, `LANDMARKFLOW_HOST`, `LANDMARKFLOW_PORT`, `LANDMARKFLOW_LOG_LEVEL`, `MEDIAPIPE_MODEL_PATH` (plus optional `LANDMARKFLOW_DB_URL`).

### 2. Install Backend Dependencies
```powershell
Set-Location backend
pip install -e ".[dev]"
```

### 3. Install Frontend Dependencies
```powershell
Set-Location ..\frontend
npm install
```

### 4. Start Backend & Frontend (Development)
Terminal 1 (FastAPI on `127.0.0.1:8000`):
```powershell
Set-Location d:\VIT\Project\LandmarkFlow-Sync\backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
Terminal 2 (Vite on `localhost:5173`):
```powershell
Set-Location d:\VIT\Project\LandmarkFlow-Sync\frontend
npm run dev
```
- UI: [http://localhost:5173](http://localhost:5173)
- Swagger OpenAPI Docs: [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)
- Production single-server mode: run `npm run build` in `frontend/`, then launch uvicorn—FastAPI serves `frontend/dist/` directly with SPA routing fallback.

---

## Verification & Benchmark Highlights

### Test Suite Results
- **Backend tests (`backend/` → `python -m pytest tests/ -v`):** `48 passed` (`36` core pipeline/unit + `4` video/wide-CSV/report/ablation unit + `8` FastAPI integration lifecycle tests).
- **Pipeline smoke test (`python scripts/test_pipeline.py`):** Passed in `0.564 s` (`971/990` → `990/990` valid points, `41` feature types / `1,169` rows, `.lfd` round-trip verified).
- **Frontend checks (`frontend/`):** `npm run type-check` (`tsc --noEmit`: 0 errors), `npm test` (`vitest run`: `2 passed`), `npm run build` (`vite v6.4.6`: 2,291 modules bundled).

### Scientific Benchmark Snapshot (`42 experiments × 13 methods × 3 seeds`, CPU `479.0 s`)
Executed with [`scripts/run_benchmark.py`](scripts/run_benchmark.py) on `fixtures/benchmark_reference.csv` (`60` frames, `33` landmarks); full tables and known limitations in [`docs/experiments.md`](docs/experiments.md) and [`results/benchmark_results.json`](results/benchmark_results.json).

| Method | Overall MAE | Masked MAE | RMSE | Mean Euclidean | Coverage | Limb Dev | Time / seq |
|--------|------------:|-----------:|-----:|---------------:|---------:|---------:|-----------:|
| `raw` | 0.001729 | 0.017193 | 0.003302 | 0.003456 | 0.9497 | 0.004637 | 0.0001 s |
| `moving_average` | 0.001797 | 0.003051 | 0.002496 | 0.003637 | 0.9981 | 0.002782 | 0.0848 s |
| `median` | 0.001620 | **0.002060** | **0.002246** | 0.003403 | 0.9981 | 0.002819 | 0.2003 s |
| `kalman` | 0.001892 | 0.006553 | 0.003034 | 0.003814 | **0.9993** | 0.003722 | 0.2473 s |
| `linear_interpolation` | 0.001809 | 0.009422 | 0.003604 | 0.003618 | 0.9981 | 0.004615 | 0.0014 s |
| **`alrr` (full)** | **0.001617** | 0.003548 | 0.002619 | **0.003244** | 0.9956 | 0.003455 | 2.1518 s |
| `alrr_no_reliability_gating` | 0.001798 | 0.009751 | 0.003543 | 0.003596 | 0.9955 | 0.004611 | 1.8783 s |

Known limitations (documented in [`docs/experiments.md`](docs/experiments.md)): uniform low-amplitude Gaussian noise is better smoothed by unconditional `moving_average` / `median`; `create_mixed_corruption` currently skips masking over `noise_mask`; and benchmark evaluations use a synthetic sequence pending a real MoCap dataset.

---

## Repository Structure

```text
LandmarkFlow-Sync/
├── backend/
│   ├── pyproject.toml
│   ├── landmarkflow/                 # Core API-independent Python library
│   │   ├── __init__.py               # Public API: extract, validate, assess, decide, repair, filter, features, export, benchmark
│   │   ├── constants.py              # 33 MediaPipe Pose landmarks, connections, enums
│   │   ├── pipeline.py               # End-to-end orchestrator + raw SHA-256 preservation
│   │   ├── adapters/                 # csv_adapter.py (long & wide), video_adapter.py, fixture_generator.py
│   │   ├── validation/               # validator.py, post_repair.py
│   │   ├── quality/                  # scorer.py (C, T, G, M -> composite R)
│   │   ├── repair/                   # decision.py, reconstruction.py (Candidates A/B/C)
│   │   ├── filters/                  # adaptive_ema.py
│   │   ├── features/                 # engine.py, generator.py (41 features), quality.py
│   │   ├── geometry/                 # skeleton.py, constraints.py
│   │   ├── formats/                  # lfd_writer.py, lfd_reader.py, report.py
│   │   └── benchmark/                # corruption.py, baselines.py, metrics.py, runner.py
│   ├── app/                          # FastAPI backend + SQLite persistence
│   │   ├── main.py                   # App factory, CORS, lifespan JobManager, SPA fallback
│   │   ├── api/routes.py             # REST endpoints under /api/v1
│   │   ├── models/database.py        # ORM: Project, Dataset, Run, Job, Benchmark, Export
│   │   ├── schemas/api_schemas.py    # Pydantic v2 models
│   │   ├── services/                 # database.py, project_service.py, processing_service.py
│   │   └── jobs/manager.py           # Persistent background worker + crash recovery
│   └── tests/                        # unit/ (test_pipeline.py, test_extensions.py) + integration/ (test_api.py)
├── frontend/                         # LandmarkFlow Studio (React 18 + TS + Vite + Tailwind)
│   ├── package.json
│   ├── vitest.config.ts
│   └── src/
│       ├── pages/                    # Dashboard, Projects, Import, DataExplorer, Studio3D, QualityAnalyzer,
│       │                             # ProcessingStudio, RepairInspector, ComparisonStudio, FeatureExplorer,
│       │                             # BenchmarkLab, ExportCenter, Settings
│       ├── components/               # Layout.tsx, ResourceSelector.tsx, Skeleton2D.tsx, Skeleton3D.tsx
│       ├── api/client.ts
│       ├── hooks/useApi.ts
│       ├── types/index.ts
│       └── tests/App.test.tsx
├── configs/default.json              # Default ALRR pipeline & benchmark configuration
├── fixtures/                         # synthetic_landmarks.csv, benchmark_reference.csv
├── results/benchmark_results.json    # Saved 42-experiment × 13-method benchmark artifact
├── scripts/                          # test_pipeline.py, run_benchmark.py
├── docs/                             # PRD.md, architecture.md, algorithm.md, lfd-spec.md, experiments.md
├── PRD.md                            # Single source of truth specification
├── implementationStatus.md           # Full implementation tracker & file inventory
└── .env.example / .gitignore
```

---

## REST API Endpoints (`/api/v1`)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/health` | Service & SQLite database health |
| GET, POST | `/projects` | List / create projects |
| GET, PATCH, DELETE | `/projects/{id}` | Inspect / rename / delete project |
| POST | `/projects/{id}/datasets` | Upload CSV, `.lfd`, or `.mp4`/`.avi`/`.mov` video |
| GET | `/projects/{id}/datasets` | List project datasets |
| GET | `/datasets/{id}` | Dataset metadata & schema |
| GET | `/datasets/{id}/frames` | Bounded raw frames (`start`, `limit`, `space`) |
| GET | `/datasets/{id}/runs` | List runs for dataset |
| POST | `/datasets/{id}/runs` | Queue async ALRR processing run (`202 Accepted`) |
| GET | `/runs` | List recent runs across projects |
| GET | `/runs/{id}` | Run status, progress & summary |
| GET | `/runs/{id}/frames` | Bounded enhanced frames with reliability & imputation flags |
| GET | `/runs/{id}/quality` | Quality summary, frame×landmark reliability matrix & anomaly counts |
| GET | `/runs/{id}/repairs` | Paginated repairs (before/after coords, method, residual, reason codes) |
| GET | `/runs/{id}/features` | Filtered feature time series & available feature names |
| POST | `/datasets/{id}/benchmarks` | Queue seeded benchmark & ablation experiment (`202 Accepted`) |
| GET | `/datasets/{id}/benchmarks` | List benchmarks for dataset |
| GET | `/benchmarks/{id}` | Benchmark status, results & provenance |
| GET | `/jobs/{id}` | Job status, stage & progress |
| POST | `/jobs/{id}/cancel` | Cooperative job cancellation |
| GET, POST | `/runs/{id}/exports` | List / generate `.lfd`, `.csv`, or `.html` report exports |
| GET | `/exports/{id}/download` | Download completed export artifact |

---

## Documentation Index

- [Product Requirements Document](docs/PRD.md)
- [System Architecture](docs/architecture.md)
- [ALRR Algorithm & Feature Math](docs/algorithm.md)
- [LFD v1 Format Specification](docs/lfd-spec.md)
- [Benchmark & Ablation Report](docs/experiments.md)
- [Implementation Status Tracker](implementationStatus.md)

## Tech Stack

| Layer | Stack |
|-------|-------|
| Backend | Python 3.11, FastAPI, Pydantic v2, SQLAlchemy 2.0, SQLite (WAL) |
| Scientific / CV | NumPy, SciPy (`least_squares` with `soft_l1`), Pandas, MediaPipe Pose, OpenCV |
| Frontend | React 18, TypeScript, Vite 6, Tailwind CSS, TanStack React Query, Axios |
| Visualization | Three.js, `@react-three/fiber`, `@react-three/drei`, `plotly.js`, `react-plotly.js`, HTML5 Canvas |
| Testing | `pytest`, FastAPI `TestClient`, Vitest, React Testing Library, `tsc` |

## License

Academic semester project — VIT University (MIT license declared in `backend/pyproject.toml`).
