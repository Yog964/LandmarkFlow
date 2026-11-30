"""Processing & benchmark service — orchestrates pipeline and benchmark execution."""

from __future__ import annotations

import json
import os
import shutil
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
from landmarkflow.constants import Action, STABLE_LIMB_PAIRS
from landmarkflow.pipeline import PipelineConfig, PipelineResult, run_pipeline
from landmarkflow.quality.scorer import assess_quality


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

        # Compute post-repair reliability for genuine before/after comparison
        post_data = {
            **data,
            "coordinates": result.enhanced_coords,
            "validity": result.enhanced_validity,
        }
        post_quality = assess_quality(
            post_data,
            weights=config.quality_weights,
            scale_floor=config.scale_floor,
            min_geometry_samples=config.min_geometry_samples,
            temporal_window=config.temporal_window,
        )

        validated_actions = result.post_validation.validated_actions
        effective_is_imputed = result.effective_is_imputed
        actions_str = np.vectorize(lambda a: a.value if hasattr(a, "value") else str(a))(validated_actions)
        raw_methods = result.reconstruction.methods
        methods_str = np.empty_like(actions_str, dtype=object)
        for t_i in range(actions_str.shape[0]):
            for lm_i in range(actions_str.shape[1]):
                act_val = str(actions_str[t_i, lm_i]).upper()
                m_raw = raw_methods[t_i, lm_i]
                m_val = m_raw.value if hasattr(m_raw, "value") else str(m_raw)
                if act_val == "FLAG":
                    methods_str[t_i, lm_i] = "abstain" if result.reconstruction.is_imputed[t_i, lm_i] else "none"
                elif act_val == "REPAIR" and m_val in ("temporal_interp", "const_velocity", "geometry_assisted", "abstain"):
                    methods_str[t_i, lm_i] = m_val
                elif act_val == "FILTER":
                    methods_str[t_i, lm_i] = "adaptive_ema"
                else:
                    methods_str[t_i, lm_i] = "none"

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
            post_quality.reliability,
            actions_str,
            anomaly_map,
            methods_str,
            effective_is_imputed,
            result.reconstruction.uncertainty,
        )

        # Copy enhanced CSV as processed_landmarks.csv for unified naming
        processed_path = output_dir / "processed_landmarks.csv"
        shutil.copy2(enhanced_path, processed_path)

        # Save enhanced coordinates & metadata arrays for fast API frame/quality serving
        np.save(output_dir / "enhanced_coords.npy", result.enhanced_coords)
        np.save(output_dir / "reliability.npy", result.quality.reliability)
        np.save(output_dir / "reliability_after.npy", post_quality.reliability)
        np.save(output_dir / "is_imputed.npy", effective_is_imputed)
        np.save(output_dir / "actions.npy", actions_str)
        np.save(output_dir / "methods.npy", methods_str)

        with open(output_dir / "anomaly_map.json", "w", encoding="utf-8") as f:
            json.dump(anomaly_map, f)

        # Features CSV (both features.csv and derived_features.csv)
        features_path = output_dir / "features.csv"
        result.features.dataframe.to_csv(features_path, index=False, float_format="%.8f")
        derived_features_path = output_dir / "derived_features.csv"
        shutil.copy2(features_path, derived_features_path)

        # Enriched repair history with before/after coords, residual, uncertainty, and reason codes
        enriched_repairs = _enrich_repair_history(data, result, anomaly_map)
        repair_path = output_dir / "repair_history.json"
        with open(repair_path, "w", encoding="utf-8") as f:
            json.dump(enriched_repairs, f, default=str, indent=2)

        # Anomaly counts & action counts (post-validation)
        anomaly_counts = _count_anomalies(anomaly_map)
        action_counts = _count_actions(validated_actions)

        # Build comprehensive real before/after processing report
        report = _compute_processing_report(
            run_id=run.id,
            dataset_id=dataset.id,
            data=data,
            result=result,
            post_reliability=post_quality.reliability,
            config=config,
            action_counts=action_counts,
            anomaly_counts=anomaly_counts,
        )
        with open(output_dir / "processing_report.json", "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)

        # Summary JSON (backward compatible)
        mean_rel_val = float(np.nanmean(result.quality.reliability)) if np.any(np.isfinite(result.quality.reliability)) else 0.0
        summary_path = output_dir / "summary.json"
        summary = {
            "raw_hash": result.raw_hash,
            "timing": result.timing,
            "total_points": report["total_points"],
            "valid_before": report["valid_before"],
            "valid_after": report["valid_after"],
            "mean_reliability": mean_rel_val,
            "repairs_count": report["repaired_count"],
            "features_count": report["features_count"],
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
    failed_post_notes = {
        (int(n["frame"]), int(n["landmark"])): n
        for n in result.post_validation.validation_notes
        if n.get("result") in ("flagged", "reverted")
    }

    enriched: list[dict[str, Any]] = []
    for rec in result.reconstruction.repair_history:
        f_idx = int(rec.get("frame_id", 0))
        lm = int(rec.get("landmark_id", 0))
        if f_idx >= T and f_idx in frame_idx_by_id:
            f_idx = frame_idx_by_id[f_idx]

        item = dict(rec)
        post_note = failed_post_notes.get((f_idx, lm))
        if post_note:
            checks_txt = ", ".join(post_note.get("checks", [])) or post_note.get("result", "flagged")
            item["selected"] = None
            item["rejection_reason"] = f"post_validation ({post_note['result']}): {checks_txt}"

        selected = item.get("selected")
        cand_map = item.get("candidates", {})
        residual = None
        if selected and selected in cand_map:
            residual = _safe_json_float(cand_map[selected].get("residual"))
        elif 0 <= f_idx < T:
            residual = _safe_json_float(result.reconstruction.residuals[f_idx, lm])

        uncertainty = _safe_json_float(result.reconstruction.uncertainty[f_idx, lm]) if 0 <= f_idx < T else None
        reasons = anomaly_map[f_idx][lm] if (0 <= f_idx < len(anomaly_map) and 0 <= lm < len(anomaly_map[f_idx])) else []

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


def _action_count(action_counts: dict[str, int], key: str) -> int:
    """Case-insensitive lookup into action_counts (supports RETAIN/retain)."""
    return int(action_counts.get(key.upper(), action_counts.get(key.lower(), 0)))


def _count_anomalies(anomaly_map: list[list[list[str]]]) -> dict[str, int]:
    """Count anomaly reason codes across all frames and landmarks."""
    counts: Counter[str] = Counter()
    for frame_row in anomaly_map:
        for reasons in frame_row:
            counts.update(reasons)
    return dict(counts)


def _compute_jitter_rms(coords: np.ndarray, validity: np.ndarray) -> float | None:
    """Compute RMS second-order temporal difference (jerk proxy) over valid consecutive triples."""
    T = coords.shape[0]
    if T < 3:
        return None
    valid_triples = validity[:-2] & validity[1:-1] & validity[2:]
    if not np.any(valid_triples):
        return None
    d2 = coords[2:] - 2.0 * coords[1:-1] + coords[:-2]
    norms = np.linalg.norm(d2, axis=-1)
    vals = norms[valid_triples]
    vals = vals[np.isfinite(vals)]
    if vals.size == 0:
        return None
    return float(np.sqrt(np.mean(vals ** 2)))


def _compute_anatomical_consistency(coords: np.ndarray, validity: np.ndarray) -> float | None:
    """Compute anatomical limb-length consistency in [0, 1] (1 - mean CV across STABLE_LIMB_PAIRS)."""
    cvs: list[float] = []
    for a, b in STABLE_LIMB_PAIRS:
        both_valid = validity[:, a] & validity[:, b]
        if np.sum(both_valid) < 2:
            continue
        lengths = np.linalg.norm(coords[both_valid, a] - coords[both_valid, b], axis=-1)
        lengths = lengths[np.isfinite(lengths)]
        if lengths.size < 2:
            continue
        mean_len = float(np.mean(lengths))
        if mean_len > 1e-8:
            cvs.append(float(np.std(lengths) / mean_len))
    if not cvs:
        return None
    return float(max(0.0, 1.0 - min(1.0, float(np.mean(cvs)))))


def _compute_motion_preservation(
    raw_coords: np.ndarray,
    raw_valid: np.ndarray,
    clean_coords: np.ndarray,
    clean_valid: np.ndarray,
    actions: np.ndarray,
) -> float | None:
    """Compute velocity preservation ratio in [0, 1] on retained/filtered consecutive valid pairs."""
    T = raw_coords.shape[0]
    if T < 2:
        return None
    act_vals = np.vectorize(
        lambda a: (a.value if hasattr(a, "value") else str(a)).split(".")[-1].lower()
    )(actions)
    keep_mask = (act_vals == "retain") | (act_vals == "filter")
    pair_mask = raw_valid[:-1] & raw_valid[1:] & clean_valid[:-1] & clean_valid[1:] & keep_mask[:-1] & keep_mask[1:]
    if not np.any(pair_mask):
        return None
    v_raw = raw_coords[1:] - raw_coords[:-1]
    v_clean = clean_coords[1:] - clean_coords[:-1]
    diff_norm = np.linalg.norm(v_clean - v_raw, axis=-1)[pair_mask]
    raw_norm = np.linalg.norm(v_raw, axis=-1)[pair_mask]
    denom = float(np.mean(raw_norm))
    if denom < 1e-8:
        # Near-stationary sequence: return 1 - clamped mean velocity delta
        return float(max(0.0, 1.0 - min(1.0, float(np.mean(diff_norm)))))
    return float(max(0.0, 1.0 - min(1.0, float(np.mean(diff_norm)) / denom)))


def _compute_processing_report(
    run_id: str,
    dataset_id: str,
    data: dict[str, Any],
    result: PipelineResult,
    post_reliability: np.ndarray,
    config: PipelineConfig,
    action_counts: dict[str, int],
    anomaly_counts: dict[str, int],
) -> dict[str, Any]:
    """Build real before/after processing report dictionary."""
    raw_coords = data["coordinates"]
    raw_valid = data["validity"]
    clean_coords = result.enhanced_coords
    clean_valid = result.enhanced_validity

    T, L = raw_valid.shape
    total_points = int(raw_valid.size)
    valid_before = int(raw_valid.sum())
    valid_after = int(clean_valid.sum())

    missing_detected = int(
        anomaly_counts.get("MISSING", 0) + anomaly_counts.get("NONFINITE", 0)
    )
    if missing_detected == 0:
        missing_detected = total_points - valid_before

    rel_before_arr = result.quality.reliability
    unreliable_detected = int(np.sum(np.isfinite(rel_before_arr) & (rel_before_arr < config.low_threshold)))
    noise_outliers_detected = int(
        anomaly_counts.get("TEMPORAL_SPIKE", 0) + anomaly_counts.get("GEOMETRY_RESIDUAL", 0)
    )

    retained_count = _action_count(action_counts, "retain")
    filtered_count = _action_count(action_counts, "filter")
    repaired_count = int(result.effective_is_imputed.sum())
    flagged_count = _action_count(action_counts, "flag")
    unresolved_count = int(total_points - valid_after)

    rel_before = float(np.nanmean(rel_before_arr)) if np.any(np.isfinite(rel_before_arr)) else None
    rel_after = float(np.nanmean(post_reliability)) if np.any(np.isfinite(post_reliability)) else None

    jitter_before = _compute_jitter_rms(raw_coords, raw_valid)
    jitter_after = _compute_jitter_rms(clean_coords, clean_valid)
    jitter_reduction_pct: float | None = None
    if jitter_before is not None and jitter_after is not None and jitter_before > 1e-12:
        jitter_reduction_pct = float(((jitter_before - jitter_after) / jitter_before) * 100.0)

    motion_pres = _compute_motion_preservation(
        raw_coords, raw_valid, clean_coords, clean_valid, result.post_validation.validated_actions
    )
    anat_before = _compute_anatomical_consistency(raw_coords, raw_valid)
    anat_after = _compute_anatomical_consistency(clean_coords, clean_valid)

    total_time = float(result.timing.get("total") or sum(float(v) for v in result.timing.values()))
    throughput_fps = float(T / total_time) if total_time > 1e-6 else None
    throughput_pts = float(total_points / total_time) if total_time > 1e-6 else None

    return {
        "run_id": run_id,
        "dataset_id": dataset_id,
        "raw_hash": result.raw_hash,
        "total_frames": int(T),
        "num_landmarks": int(L),
        "total_points": total_points,
        "missing_detected": missing_detected,
        "unreliable_detected": unreliable_detected,
        "noise_outliers_detected": noise_outliers_detected,
        "retained_count": retained_count,
        "filtered_count": filtered_count,
        "repaired_count": repaired_count,
        "flagged_count": flagged_count,
        "unresolved_count": unresolved_count,
        "valid_before": valid_before,
        "valid_after": valid_after,
        "coverage_before": float(valid_before / max(total_points, 1)),
        "coverage_after": float(valid_after / max(total_points, 1)),
        "reliability_before": _safe_json_float(rel_before),
        "reliability_after": _safe_json_float(rel_after),
        "noise_jitter_before": _safe_json_float(jitter_before),
        "noise_jitter_after": _safe_json_float(jitter_after),
        "noise_jitter_reduction_pct": _safe_json_float(jitter_reduction_pct),
        "motion_preservation": _safe_json_float(motion_pres),
        "anatomical_consistency_before": _safe_json_float(anat_before),
        "anatomical_consistency_after": _safe_json_float(anat_after),
        "features_count": len(result.features.features),
        "feature_names": (
            list(result.features.features.keys())
            if isinstance(result.features.features, dict)
            else [getattr(f, "name", getattr(f, "feature_id", str(f))) for f in result.features.features]
        ),
        "processing_time_s": total_time,
        "throughput_fps": _safe_json_float(throughput_fps),
        "throughput_points_per_s": _safe_json_float(throughput_pts),
        "action_counts": action_counts,
        "anomaly_counts": anomaly_counts,
        "timing": result.timing,
    }


def ensure_post_reliability(
    output_dir: Path,
    raw_data: dict[str, Any],
    enhanced_coords: np.ndarray,
    config_json: str | None = None,
) -> np.ndarray:
    """Load cached post-repair reliability array or compute and cache it from actual coordinates."""
    rel_after_path = output_dir / "reliability_after.npy"
    if rel_after_path.exists():
        return np.load(rel_after_path)

    cfg = _apply_config_overrides(
        PipelineConfig(), json.loads(config_json) if config_json else {}
    )
    clean_valid = np.all(np.isfinite(enhanced_coords), axis=2)
    post_data = {**raw_data, "coordinates": enhanced_coords, "validity": clean_valid}
    post_q = assess_quality(
        post_data,
        weights=cfg.quality_weights,
        scale_floor=cfg.scale_floor,
        min_geometry_samples=cfg.min_geometry_samples,
        temporal_window=cfg.temporal_window,
    )
    try:
        np.save(rel_after_path, post_q.reliability)
    except OSError:
        pass
    return post_q.reliability


def build_report_from_run_dir(
    run: Run,
    dataset: Dataset,
    output_dir: Path,
) -> dict[str, Any]:
    """Reconstruct complete before/after processing report from persisted run artifacts."""
    report_path = output_dir / "processing_report.json"
    if report_path.exists():
        with open(report_path, encoding="utf-8") as f:
            report = json.load(f)
        # Backfill timing or action counts if generated before normalization fix
        timing = report.get("timing") or {}
        if not report.get("processing_time_s") and timing:
            total_t = float(sum(float(v) for v in timing.values()))
            report["processing_time_s"] = total_t
            if total_t > 1e-6 and report.get("total_frames"):
                report["throughput_fps"] = float(report["total_frames"] / total_t)
                report["throughput_points_per_s"] = float(report["total_points"] / total_t)
        ac = report.get("action_counts") or {}
        if ac and report.get("retained_count", 0) == 0 and _action_count(ac, "retain") > 0:
            report["retained_count"] = _action_count(ac, "retain")
            report["filtered_count"] = _action_count(ac, "filter")
            report["flagged_count"] = _action_count(ac, "flag")
        if report.get("motion_preservation") is None:
            actions_path = output_dir / "actions.npy"
            coords_path = output_dir / "enhanced_coords.npy"
            if actions_path.exists() and coords_path.exists():
                raw_data = load_dataset_arrays(dataset)
                enh = np.load(coords_path)
                acts = np.load(actions_path, allow_pickle=True)
                mp = _compute_motion_preservation(
                    raw_data["coordinates"],
                    raw_data["validity"],
                    enh,
                    np.all(np.isfinite(enh), axis=2),
                    acts,
                )
                if mp is not None:
                    report["motion_preservation"] = _safe_json_float(mp)
        return report

    summary_path = output_dir / "summary.json"
    if not summary_path.exists():
        raise FileNotFoundError("summary.json not found")
    with open(summary_path, encoding="utf-8") as f:
        s = json.load(f)

    raw_data = load_dataset_arrays(dataset)
    raw_coords = raw_data["coordinates"]
    raw_valid = raw_data["validity"]
    T, L = raw_valid.shape
    total_pts = int(s.get("total_points", run.total_points or raw_valid.size))
    valid_before = int(s.get("valid_before", run.valid_before or int(raw_valid.sum())))

    coords_path = output_dir / "enhanced_coords.npy"
    enhanced_coords = np.load(coords_path) if coords_path.exists() else raw_coords.copy()
    clean_valid = np.all(np.isfinite(enhanced_coords), axis=2)
    valid_after = int(s.get("valid_after", run.valid_after or int(clean_valid.sum())))

    rel_before_path = output_dir / "reliability.npy"
    rel_before_arr = np.load(rel_before_path) if rel_before_path.exists() else None
    rel_after_arr = ensure_post_reliability(output_dir, raw_data, enhanced_coords, run.config_json)

    actions_path = output_dir / "actions.npy"
    actions_arr = np.load(actions_path, allow_pickle=True) if actions_path.exists() else None
    imp_path = output_dir / "is_imputed.npy"
    is_imputed_arr = np.load(imp_path) if imp_path.exists() else None

    action_counts = s.get("action_counts", {})
    anomaly_counts = s.get("anomaly_counts", {})
    cfg = _apply_config_overrides(
        PipelineConfig(), json.loads(run.config_json) if run.config_json else {}
    )

    unreliable_detected = (
        int(np.sum(np.isfinite(rel_before_arr) & (rel_before_arr < cfg.low_threshold)))
        if rel_before_arr is not None
        else _action_count(action_counts, "repair") + _action_count(action_counts, "flag")
    )

    rel_before_mean = (
        float(np.nanmean(rel_before_arr))
        if rel_before_arr is not None and np.any(np.isfinite(rel_before_arr))
        else _safe_json_float(s.get("mean_reliability"))
    )
    rel_after_mean = (
        float(np.nanmean(rel_after_arr))
        if rel_after_arr is not None and np.any(np.isfinite(rel_after_arr))
        else None
    )

    jitter_before = _compute_jitter_rms(raw_coords, raw_valid)
    jitter_after = _compute_jitter_rms(enhanced_coords, clean_valid)
    jitter_reduction_pct = (
        float(((jitter_before - jitter_after) / jitter_before) * 100.0)
        if jitter_before is not None and jitter_after is not None and jitter_before > 1e-12
        else None
    )
    motion_pres = (
        _compute_motion_preservation(raw_coords, raw_valid, enhanced_coords, clean_valid, actions_arr)
        if actions_arr is not None
        else None
    )
    anat_before = _compute_anatomical_consistency(raw_coords, raw_valid)
    anat_after = _compute_anatomical_consistency(enhanced_coords, clean_valid)

    timing = s.get("timing", {})
    total_time = float(timing.get("total") or sum(float(v) for v in timing.values()))
    throughput_fps = float(T / total_time) if total_time > 1e-6 else None
    throughput_pts = float(total_pts / total_time) if total_time > 1e-6 else None

    feature_names: list[str] = []
    features_path = output_dir / "features.csv"
    if features_path.exists():
        import pandas as pd
        try:
            fdf = pd.read_csv(features_path, usecols=["feature_id"])
            feature_names = sorted(fdf["feature_id"].dropna().unique().tolist())
        except Exception:
            feature_names = []

    repaired_count = (
        int(is_imputed_arr.sum())
        if is_imputed_arr is not None
        else int(s.get("repairs_count", run.repairs_count or 0))
    )
    missing_detected = int(anomaly_counts.get("MISSING", 0) + anomaly_counts.get("NONFINITE", 0))
    if missing_detected == 0:
        missing_detected = max(0, total_pts - valid_before)

    report = {
        "run_id": run.id,
        "dataset_id": run.dataset_id,
        "raw_hash": s.get("raw_hash", ""),
        "total_frames": int(T),
        "num_landmarks": int(L),
        "total_points": total_pts,
        "missing_detected": missing_detected,
        "unreliable_detected": unreliable_detected,
        "noise_outliers_detected": int(
            anomaly_counts.get("TEMPORAL_SPIKE", 0) + anomaly_counts.get("GEOMETRY_RESIDUAL", 0)
        ),
        "retained_count": _action_count(action_counts, "retain"),
        "filtered_count": _action_count(action_counts, "filter"),
        "repaired_count": repaired_count,
        "flagged_count": _action_count(action_counts, "flag"),
        "unresolved_count": max(0, total_pts - valid_after),
        "valid_before": valid_before,
        "valid_after": valid_after,
        "coverage_before": float(valid_before / max(total_pts, 1)),
        "coverage_after": float(valid_after / max(total_pts, 1)),
        "reliability_before": _safe_json_float(rel_before_mean),
        "reliability_after": _safe_json_float(rel_after_mean),
        "noise_jitter_before": _safe_json_float(jitter_before),
        "noise_jitter_after": _safe_json_float(jitter_after),
        "noise_jitter_reduction_pct": _safe_json_float(jitter_reduction_pct),
        "motion_preservation": _safe_json_float(motion_pres),
        "anatomical_consistency_before": _safe_json_float(anat_before),
        "anatomical_consistency_after": _safe_json_float(anat_after),
        "features_count": int(s.get("features_count", run.features_count or len(feature_names))),
        "feature_names": feature_names,
        "processing_time_s": total_time,
        "throughput_fps": _safe_json_float(throughput_fps),
        "throughput_points_per_s": _safe_json_float(throughput_pts),
        "action_counts": action_counts,
        "anomaly_counts": anomaly_counts,
        "timing": timing,
    }
    try:
        with open(report_path, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)
    except OSError:
        pass
    return report
