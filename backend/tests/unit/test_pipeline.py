"""Unit tests for the core LandmarkFlow pipeline.

Tests quality signals, validation, reconstruction, features, and LFD round-trip.
"""

import json
import os
import sys
import tempfile

import numpy as np
import pytest

# Add backend to path
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))

from landmarkflow.adapters.csv_adapter import read_long_csv, write_long_csv
from landmarkflow.adapters.fixture_generator import generate_synthetic_fixture
from landmarkflow.constants import (
    NUM_LANDMARKS, Action, ReasonCode, STABLE_LIMB_PAIRS, POSE_CONNECTIONS,
)
from landmarkflow.validation.validator import (
    validate_schema, validate_coordinates, validate_timestamps, detect_anomalies,
    run_full_validation,
)
from landmarkflow.quality.scorer import (
    compute_confidence_signal, compute_temporal_signal,
    compute_geometry_signal, compute_prediction_signal,
    compute_reliability, assess_quality,
)
from landmarkflow.repair.decision import make_decisions, detect_coherent_motion
from landmarkflow.repair.reconstruction import (
    generate_temporal_candidate, generate_velocity_candidate,
    reconstruct,
)
from landmarkflow.filters.adaptive_ema import adaptive_ema, compute_motion_signal
from landmarkflow.validation.post_repair import post_validate
from landmarkflow.features.engine import (
    compute_distance, compute_angle, compute_velocity,
    compute_acceleration, compute_jerk,
)
from landmarkflow.features.quality import (
    compute_frame_reliability, compute_feature_reliability,
    propagate_imputed_flags,
)
from landmarkflow.features.generator import generate_all_features
from landmarkflow.geometry.skeleton import (
    compute_limb_lengths, compute_robust_reference_lengths,
    body_centric_normalize, get_incident_edges,
)
from landmarkflow.pipeline import run_pipeline, PipelineConfig, compute_raw_hash


# ============================================================
# Fixtures
# ============================================================

@pytest.fixture
def fixture_csv(tmp_path):
    """Generate and return path to synthetic fixture CSV."""
    path = tmp_path / "test.csv"
    generate_synthetic_fixture(str(path))
    return str(path)


@pytest.fixture
def fixture_data(fixture_csv):
    """Return parsed fixture data dict."""
    return read_long_csv(fixture_csv)


@pytest.fixture
def simple_coords():
    """Simple 5-frame, 33-landmark coordinates for unit tests."""
    T, L = 5, NUM_LANDMARKS
    coords = np.random.RandomState(42).rand(T, L, 3).astype(np.float64) * 0.5 + 0.25
    validity = np.ones((T, L), dtype=bool)
    timestamps = np.arange(T, dtype=np.float64) * 33.333  # 30fps
    return coords, validity, timestamps


# ============================================================
# CSV Adapter Tests
# ============================================================

class TestCSVAdapter:
    def test_read_write_roundtrip(self, tmp_path, fixture_data):
        """Write and re-read CSV preserves coordinates."""
        out = tmp_path / "roundtrip.csv"
        write_long_csv(str(out), fixture_data)
        reloaded = read_long_csv(str(out))

        np.testing.assert_array_equal(fixture_data["frame_ids"], reloaded["frame_ids"])
        assert fixture_data["sequence_id"] == reloaded["sequence_id"]
        # Coordinates should match (NaN == NaN via allclose with equal_nan)
        np.testing.assert_allclose(
            fixture_data["coordinates"], reloaded["coordinates"],
            rtol=1e-6, equal_nan=True,
        )

    def test_missing_as_nan(self, fixture_data):
        """Missing coordinates should be NaN, not zero."""
        coords = fixture_data["coordinates"]
        nan_mask = np.any(np.isnan(coords), axis=2)
        assert np.sum(nan_mask) > 0, "Fixture should have NaN entries"
        # Ensure no zero-filled missing points
        for t in range(coords.shape[0]):
            for lm in range(NUM_LANDMARKS):
                if nan_mask[t, lm]:
                    assert np.all(np.isnan(coords[t, lm])), \
                        f"Frame {t} landmark {lm}: partially NaN"


