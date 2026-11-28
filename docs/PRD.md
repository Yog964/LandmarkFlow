# LandmarkFlow — Master Product Requirements Document

**Version:** 2.0 | **Status:** Approved product direction; proposed technical specification | **Date:** 28 November 2026

**Title:** LandmarkFlow — An Adaptive Spatiotemporal Landmark Reconstruction, Quality Intelligence and Data Engineering Framework

**Audience:** Semester project team, faculty, research collaborators, Antigravity and Codex.

## 1. Executive summary and product vision

LandmarkFlow is a reusable middleware platform between landmark detectors and downstream applications. It ingests recorded video or existing landmark datasets, preserves original observations, identifies unreliable measurements, selectively repairs them using temporal and skeletal evidence, generates quality-aware spatial and motion features, and exports reproducible datasets. A dedicated web application provides project management, 2D/3D inspection, processing configuration, repair explanations and scientific benchmarking. It is not a replacement for MediaPipe, a sign-language classifier, or merely a smoothing script.

The three central contributions are (1) Adaptive Landmark Reliability and Repair (ALRR), (2) a portable quality-enriched LandmarkFlow Dataset package (LFD), and (3) an integrated LandmarkFlow Studio and benchmarking laboratory. These are proposed engineering and research contributions, not claims of established scientific novelty or measured superiority.

## 2. Problem, objectives and success definition

MediaPipe observations may exhibit jitter, missing points, abrupt spikes, occlusion, inconsistent skeletal geometry and unreliable depth. Uniform smoothing can destroy genuine rapid movement. Conventional CSV exports often omit provenance, repair decisions and uncertainty. Developers repeatedly implement preprocessing and cannot easily compare methods.

Objectives: preserve raw data; quantify reliability per landmark; distinguish noise from motion; reconstruct only when supported; process 3D estimates consistently; propagate quality to derived features; make every correction auditable; provide reproducible benchmarks; expose the workflow through a usable frontend and API. Success means a working end-to-end platform with measured results, documented limitations and reproducible experiments, not a predetermined accuracy improvement.

## 3. Users and applications

| User | Need |
|---|---|
| ML developer | Quality-labelled training datasets and reproducible preprocessing |
| Researcher | Controlled corruption, baseline comparison, ablation and export |
| Student | Inspect and explain individual landmark repairs |
| Motion analyst | Spatial trajectories, angles and movement consistency |

Applications: fitness and sports analytics, motion capture and animation, gesture interfaces, robotics, sign-language datasets after hand support, rehabilitation research after domain validation, and general ML dataset preparation. Demonstrate three bounded case studies: exercise-angle analysis, occluded pose repair, and an optional downstream activity-classification experiment. No clinical or safety-critical claims.

## 4. Release scope and priorities

**P0 (required semester release):** single-person MediaPipe Pose (33 landmarks), recorded MP4 and supported CSV/LFD import, raw preservation, quality scoring, temporal and geometry-assisted repair, motion-aware filtering, 2D and estimated 3D visualization, feature generation, LFD export/import, benchmark laboratory, React frontend, FastAPI backend, local project management, reports and tests.

**P1 (after P0 works):** downstream classifier experiment, live webcam preview/causal processing, hand adapter, batch queue enhancements, Parquet export, optional BVH/glTF export. **P2:** face/holistic, multi-person tracking, multi-camera calibrated triangulation, learned reconstruction, cloud collaboration and plugin ecosystem. Do not implement P1/P2 at the expense of P0. Recorded-video offline processing may use future frames; live mode must not.

## 5. System architecture

