"""Unit tests for video adapter, wide CSV adapter, HTML report, and benchmark ablations."""
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

backend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from landmarkflow.adapters.csv_adapter import read_wide_csv
from landmarkflow.adapters.fixture_generator import generate_synthetic_fixture
from landmarkflow.adapters.video_adapter import extract_video_landmarks
from landmarkflow.benchmark.runner import BenchmarkRunner
from landmarkflow.formats.report import generate_html_report
from landmarkflow.pipeline import PipelineConfig, run_pipeline


def test_read_wide_csv(tmp_path):
    """Test explicit column mapping for wide CSV files."""
    df = pd.DataFrame({
        "frame": [0, 1, 2],
        "ts": [0.0, 33.3, 66.6],
        "nose_x": [0.5, 0.51, np.nan],
        "nose_y": [0.2, 0.21, np.nan],
        "nose_z": [0.0, 0.01, np.nan],
        "nose_v": [0.9, 0.85, 0.0],
    })
    csv_path = tmp_path / "wide.csv"
    df.to_csv(csv_path, index=False)

    mapping = {
        "frame_id": "frame",
        "timestamp_ms": "ts",
        "lm_0_x": "nose_x",
        "lm_0_y": "nose_y",
        "lm_0_z": "nose_z",
        "lm_0_visibility": "nose_v",
    }
    parsed = read_wide_csv(csv_path, mapping)
    assert parsed["coordinates"].shape == (3, 33, 3)
    assert parsed["validity"][0, 0] == True
    assert parsed["validity"][2, 0] == False
    assert np.isnan(parsed["coordinates"][2, 0, 0])
    assert parsed["validity"][0, 1] == False


def test_video_adapter_on_synthetic_mp4(tmp_path):
    """Test MediaPipe pose extraction preserves frames, timestamps, and NaN for empty frames."""
    import cv2

    video_path = tmp_path / "blank_clip.mp4"
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(video_path), fourcc, 15.0, (160, 120))
    if not writer.isOpened():
        pytest.skip("OpenCV mp4v codec unavailable in test environment")

    for _ in range(5):
        frame = np.zeros((120, 160, 3), dtype=np.uint8)
        writer.write(frame)
    writer.release()

    streams = extract_video_landmarks(video_path, sequence_id="vid_test")
    assert "image_normalized" in streams
    assert "world" in streams
    img = streams["image_normalized"]
    assert img["coordinates"].shape == (5, 33, 3)
    assert img["fps"] == pytest.approx(15.0, rel=0.1)
    assert np.all(np.diff(img["timestamps"]) > 0)
    # Blank frames have no pose detection -> must stay NaN (not zero-filled)
    assert not np.any(img["validity"])
    assert np.all(np.isnan(img["coordinates"]))


def test_html_report_generation(tmp_path):
    """Test standalone HTML report generation from real pipeline output."""
    csv_path = tmp_path / "synth.csv"
    generate_synthetic_fixture(csv_path, num_frames=20)
    from landmarkflow.adapters.csv_adapter import read_long_csv
    data = read_long_csv(csv_path)
    result = run_pipeline(data, PipelineConfig())

    summary = {
        "raw_hash": result.raw_hash,
        "timing": result.timing,
        "total_points": int(data["validity"].size),
        "valid_before": int(data["validity"].sum()),
        "valid_after": int(result.enhanced_validity.sum()),
        "mean_reliability": float(np.nanmean(result.quality.reliability)),
        "repairs_count": int(result.reconstruction.is_imputed.sum()),
        "features_count": len(result.features.features),
        "action_counts": {"retain": 600, "repair": 39},
        "anomaly_counts": {"MISSING": 19},
    }
    report_path = tmp_path / "report.html"
    out = generate_html_report(report_path, "synth.csv", "run-123", summary, result.reconstruction.repair_history)
    text = Path(out).read_text(encoding="utf-8")
    assert "LandmarkFlow Processing Report" in text
    assert "synth.csv" in text
    assert result.raw_hash in text


def test_benchmark_ablations_and_masked_metrics(tmp_path):
    """Test BenchmarkRunner ablations and masked error metrics."""
    # Generate clean reference sequence
    df = generate_synthetic_fixture(num_frames=30, seed=7)
    # Drop injected NaNs by interpolating for clean synthetic ground truth
    csv_path = tmp_path / "clean_ref.csv"
    df_clean = df.copy()
    for col in ("x", "y", "z"):
        df_clean[col] = df_clean.groupby("landmark_id")[col].transform(lambda s: s.interpolate(limit_direction="both"))
    df_clean["visibility"] = 0.95
    df_clean["observed"] = 1
    df_clean.to_csv(csv_path, index=False)

    from landmarkflow.adapters.csv_adapter import read_long_csv
    ref = read_long_csv(csv_path)
    runner = BenchmarkRunner(ref, PipelineConfig())
    res = runner.run_experiment(
        corruption_configs=[{"type": "random_masking", "levels": [0.1]}, {"type": "mixed", "levels": [0.02]}],
        methods=["raw", "linear_interpolation", "alrr", "alrr_no_geometry", "alrr_no_adaptive_filter"],
        seeds=[11],
    )
    assert "alrr" in res.summary
    assert "alrr_no_geometry" in res.summary
    assert "masked_mae" in res.summary["alrr"]
    assert res.summary["alrr"]["coverage"]["mean"] > res.summary["raw"]["coverage"]["mean"]