# ============================================================
# Validation Tests
# ============================================================

class TestValidation:
    def test_schema_valid(self, fixture_data):
        errors = validate_schema(fixture_data)
        assert len(errors) == 0

    def test_schema_missing_field(self):
        errors = validate_schema({"coordinates": np.zeros((1, 33, 3))})
        assert len(errors) > 0
        codes = [e.code for e in errors]
        assert "MISSING_FIELD" in codes

    def test_coordinates_detect_nan(self, fixture_data):
        errors = validate_coordinates(fixture_data)
        nan_warnings = [e for e in errors if e.code == "NAN_COORDINATES"]
        assert len(nan_warnings) == 1

    def test_timestamps_valid(self, fixture_data):
        errors = validate_timestamps(fixture_data)
        assert len(errors) == 0

    def test_anomaly_detection_finds_missing(self, fixture_data):
        anomalies = detect_anomalies(fixture_data)
        # Frame 10, landmark 0 should be MISSING
        assert ReasonCode.MISSING.value in anomalies[10][0]

    def test_anomaly_detection_finds_spike(self, fixture_data):
        anomalies = detect_anomalies(fixture_data, spike_zscore_threshold=3.0)
        # Frame 15, landmarks 5-10 should have TEMPORAL_SPIKE
        spike_found = False
        for lm in range(5, 11):
            if ReasonCode.TEMPORAL_SPIKE.value in anomalies[15][lm]:
                spike_found = True
                break
        assert spike_found, "Should detect spikes at frame 15"

    def test_full_validation(self, fixture_data):
        result = run_full_validation(fixture_data)
        assert result.is_valid
        assert result.anomaly_map is not None


# ============================================================
# Quality Signal Tests
# ============================================================

class TestQualitySignals:
    def test_confidence_signal_bounds(self, fixture_data):
        C = compute_confidence_signal(
            fixture_data["visibility"],
            fixture_data["presence"],
            fixture_data["validity"],
        )
        finite = C[np.isfinite(C)]
        assert np.all(finite >= 0.0) and np.all(finite <= 1.0), "C must be in [0, 1]"

    def test_confidence_nan_for_invalid(self, fixture_data):
        C = compute_confidence_signal(
            fixture_data["visibility"],
            fixture_data["presence"],
            fixture_data["validity"],
        )
        invalid = ~fixture_data["validity"]
        assert np.all(np.isnan(C[invalid])), "Invalid points should have NaN confidence"

    def test_temporal_signal_bounds(self, fixture_data):
        T_sig = compute_temporal_signal(
            fixture_data["coordinates"],
            fixture_data["timestamps"],
            fixture_data["validity"],
        )
        finite = T_sig[np.isfinite(T_sig)]
        assert np.all(finite >= 0.0) and np.all(finite <= 1.0)

    def test_geometry_signal_bounds(self, fixture_data):
        G, ref_len, ref_scale = compute_geometry_signal(
            fixture_data["coordinates"],
            fixture_data["validity"],
        )
        finite = G[np.isfinite(G)]
        if len(finite) > 0:
            assert np.all(finite >= 0.0) and np.all(finite <= 1.0)

    def test_prediction_signal_bounds(self, fixture_data):
        M = compute_prediction_signal(
            fixture_data["coordinates"],
            fixture_data["timestamps"],
            fixture_data["validity"],
        )
        finite = M[np.isfinite(M)]
        assert np.all(finite >= 0.0) and np.all(finite <= 1.0)

    def test_composite_reliability_bounds(self, fixture_data):
        quality = assess_quality(fixture_data)
        finite = quality.reliability[np.isfinite(quality.reliability)]
        assert np.all(finite >= 0.0) and np.all(finite <= 1.0), "R must be in [0, 1]"

    def test_unavailable_signal_handling(self):
        """When no signals available, reliability should be NaN."""
        signals = {
            "confidence": np.full((5, 33), np.nan),
            "temporal": np.full((5, 33), np.nan),
            "geometry": np.full((5, 33), np.nan),
            "prediction": np.full((5, 33), np.nan),
        }
        validity = np.ones((5, 33), dtype=bool)
        R, used = compute_reliability(signals, validity=validity)
        assert np.all(np.isnan(R)), "No signals → NaN reliability"


