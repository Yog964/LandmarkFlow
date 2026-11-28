"""Processing & benchmark service — orchestrates pipeline and benchmark execution."""

from __future__ import annotations

import json
import os
import traceback
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from sqlalchemy.orm import Session

from app.models.database import Benchmark, Dataset, Job, Run
from app.services.database import get_data_dir
from landmarkflow.adapters.csv_adapter import read_long_csv, write_enhanced_csv
from landmarkflow.benchmark.runner import BenchmarkRunner
from landmarkflow.pipeline import PipelineConfig, PipelineResult, run_pipeline


def _safe_json_float(val: Any) -> float | None:
    """Convert float to Python float or None if non-finite."""
    if val is None:
        return None
    f = float(val)
    return f if np.isfinite(f) else None


def load_dataset_arrays(dataset: Dataset) -> dict[str, Any]:
    """Load structured landmark arrays for a dataset (CSV, extracted video CSV, or LFD)."""
    data_dir = get_data_dir()
    raw_path = data_dir / dataset.file_path
    return read_long_csv(raw_path)


def _apply_config_overrides(config: PipelineConfig, config_dict: dict[str, Any]) -> PipelineConfig:
    """Apply flat or nested config dict overrides onto PipelineConfig."""
    if not config_dict:
        return config

    # Flat keys directly on PipelineConfig
    for key, val in config_dict.items():
        if hasattr(config, key):
            setattr(config, key, val)

    # Nested keys matching configs/default.json or Settings UI format
    if "quality" in config_dict and isinstance(config_dict["quality"], dict):
        q = config_dict["quality"]
        if "weights" in q and isinstance(q["weights"], dict):
            config.quality_weights = q["weights"]
        if "scale_floor" in q:
            config.scale_floor = float(q["scale_floor"])
        if "geometry_min_reliable_samples" in q:
            config.min_geometry_samples = int(q["geometry_min_reliable_samples"])

    if "thresholds" in config_dict and isinstance(config_dict["thresholds"], dict):
        t = config_dict["thresholds"]
        config.high_threshold = float(t.get("reliability_high", config.high_threshold))
        config.low_threshold = float(t.get("reliability_low", config.low_threshold))
        config.max_interpolation_gap_seconds = float(
            t.get("max_interpolation_gap_s", config.max_interpolation_gap_seconds)
        )

    if "alrr" in config_dict and isinstance(config_dict["alrr"], dict):
        t = config_dict["alrr"].get("thresholds", {})
        if isinstance(t, dict):
            if "retain_above" in t:
                config.high_threshold = float(t["retain_above"])
            if "filter_above" in t:
                config.low_threshold = float(t["filter_above"])

    if "reconstruction" in config_dict and isinstance(config_dict["reconstruction"], dict):
        r = config_dict["reconstruction"]
        config.lambda_temporal = float(r.get("lambda_temporal", config.lambda_temporal))
        config.lambda_geometry = float(r.get("lambda_geometry", config.lambda_geometry))
        config.lambda_observation = float(r.get("lambda_observation", config.lambda_observation))
        config.max_iterations = int(r.get("max_iterations", config.max_iterations))
        config.max_candidate_disagreement = float(
            r.get("max_candidate_disagreement", config.max_candidate_disagreement)
        )

    if "filtering" in config_dict and isinstance(config_dict["filtering"], dict):
        f_cfg = config_dict["filtering"]
        config.alpha_min = float(f_cfg.get("alpha_min", config.alpha_min))
        config.alpha_max = float(f_cfg.get("alpha_max", config.alpha_max))
        config.gap_reset_seconds = float(f_cfg.get("reset_after_gap_s", config.gap_reset_seconds))

    return config


def _is_job_cancelled(db: Session, reference_id: str) -> bool:
    job = db.query(Job).filter(Job.reference_id == reference_id).first()
    if job is not None:
        db.refresh(job)
        return job.status == "cancelled"
    return False


def start_processing(
    db: Session,
    dataset_id: str,
    config_dict: dict[str, Any],
) -> tuple[Run, Job]:
    """Create a run and queued job for processing a dataset."""
    dataset = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if dataset is None:
        raise ValueError(f"Dataset {dataset_id} not found")

    run = Run(
        dataset_id=dataset_id,
        config_json=json.dumps(config_dict),
        status="queued",
        stage="queued",
    )
    db.add(run)
    db.flush()

    job = Job(
        job_type="process",
        reference_id=run.id,
        status="queued",
        stage="queued",
    )
    db.add(job)
    db.commit()
    db.refresh(run)
    db.refresh(job)

    return run, job