```mermaid
flowchart TD
 U[User] --> UI[React LandmarkFlow Studio]
 UI <--> API[FastAPI REST API]
 API --> JOB[Persistent job manager]
 API <--> DB[(SQLite project metadata)]
 JOB --> IN[Video / CSV / LFD adapters]
 IN --> MP[MediaPipe Pose extraction for video]
 IN --> RAW[Immutable raw repository for CSV/LFD]
 MP --> RAW
 RAW --> VAL[Schema and coordinate validation]
 VAL --> Q[Landmark reliability assessment]
 Q --> A[ALRR decision engine]
 A --> R[Temporal and 3D geometry repair]
 R --> F[Motion-aware filtering]
 F --> V[Post-repair validation and uncertainty]
 V --> FE[Quality-aware feature engine]
 FE --> OUT[CSV / LFD / report exports]
 RAW --> B[Benchmark laboratory]
 B --> A
 B --> BASE[Conventional baselines]
 BASE --> MET[Metrics and ablation reports]
 V --> MET
 OUT --> FS[(Local dataset storage)]
 MET --> FS
 API <--> FS
```

CSV/LFD bypass extraction; normalized image and world coordinates are separate streams. Benchmark runs use isolated copies and never modify production data. API serves bounded frame ranges, not entire large sequences by default.

```mermaid
flowchart LR
 A[Reference sequence] --> B[Seeded corruption generator]
 B --> C[Shared corrupted input]
 C --> D[Raw and conventional baselines]
 C --> E[ALRR and ablations]
 D --> F[Matched-mask evaluation]
 E --> F
 A --> F
 F --> G[Metrics, plots, configuration and report]
```

## 6. Technology and deployment

Frontend: React, TypeScript, Vite, Tailwind CSS, React Three Fiber/Three.js, Plotly. Backend: Python 3.11, FastAPI, Pydantic, SQLAlchemy, SQLite, NumPy, Pandas, SciPy, OpenCV, MediaPipe Tasks Pose Landmarker. Testing: pytest, Vitest, Playwright. Git, pinned dependencies, environment template, optional Docker Compose. Local-first Windows 11 compatible; CPU execution required, GPU optional. Verify MediaPipe/protobuf compatibility in a clean environment; do not blindly reuse incompatible packages. Model asset path and checksum configurable; document download and license. No external paid service required. Use a persistent SQLite job table and a single bounded worker initially; recover interrupted jobs as failed/retryable on restart.

## 7. Functional requirements

| ID | Requirement / acceptance evidence |
|---|---|
| FR01 | Create, rename, list and delete projects; deletion requires confirmation |
| FR02 | Import video, CSV or LFD; validate type, schema, size and coordinate space |
| FR03 | Extract 33 pose landmarks per decoded frame, preserve timestamps and missing detections |
| FR04 | Preserve immutable raw observations and source hashes |
| FR05 | Detect invalid, missing, low-metadata, temporal and geometric anomalies with reason codes |
| FR06 | Compute reliability with explicit unavailable-signal handling |
| FR07 | Select retain, filter, repair or flag per landmark; record decision and parameters |
| FR08 | Repair bounded gaps using temporal and geometry-assisted candidates; abstain when unsupported |
| FR09 | Adapt smoothing to reliable motion evidence; avoid suppressing rapid transitions |
| FR10 | Validate repaired coordinates and preserve unresolved missingness |
| FR11 | Compute documented spatial, temporal and reliability-aware features |
| FR12 | Display synchronized raw/enhanced 2D and rotatable 3D skeletons with frame controls |
| FR13 | Inspect point-level reliability, reason, raw/processed values and correction magnitude |
| FR14 | Configure thresholds, run processing asynchronously, show progress and cancel jobs |
| FR15 | Export CSV, LFD and evaluation reports; reimport LFD with integrity verification |
| FR16 | Run seeded corruption tests, conventional baselines and ablations |
| FR17 | Report error, coverage, motion preservation, latency and throughput |
| FR18 | Save run configurations, algorithm versions, logs and experiment provenance |
| FR19 | Provide API documentation, setup instructions and reproducible demo |

## 8. Data model and coordinate conventions