# ============================================================
# Reconstruction Tests
# ============================================================

class TestReconstruction:
    def test_temporal_interpolation(self, simple_coords):
        coords, validity, timestamps = simple_coords
        # Create a gap at frame 2, landmark 0
        coords[2, 0] = np.nan
        validity[2, 0] = False

        result = generate_temporal_candidate(coords, timestamps, validity, 2, 0)
        assert result.supported
        assert result.position is not None
        assert np.all(np.isfinite(result.position))

    def test_velocity_prediction(self, simple_coords):
        coords, validity, timestamps = simple_coords
        result = generate_velocity_candidate(coords, timestamps, validity, 4, 0)
        assert result.supported
        assert result.position is not None

    def test_abstention_no_brackets(self, simple_coords):
        """Should abstain when no bracketing valid frames exist."""
        coords, validity, timestamps = simple_coords
        # Remove all valid frames for landmark 5
        validity[:, 5] = False
        coords[:, 5] = np.nan

        result = generate_temporal_candidate(coords, timestamps, validity, 2, 5)
        assert not result.supported

    def test_reconstruction_repairs_missing(self, fixture_data):
        quality = assess_quality(fixture_data)
        anomalies = detect_anomalies(fixture_data)
        decisions = make_decisions(
            fixture_data["coordinates"],
            quality.reliability,
            anomalies,
            fixture_data["timestamps"],
            fixture_data["validity"],
        )
        result = reconstruct(
            fixture_data["coordinates"],
            fixture_data["timestamps"],
            fixture_data["validity"],
            decisions.actions,
            quality.ref_limb_lengths,
            quality.ref_limb_scales,
        )
        # Some points should be imputed
        assert result.is_imputed.sum() > 0
        # Repair history should have records
        assert len(result.repair_history) > 0

    def test_geometry_candidate_preferred_when_temporal_violates_limb(self):
        """When temporal interpolation violates limb geometry, geometry_assisted should win."""
        T = 10
        coords = np.zeros((T, 33, 3), dtype=np.float64)
        validity = np.ones((T, 33), dtype=bool)
        timestamps = np.arange(T, dtype=np.float64) * 33.333
        # Construct stable left arm: 11->13 = 0.14, 13->15 = 0.14 across majority of frames
        coords[:, 11] = [0.5, 0.20, 0.0]
        coords[:, 13] = [0.5, 0.34, 0.0]
        coords[:, 15] = [0.5, 0.48, 0.0]
        # Add tiny realistic jitter on reference frames so MAD scale is small (~0.002)
        rng = np.random.RandomState(7)
        coords[:, 13, 1] += rng.normal(0, 0.001, size=T)
        # Contract lm 13 on frames 3, 4, 5 so temporal_interp across 3..5 stays violated at t=4
        coords[3, 13] = [0.5, 0.24, 0.0]
        coords[4, 13] = [0.5, 0.24, 0.0]
        coords[5, 13] = [0.5, 0.24, 0.0]

        from landmarkflow.geometry.skeleton import compute_limb_lengths, compute_robust_reference_lengths
        lengths = compute_limb_lengths(coords, STABLE_LIMB_PAIRS)
        ref_lengths, ref_scales = compute_robust_reference_lengths(lengths)

        decisions = np.full((T, 33), Action.RETAIN, dtype=object)
        decisions[4, 13] = Action.REPAIR

        result = reconstruct(
            coords, timestamps, validity, decisions,
            ref_lengths, ref_scales, STABLE_LIMB_PAIRS,
        )
        assert result.methods[4, 13] == "geometry_assisted"
        # Repaired limb 11-13 length should match reference (~0.14) rather than temporal/raw (~0.04)
        repaired_len = float(np.linalg.norm(result.repaired_coords[4, 13] - coords[4, 11]))
        assert abs(repaired_len - 0.14) < 0.03

    def test_effective_is_imputed_excludes_reverted_repairs(self, fixture_data):
        """effective_is_imputed must keep valid repairs and exclude points flagged by post_validate."""
        res = run_pipeline(fixture_data)
        assert res.effective_is_imputed.sum() > 0
        flagged_mask = np.array(
            [a == Action.FLAG for a in res.post_validation.validated_actions.ravel()],
            dtype=bool,
        ).reshape(res.effective_is_imputed.shape)
        assert not np.any(res.effective_is_imputed & flagged_mask)