def execute_processing(db: Session, run_id: str) -> None:
    """Execute the processing pipeline for a run. Called by job worker."""
    run = db.query(Run).filter(Run.id == run_id).first()
    if run is None:
        return

    job = db.query(Job).filter(Job.reference_id == run.id).first()
    if job and job.status == "cancelled":
        run.status = "cancelled"
        run.stage = "cancelled"
        run.completed_at = datetime.now(timezone.utc)
        db.commit()
        return

    dataset = db.query(Dataset).filter(Dataset.id == run.dataset_id).first()
    if dataset is None:
        run.status = "failed"
        run.stage = "failed"
        run.error_message = "Dataset not found"
        run.completed_at = datetime.now(timezone.utc)
        if job:
            job.status = "failed"
            job.error_message = run.error_message
            job.completed_at = datetime.now(timezone.utc)
        db.commit()
        return

    run.status = "running"
    run.started_at = datetime.now(timezone.utc)
    run.stage = "loading"
    run.progress = 5.0
    if job:
        job.stage = "loading"
        job.progress = 5.0
    db.commit()

    try:
        # 1. Load raw data
        data = load_dataset_arrays(dataset)

        if _is_job_cancelled(db, run.id):
            run.status = "cancelled"
            run.stage = "cancelled"
            run.completed_at = datetime.now(timezone.utc)
            db.commit()
            return

        run.stage = "processing"
        run.progress = 20.0
        if job:
            job.stage = "processing"
            job.progress = 20.0
        db.commit()

        # 2. Parse config
        config_dict = json.loads(run.config_json) if run.config_json else {}
        config = _apply_config_overrides(PipelineConfig(), config_dict)

        # 3. Run pipeline
        result = run_pipeline(data, config)

        if _is_job_cancelled(db, run.id):
            run.status = "cancelled"
            run.stage = "cancelled"
            run.completed_at = datetime.now(timezone.utc)
            db.commit()
            return

        run.progress = 80.0
        run.stage = "saving"
        if job:
            job.stage = "saving"
            job.progress = 80.0
        db.commit()

        # 4. Save outputs atomically under run directory
        data_dir = get_data_dir()
        output_dir = data_dir / "projects" / dataset.project_id / "runs" / run.id
        output_dir.mkdir(parents=True, exist_ok=True)

        # Enhanced CSV (full PRD §8 schema)
        anomaly_map = result.validation.anomaly_map or [
            [[] for _ in range(data["coordinates"].shape[1])]
            for _ in range(data["coordinates"].shape[0])
        ]
        enhanced_path = output_dir / "enhanced_landmarks.csv"
        write_enhanced_csv(
            enhanced_path,
            data,
            result.enhanced_coords,
            result.quality.reliability,
            result.quality.reliability,
            result.decisions.actions,
            anomaly_map,
            result.reconstruction.methods,
            result.reconstruction.is_imputed,
            result.reconstruction.uncertainty,
        )

        # Save enhanced coordinates & metadata arrays for fast API frame/quality serving
        np.save(output_dir / "enhanced_coords.npy", result.enhanced_coords)
        np.save(output_dir / "reliability.npy", result.quality.reliability)
        np.save(output_dir / "is_imputed.npy", result.reconstruction.is_imputed)
        actions_str = np.vectorize(lambda a: a.value if hasattr(a, "value") else str(a))(result.decisions.actions)
        np.save(output_dir / "actions.npy", actions_str)

        # Features CSV
        features_path = output_dir / "features.csv"
        result.features.dataframe.to_csv(features_path, index=False, float_format="%.8f")

        # Enriched repair history with before/after coords, residual, uncertainty, and reason codes
        enriched_repairs = _enrich_repair_history(data, result, anomaly_map)
        repair_path = output_dir / "repair_history.json"
        with open(repair_path, "w", encoding="utf-8") as f:
            json.dump(enriched_repairs, f, default=str, indent=2)

        # Anomaly counts & action counts
        anomaly_counts = _count_anomalies(anomaly_map)
        action_counts = _count_actions(result.decisions.actions)

        # Summary JSON
        mean_rel_val = float(np.nanmean(result.quality.reliability)) if np.any(np.isfinite(result.quality.reliability)) else 0.0
        summary_path = output_dir / "summary.json"
        summary = {
            "raw_hash": result.raw_hash,
            "timing": result.timing,
            "total_points": int(data["validity"].size),
            "valid_before": int(data["validity"].sum()),
            "valid_after": int(result.enhanced_validity.sum()),
            "mean_reliability": mean_rel_val,
            "repairs_count": int(result.reconstruction.is_imputed.sum()),
            "features_count": len(result.features.features),
            "action_counts": action_counts,
            "anomaly_counts": anomaly_counts,
        }
        with open(summary_path, "w", encoding="utf-8") as f:
            json.dump(summary, f, indent=2)

        run.output_dir = str(output_dir.relative_to(data_dir))
        run.status = "succeeded"
        run.progress = 100.0
        run.stage = "complete"
        run.completed_at = datetime.now(timezone.utc)
        run.total_points = summary["total_points"]
        run.valid_before = summary["valid_before"]
        run.valid_after = summary["valid_after"]
        run.mean_reliability = summary["mean_reliability"]
        run.repairs_count = summary["repairs_count"]
        run.features_count = summary["features_count"]

        if job:
            job.status = "succeeded"
            job.progress = 100.0
            job.stage = "complete"
            job.completed_at = datetime.now(timezone.utc)

        db.commit()

    except Exception as e:
        run.status = "failed"
        run.stage = "failed"
        run.error_message = f"{type(e).__name__}: {str(e)}\n{traceback.format_exc()}"
        run.completed_at = datetime.now(timezone.utc)

        if job:
            job.status = "failed"
            job.stage = "failed"
            job.error_message = run.error_message
            job.completed_at = datetime.now(timezone.utc)

        db.commit()