Internal arrays: coordinates [T,33,3], validity [T,33], optional visibility/presence [T,33], timestamps [T], per coordinate space. One person per sequence. Missing coordinates are null/NaN, never zero-filled. Preserve frame IDs even when no detection exists. Timestamps in milliseconds, strictly increasing; use actual timestamp differences for derivatives. Record FPS and image dimensions. Image-normalized x/y and relative z are not metric 3D; do not mix with world landmarks. World landmarks are model-estimated, approximately meter-valued and hip-centered, not calibrated global motion capture. Use world coordinates for 3D limb constraints when available; otherwise label 2D/image-space analysis explicitly. Never infer missing world coordinates from normalized image z without a validated mapping.

Raw long CSV: sequence_id, frame_id, timestamp_ms, landmark_id, coordinate_space, x, y, z, visibility, presence, observed. Unique key (sequence_id, frame_id, landmark_id, coordinate_space). Keep all 33 rows per frame per available space. Optional metadata null when absent. Provide documented wide CSV adapter with explicit column mapping; no silent guessing.

Enhanced CSV: same key, x_raw/y_raw/z_raw, x_clean/y_clean/z_clean, reliability_before, reliability_after, action, reason_codes, method, is_imputed, is_modified, uncertainty_proxy, correction_magnitude, valid_output. Normalized analysis coordinates are a separate representation with stored transform parameters; never overwrite source coordinates. Features CSV: sequence_id, frame_id, timestamp_ms, feature_id, value, unit, coordinate_space, reliability, valid, dependencies. Repair history: key, candidate methods, selected method, residuals, rejection reason, config/run ID. Use stable schema versions and explicit units.

## 9. ALRR — proposed implementable algorithm

### 9.1 Quality signals

For valid point p at frame t, compute C from available visibility/presence (mean of available values, not calibrated confidence); T from robust local temporal residual; G from incident skeletal edge length deviations; M from prediction residual. All scores in [0,1]. For residual e and positive scale s use exp(-e²/(2s²)). Temporal residual compares observation to local robust trend; prediction residual compares to timestamp-aware constant-velocity estimate from reliable neighbors. Estimate scales with median absolute deviation and a configurable floor. Geometry uses robust median limb lengths from reliable observations in the same sequence/space, not universal anthropometric constants. Disable geometry when insufficient reference observations or perspective makes it inappropriate. Use canonical MediaPipe pose connections, with stable limb subset for length constraints. Record unavailable signals.

R = sum(w_k * s_k for available signals) / sum(w_k for available signals). Initial weights C=.25, T=.25, G=.25, M=.25; tune on development sequences. If no signals available, reliability unknown. Missing/invalid points are separately flagged. Avoid circular dependence: initial anchors use validity, metadata and robust checks; compute final scores from frozen anchors; optionally one bounded refinement pass. T and M may be correlated; assess by ablation. Reliability is a heuristic, not probability.

### 9.2 Decision and motion model

Initial configurable thresholds: high=.8, low=.4, maximum interpolation gap=.2 seconds, geometry minimum reliable samples=10. These are starting values, not validated targets. Detect coherent motion using robust velocities of reliable connected joints and temporal direction consistency. High motion alone is not evidence of corruption. Reliable and coherent points retain; moderate noise filter; isolated inconsistent spikes or missing points generate repair candidates; uncertain points flag. Never overwrite high-reliability anchors during repair. Keep reason codes such as MISSING, NONFINITE, LOW_METADATA, TEMPORAL_SPIKE, GEOMETRY_RESIDUAL, COHERENT_MOTION, INSUFFICIENT_CONTEXT, AMBIGUOUS_REPAIR.

### 9.3 Reconstruction

Generate candidate A: timestamp-weighted linear interpolation between reliable bracketing observations for bounded gaps. Candidate B: constant-velocity prediction from at least two reliable observations, bounded horizon. Candidate C: geometry-assisted optimization initialized from A/B and multiple plausible starts. For missing joint p with reliable neighbors q_j and historical lengths L_j, minimize:

J(p) = lambda_T ||p-p_pred||²/s_T² + lambda_G sum_j ((||p-q_j||-L_j)/s_j)² + lambda_O ||p-p_obs||²/s_O².

