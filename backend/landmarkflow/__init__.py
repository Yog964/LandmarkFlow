"""LandmarkFlow — Adaptive Spatiotemporal Landmark Reconstruction Pipeline."""

from __future__ import annotations

__version__ = "0.1.0"

from landmarkflow.adapters.csv_adapter import read_long_csv as load_csv
from landmarkflow.adapters.csv_adapter import read_wide_csv as load_wide_csv
from landmarkflow.adapters.video_adapter import extract_video_landmarks as extract
from landmarkflow.benchmark.runner import BenchmarkRunner
from landmarkflow.features.generator import generate_all_features as features
from landmarkflow.filters.adaptive_ema import adaptive_ema as filter
from landmarkflow.formats.lfd_reader import read_lfd
from landmarkflow.formats.lfd_writer import write_lfd as export
from landmarkflow.pipeline import PipelineConfig, PipelineResult, run_pipeline
from landmarkflow.quality.scorer import assess_quality as assess
from landmarkflow.repair.decision import make_decisions as decide
from landmarkflow.repair.reconstruction import reconstruct as repair
from landmarkflow.validation.validator import run_full_validation as validate


def benchmark(reference_data, corruption_configs, methods, seeds=None, config=None):
    """Run a benchmark comparison on reference landmark data."""
    runner = BenchmarkRunner(reference_data, config)
    return runner.run_experiment(corruption_configs, methods, seeds or [11, 22, 33])


__all__ = [
    "__version__",
    "PipelineConfig",
    "PipelineResult",
    "BenchmarkRunner",
    "run_pipeline",
    "extract",
    "load_csv",
    "load_wide_csv",
    "validate",
    "assess",
    "decide",
    "repair",
    "filter",
    "features",
    "export",
    "read_lfd",
    "benchmark",
]