def start_benchmark(
    db: Session,
    dataset_id: str,
    config_dict: dict[str, Any],
) -> tuple[Benchmark, Job]:
    """Create a benchmark record and queued job."""
    dataset = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if dataset is None:
        raise ValueError(f"Dataset {dataset_id} not found")

    bench = Benchmark(
        dataset_id=dataset_id,
        config_json=json.dumps(config_dict),
        status="queued",
    )
    db.add(bench)
    db.flush()

    job = Job(
        job_type="benchmark",
        reference_id=bench.id,
        status="queued",
        stage="queued",
    )
    db.add(job)
    db.commit()
    db.refresh(bench)
    db.refresh(job)
    return bench, job


def execute_benchmark(db: Session, benchmark_id: str) -> None:
    """Execute BenchmarkRunner experiment for a dataset. Called by job worker."""
    bench = db.query(Benchmark).filter(Benchmark.id == benchmark_id).first()
    if bench is None:
        return

    job = db.query(Job).filter(Job.reference_id == bench.id).first()
    dataset = db.query(Dataset).filter(Dataset.id == bench.dataset_id).first()
    if dataset is None:
        bench.status = "failed"
        bench.results_json = json.dumps({"error": "Dataset not found"})
        bench.completed_at = datetime.now(timezone.utc)
        if job:
            job.status = "failed"
            job.error_message = "Dataset not found"
            job.completed_at = datetime.now(timezone.utc)
        db.commit()
        return

    bench.status = "running"
    if job:
        job.status = "running"
        job.stage = "running_benchmark"
        job.progress = 10.0
    db.commit()

    try:
        data = load_dataset_arrays(dataset)
        cfg = json.loads(bench.config_json) if bench.config_json else {}

        corruption_configs = cfg.get("corruption_configs") or [
            {"type": "gaussian_noise", "levels": [0.02, 0.05]},
            {"type": "random_masking", "levels": [0.1, 0.2]},
        ]
        methods = cfg.get("methods") or ["raw", "moving_average", "linear_interpolation", "alrr"]
        seeds = cfg.get("seeds") or [11, 22, 33]

        runner = BenchmarkRunner(data, PipelineConfig())
        result = runner.run_experiment(corruption_configs, methods, seeds)

        experiments_out = []
        for exp in result.experiments:
            experiments_out.append({
                "corruption_type": exp.corruption_type,
                "corruption_level": float(exp.corruption_level),
                "seed": exp.seed,
                "methods": [
                    {
                        "method": mr.method_name,
                        "elapsed_seconds": float(mr.elapsed_seconds),
                        "metrics": {
                            k: _safe_json_float(v) if isinstance(v, (int, float, np.floating, np.integer)) else v
                            for k, v in mr.metrics.items()
                        },
                    }
                    for mr in exp.method_results
                ],
            })

        # Clean summary NaN/Inf values
        clean_summary: dict[str, Any] = {}
        for m_name, metrics_map in result.summary.items():
            clean_summary[m_name] = {
                metric_k: {
                    stat_k: _safe_json_float(stat_v)
                    for stat_k, stat_v in stats.items()
                }
                for metric_k, stats in metrics_map.items()
            }

        payload = {
            "provenance": result.provenance,
            "summary": clean_summary,
            "experiments": experiments_out,
        }

        bench.results_json = json.dumps(payload)
        bench.status = "succeeded"
        bench.completed_at = datetime.now(timezone.utc)

        if job:
            job.status = "succeeded"
            job.progress = 100.0
            job.stage = "complete"
            job.completed_at = datetime.now(timezone.utc)

        db.commit()

    except Exception as e:
        bench.status = "failed"
        bench.results_json = json.dumps({"error": f"{type(e).__name__}: {str(e)}"})
        bench.completed_at = datetime.now(timezone.utc)
        if job:
            job.status = "failed"
            job.stage = "failed"
            job.error_message = f"{type(e).__name__}: {str(e)}\n{traceback.format_exc()}"
            job.completed_at = datetime.now(timezone.utc)
        db.commit()