Include only supported terms; omit observation term for missing points. Use SciPy least_squares with robust loss, bounded iterations and finite-value checks. Initial weights 1,1,1 with scales estimated from development data. Geometry alone can be ambiguous; reject underconstrained solutions, excessive residuals, large candidate disagreement or unsupported extrapolation. Compare candidate scores using the same available evidence; tie-break toward simpler temporal estimate. If no acceptable candidate, leave missing or retain suspect observed value flagged as invalid for features. Record uncertainty proxy from residuals and candidate spread, not calibrated confidence. Do not use hidden reference data for repair.

### 9.4 Motion-aware filtering

EMA: S_t = alpha_t X_t + (1-alpha_t) S_prev. Compute alpha_t = clip(alpha_min + (alpha_max-alpha_min)*m_t, alpha_min, alpha_max), where m_t is normalized coherent motion from reliable joints. Initial alpha_min=.2, alpha_max=.9. Apply only to valid points selected for filtering; unreliable spikes must be repaired or rejected first, not accepted merely because velocity is high. Reset state after long gaps. Use timestamps to account for variable frame rates or document resampling. Preserve original values and log filter strength. Post-validate geometry, finite values and correction magnitude; revert or flag failed repairs.

```mermaid
flowchart TD
 A[Landmark observation] --> B{Valid and reliable?}
 B -->|Yes| C{Jitter without coherent motion?}
 C -->|No| D[Retain]
 C -->|Yes| E[Adaptive filter]
 B -->|No| F[Generate temporal and geometry candidates]
 F --> G{Supported and consistent?}
 G -->|Yes| H[Repair and record uncertainty]
 G -->|No| I[Flag or preserve missing]
 D --> J[Post-validation]
 E --> J
 H --> J
 I --> J
 J --> K[Export action and provenance]
```

## 10. 3D intelligence and features

Interactive world skeleton with orbit, zoom, reset, axis labels, synchronized playback, selected landmark trajectory, raw/enhanced toggle and reliability coloring. 2D overlay uses original image coordinates; no world-to-image projection unless camera model available. Use separate labels for coordinate space and estimated depth. Geometry repair operates in world space where supported. Optional body-centric normalization: subtract hip midpoint, scale by robust torso length, optionally align shoulder/hip axes with degeneracy checks; store inverse transform. Never claim global translation from hip-centered world coordinates.

Feature definitions: distance = Euclidean norm; angle = arccos(clipped dot product / norms), invalid for zero-length vectors; velocity = coordinate difference / elapsed seconds; acceleration = velocity difference / elapsed seconds; jerk = acceleration difference / elapsed seconds. Derivatives require valid neighboring observations and timestamp checks. Generate elbow/knee angles, limb lengths, relative positions, joint displacement, speed, acceleration, jerk, movement intensity, stationary jitter, skeletal symmetry and sequence quality summaries. Frame reliability = mean available point scores plus separate coverage; feature reliability = minimum reliability of required points/frames as conservative heuristic. Invalid dependencies yield null features. Record imputed dependency flags. Motion segments use configurable speed threshold and minimum duration.

## 11. LandmarkFlow Dataset Format (.lfd)

LFD v1 is a documented ZIP container, not a proprietary binary encoding. Required entries: manifest.json, metadata.json, skeleton.json, configuration.json, raw_landmarks.csv, enhanced_landmarks.csv, reliability_map.csv, derived_features.csv, repair_history.csv. Optional evaluation.json, report.html, Parquet equivalents. Manifest lists schema version, relative paths, byte sizes, SHA-256 hashes, run ID. Metadata records source hash, dataset license/consent, coordinate conventions, timestamps, detector/model version, software versions and creation time. Original video excluded by default for privacy. Import verifies hashes, required entries, schema and size limits; reject path traversal, symlinks, duplicate entries and ZIP bombs. Export atomically; no arbitrary code execution. Round-trip test must preserve coordinates, nulls, IDs and metadata. LFD is a reproducibility contribution; compression or extension alone is not novelty.

## 12. Frontend requirements and user journeys

