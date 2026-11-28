"""Schema and coordinate validation module.

Implements PRD §7 FR05: Detect invalid, missing, low-metadata, temporal
and geometric anomalies with reason codes.

Returns structured ValidationResult objects with errors, warnings,
and per-landmark anomaly maps.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
from numpy.typing import NDArray

from landmarkflow.constants import (
    NUM_LANDMARKS,
    STABLE_LIMB_PAIRS,
    ReasonCode,
    DEFAULT_LOW_METADATA_THRESHOLD,
    DEFAULT_SPIKE_Z_SCORE,
    DEFAULT_TEMPORAL_WINDOW,
)
from landmarkflow.geometry.skeleton import (
    compute_limb_lengths,
    compute_robust_reference_lengths,
)


@dataclass
class ValidationError:
    """A single validation finding."""
    severity: str  # "error" or "warning"
    code: str
    message: str
    frame: int | None = None
    landmark: int | None = None


@dataclass
class ValidationResult:
    """Complete validation output."""
    errors: list[ValidationError] = field(default_factory=list)
    warnings: list[ValidationError] = field(default_factory=list)
    anomaly_map: NDArray | None = None  # [T, 33] list-of-ReasonCode per cell
    is_valid: bool = True


def validate_schema(data: dict[str, Any]) -> list[ValidationError]:
    """Check shapes, dtypes, and required fields.

    Parameters
    ----------
    data : dict
        Structured landmark data from CSV adapter.

    Returns
    -------
    list of ValidationError
    """
    errors: list[ValidationError] = []

    required_keys = ["coordinates", "validity", "timestamps", "frame_ids", "sequence_id"]
    for key in required_keys:
        if key not in data:
            errors.append(ValidationError("error", "MISSING_FIELD", f"Required field '{key}' missing"))

    if "coordinates" in data:
        coords = data["coordinates"]
        if coords.ndim != 3:
            errors.append(ValidationError("error", "SHAPE_ERROR", f"coordinates must be 3D, got {coords.ndim}D"))
        elif coords.shape[1] != NUM_LANDMARKS:
            errors.append(ValidationError("error", "SHAPE_ERROR", f"Expected {NUM_LANDMARKS} landmarks, got {coords.shape[1]}"))
        elif coords.shape[2] != 3:
            errors.append(ValidationError("error", "SHAPE_ERROR", f"Expected 3 coords (x,y,z), got {coords.shape[2]}"))

    if "validity" in data and "coordinates" in data:
        if data["validity"].shape[0] != data["coordinates"].shape[0]:
            errors.append(ValidationError("error", "SHAPE_MISMATCH", "validity and coordinates frame count mismatch"))

    if "timestamps" in data and "coordinates" in data:
        if len(data["timestamps"]) != data["coordinates"].shape[0]:
            errors.append(ValidationError("error", "SHAPE_MISMATCH", "timestamps length does not match frame count"))

    if "frame_ids" in data and "coordinates" in data:
        if len(data["frame_ids"]) != data["coordinates"].shape[0]:
            errors.append(ValidationError("error", "SHAPE_MISMATCH", "frame_ids length does not match frame count"))

    return errors


def validate_coordinates(data: dict[str, Any]) -> list[ValidationError]:
    """Check for NaN, out-of-range, and non-finite coordinate values.

    Parameters
    ----------
    data : dict
        Structured landmark data.

    Returns
    -------
    list of ValidationError
    """
    errors: list[ValidationError] = []
    coords = data.get("coordinates")
    if coords is None:
        return errors

    coord_space = data.get("coordinate_space", "image_normalized")
    T = coords.shape[0]

    # Count NaN points
    nan_mask = np.any(np.isnan(coords), axis=2)  # [T, 33]
    nan_count = int(np.sum(nan_mask))
    total = T * NUM_LANDMARKS
    if nan_count > 0:
        errors.append(ValidationError(
            "warning", "NAN_COORDINATES",
            f"{nan_count}/{total} landmark observations have NaN coordinates ({nan_count/total*100:.1f}%)"
        ))

    # Check for infinities
    inf_mask = np.any(np.isinf(coords), axis=2)
    inf_count = int(np.sum(inf_mask))
    if inf_count > 0:
        errors.append(ValidationError(
            "error", "INF_COORDINATES",
            f"{inf_count} landmark observations have infinite coordinates"
        ))

    # Range check for image_normalized space
    if coord_space == "image_normalized":
        finite = np.isfinite(coords)
        # x, y should be in [0, 1]; z is relative depth (can be outside)
        xy = coords[:, :, :2]
        xy_finite = finite[:, :, :2]
        out_of_range = np.any((xy < -0.5) | (xy > 1.5), axis=2) & np.all(xy_finite, axis=2)
        oor_count = int(np.sum(out_of_range))
        if oor_count > 0:
            errors.append(ValidationError(
                "warning", "OUT_OF_RANGE",
                f"{oor_count} observations have x/y outside [-0.5, 1.5] in image_normalized space"
            ))

    return errors


def validate_timestamps(data: dict[str, Any]) -> list[ValidationError]:
    """Check timestamps are strictly increasing and positive.

    Parameters
    ----------
    data : dict
        Structured landmark data.

    Returns
    -------
    list of ValidationError
    """
    errors: list[ValidationError] = []
    timestamps = data.get("timestamps")
    if timestamps is None:
        return errors

    # Check for NaN
    nan_count = int(np.sum(np.isnan(timestamps)))
    if nan_count > 0:
        errors.append(ValidationError("error", "NAN_TIMESTAMPS", f"{nan_count} timestamps are NaN"))

    # Check strictly increasing
    finite_ts = timestamps[np.isfinite(timestamps)]
    if len(finite_ts) > 1:
        diffs = np.diff(finite_ts)
        non_increasing = int(np.sum(diffs <= 0))
        if non_increasing > 0:
            errors.append(ValidationError(
                "error", "NON_INCREASING_TIMESTAMPS",
                f"{non_increasing} timestamp pairs are not strictly increasing"
            ))

    # Check non-negative
    if len(finite_ts) > 0 and np.any(finite_ts < 0):
        errors.append(ValidationError("warning", "NEGATIVE_TIMESTAMPS", "Some timestamps are negative"))

    return errors


def detect_anomalies(
    data: dict[str, Any],
    low_metadata_threshold: float = DEFAULT_LOW_METADATA_THRESHOLD,
    spike_zscore_threshold: float = DEFAULT_SPIKE_Z_SCORE,
    temporal_window: int = DEFAULT_TEMPORAL_WINDOW,
) -> list[list[list[str]]]:
    """Detect per-landmark anomalies and return reason codes.

    Parameters
    ----------
    data : dict
        Structured landmark data.
    low_metadata_threshold : float
        Visibility/presence below this → LOW_METADATA.
    spike_zscore_threshold : float
        Z-score above this (from local median) → TEMPORAL_SPIKE.
    temporal_window : int
        Window size for local median computation.

    Returns
    -------
    list[T][33][list of reason code strings]
        Nested list of anomaly reason codes per frame per landmark.
    """
    coords = data["coordinates"]  # [T, 33, 3]
    validity = data["validity"]   # [T, 33]
    T = coords.shape[0]

    visibility = data.get("visibility")
    presence = data.get("presence")
    timestamps = data.get("timestamps")

    # Initialize anomaly map
    anomalies: list[list[list[str]]] = [[[] for _ in range(NUM_LANDMARKS)] for _ in range(T)]

    # --- MISSING: NaN coordinates ---
    nan_mask = np.any(np.isnan(coords), axis=2)  # [T, 33]
    for t in range(T):
        for lm in range(NUM_LANDMARKS):
            if nan_mask[t, lm]:
                anomalies[t][lm].append(ReasonCode.MISSING.value)

    # --- NONFINITE: infinity ---
    inf_mask = np.any(np.isinf(coords), axis=2)
    for t in range(T):
        for lm in range(NUM_LANDMARKS):
            if inf_mask[t, lm]:
                anomalies[t][lm].append(ReasonCode.NONFINITE.value)

    # --- LOW_METADATA: low visibility or presence ---
    if visibility is not None or presence is not None:
        for t in range(T):
            for lm in range(NUM_LANDMARKS):
                if not validity[t, lm]:
                    continue  # already flagged as MISSING
                scores = []
                if visibility is not None and np.isfinite(visibility[t, lm]):
                    scores.append(visibility[t, lm])
                if presence is not None and np.isfinite(presence[t, lm]):
                    scores.append(presence[t, lm])
                if scores and np.mean(scores) < low_metadata_threshold:
                    anomalies[t][lm].append(ReasonCode.LOW_METADATA.value)

    # --- TEMPORAL_SPIKE: z-score from local median > threshold ---
    if T > 3:
        half_win = temporal_window // 2
        for lm in range(NUM_LANDMARKS):
            # Get per-coordinate trajectory for this landmark
            traj = coords[:, lm, :]  # [T, 3]

            for t in range(T):
                if not validity[t, lm]:
                    continue

                # Local window
                t_start = max(0, t - half_win)
                t_end = min(T, t + half_win + 1)

                window_vals = traj[t_start:t_end]  # [win, 3]
                window_valid = validity[t_start:t_end, lm]

                valid_vals = window_vals[window_valid]
                if len(valid_vals) < 3:
                    continue

                local_median = np.median(valid_vals, axis=0)
                deviations = np.abs(valid_vals - local_median)
                mad = np.median(deviations, axis=0)
                scale = mad * 1.4826  # Gaussian consistency
                scale = np.maximum(scale, 1e-9)

                point_dev = np.abs(traj[t] - local_median)
                z_scores = point_dev / scale

                if np.any(z_scores > spike_zscore_threshold):
                    anomalies[t][lm].append(ReasonCode.TEMPORAL_SPIKE.value)

    # --- GEOMETRY_RESIDUAL: limb length deviation > 2 MAD from median ---
    limb_lengths = compute_limb_lengths(coords, STABLE_LIMB_PAIRS)
    # Build validity mask for limb endpoints
    limb_validity = np.ones((T, len(STABLE_LIMB_PAIRS)), dtype=bool)
    for idx, (a, b) in enumerate(STABLE_LIMB_PAIRS):
        limb_validity[:, idx] = validity[:, a] & validity[:, b]

    ref_lengths, mad_scale = compute_robust_reference_lengths(limb_lengths, limb_validity)

    for idx, (a, b) in enumerate(STABLE_LIMB_PAIRS):
        if np.isnan(ref_lengths[idx]):
            continue  # insufficient data for this limb

        for t in range(T):
            if not limb_validity[t, idx]:
                continue
            if np.isnan(limb_lengths[t, idx]):
                continue

            deviation = abs(limb_lengths[t, idx] - ref_lengths[idx])
            if mad_scale[idx] > 0 and deviation > 2.0 * mad_scale[idx]:
                # Flag both endpoints
                if ReasonCode.GEOMETRY_RESIDUAL.value not in anomalies[t][a]:
                    anomalies[t][a].append(ReasonCode.GEOMETRY_RESIDUAL.value)
                if ReasonCode.GEOMETRY_RESIDUAL.value not in anomalies[t][b]:
                    anomalies[t][b].append(ReasonCode.GEOMETRY_RESIDUAL.value)

    return anomalies


def run_full_validation(
    data: dict[str, Any],
    low_metadata_threshold: float = DEFAULT_LOW_METADATA_THRESHOLD,
    spike_zscore_threshold: float = DEFAULT_SPIKE_Z_SCORE,
) -> ValidationResult:
    """Run all validations and anomaly detection.

    Parameters
    ----------
    data : dict
        Structured landmark data.

    Returns
    -------
    ValidationResult
    """
    result = ValidationResult()

    schema_errors = validate_schema(data)
    coord_errors = validate_coordinates(data)
    ts_errors = validate_timestamps(data)

    for e in schema_errors + coord_errors + ts_errors:
        if e.severity == "error":
            result.errors.append(e)
            result.is_valid = False
        else:
            result.warnings.append(e)

    # Only detect anomalies if schema is valid
    if result.is_valid or not any(e.code == "MISSING_FIELD" for e in result.errors):
        result.anomaly_map = detect_anomalies(
            data,
            low_metadata_threshold=low_metadata_threshold,
            spike_zscore_threshold=spike_zscore_threshold,
        )

    return result