def _enrich_repair_history(
    data: dict[str, Any],
    result: PipelineResult,
    anomaly_map: list[list[list[str]]],
) -> list[dict[str, Any]]:
    """Enrich repair records with raw/clean coordinates, residual, uncertainty, and reason codes."""
    raw_coords = data["coordinates"]
    clean_coords = result.enhanced_coords
    frame_ids = data["frame_ids"]
    T = raw_coords.shape[0]
    frame_idx_by_id = {int(frame_ids[i]): i for i in range(T)}

    enriched: list[dict[str, Any]] = []
    for rec in result.reconstruction.repair_history:
        f_idx = int(rec.get("frame_id", 0))
        lm = int(rec.get("landmark_id", 0))
        if f_idx >= T and f_idx in frame_idx_by_id:
            f_idx = frame_idx_by_id[f_idx]

        selected = rec.get("selected")
        cand_map = rec.get("candidates", {})
        residual = None
        if selected and selected in cand_map:
            residual = _safe_json_float(cand_map[selected].get("residual"))
        elif 0 <= f_idx < T:
            residual = _safe_json_float(result.reconstruction.residuals[f_idx, lm])

        uncertainty = _safe_json_float(result.reconstruction.uncertainty[f_idx, lm]) if 0 <= f_idx < T else None
        reasons = anomaly_map[f_idx][lm] if (0 <= f_idx < len(anomaly_map) and 0 <= lm < len(anomaly_map[f_idx])) else []

        item = dict(rec)
        item["frame_id"] = int(frame_ids[f_idx]) if 0 <= f_idx < T else f_idx
        item["residual"] = residual
        item["uncertainty"] = uncertainty
        item["reason_codes"] = list(reasons)
        if 0 <= f_idx < T:
            item["x_raw"] = _safe_json_float(raw_coords[f_idx, lm, 0])
            item["y_raw"] = _safe_json_float(raw_coords[f_idx, lm, 1])
            item["z_raw"] = _safe_json_float(raw_coords[f_idx, lm, 2])
            item["x_clean"] = _safe_json_float(clean_coords[f_idx, lm, 0])
            item["y_clean"] = _safe_json_float(clean_coords[f_idx, lm, 1])
            item["z_clean"] = _safe_json_float(clean_coords[f_idx, lm, 2])
        enriched.append(item)
    return enriched


def _count_actions(actions) -> dict[str, int]:
    """Count action types cleanly using enum values."""
    flat = [a.value if hasattr(a, "value") else str(a) for a in actions.flatten()]
    return dict(Counter(flat))


def _count_anomalies(anomaly_map: list[list[list[str]]]) -> dict[str, int]:
    """Count anomaly reason codes across all frames and landmarks."""
    counts: Counter[str] = Counter()
    for frame_row in anomaly_map:
        for reasons in frame_row:
            counts.update(reasons)
    return dict(counts)