Desktop-first responsive UI, accessible labels, keyboard controls, light/dark theme, consistent status colors with text labels. Navigation: Dashboard, Projects, Import, Data Explorer, 3D Studio, Quality Analyzer, Processing Studio, Repair Inspector, Comparison Studio, Feature Explorer, Benchmark Lab, Export Center, Settings. Group related views into tabs to avoid unnecessary implementation overhead.

Dashboard shows real project counts, recent runs and quality summaries. Project manager supports CRUD and dataset/run history. Import shows progress and validation errors. Explorer offers frame slider, playback, landmark selection and paginated table. 3D Studio shows axes and coordinate space. Quality Analyzer displays frame×landmark heatmap, missingness and reason counts. Processing Studio offers presets, editable parameters, validation, run/cancel and progress. Repair Inspector shows before/after coordinates, method, residual and reason. Comparison synchronizes raw and enhanced skeletons. Feature Explorer plots selected joint features over time. Benchmark Lab configures seed, corruption type/severity, baselines and ablations; results show error and coverage together. Export Center downloads actual generated files. Settings manages local defaults. Every page handles loading, empty, error and success states. No fabricated metrics or nonfunctional buttons.

```mermaid
flowchart LR
 A[Create project] --> B[Import video or dataset]
 B --> C[Inspect raw data]
 C --> D[Configure and run ALRR]
 D --> E[Compare 2D and 3D results]
 E --> F[Inspect repairs and features]
 F --> G[Benchmark if reference available]
 G --> H[Export LFD and reports]
 F --> H
```

## 13. API and persistence contract

REST prefix /api/v1. JSON errors {code,message,details}; UUID identifiers; UTC creation timestamps. Use multipart uploads; validate ownership/path boundaries even in local mode. OpenAPI generated by FastAPI.

| Method/path | Purpose |
|---|---|
| GET /health | Service status |
| GET, POST /projects | List/create projects |
| GET, PATCH, DELETE /projects/{id} | Project details/update/delete |
| POST /projects/{id}/datasets | Upload and create import job |
| GET /projects/{id}/datasets | List datasets |
| GET /datasets/{id} | Metadata and schema |
| GET /datasets/{id}/frames?start=0&limit=100&space=world | Bounded frame data |
| POST /datasets/{id}/runs | Start processing with validated config |
| GET /runs/{id} | Run status/config/results |
| GET /runs/{id}/frames | Enhanced frame range |
| GET /runs/{id}/quality | Quality summary/heatmap range |
| GET /runs/{id}/repairs | Paginated repair history |
| GET /runs/{id}/features | Filtered feature series |
| POST /datasets/{id}/benchmarks | Start experiment |
| GET /benchmarks/{id} | Metrics and artifacts |
| GET /jobs/{id} | Progress/status/error |
| POST /jobs/{id}/cancel | Cooperative cancellation |
| POST /runs/{id}/exports | Generate export |
| GET /exports/{id}/download | Download completed artifact |

Long jobs return 202 with job_id. States queued/running/succeeded/failed/cancelled; progress 0–100, stage, error, timestamps. Polling initially; SSE optional. DB tables projects, datasets, runs, jobs, benchmarks, exports; foreign keys and status indexes. Store large arrays/CSV on filesystem, not SQLite rows. Directory layout data/projects/{uuid}/datasets/{uuid}/raw and runs/{uuid}/; atomic output commit; immutable raw files; independent runs. Local server binds loopback by default; remote deployment requires authentication, authorization and TLS.

## 14. Scientific evaluation protocol

Research questions: Does ALRR reduce reference-relative error versus conventional methods? Does it recover missing points without sacrificing motion? Which components matter? What computational cost and coverage does it achieve? H0: no reduction in mean sequence-level coordinate error versus selected standard baseline; H1: reduction. Predefine primary baseline and metric after development tuning but before held-out testing.

