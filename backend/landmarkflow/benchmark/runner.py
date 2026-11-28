"""Benchmark runner — orchestrates corruption, method comparison, and ablation.

Implements PRD §14: Run controlled experiments with seeded corruption,
apply multiple methods, compute metrics, aggregate results.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field, replace
from typing import Any

import numpy as np
from numpy.typing import NDArray

from landmarkflow.benchmark.corruption import (
    add_gaussian_noise,
    add_random_masking,
    add_contiguous_gaps,
    add_spikes,
    add_full_frame_loss,
    create_mixed_corruption,
)
from landmarkflow.benchmark.baselines import BASELINE_METHODS
from landmarkflow.benchmark.metrics import compute_all_metrics
from landmarkflow.constants import STABLE_LIMB_PAIRS
from landmarkflow.geometry.skeleton import compute_limb_lengths, compute_robust_reference_lengths
from landmarkflow.pipeline import PipelineConfig, run_pipeline


@dataclass
class MethodResult:
    """Results for a single method on a single corruption."""
    method_name: str
    metrics: dict[str, Any]
    elapsed_seconds: float


@dataclass
class ExperimentResult:
    """Results for a single corruption configuration."""
    corruption_type: str
    corruption_level: Any
    seed: int
    method_results: list[MethodResult]
    corruption_mask: NDArray


@dataclass
class BenchmarkResult:
    """Full benchmark results."""
    experiments: list[ExperimentResult]
    summary: dict[str, Any]
    provenance: dict[str, Any]


CORRUPTION_FUNCTIONS = {
    "gaussian_noise": add_gaussian_noise,
    "random_masking": add_random_masking,
    "spikes": add_spikes,
    "full_frame_loss": add_full_frame_loss,
}


class BenchmarkRunner:
    """Runs benchmark experiments comparing methods on corrupted data."""

    def __init__(
        self,
        reference_data: dict[str, Any],
        config: PipelineConfig | None = None,
    ):
        self.reference = reference_data
        self.config = config or PipelineConfig()

        # Compute reference limb lengths
        ref_coords = reference_data["coordinates"]
        ref_validity = reference_data["validity"]
        limb_lengths = compute_limb_lengths(ref_coords, STABLE_LIMB_PAIRS)
        limb_valid = np.ones_like(limb_lengths, dtype=bool)
        for idx, (a, b) in enumerate(STABLE_LIMB_PAIRS):
            limb_valid[:, idx] = ref_validity[:, a] & ref_validity[:, b]
        self.ref_lengths, self.ref_scales = compute_robust_reference_lengths(limb_lengths, limb_valid)

    def _apply_method(
        self,
        method_name: str,
        corrupted_data: dict[str, Any],
    ) -> tuple[NDArray, NDArray, float]:
        """Apply a method and return results + timing."""
        coords = corrupted_data["coordinates"]
        validity = corrupted_data["validity"]
        timestamps = corrupted_data["timestamps"]

        t0 = time.perf_counter()

        if method_name == "alrr":
            result = run_pipeline(corrupted_data, self.config)
            output_coords = result.enhanced_coords
            output_validity = result.enhanced_validity
        elif method_name in (
            "alrr_no_geometry",
            "alrr_no_adaptive_filter",
            "alrr_no_prediction",
            "alrr_no_reliability_gating",
        ):
            cfg = replace(self.config, quality_weights=dict(self.config.quality_weights))
            if method_name == "alrr_no_geometry":
                cfg.lambda_geometry = 0.0
                cfg.quality_weights["geometry"] = 0.0
            elif method_name == "alrr_no_adaptive_filter":
                cfg.alpha_min = 0.5
                cfg.alpha_max = 0.5
            elif method_name == "alrr_no_prediction":
                cfg.quality_weights["prediction"] = 0.0
            elif method_name == "alrr_no_reliability_gating":
                cfg.high_threshold = 0.0
                cfg.low_threshold = 0.0
            result = run_pipeline(corrupted_data, cfg)
            output_coords = result.enhanced_coords
            output_validity = result.enhanced_validity
        elif method_name in BASELINE_METHODS:
            fn = BASELINE_METHODS[method_name]
            if method_name == "one_euro":
                output_coords = fn(coords, validity, timestamps=timestamps)
            else:
                output_coords = fn(coords, validity)
            output_validity = np.all(np.isfinite(output_coords), axis=2)

            # For methods that only filter (not impute), also do linear interpolation
            if method_name not in ("linear_interpolation", "kalman", "raw"):
                from landmarkflow.benchmark.baselines import linear_interpolation
                output_coords = linear_interpolation(output_coords, output_validity)
                output_validity = np.all(np.isfinite(output_coords), axis=2)
        else:
            raise ValueError(f"Unknown method: {method_name}")

        elapsed = time.perf_counter() - t0
        return output_coords, output_validity, elapsed

    def run_single(
        self,
        corruption_type: str,
        level: float,
        seed: int,
        methods: list[str],
    ) -> ExperimentResult:
        """Run a single corruption + comparison experiment.

        Parameters
        ----------
        corruption_type : str — e.g., "gaussian_noise", "random_masking"
        level : float — corruption severity
        seed : int
        methods : list of method names

        Returns
        -------
        ExperimentResult
        """
        ref_coords = self.reference["coordinates"]
        ref_validity = self.reference["validity"]
        timestamps = self.reference["timestamps"]

        # Apply corruption
        if corruption_type == "gaussian_noise":
            corrupted, mask = add_gaussian_noise(ref_coords, ref_validity, level, seed)
        elif corruption_type == "random_masking":
            corrupted, mask = add_random_masking(ref_coords, ref_validity, level, seed)
        elif corruption_type == "spikes":
            corrupted, mask = add_spikes(ref_coords, ref_validity, level, 0.03, seed)
        elif corruption_type == "full_frame_loss":
            corrupted, mask = add_full_frame_loss(ref_coords, ref_validity, level, seed)
        elif corruption_type == "contiguous_gaps":
            corrupted, mask = add_contiguous_gaps(
                ref_coords, ref_validity, level, timestamps, seed
            )
        elif corruption_type == "mixed":
            mixed_res = create_mixed_corruption(
                ref_coords,
                ref_validity,
                timestamps,
                {
                    "gaussian_noise": float(level),
                    "random_masking": min(0.25, float(level) * 3.0),
                    "spikes": {"magnitude": 0.3, "rate": 0.03},
                },
                seed,
            )
            corrupted, mask = mixed_res.corrupted_coords, mixed_res.corruption_mask
        else:
            raise ValueError(f"Unknown corruption type: {corruption_type}")

        corrupted_validity = np.all(np.isfinite(corrupted), axis=2)

        # Build corrupted data dict
        corrupted_data = {
            **self.reference,
            "coordinates": corrupted,
            "validity": corrupted_validity,
        }

        method_results = []
        for method in methods:
            output_coords, output_validity, elapsed = self._apply_method(method, corrupted_data)

            metrics = compute_all_metrics(
                reference=ref_coords,
                estimated=output_coords,
                timestamps=timestamps,
                original_validity=ref_validity,
                result_validity=output_validity,
                corruption_mask=mask,
                ref_lengths=self.ref_lengths,
                connections=STABLE_LIMB_PAIRS,
            )

            method_results.append(MethodResult(
                method_name=method,
                metrics=metrics,
                elapsed_seconds=elapsed,
            ))

        return ExperimentResult(
            corruption_type=corruption_type,
            corruption_level=level,
            seed=seed,
            method_results=method_results,
            corruption_mask=mask,
        )

    def run_experiment(
        self,
        corruption_configs: list[dict[str, Any]],
        methods: list[str],
        seeds: list[int] = [11, 22, 33],
    ) -> BenchmarkResult:
        """Run full benchmark experiment across corruptions, methods, and seeds.

        Parameters
        ----------
        corruption_configs : list of dicts with keys:
            - type: corruption type name
            - levels: list of severity levels
        methods : list of method names
        seeds : list of random seeds

        Returns
        -------
        BenchmarkResult
        """
        experiments = []

        for cc in corruption_configs:
            ctype = cc["type"]
            levels = cc.get("levels", [0.03])

            for level in levels:
                for seed in seeds:
                    result = self.run_single(ctype, level, seed, methods)
                    experiments.append(result)

        # Aggregate summary
        summary = self._aggregate_results(experiments)

        provenance = {
            "corruption_configs": corruption_configs,
            "methods": methods,
            "seeds": seeds,
            "n_experiments": len(experiments),
            "reference_frames": self.reference["coordinates"].shape[0],
        }

        return BenchmarkResult(
            experiments=experiments,
            summary=summary,
            provenance=provenance,
        )

    def _aggregate_results(
        self,
        experiments: list[ExperimentResult],
    ) -> dict[str, Any]:
        """Aggregate results across experiments."""
        method_metrics: dict[str, list[dict]] = {}

        for exp in experiments:
            for mr in exp.method_results:
                if mr.method_name not in method_metrics:
                    method_metrics[mr.method_name] = []
                method_metrics[mr.method_name].append(mr.metrics)

        summary = {}
        for method, metrics_list in method_metrics.items():
            if not metrics_list:
                continue

            metric_keys = metrics_list[0].keys()
            agg = {}
            for key in metric_keys:
                values = [m[key] for m in metrics_list if isinstance(m.get(key), (int, float)) and np.isfinite(m.get(key, float("nan")))]
                if values:
                    agg[key] = {
                        "mean": float(np.mean(values)),
                        "median": float(np.median(values)),
                        "std": float(np.std(values)),
                        "min": float(np.min(values)),
                        "max": float(np.max(values)),
                    }

            summary[method] = agg

        return summary
