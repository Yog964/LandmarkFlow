"""Run the scientific benchmark suite on a clean synthetic reference sequence.

Implements PRD §14 evaluation protocol:
- Uses a clean uncorrupted 60-frame reference sequence (no pre-existing missing points)
- Applies seeded corruptions matching configs/default.json units (seconds, torso-length scale, fractions)
- Evaluates raw, 7 conventional baselines, full ALRR, and 4 ALRR ablations across 3 seeds
- Saves full results and per-corruption breakdowns to results/benchmark_results.json

Usage: Set-Location d:/VIT/Project/LandmarkFlow-Sync; python scripts/run_benchmark.py
"""
import json
import os
import sys
import time
from collections import defaultdict

import numpy as np

backend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend"))
sys.path.insert(0, backend_dir)

from landmarkflow.adapters.csv_adapter import read_long_csv, write_long_csv
from landmarkflow.adapters.fixture_generator import generate_synthetic_fixture
from landmarkflow.benchmark.runner import BenchmarkRunner
from landmarkflow.constants import NUM_LANDMARKS
from landmarkflow.pipeline import PipelineConfig


def build_clean_reference(num_frames: int = 60, fps: float = 30.0, seed: int = 7) -> dict:
    """Build a clean, anomaly-free synthetic 3D/2D reference sequence for controlled corruption."""
    rng = np.random.RandomState(seed)
    # Start from fixture layout by getting frame 0..num_frames without anomalies
    base_df = generate_synthetic_fixture(num_frames=num_frames, fps=fps, sequence_id="bench_ref_001", seed=seed)
    # Replace injected anomalies smoothly so reference is clean ground truth
    for col in ("x", "y", "z"):
        base_df[col] = base_df.groupby("landmark_id")[col].transform(lambda s: s.interpolate(limit_direction="both"))
    # Remove frame 15 spike on landmarks 5-10
    spike_mask = (base_df["frame_id"] == 15) & (base_df["landmark_id"].between(5, 10))
    for lm in range(5, 11):
        prev_row = base_df[(base_df["frame_id"] == 14) & (base_df["landmark_id"] == lm)].iloc[0]
        next_row = base_df[(base_df["frame_id"] == 16) & (base_df["landmark_id"] == lm)].iloc[0]
        idx = base_df.index[(base_df["frame_id"] == 15) & (base_df["landmark_id"] == lm)]
        for col in ("x", "y", "z"):
            base_df.loc[idx, col] = 0.5 * (prev_row[col] + next_row[col])
    base_df["visibility"] = 0.95
    base_df["presence"] = 0.95
    base_df["observed"] = 1

    ref_csv = os.path.join(os.path.dirname(__file__), "..", "fixtures", "benchmark_reference.csv")
    base_df.to_csv(ref_csv, index=False)
    return read_long_csv(ref_csv)