Dataset is not yet selected. Obtain permitted public pose videos or consented recordings; document official source, license, subject/video count, frames and schema. Proposed development/test split by subject or source video, never random adjacent frames. Use at least several independent sequences with stationary, slow, rapid and occluded motion; aim for 20+ sequences if feasible, report actual sample count. Extract high-quality reference observations, preserve unchanged, exclude already missing/invalid points from synthetic ground truth. A clean MediaPipe reference is a proxy, not physical ground truth. Independent annotated 2D or motion-capture data is optional stronger validation.

Corrupt copies with fixed seeds (e.g. 11, 22, 33): Gaussian noise at 0.01/0.03/0.05 torso-length units; random masking 5/15/30%; contiguous gaps 0.1/0.3/0.5 s; spikes 0.1/0.3/0.5 torso lengths at 1/3/5% of valid points; full-frame detection loss; mixed corruption; uncorrupted rapid motion as preservation control. These are proposed starting settings; record actual distributions and masks. Same inputs and masks for every method. Never expose reference to processing. Tune on development only. Compare raw, moving average, fixed EMA, median, Savitzky–Golay, One Euro, Kalman and linear interpolation where applicable. For missingness comparisons pair filters with a documented common imputation policy or compare separately. Match offline/causal access; report latency separately. Ablations: no geometry, no adaptive filtering, no temporal prediction, no reliability gating, no feature-quality propagation (feature experiment).

Metrics: per-axis MAE and RMSE on matched valid coordinates; mean Euclidean point error in same coordinate space; masked-point reconstruction error and recovery coverage; unresolved rate; stationary jitter (RMS frame displacement or acceleration on labelled stationary segments); motion preservation (velocity RMSE, peak-speed attenuation and angle error against reference); limb-length deviation; latency and FPS, extraction and processing separately. Report error alongside coverage to prevent abstention bias; compare common valid mask and report full eligible coverage. Aggregate by sequence, report mean/median and dispersion, paired bootstrap confidence intervals if sample size permits. Reliability discrimination against injected corruption can use AUROC or precision/recall; calibration only if explicitly calibrated on held-out data. Real-video results without ground truth demonstrate stability, not absolute accuracy. Optional downstream case study uses same classifier and subject-level split for raw versus enhanced features; report actual accuracy/F1 without leakage.

Report includes dataset provenance, configuration, seed, corruption mask, method versions, hardware, runtime, tables, plots, failure cases and limitations. No invented performance numbers. Numerical improvement targets established after initial baseline measurement; failure to outperform must be reported and investigated.

## 15. Nonfunctional requirements and tests

Reproducibility: deterministic processing for fixed input/config/seed where supported; hash raw before/after. Reliability: malformed files, no detections, NaNs, duplicate IDs, irregular timestamps, all-missing frames, short sequences and failed optimization handled explicitly. Performance: benchmark CPU memory and time; bounded frame responses and background jobs; no real-time guarantee. Privacy: local-first, consent and license metadata, no video upload to external services by default, safe deletion. Security: sanitize paths, enforce configurable upload limits, verify ZIP entries, no secrets in Git, restrict CORS. Accessibility: keyboard playback, readable labels, color-independent status. Maintainability: typed APIs, modular algorithms, tests and docs.

Unit tests: score bounds/unavailable signals, known geometry, interpolation, abstention, derivative units, schema, LFD hashes. Integration: video/CSV import → run → features → export → reimport; API job failure/cancel; immutable raw hash. Scientific tests: synthetic known trajectory, no corruption control, masked recovery, identical seeds, baseline parity, no leakage. UI E2E: create project, import fixture, process, inspect frame, export. Include tiny synthetic fixture and permitted sample video or acquisition instructions. Test Windows setup. Acceptance requires all P0 workflows demonstrated, actual benchmark report and documented failures; no requirement to falsify results to meet improvement goals.

## 16. Repository structure

