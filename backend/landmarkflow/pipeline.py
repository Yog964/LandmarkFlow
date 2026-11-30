"""LandmarkFlow pipeline orchestrator — end-to-end processing.

Ties together: CSV adapter → validation → quality scoring → ALRR
decisions → reconstruction → filtering → post-validation → features.

This is the main entry point for processing a landmark dataset.
"""

from __future__ import annotations

import hashlib
import json
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import NDArray

from landmarkflow.adapters.csv_adapter import read_long_csv, write_long_csv, write_enhanced_csv
from landmarkflow.constants import Action, STABLE_LIMB_PAIRS, NUM_LANDMARKS
from landmarkflow.features.generator import FeaturesResult, generate_all_features
from landmarkflow.filters.adaptive_ema import FilterResult, adaptive_ema, compute_motion_signal
from landmarkflow.quality.scorer import QualityResult, assess_quality
from landmarkflow.repair.decision import DecisionResult, make_decisions
from landmarkflow.repair.reconstruction import ReconstructionResult, reconstruct
from landmarkflow.validation.post_repair import PostValidationResult, post_validate
from landmarkflow.validation.validator import ValidationResult, run_full_validation


@dataclass
class PipelineConfig:
    """Processing configuration for the full pipeline."""
    # Quality
    quality_weights: dict[str, float] = field(default_factory=lambda: {
        "confidence": 0.25, "temporal": 0.25, "geometry": 0.25, "prediction": 0.25
    })
    scale_floor: float = 1e-6
    min_geometry_samples: int = 10
    temporal_window: int = 11

    # Decision
    high_threshold: float = 0.8
    low_threshold: float = 0.4
    max_interpolation_gap_seconds: float = 0.2

    # Reconstruction
    lambda_temporal: float = 1.0
    lambda_geometry: float = 1.0
    lambda_observation: float = 1.0
    max_iterations: int = 100
    max_candidate_disagreement: float = 0.1

    # Filtering
    alpha_min: float = 0.2
    alpha_max: float = 0.9
    gap_reset_seconds: float = 0.5

    # Post-validation
    max_correction_magnitude: float = 0.3
    limb_tolerance_mad: float = 3.0

    @classmethod
    def from_json(cls, path: str | Path) -> "PipelineConfig":
        """Load config from JSON file."""
        with open(path) as f:
            data = json.load(f)

        config = cls()
        if "quality" in data:
            q = data["quality"]
            if "weights" in q:
                config.quality_weights = q["weights"]
            if "scale_floor" in q:
                config.scale_floor = q["scale_floor"]
            if "geometry_min_reliable_samples" in q:
                config.min_geometry_samples = q["geometry_min_reliable_samples"]

        if "thresholds" in data:
            t = data["thresholds"]
            config.high_threshold = t.get("reliability_high", config.high_threshold)
            config.low_threshold = t.get("reliability_low", config.low_threshold)
            config.max_interpolation_gap_seconds = t.get("max_interpolation_gap_s", config.max_interpolation_gap_seconds)

        if "reconstruction" in data:
            r = data["reconstruction"]
            config.lambda_temporal = r.get("lambda_temporal", config.lambda_temporal)
            config.lambda_geometry = r.get("lambda_geometry", config.lambda_geometry)
            config.lambda_observation = r.get("lambda_observation", config.lambda_observation)
            config.max_iterations = r.get("max_iterations", config.max_iterations)
            config.max_candidate_disagreement = r.get("max_candidate_disagreement", config.max_candidate_disagreement)

        if "filtering" in data:
            f_cfg = data["filtering"]
            config.alpha_min = f_cfg.get("alpha_min", config.alpha_min)
            config.alpha_max = f_cfg.get("alpha_max", config.alpha_max)
            config.gap_reset_seconds = f_cfg.get("reset_after_gap_s", config.gap_reset_seconds)

        return config


@dataclass
class PipelineResult:
    """Complete output of the processing pipeline."""
    # Input data
    raw_data: dict[str, Any]
    raw_hash: str

    # Validation
    validation: ValidationResult

    # Quality
    quality: QualityResult

    # Decisions
    decisions: DecisionResult

    # Reconstruction
    reconstruction: ReconstructionResult

    # Filtering
    filtering: FilterResult

    # Post-validation
    post_validation: PostValidationResult

    # Features
    features: FeaturesResult

    # Final enhanced coordinates
    enhanced_coords: NDArray
    enhanced_validity: NDArray

    # Timing
    timing: dict[str, float]

    # Config used
    config: PipelineConfig

    @property
    def effective_is_imputed(self) -> NDArray:
        """Imputed mask excluding repairs reverted or flagged by post-validation."""
        return self.reconstruction.is_imputed & _action_mask(self.post_validation.validated_actions, Action.REPAIR)


def _action_mask(actions: NDArray, target: Action) -> NDArray[np.bool_]:
    """Safely build boolean mask matching Action enum values in object arrays."""
    target_val = target.value
    flat = [
        (a.value if hasattr(a, "value") else str(a).split(".")[-1]) == target_val
        for a in actions.ravel()
    ]
    return np.array(flat, dtype=bool).reshape(actions.shape)