# ============================================================
# Feature Tests
# ============================================================

class TestFeatures:
    def test_distance_positive(self, simple_coords):
        coords, validity, timestamps = simple_coords
        feat = compute_distance(coords, 11, 12, validity)
        assert np.all(feat.values[feat.valid] >= 0)

    def test_angle_range(self, simple_coords):
        coords, validity, timestamps = simple_coords
        feat = compute_angle(coords, 11, 13, 15, validity)
        valid_angles = feat.values[feat.valid]
        assert np.all(valid_angles >= 0) and np.all(valid_angles <= np.pi)

    def test_velocity_uses_timestamps(self, simple_coords):
        coords, validity, timestamps = simple_coords
        # Velocity should use actual dt, not assume constant
        feat = compute_velocity(coords, timestamps, 0, validity)
        assert feat.unit == "coord_units/s"
        assert np.sum(feat.valid) > 0

    def test_acceleration_requires_3_frames(self, simple_coords):
        coords, validity, timestamps = simple_coords
        feat = compute_acceleration(coords, timestamps, 0, validity)
        # First 2 frames should be invalid
        assert not feat.valid[0]
        assert not feat.valid[1]

    def test_jerk_requires_4_frames(self, simple_coords):
        coords, validity, timestamps = simple_coords
        feat = compute_jerk(coords, timestamps, 0, validity)
        assert not feat.valid[0]
        assert not feat.valid[1]
        assert not feat.valid[2]

    def test_null_on_invalid_deps(self, simple_coords):
        coords, validity, timestamps = simple_coords
        validity[2, 11] = False
        coords[2, 11] = np.nan
        feat = compute_distance(coords, 11, 12, validity)
        assert not feat.valid[2]  # NaN distance when dependency invalid

    def test_feature_reliability_min(self):
        reliability = np.array([[0.9, 0.5, 0.8]] * 5 + [[0.2, 0.9, 0.9]] * 5)
        # Pad to 33 landmarks
        full_rel = np.full((10, 33), 0.7)
        full_rel[:, :3] = reliability
        result = compute_feature_reliability(full_rel, [0, 1, 2])
        # Should be min of the three landmarks per frame
        np.testing.assert_allclose(result[:5], 0.5)
        np.testing.assert_allclose(result[5:], 0.2)

    def test_generate_all_features(self, fixture_data):
        result = generate_all_features(
            fixture_data["coordinates"],
            fixture_data["timestamps"],
            fixture_data["validity"],
            sequence_id=fixture_data["sequence_id"],
        )
        assert len(result.features) > 0
        assert len(result.dataframe) > 0
        assert "feature_id" in result.dataframe.columns


# ============================================================
# Geometry Tests
# ============================================================

class TestGeometry:
    def test_limb_lengths_positive(self, simple_coords):
        coords, validity, timestamps = simple_coords
        lengths = compute_limb_lengths(coords)
        finite = lengths[np.isfinite(lengths)]
        assert np.all(finite >= 0)

    def test_robust_reference_lengths(self, simple_coords):
        coords, validity, timestamps = simple_coords
        lengths = compute_limb_lengths(coords, STABLE_LIMB_PAIRS)
        ref, scale = compute_robust_reference_lengths(lengths)
        finite_ref = ref[np.isfinite(ref)]
        assert len(finite_ref) > 0
        assert np.all(finite_ref >= 0)

    def test_body_centric_normalize(self, simple_coords):
        coords, validity, timestamps = simple_coords
        normed, params = body_centric_normalize(coords, validity)
        assert "torso_scale" in params
        assert "hip_midpoints" in params
        assert params["torso_scale"] > 0

    def test_incident_edges(self):
        edges = get_incident_edges(0)
        assert len(edges) > 0
        for a, b in edges:
            assert a == 0 or b == 0