```text
landmarkflow/
  README.md
  docs/PRD.md
  docs/architecture.md
  docs/algorithm.md
  docs/lfd-spec.md
  docs/experiments.md
  backend/
    pyproject.toml
    app/{main.py,api/,models/,schemas/,services/,jobs/}
    landmarkflow/{adapters/,validation/,quality/,repair/,filters/,geometry/,features/,formats/,benchmark/}
    tests/
  frontend/
    package.json
    src/{pages/,components/,api/,hooks/,types/,visualization/}
    tests/
  configs/default.json
  fixtures/
  scripts/
  data/  # gitignored
  .env.example
  .gitignore
```

Use actual directories, not literal brace names. Core library must not depend on frontend or API. Expose typed functions extract, validate, assess, repair, filter, features, export, benchmark. Keep processing configuration versioned; no hidden global thresholds.

## 17. Implementation roadmap and deliverables

| Weeks | Deliverable / gate |
|---|---|
| 1–2 | Verify literature, dataset permissions, environment, schemas, synthetic fixture |
| 3–4 | Extraction, raw storage, project API, minimal frontend import/explorer |
| 5–6 | Quality signals, baseline filters, benchmark harness and unit tests |
| 7–8 | Temporal/geometry ALRR, motion adaptation, abstention and validation |
| 9–10 | 3D Studio, features, LFD round-trip, repair inspection |
| 11–12 | Controlled tests, ablations, tuning freeze, held-out results |
| 13–14 | Complete frontend, export, job management and integration tests |
| 15–16 | Demo, report, paper draft, reproducibility package and limitations |

If only 12 weeks are available, combine frontend views, defer P1 and prioritize core experiments. Deliver source repository, working local app, API docs, dataset specification, experiment scripts, benchmark results, diagrams, user guide, academic report and demo video. Research paper claims must match actual evidence.

## 18. Future scope

Hand/face/holistic adapters, multi-person identity tracking, real-time causal ALRR, learned temporal reconstruction (GNN/Transformer), calibrated uncertainty, multi-camera triangulation, detector-agnostic adapters (OpenPose/YOLO Pose), Python SDK and plugin API, cloud batch processing, collaborative dataset repository, mobile integration and animation exports. Validate each extension independently. Multi-camera physical 3D is distinct from current estimated world-landmark enhancement.

## 19. Coding-agent execution instructions

Treat this document as the product contract. Inspect existing repository before edits; preserve working code and user data. If no repository exists, scaffold the stated structure. Start with a vertical slice: synthetic CSV → validate → raw storage → baseline → ALRR → export → API → minimal UI. Then implement modules in roadmap order. For every phase: state assumptions, list files changed, implement real functionality, run tests, report commands and actual results, and update docs. Do not create fake dashboards, hard-coded metrics, empty stubs presented as complete, or claim tests ran when they did not. Do not install incompatible dependencies blindly. Keep original files untouched; use separate run outputs. Use small commits/checkpoints. Ask only for blocking decisions (dataset permission, destructive operations, external deployment credentials). Do not invent dataset names, licenses, literature or benchmark values. Document deviations from this PRD. Stop and report any blocker with a reproducible error. Provide setup/run commands for Windows PowerShell and a clean environment. Complete P0 before optional modules. At each milestone demonstrate acceptance evidence, not just generated code.

## 20. Source reconciliation and open decisions

Primary source: uploaded Final PRD — LandmarkFlow v1.0, October 2026 (especially pp. 1, 7–12, 15–16). Secondary source: uploaded LandmarkFlow Course Project Synopsis Revised, especially research questions, provisional literature gap, blank dataset/methodology fields and evaluation protocol. User approved expanded direction in discussion: 3D intelligence, separate frontend/backend, LFD, ALRR, benchmark lab, applications and future scope. This V2 specification introduces concrete defaults, API, schema, optimization, security, testing and 16-week plan as engineering decisions; these are not experimentally validated. Dataset, exact semester dates, verified prior-art comparison, tuned thresholds, hardware performance and final research claims remain open. No external literature verification or implementation testing has been performed in producing this specification. Review existing adaptive filters and skeletal reconstruction literature before claiming novelty. Preserve the original synopsis and PRD as historical references.