def compute_raw_hash(data: dict[str, Any]) -> str:
    """Compute SHA-256 hash of raw coordinates for immutability verification."""
    coords = data["coordinates"]
    h = hashlib.sha256()
    h.update(coords.tobytes())
    return h.hexdigest()


def run_pipeline(
    data: dict[str, Any],
    config: PipelineConfig | None = None,
) -> PipelineResult:
    """Run the full LandmarkFlow processing pipeline.

    Parameters
    ----------
    data : dict
        Structured landmark data from CSV adapter.
    config : PipelineConfig or None
        Processing configuration. Uses defaults if None.

    Returns
    -------
    PipelineResult with all intermediate and final outputs.
    """
    if config is None:
        config = PipelineConfig()

    timing: dict[str, float] = {}

    # 0. Hash raw data
    raw_hash = compute_raw_hash(data)

    # 1. Validation
    t0 = time.perf_counter()
    validation = run_full_validation(data)
    timing["validation"] = time.perf_counter() - t0

    # 2. Quality assessment
    t0 = time.perf_counter()
    quality = assess_quality(
        data,
        weights=config.quality_weights,
        scale_floor=config.scale_floor,
        min_geometry_samples=config.min_geometry_samples,
        temporal_window=config.temporal_window,
    )
    timing["quality"] = time.perf_counter() - t0

    # 3. ALRR Decisions
    t0 = time.perf_counter()
    anomalies = validation.anomaly_map if validation.anomaly_map is not None else \
        [[[] for _ in range(NUM_LANDMARKS)] for _ in range(data["coordinates"].shape[0])]

    decisions = make_decisions(
        data["coordinates"],
        quality.reliability,
        anomalies,
        data["timestamps"],
        data["validity"],
        high_threshold=config.high_threshold,
        low_threshold=config.low_threshold,
        max_gap_seconds=config.max_interpolation_gap_seconds,
    )
    timing["decisions"] = time.perf_counter() - t0

    # 4. Reconstruction
    t0 = time.perf_counter()
    reconstruction = reconstruct(
        data["coordinates"],
        data["timestamps"],
        data["validity"],
        decisions.actions,
        quality.ref_limb_lengths,
        quality.ref_limb_scales,
        STABLE_LIMB_PAIRS,
        max_candidate_disagreement=config.max_candidate_disagreement,
        lambda_temporal=config.lambda_temporal,
        lambda_geometry=config.lambda_geometry,
        lambda_observation=config.lambda_observation,
        max_iterations=config.max_iterations,
    )
    timing["reconstruction"] = time.perf_counter() - t0

    # 5. Adaptive EMA filtering
    t0 = time.perf_counter()
    motion = compute_motion_signal(
        reconstruction.repaired_coords,
        data["timestamps"],
        data["validity"] | reconstruction.is_imputed,
        quality.reliability,
    )
    filtering = adaptive_ema(
        reconstruction.repaired_coords,
        data["timestamps"],
        data["validity"] | reconstruction.is_imputed,
        decisions.actions,
        motion,
        alpha_min=config.alpha_min,
        alpha_max=config.alpha_max,
        gap_reset_seconds=config.gap_reset_seconds,
    )
    timing["filtering"] = time.perf_counter() - t0

    # 6. Post-repair validation
    t0 = time.perf_counter()
    post_val = post_validate(
        data["coordinates"],
        filtering.filtered_coords,
        decisions.actions,
        reconstruction.is_imputed | filtering.was_filtered,
        quality.ref_limb_lengths,
        quality.ref_limb_scales,
        STABLE_LIMB_PAIRS,
        max_correction_magnitude=config.max_correction_magnitude,
        limb_tolerance_mad=config.limb_tolerance_mad,
    )
    timing["post_validation"] = time.perf_counter() - t0

    # Build enhanced validity
    enhanced_coords = post_val.validated_coords
    enhanced_validity = np.all(np.isfinite(enhanced_coords), axis=2)
    effective_imputed = reconstruction.is_imputed & _action_mask(post_val.validated_actions, Action.REPAIR)

    # 7. Feature generation
    t0 = time.perf_counter()

    # Recompute quality for enhanced data
    enhanced_quality = assess_quality(
        {**data, "coordinates": enhanced_coords, "validity": enhanced_validity},
        weights=config.quality_weights,
    )

    features = generate_all_features(
        enhanced_coords,
        data["timestamps"],
        enhanced_validity,
        enhanced_quality.reliability,
        effective_imputed,
        sequence_id=data.get("sequence_id", ""),
        frame_ids=data.get("frame_ids"),
        coordinate_space=data.get("coordinate_space", "image_normalized"),
    )
    timing["features"] = time.perf_counter() - t0

    # Verify raw data was not modified
    assert compute_raw_hash(data) == raw_hash, "Raw data was modified during processing!"

    return PipelineResult(
        raw_data=data,
        raw_hash=raw_hash,
        validation=validation,
        quality=quality,
        decisions=decisions,
        reconstruction=reconstruction,
        filtering=filtering,
        post_validation=post_val,
        features=features,
        enhanced_coords=enhanced_coords,
        enhanced_validity=enhanced_validity,
        timing=timing,
        config=config,
    )