# ============================================================
# LFD Round-trip Test
# ============================================================

class TestLFDRoundTrip:
    def test_export_reimport(self, fixture_data, tmp_path):
        from landmarkflow.formats.lfd_writer import write_lfd
        from landmarkflow.formats.lfd_reader import read_lfd

        lfd_path = str(tmp_path / "test.lfd")
        config = {"schema_version": "1.0", "test": True}

        import pandas as pd
        features_df = pd.DataFrame({
            "feature_id": ["test"], "value": [1.0],
            "frame_id": [0], "timestamp_ms": [0.0],
        })

        write_lfd(
            lfd_path,
            raw_data=fixture_data,
            enhanced_data={"coordinates": fixture_data["coordinates"]},
            features_df=features_df,
            repair_history=[],
            reliability=np.ones((fixture_data["coordinates"].shape[0], 33)),
            config=config,
        )

        pkg = read_lfd(lfd_path)
        assert pkg.manifest["schema_version"] == "1.0"
        assert len(pkg.raw_landmarks) == fixture_data["coordinates"].shape[0] * 33
        assert pkg.configuration == config

    def test_hash_verification(self, fixture_data, tmp_path):
        from landmarkflow.formats.lfd_writer import write_lfd
        from landmarkflow.formats.lfd_reader import read_lfd, LFDValidationError

        lfd_path = str(tmp_path / "test.lfd")
        import pandas as pd

        write_lfd(
            lfd_path,
            raw_data=fixture_data,
            enhanced_data={"coordinates": fixture_data["coordinates"]},
            features_df=pd.DataFrame(),
            repair_history=[],
            reliability=np.ones((fixture_data["coordinates"].shape[0], 33)),
            config={},
        )

        # Should succeed
        pkg = read_lfd(lfd_path)
        assert pkg is not None


# ============================================================
# Full Pipeline Integration Test
# ============================================================

class TestPipelineIntegration:
    def test_end_to_end(self, fixture_data):
        """Full pipeline: validate → quality → ALRR → filter → features."""
        result = run_pipeline(fixture_data)

        # Raw data unchanged
        assert compute_raw_hash(fixture_data) == result.raw_hash

        # Coverage improved
        raw_coverage = fixture_data["validity"].mean()
        enhanced_coverage = result.enhanced_validity.mean()
        assert enhanced_coverage >= raw_coverage

        # Features generated
        assert len(result.features.features) > 0
        assert len(result.features.dataframe) > 0

        # Timing recorded
        assert "validation" in result.timing
        assert "quality" in result.timing
        assert "reconstruction" in result.timing

    def test_no_corruption_control(self):
        """Pipeline on clean data should mostly RETAIN."""
        # Generate clean fixture (no anomalies)
        import pandas as pd
        from landmarkflow.adapters.fixture_generator import generate_synthetic_fixture

        df = generate_synthetic_fixture(num_frames=20, seed=99)
        # Remove injected anomalies by regenerating with no special frames
        T, L = 20, NUM_LANDMARKS
        coords = np.random.RandomState(99).rand(T, L, 3).astype(np.float64) * 0.3 + 0.35
        validity = np.ones((T, L), dtype=bool)
        timestamps = np.arange(T, dtype=np.float64) * 33.333

        data = {
            "coordinates": coords,
            "validity": validity,
            "visibility": np.full((T, L), 0.95),
            "presence": np.full((T, L), 0.95),
            "timestamps": timestamps,
            "frame_ids": np.arange(T),
            "sequence_id": "clean_test",
            "coordinate_space": "image_normalized",
        }

        result = run_pipeline(data)
        # Most should be RETAIN
        retain_count = sum(1 for a in result.decisions.actions.flatten()
                          if str(a) == str(Action.RETAIN) or a == Action.RETAIN)
        total = result.decisions.actions.size
        assert retain_count / total > 0.5, "Clean data should mostly RETAIN"


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