def main():
    ref_data = build_clean_reference(num_frames=60, fps=30.0, seed=7)
    print(f"Clean reference: {ref_data['coordinates'].shape[0]} frames, {NUM_LANDMARKS} landmarks, "
          f"valid={int(ref_data['validity'].sum())}/{ref_data['validity'].size}")

    config = PipelineConfig()
    runner = BenchmarkRunner(ref_data, config)

    corruption_configs = [
        {"type": "gaussian_noise", "levels": [0.01, 0.03, 0.05]},
        {"type": "random_masking", "levels": [0.05, 0.15, 0.30]},
        {"type": "contiguous_gaps", "levels": [0.1, 0.3]},
        {"type": "spikes", "levels": [0.1, 0.3, 0.5]},
        {"type": "full_frame_loss", "levels": [0.05, 0.10]},
        {"type": "mixed", "levels": [0.03]},
    ]

    methods = [
        "raw",
        "moving_average",
        "fixed_ema",
        "median",
        "savitzky_golay",
        "one_euro",
        "kalman",
        "linear_interpolation",
        "alrr",
        "alrr_no_geometry",
        "alrr_no_adaptive_filter",
        "alrr_no_prediction",
        "alrr_no_reliability_gating",
    ]
    seeds = [11, 22, 33]

    total_exps = sum(len(c["levels"]) for c in corruption_configs) * len(seeds)
    print(f"Running {total_exps} experiments × {len(methods)} methods...")
    t0 = time.time()

    result = runner.run_experiment(corruption_configs, methods, seeds)
    elapsed = time.time() - t0
    print(f"Completed in {elapsed:.1f}s ({len(result.experiments)} experiments)\n")

    print("=" * 130)
    print(f"{'Method':<28} {'MAE':>9} {'MaskedMAE':>10} {'RMSE':>9} {'Eucl':>9} {'Cov':>8} {'Jitter':>9} {'LimbDev':>9} {'Time(s)':>8}")
    print("-" * 130)

    for method_name, agg in result.summary.items():
        mae = agg.get("mae_overall", {}).get("mean", float("nan"))
        mmae = agg.get("masked_mae", {}).get("mean", float("nan"))
        rmse = agg.get("rmse_overall", {}).get("mean", float("nan"))
        eucl = agg.get("mean_euclidean_error", {}).get("mean", float("nan"))
        cov = agg.get("coverage", {}).get("mean", float("nan"))
        jit = agg.get("jitter", {}).get("mean", float("nan"))
        limb = agg.get("limb_deviation", {}).get("mean", float("nan"))

        times = [mr.elapsed_seconds for exp in result.experiments for mr in exp.method_results if mr.method_name == method_name]
        mean_t = sum(times) / len(times) if times else 0.0
        print(f"{method_name:<28} {mae:>9.6f} {mmae:>10.6f} {rmse:>9.6f} {eucl:>9.6f} {cov:>8.4f} {jit:>9.6f} {limb:>9.6f} {mean_t:>8.4f}")
    print("=" * 130)

    # Also compute per-corruption summary table
    per_corruption = defaultdict(lambda: defaultdict(list))
    for exp in result.experiments:
        for mr in exp.method_results:
            per_corruption[exp.corruption_type][mr.method_name].append(mr.metrics)

    corruption_summary = {}
    for ctype, m_dict in per_corruption.items():
        corruption_summary[ctype] = {}
        for m_name, metrics_list in m_dict.items():
            entry = {}
            for key in ("mae_overall", "masked_mae", "rmse_overall", "mean_euclidean_error", "coverage", "recovery_coverage", "jitter", "limb_deviation"):
                vals = [m[key] for m in metrics_list if isinstance(m.get(key), (int, float)) and np.isfinite(m.get(key, float("nan")))]
                entry[key] = float(np.mean(vals)) if vals else None
            corruption_summary[ctype][m_name] = entry

    results_dir = os.path.join(os.path.dirname(__file__), "..", "results")
    os.makedirs(results_dir, exist_ok=True)
    output_path = os.path.join(results_dir, "benchmark_results.json")

    serializable = {
        "provenance": result.provenance,
        "summary": result.summary,
        "by_corruption": corruption_summary,
        "experiments": [
            {
                "corruption_type": exp.corruption_type,
                "corruption_level": float(exp.corruption_level),
                "seed": exp.seed,
                "methods": [
                    {
                        "method": mr.method_name,
                        "metrics": {k: (float(v) if isinstance(v, (int, float, np.floating, np.integer)) and np.isfinite(v) else None if isinstance(v, (int, float, np.floating)) else v) for k, v in mr.metrics.items()},
                        "elapsed_seconds": mr.elapsed_seconds,
                    }
                    for mr in exp.method_results
                ],
            }
            for exp in result.experiments
        ],
    }

    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(serializable, f, indent=2)
    print(f"Saved results to {output_path}")


if __name__ == "__main__":
    main()
