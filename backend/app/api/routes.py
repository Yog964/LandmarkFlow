"""API routes for projects, datasets, runs, jobs, benchmarks, and exports.

Implements all endpoints from PRD §13 under /api/v1 prefix.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.jobs.manager import job_manager
from app.models.database import Benchmark, Dataset, Export, Job, Project, Run
from app.schemas.api_schemas import (
    BenchmarkCreate,
    BenchmarkListResponse,
    BenchmarkResponse,
    DatasetListResponse,
    DatasetResponse,
    ExportCreate,
    ExportListResponse,
    ExportResponse,
    FeatureListResponse,
    FeatureRecord,
    FrameData,
    FrameListResponse,
    HealthResponse,
    JobResponse,
    ProjectCreate,
    ProjectListResponse,
    ProjectResponse,
    ProjectUpdate,
    QualitySummary,
    RepairListResponse,
    RepairRecord,
    RunCreate,
    RunListResponse,
    RunResponse,
)
from app.services.database import get_data_dir, get_db
from app.services.processing_service import (
    execute_benchmark,
    execute_processing,
    load_dataset_arrays,
    start_benchmark,
    start_processing,
)
from app.services.project_service import (
    create_project,
    delete_project,
    get_project,
    list_projects,
    update_project,
)

router = APIRouter(prefix="/api/v1")

MAX_UPLOAD_BYTES = 500 * 1024 * 1024  # 500 MB


def _safe_float(val: Any) -> float | None:
    if val is None:
        return None
    f = float(val)
    return f if np.isfinite(f) else None


def _run_to_response(run: Run, db: Session) -> RunResponse:
    job = db.query(Job).filter(Job.reference_id == run.id).first()
    return RunResponse(
        id=run.id,
        dataset_id=run.dataset_id,
        job_id=job.id if job else None,
        status=run.status,
        progress=run.progress,
        stage=run.stage,
        error_message=run.error_message,
        config_json=run.config_json,
        created_at=run.created_at,
        started_at=run.started_at,
        completed_at=run.completed_at,
        total_points=run.total_points,
        valid_before=run.valid_before,
        valid_after=run.valid_after,
        mean_reliability=run.mean_reliability,
        repairs_count=run.repairs_count,
        features_count=run.features_count,
    )


def _bench_to_response(bench: Benchmark, db: Session) -> BenchmarkResponse:
    job = db.query(Job).filter(Job.reference_id == bench.id).first()
    return BenchmarkResponse(
        id=bench.id,
        dataset_id=bench.dataset_id,
        job_id=job.id if job else None,
        status=bench.status,
        config_json=bench.config_json,
        results_json=bench.results_json,
        created_at=bench.created_at,
        completed_at=bench.completed_at,
    )


# ---- Health ----

@router.get("/health", response_model=HealthResponse)
def health_check():
    return HealthResponse(status="healthy", version="0.1.0", database="connected")


# ---- Projects ----

@router.get("/projects", response_model=ProjectListResponse)
def api_list_projects(db: Session = Depends(get_db)):
    projects = list_projects(db)
    return ProjectListResponse(
        projects=[ProjectResponse(**p) for p in projects],
        total=len(projects),
    )


@router.post("/projects", response_model=ProjectResponse, status_code=201)
def api_create_project(body: ProjectCreate, db: Session = Depends(get_db)):
    p = create_project(db, body.name, body.description)
    return ProjectResponse(
        id=p.id,
        name=p.name,
        description=p.description,
        created_at=p.created_at,
        updated_at=p.updated_at,
    )


@router.get("/projects/{project_id}", response_model=ProjectResponse)
def api_get_project(project_id: str, db: Session = Depends(get_db)):
    p = get_project(db, project_id)
    if p is None:
        raise HTTPException(404, detail="Project not found")
    datasets = db.query(Dataset).filter(Dataset.project_id == p.id).all()
    run_count = sum(db.query(Run).filter(Run.dataset_id == d.id).count() for d in datasets)
    return ProjectResponse(
        id=p.id,
        name=p.name,
        description=p.description,
        created_at=p.created_at,
        updated_at=p.updated_at,
        dataset_count=len(datasets),
        run_count=run_count,
    )


@router.patch("/projects/{project_id}", response_model=ProjectResponse)
def api_update_project(project_id: str, body: ProjectUpdate, db: Session = Depends(get_db)):
    p = update_project(db, project_id, body.name, body.description)
    if p is None:
        raise HTTPException(404, detail="Project not found")
    return ProjectResponse(
        id=p.id,
        name=p.name,
        description=p.description,
        created_at=p.created_at,
        updated_at=p.updated_at,
    )


@router.delete("/projects/{project_id}", status_code=204)
def api_delete_project(project_id: str, db: Session = Depends(get_db)):
    if not delete_project(db, project_id):
        raise HTTPException(404, detail="Project not found")
    proj_dir = get_data_dir() / "projects" / project_id
    if proj_dir.exists():
        shutil.rmtree(proj_dir, ignore_errors=True)


# ---- Datasets ----

@router.post("/projects/{project_id}/datasets", response_model=DatasetResponse, status_code=201)
async def api_upload_dataset(
    project_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    project = get_project(db, project_id)
    if project is None:
        raise HTTPException(404, detail="Project not found")

    raw_filename = Path(file.filename or "upload").name
    if not raw_filename or ".." in (file.filename or "") or "/" in (file.filename or "") or "\\" in (file.filename or ""):
        raise HTTPException(400, detail="Invalid filename")

    ext = Path(raw_filename).suffix.lower()
    if ext not in (".csv", ".lfd", ".mp4", ".avi", ".mov"):
        raise HTTPException(400, detail=f"Unsupported file type: {ext}")

    source_type = "csv" if ext == ".csv" else "lfd" if ext == ".lfd" else "video"

    content = await file.read()
    if len(content) == 0:
        raise HTTPException(400, detail="Uploaded file is empty")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(400, detail="File exceeds 500MB limit")

    source_hash = hashlib.sha256(content).hexdigest()
    data_dir = get_data_dir()
    ds_id = str(uuid.uuid4())
    ds_dir = data_dir / "projects" / project_id / "datasets" / ds_id / "raw"
    ds_dir.mkdir(parents=True, exist_ok=True)
    uploaded_path = ds_dir / raw_filename

    with open(uploaded_path, "wb") as f:
        f.write(content)

    num_frames = 0
    fps = None
    coord_space = "image_normalized"
    image_width = None
    image_height = None
    canonical_csv_path = uploaded_path

    try:
        if source_type == "csv":
            from landmarkflow.adapters.csv_adapter import read_long_csv
            parsed = read_long_csv(uploaded_path)
            num_frames = int(parsed["coordinates"].shape[0])
            coord_space = parsed.get("coordinate_space", "image_normalized")
            ts = parsed["timestamps"]
            if len(ts) > 1:
                diffs = np.diff(ts[np.isfinite(ts)])
                if len(diffs) > 0 and float(np.median(diffs)) > 0:
                    fps = 1000.0 / float(np.median(diffs))

        elif source_type == "lfd":
            from landmarkflow.adapters.csv_adapter import write_long_csv, read_long_csv
            from landmarkflow.formats.lfd_reader import read_lfd

            pkg = read_lfd(uploaded_path)
            canonical_csv_path = ds_dir / "extracted_raw.csv"
            pkg.raw_landmarks.to_csv(canonical_csv_path, index=False)
            parsed = read_long_csv(canonical_csv_path)
            num_frames = int(parsed["coordinates"].shape[0])
            coord_space = parsed.get("coordinate_space", "image_normalized")
            ts = parsed["timestamps"]
            if len(ts) > 1:
                diffs = np.diff(ts[np.isfinite(ts)])
                if len(diffs) > 0 and float(np.median(diffs)) > 0:
                    fps = 1000.0 / float(np.median(diffs))

        elif source_type == "video":
            from landmarkflow.adapters.csv_adapter import write_long_csv
            from landmarkflow.adapters.video_adapter import extract_video_landmarks

            streams = extract_video_landmarks(uploaded_path, sequence_id=ds_id)
            img_stream = streams["image_normalized"]
            canonical_csv_path = ds_dir / "extracted_landmarks.csv"
            write_long_csv(canonical_csv_path, img_stream)
            # Also store world stream if any detections exist
            if np.any(streams["world"]["validity"]):
                write_long_csv(ds_dir / "extracted_world_landmarks.csv", streams["world"])
            num_frames = int(img_stream["coordinates"].shape[0])
            fps = float(img_stream.get("fps") or 30.0)
            image_width = int(img_stream.get("image_width") or 0) or None
            image_height = int(img_stream.get("image_height") or 0) or None
            coord_space = "image_normalized"

    except Exception as e:
        shutil.rmtree(data_dir / "projects" / project_id / "datasets" / ds_id, ignore_errors=True)
        raise HTTPException(400, detail=f"Validation/extraction failed: {e}")

    dataset = Dataset(
        id=ds_id,
        project_id=project_id,
        name=raw_filename,
        source_type=source_type,
        source_hash=source_hash,
        coordinate_space=coord_space,
        num_frames=num_frames,
        fps=fps,
        image_width=image_width,
        image_height=image_height,
        file_path=str(canonical_csv_path.relative_to(data_dir)),
    )
    db.add(dataset)
    db.commit()
    db.refresh(dataset)

    return DatasetResponse(
        id=dataset.id,
        project_id=dataset.project_id,
        name=dataset.name,
        source_type=dataset.source_type,
        source_hash=dataset.source_hash,
        coordinate_space=dataset.coordinate_space,
        num_frames=dataset.num_frames,
        num_landmarks=dataset.num_landmarks,
        fps=dataset.fps,
        created_at=dataset.created_at,
    )


@router.get("/projects/{project_id}/datasets", response_model=DatasetListResponse)
def api_list_datasets(project_id: str, db: Session = Depends(get_db)):
    datasets = db.query(Dataset).filter(Dataset.project_id == project_id).order_by(Dataset.created_at.desc()).all()
    return DatasetListResponse(
        datasets=[
            DatasetResponse(
                id=d.id,
                project_id=d.project_id,
                name=d.name,
                source_type=d.source_type,
                source_hash=d.source_hash,
                coordinate_space=d.coordinate_space,
                num_frames=d.num_frames,
                num_landmarks=d.num_landmarks,
                fps=d.fps,
                created_at=d.created_at,
            )
            for d in datasets
        ],
        total=len(datasets),
    )


@router.get("/datasets/{dataset_id}", response_model=DatasetResponse)
def api_get_dataset(dataset_id: str, db: Session = Depends(get_db)):
    d = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if d is None:
        raise HTTPException(404, detail="Dataset not found")
    return DatasetResponse(
        id=d.id,
        project_id=d.project_id,
        name=d.name,
        source_type=d.source_type,
        source_hash=d.source_hash,
        coordinate_space=d.coordinate_space,
        num_frames=d.num_frames,
        num_landmarks=d.num_landmarks,
        fps=d.fps,
        created_at=d.created_at,
    )


@router.get("/datasets/{dataset_id}/frames", response_model=FrameListResponse)
def api_get_frames(
    dataset_id: str,
    start: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    space: str = Query("image_normalized"),
    db: Session = Depends(get_db),
):
    d = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if d is None:
        raise HTTPException(404, detail="Dataset not found")

    data_dir = get_data_dir()
    file_path = data_dir / d.file_path
    if not file_path.exists():
        raise HTTPException(404, detail="Dataset file not found")

    # Optional separate world CSV for video extraction
    if space == "world":
        world_csv = file_path.parent / "extracted_world_landmarks.csv"
        if world_csv.exists():
            file_path = world_csv

    from landmarkflow.adapters.csv_adapter import read_long_csv, read_long_csv_all_spaces

    all_spaces = read_long_csv_all_spaces(str(file_path))
    if space in all_spaces:
        data = all_spaces[space]
    else:
        data = read_long_csv(str(file_path))

    T = data["coordinates"].shape[0]
    end = min(start + limit, T)

    frames = []
    for t in range(start, end):
        landmarks = []
        for lm in range(33):
            landmarks.append({
                "landmark_id": lm,
                "x": _safe_float(data["coordinates"][t, lm, 0]),
                "y": _safe_float(data["coordinates"][t, lm, 1]),
                "z": _safe_float(data["coordinates"][t, lm, 2]),
                "valid": bool(data["validity"][t, lm]),
                "visibility": _safe_float(data["visibility"][t, lm]) if data["visibility"] is not None else None,
            })
        frames.append(
            FrameData(
                frame_id=int(data["frame_ids"][t]),
                timestamp_ms=float(data["timestamps"][t]),
                landmarks=landmarks,
            )
        )

    return FrameListResponse(frames=frames, total_frames=T, start=start, limit=limit)


# ---- Runs ----

@router.get("/runs", response_model=RunListResponse)
def api_list_all_runs(limit: int = Query(50, ge=1, le=200), db: Session = Depends(get_db)):
    runs = db.query(Run).order_by(Run.created_at.desc()).limit(limit).all()
    return RunListResponse(
        runs=[_run_to_response(r, db) for r in runs],
        total=len(runs),
    )


@router.get("/datasets/{dataset_id}/runs", response_model=RunListResponse)
def api_list_dataset_runs(dataset_id: str, db: Session = Depends(get_db)):
    runs = db.query(Run).filter(Run.dataset_id == dataset_id).order_by(Run.created_at.desc()).all()
    return RunListResponse(
        runs=[_run_to_response(r, db) for r in runs],
        total=len(runs),
    )


@router.post("/datasets/{dataset_id}/runs", response_model=RunResponse, status_code=202)
def api_create_run(dataset_id: str, body: RunCreate, db: Session = Depends(get_db)):
    try:
        run, job = start_processing(db, dataset_id, body.config)
    except ValueError as e:
        raise HTTPException(404, detail=str(e))

    # Execute via background worker when lifespan started it; inline fallback otherwise
    if not job_manager._running:
        execute_processing(db, run.id)
        db.refresh(run)

    return _run_to_response(run, db)


@router.get("/runs/{run_id}", response_model=RunResponse)
def api_get_run(run_id: str, db: Session = Depends(get_db)):
    run = db.query(Run).filter(Run.id == run_id).first()
    if run is None:
        raise HTTPException(404, detail="Run not found")
    return _run_to_response(run, db)


@router.get("/runs/{run_id}/frames", response_model=FrameListResponse)
def api_get_run_frames(
    run_id: str,
    start: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    db: Session = Depends(get_db),
):
    run = db.query(Run).filter(Run.id == run_id).first()
    if run is None:
        raise HTTPException(404, detail="Run not found")
    if run.status != "succeeded" or not run.output_dir:
        raise HTTPException(400, detail="Run results not ready")

    dataset = db.query(Dataset).filter(Dataset.id == run.dataset_id).first()
    if dataset is None:
        raise HTTPException(404, detail="Dataset not found")

    data_dir = get_data_dir()
    output_dir = data_dir / run.output_dir
    raw_data = load_dataset_arrays(dataset)

    coords_path = output_dir / "enhanced_coords.npy"
    if not coords_path.exists():
        raise HTTPException(404, detail="Enhanced coordinates not found")
    enhanced_coords = np.load(coords_path)

    rel_path = output_dir / "reliability.npy"
    reliability = np.load(rel_path) if rel_path.exists() else None
    imp_path = output_dir / "is_imputed.npy"
    is_imputed = np.load(imp_path) if imp_path.exists() else None
    act_path = output_dir / "actions.npy"
    actions = np.load(act_path, allow_pickle=True) if act_path.exists() else None

    T = enhanced_coords.shape[0]
    end = min(start + limit, T)

    frames = []
    for t in range(start, end):
        landmarks = []
        for lm in range(33):
            x, y, z = enhanced_coords[t, lm, 0], enhanced_coords[t, lm, 1], enhanced_coords[t, lm, 2]
            valid = bool(np.isfinite(x) and np.isfinite(y) and np.isfinite(z))
            landmarks.append({
                "landmark_id": lm,
                "x": _safe_float(x),
                "y": _safe_float(y),
                "z": _safe_float(z),
                "valid": valid,
                "reliability": _safe_float(reliability[t, lm]) if reliability is not None else None,
                "is_imputed": bool(is_imputed[t, lm]) if is_imputed is not None else False,
                "action": str(actions[t, lm]) if actions is not None else None,
                "visibility": _safe_float(raw_data["visibility"][t, lm]) if raw_data.get("visibility") is not None else None,
            })
        frames.append(
            FrameData(
                frame_id=int(raw_data["frame_ids"][t]),
                timestamp_ms=float(raw_data["timestamps"][t]),
                landmarks=landmarks,
            )
        )

    return FrameListResponse(frames=frames, total_frames=T, start=start, limit=limit)


@router.get("/runs/{run_id}/quality", response_model=QualitySummary)
def api_get_quality(
    run_id: str,
    start: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db),
):
    run = db.query(Run).filter(Run.id == run_id).first()
    if run is None:
        raise HTTPException(404, detail="Run not found")
    if not run.output_dir:
        raise HTTPException(404, detail="Quality data not available")

    data_dir = get_data_dir()
    output_dir = data_dir / run.output_dir
    summary_path = output_dir / "summary.json"
    if not summary_path.exists():
        raise HTTPException(404, detail="Quality data not available")

    with open(summary_path, encoding="utf-8") as f:
        summary = json.load(f)

    rel_matrix: list[list[float | None]] = []
    frame_ids: list[int] = []
    rel_path = output_dir / "reliability.npy"
    if rel_path.exists():
        rel = np.load(rel_path)
        T = rel.shape[0]
        end = min(start + limit, T)
        frame_ids = list(range(start, end))
        for t in range(start, end):
            rel_matrix.append([_safe_float(rel[t, lm]) for lm in range(rel.shape[1])])

    return QualitySummary(
        mean_reliability=float(summary.get("mean_reliability", 0)),
        coverage_before=summary.get("valid_before", 0) / max(summary.get("total_points", 1), 1),
        coverage_after=summary.get("valid_after", 0) / max(summary.get("total_points", 1), 1),
        action_counts=summary.get("action_counts", {}),
        anomaly_counts=summary.get("anomaly_counts", {}),
        frame_ids=frame_ids,
        reliability_matrix=rel_matrix,
    )


@router.get("/runs/{run_id}/repairs", response_model=RepairListResponse)
def api_get_repairs(
    run_id: str,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=500),
    db: Session = Depends(get_db),
):
    run = db.query(Run).filter(Run.id == run_id).first()
    if run is None:
        raise HTTPException(404, detail="Run not found")

    repair_path = (get_data_dir() / run.output_dir / "repair_history.json") if run.output_dir else None
    if repair_path and repair_path.exists():
        with open(repair_path, encoding="utf-8") as f:
            history = json.load(f)

        total = len(history)
        start = (page - 1) * page_size
        end = start + page_size
        page_items = history[start:end]

        repairs = []
        for r in page_items:
            repairs.append(
                RepairRecord(
                    frame_id=int(r.get("frame_id", 0)),
                    landmark_id=int(r.get("landmark_id", 0)),
                    method=str(r.get("selected") or "abstain"),
                    residual=_safe_float(r.get("residual")),
                    uncertainty=_safe_float(r.get("uncertainty")),
                    reason_codes=list(r.get("reason_codes", [])),
                    rejection_reason=r.get("rejection_reason"),
                    x_raw=_safe_float(r.get("x_raw")),
                    y_raw=_safe_float(r.get("y_raw")),
                    z_raw=_safe_float(r.get("z_raw")),
                    x_clean=_safe_float(r.get("x_clean")),
                    y_clean=_safe_float(r.get("y_clean")),
                    z_clean=_safe_float(r.get("z_clean")),
                )
            )

        return RepairListResponse(repairs=repairs, total=total, page=page, page_size=page_size)

    return RepairListResponse(repairs=[], total=0, page=page, page_size=page_size)


@router.get("/runs/{run_id}/features", response_model=FeatureListResponse)
def api_get_features(
    run_id: str,
    feature_id: str | None = Query(None),
    start: int = Query(0, ge=0),
    limit: int = Query(500, ge=1, le=5000),
    db: Session = Depends(get_db),
):
    run = db.query(Run).filter(Run.id == run_id).first()
    if run is None:
        raise HTTPException(404, detail="Run not found")

    features_path = (get_data_dir() / run.output_dir / "features.csv") if run.output_dir else None
    if features_path and features_path.exists():
        import pandas as pd

        df = pd.read_csv(features_path)
        available_features = sorted(df["feature_id"].dropna().unique().tolist()) if "feature_id" in df.columns else []

        if feature_id:
            df = df[df["feature_id"] == feature_id]

        total = len(df)
        df = df.iloc[start : start + limit]

        features = []
        for _, row in df.iterrows():
            val = row.get("value")
            if pd.isna(val):
                continue
            features.append(
                FeatureRecord(
                    frame_id=int(row.get("frame_id", 0)),
                    timestamp_ms=float(row.get("timestamp_ms", 0)),
                    feature_id=str(row.get("feature_id", "")),
                    value=float(val),
                    unit=str(row.get("unit", "")),
                    reliability=_safe_float(row.get("reliability")) if pd.notna(row.get("reliability")) else None,
                    is_imputed=bool(row.get("is_imputed")) if "is_imputed" in row and pd.notna(row.get("is_imputed")) else None,
                )
            )

        return FeatureListResponse(features=features, total=total, available_features=available_features)

    return FeatureListResponse(features=[], total=0, available_features=[])


# ---- Benchmarks ----

@router.post("/datasets/{dataset_id}/benchmarks", response_model=BenchmarkResponse, status_code=202)
def api_create_benchmark(dataset_id: str, body: BenchmarkCreate, db: Session = Depends(get_db)):
    try:
        bench, _job = start_benchmark(db, dataset_id, body.model_dump())
    except ValueError as e:
        raise HTTPException(404, detail=str(e))

    if not job_manager._running:
        execute_benchmark(db, bench.id)
        db.refresh(bench)

    return _bench_to_response(bench, db)


@router.get("/datasets/{dataset_id}/benchmarks", response_model=BenchmarkListResponse)
def api_list_benchmarks(dataset_id: str, db: Session = Depends(get_db)):
    items = db.query(Benchmark).filter(Benchmark.dataset_id == dataset_id).order_by(Benchmark.created_at.desc()).all()
    return BenchmarkListResponse(
        benchmarks=[_bench_to_response(b, db) for b in items],
        total=len(items),
    )


@router.get("/benchmarks/{benchmark_id}", response_model=BenchmarkResponse)
def api_get_benchmark(benchmark_id: str, db: Session = Depends(get_db)):
    bench = db.query(Benchmark).filter(Benchmark.id == benchmark_id).first()
    if bench is None:
        raise HTTPException(404, detail="Benchmark not found")
    return _bench_to_response(bench, db)


# ---- Jobs ----

@router.get("/jobs/{job_id}", response_model=JobResponse)
def api_get_job(job_id: str, db: Session = Depends(get_db)):
    job = db.query(Job).filter(Job.id == job_id).first()
    if job is None:
        raise HTTPException(404, detail="Job not found")
    return JobResponse(
        id=job.id,
        job_type=job.job_type,
        status=job.status,
        progress=job.progress,
        stage=job.stage,
        error_message=job.error_message,
        created_at=job.created_at,
        started_at=job.started_at,
        completed_at=job.completed_at,
    )


@router.post("/jobs/{job_id}/cancel", response_model=JobResponse)
def api_cancel_job(job_id: str, db: Session = Depends(get_db)):
    job = db.query(Job).filter(Job.id == job_id).first()
    if job is None:
        raise HTTPException(404, detail="Job not found")
    if job.status in ("queued", "running"):
        job.status = "cancelled"
        job.stage = "cancelled"
        job.completed_at = datetime.now(timezone.utc)
        # Also mark linked run cancelled if queued
        run = db.query(Run).filter(Run.id == job.reference_id).first()
        if run and run.status in ("queued", "running"):
            run.status = "cancelled"
            run.stage = "cancelled"
            run.completed_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(job)
    return JobResponse(
        id=job.id,
        job_type=job.job_type,
        status=job.status,
        progress=job.progress,
        stage=job.stage,
        error_message=job.error_message,
        created_at=job.created_at,
        started_at=job.started_at,
        completed_at=job.completed_at,
    )


# ---- Exports ----

@router.get("/runs/{run_id}/exports", response_model=ExportListResponse)
def api_list_exports(run_id: str, db: Session = Depends(get_db)):
    exports = db.query(Export).filter(Export.run_id == run_id).order_by(Export.created_at.desc()).all()
    return ExportListResponse(
        exports=[
            ExportResponse(
                id=e.id,
                run_id=e.run_id,
                format=e.format,
                status=e.status,
                file_size=e.file_size,
                created_at=e.created_at,
            )
            for e in exports
        ],
        total=len(exports),
    )


@router.post("/runs/{run_id}/exports", response_model=ExportResponse, status_code=201)
def api_create_export(run_id: str, body: ExportCreate, db: Session = Depends(get_db)):
    run = db.query(Run).filter(Run.id == run_id).first()
    if run is None:
        raise HTTPException(404, detail="Run not found")
    if run.status != "succeeded":
        raise HTTPException(400, detail="Run has not succeeded")
    if body.format not in ("lfd", "csv", "report"):
        raise HTTPException(400, detail=f"Unsupported export format: {body.format}")

    export = Export(run_id=run_id, format=body.format, status="pending")
    db.add(export)
    db.commit()
    db.refresh(export)

    data_dir = get_data_dir()
    try:
        output_dir = data_dir / run.output_dir if run.output_dir else None
        if output_dir is None or not output_dir.exists():
            raise ValueError("Run output directory not found")

        export_dir = output_dir / "exports"
        export_dir.mkdir(parents=True, exist_ok=True)
        dataset = db.query(Dataset).filter(Dataset.id == run.dataset_id).first()

        if body.format == "lfd":
            if dataset is None:
                raise ValueError("Dataset not found")
            export_path = export_dir / f"export_{export.id}.lfd"
            raw_data = load_dataset_arrays(dataset)

            import pandas as pd

            features_df = pd.read_csv(output_dir / "features.csv") if (output_dir / "features.csv").exists() else pd.DataFrame()
            with open(output_dir / "repair_history.json", encoding="utf-8") as f:
                repair_history = json.load(f) if (output_dir / "repair_history.json").exists() else []
            reliability = np.load(output_dir / "reliability.npy") if (output_dir / "reliability.npy").exists() else np.array([])
            enhanced_coords = np.load(output_dir / "enhanced_coords.npy") if (output_dir / "enhanced_coords.npy").exists() else raw_data["coordinates"]
            summary = json.load(open(output_dir / "summary.json", encoding="utf-8")) if (output_dir / "summary.json").exists() else None

            from landmarkflow.formats.lfd_writer import write_lfd

            config = json.loads(run.config_json) if run.config_json else {}
            write_lfd(
                str(export_path),
                raw_data,
                {"coordinates": enhanced_coords},
                features_df,
                repair_history,
                reliability,
                config,
                evaluation=summary,
            )

        elif body.format == "csv":
            export_path = export_dir / f"enhanced_{export.id}.csv"
            enhanced_csv = output_dir / "enhanced_landmarks.csv"
            if not enhanced_csv.exists():
                raise ValueError("enhanced_landmarks.csv not found")
            shutil.copy(enhanced_csv, export_path)

        elif body.format == "report":
            export_path = export_dir / f"report_{export.id}.html"
            summary = json.load(open(output_dir / "summary.json", encoding="utf-8")) if (output_dir / "summary.json").exists() else {}
            repair_history = json.load(open(output_dir / "repair_history.json", encoding="utf-8")) if (output_dir / "repair_history.json").exists() else []
            config = json.loads(run.config_json) if run.config_json else {}

            from landmarkflow.formats.report import generate_html_report

            generate_html_report(
                export_path,
                dataset_name=dataset.name if dataset else run.dataset_id,
                run_id=run.id,
                summary=summary,
                repairs=repair_history,
                config=config,
            )

        export.file_path = str(export_path.relative_to(data_dir))
        export.file_size = export_path.stat().st_size if export_path.exists() else 0
        export.status = "ready"
        db.commit()
        db.refresh(export)

    except Exception as e:
        export.status = "failed"
        db.commit()
        raise HTTPException(500, detail=f"Export failed: {e}")

    return ExportResponse(
        id=export.id,
        run_id=export.run_id,
        format=export.format,
        status=export.status,
        file_size=export.file_size,
        created_at=export.created_at,
    )


@router.get("/exports/{export_id}/download")
def api_download_export(export_id: str, db: Session = Depends(get_db)):
    export = db.query(Export).filter(Export.id == export_id).first()
    if export is None:
        raise HTTPException(404, detail="Export not found")
    if export.status != "ready":
        raise HTTPException(400, detail="Export is not ready")

    file_path = get_data_dir() / export.file_path
    if not file_path.exists():
        raise HTTPException(404, detail="Export file not found")

    media_type = (
        "text/html"
        if export.format == "report"
        else "text/csv"
        if export.format == "csv"
        else "application/zip"
    )
    return FileResponse(
        str(file_path),
        filename=file_path.name,
        media_type=media_type,
    )
