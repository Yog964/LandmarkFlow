"""Quality-aware feature computation primitives.

Implements PRD §10 feature definitions:
- distance = Euclidean norm
- angle = arccos(clipped dot product / norms), invalid for zero-length vectors
- velocity = coordinate difference / elapsed seconds
- acceleration = velocity difference / elapsed seconds
- jerk = acceleration difference / elapsed seconds

All derivatives use actual timestamp differences, not assumed constant FPS.
Invalid dependencies yield NaN features.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
from numpy.typing import NDArray


@dataclass
class FeatureSeries:
    """A single computed feature time series."""
    values: NDArray        # [T] float64
    valid: NDArray         # [T] bool
    reliability: NDArray   # [T] float64
    unit: str
    dependencies: list[int]  # landmark IDs used
    name: str = ""


def compute_distance(
    coords: NDArray[np.floating[Any]],
    lm_a: int,
    lm_b: int,
    validity: NDArray[np.bool_],
    reliability: NDArray[np.floating[Any]] | None = None,
) -> FeatureSeries:
    """Euclidean distance between two landmarks.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    lm_a, lm_b : int — landmark indices
    validity : ndarray [T, 33]
    reliability : ndarray [T, 33] or None

    Returns
    -------
    FeatureSeries
    """
    T = coords.shape[0]
    values = np.full(T, np.nan, dtype=np.float64)
    valid = np.zeros(T, dtype=bool)

    both_valid = validity[:, lm_a] & validity[:, lm_b]
    diff = coords[:, lm_a, :] - coords[:, lm_b, :]
    dists = np.linalg.norm(diff, axis=1)  # NaN propagates

    values[both_valid] = dists[both_valid]
    valid = both_valid & np.isfinite(values)

    # Feature reliability = min of dependency reliabilities
    if reliability is not None:
        rel = np.minimum(reliability[:, lm_a], reliability[:, lm_b])
    else:
        rel = np.where(valid, 1.0, np.nan)

    return FeatureSeries(
        values=values, valid=valid, reliability=rel,
        unit="coordinate_units", dependencies=[lm_a, lm_b],
        name=f"distance_{lm_a}_{lm_b}",
    )


def compute_angle(
    coords: NDArray[np.floating[Any]],
    lm_a: int,
    lm_b: int,
    lm_c: int,
    validity: NDArray[np.bool_],
    reliability: NDArray[np.floating[Any]] | None = None,
) -> FeatureSeries:
    """Angle at lm_b formed by vectors BA and BC.

    angle = arccos(clip(dot(BA, BC) / (|BA| * |BC|), -1, 1))
    Invalid for zero-length vectors.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    lm_a, lm_b, lm_c : int — angle is at lm_b
    validity : ndarray [T, 33]
    reliability : ndarray [T, 33] or None

    Returns
    -------
    FeatureSeries with values in radians
    """
    T = coords.shape[0]
    values = np.full(T, np.nan, dtype=np.float64)
    valid = np.zeros(T, dtype=bool)

    all_valid = validity[:, lm_a] & validity[:, lm_b] & validity[:, lm_c]

    ba = coords[:, lm_a, :] - coords[:, lm_b, :]  # [T, 3]
    bc = coords[:, lm_c, :] - coords[:, lm_b, :]  # [T, 3]

    ba_norm = np.linalg.norm(ba, axis=1)
    bc_norm = np.linalg.norm(bc, axis=1)

    # Avoid division by zero
    denom = ba_norm * bc_norm
    nonzero = (denom > 1e-12) & all_valid

    dot_product = np.sum(ba * bc, axis=1)
    cos_angle = np.where(nonzero, dot_product / np.where(denom > 0, denom, 1.0), np.nan)
    cos_angle = np.clip(cos_angle, -1.0, 1.0)

    angles = np.arccos(cos_angle)
    values[nonzero] = angles[nonzero]
    valid = nonzero & np.isfinite(values)

    if reliability is not None:
        rel = np.minimum(np.minimum(reliability[:, lm_a], reliability[:, lm_b]), reliability[:, lm_c])
    else:
        rel = np.where(valid, 1.0, np.nan)

    return FeatureSeries(
        values=values, valid=valid, reliability=rel,
        unit="radians", dependencies=[lm_a, lm_b, lm_c],
        name=f"angle_{lm_a}_{lm_b}_{lm_c}",
    )


def compute_velocity(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    lm: int,
    validity: NDArray[np.bool_],
    reliability: NDArray[np.floating[Any]] | None = None,
) -> FeatureSeries:
    """Velocity magnitude = ||coord_diff|| / elapsed_seconds.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    timestamps : ndarray [T] in ms
    lm : int
    validity : ndarray [T, 33]
    reliability : ndarray [T, 33] or None

    Returns
    -------
    FeatureSeries with unit "coord_units/s"
    """
    T = coords.shape[0]
    values = np.full(T, np.nan, dtype=np.float64)
    valid = np.zeros(T, dtype=bool)

    for t in range(1, T):
        if not (validity[t, lm] and validity[t - 1, lm]):
            continue
        dt = (timestamps[t] - timestamps[t - 1]) / 1000.0  # seconds
        if dt <= 0:
            continue
        diff = coords[t, lm] - coords[t - 1, lm]
        values[t] = float(np.linalg.norm(diff)) / dt
        valid[t] = True

    if reliability is not None:
        rel = np.full(T, np.nan, dtype=np.float64)
        for t in range(1, T):
            if valid[t]:
                rel[t] = min(reliability[t, lm], reliability[t - 1, lm])
    else:
        rel = np.where(valid, 1.0, np.nan)

    return FeatureSeries(
        values=values, valid=valid, reliability=rel,
        unit="coord_units/s", dependencies=[lm],
        name=f"velocity_{lm}",
    )


def compute_speed(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    lm: int,
    validity: NDArray[np.bool_],
    reliability: NDArray[np.floating[Any]] | None = None,
) -> FeatureSeries:
    """Speed = same as velocity magnitude (alias for clarity)."""
    result = compute_velocity(coords, timestamps, lm, validity, reliability)
    result.name = f"speed_{lm}"
    result.unit = "coord_units/s"
    return result


def compute_acceleration(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    lm: int,
    validity: NDArray[np.bool_],
    reliability: NDArray[np.floating[Any]] | None = None,
) -> FeatureSeries:
    """Acceleration magnitude = ||velocity_diff|| / elapsed_seconds.

    Requires 3 consecutive valid frames.
    """
    T = coords.shape[0]
    values = np.full(T, np.nan, dtype=np.float64)
    valid = np.zeros(T, dtype=bool)

    # First compute velocity vectors (not magnitudes)
    vel_vectors = np.full((T, 3), np.nan, dtype=np.float64)
    for t in range(1, T):
        if validity[t, lm] and validity[t - 1, lm]:
            dt = (timestamps[t] - timestamps[t - 1]) / 1000.0
            if dt > 0:
                vel_vectors[t] = (coords[t, lm] - coords[t - 1, lm]) / dt

    for t in range(2, T):
        if not (np.all(np.isfinite(vel_vectors[t])) and np.all(np.isfinite(vel_vectors[t - 1]))):
            continue
        dt = (timestamps[t] - timestamps[t - 1]) / 1000.0
        if dt <= 0:
            continue
        acc = (vel_vectors[t] - vel_vectors[t - 1]) / dt
        values[t] = float(np.linalg.norm(acc))
        valid[t] = True

    if reliability is not None:
        rel = np.full(T, np.nan, dtype=np.float64)
        for t in range(2, T):
            if valid[t]:
                rel[t] = min(reliability[t, lm], reliability[t - 1, lm], reliability[t - 2, lm])
    else:
        rel = np.where(valid, 1.0, np.nan)

    return FeatureSeries(
        values=values, valid=valid, reliability=rel,
        unit="coord_units/s^2", dependencies=[lm],
        name=f"acceleration_{lm}",
    )


def compute_jerk(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    lm: int,
    validity: NDArray[np.bool_],
    reliability: NDArray[np.floating[Any]] | None = None,
) -> FeatureSeries:
    """Jerk magnitude = ||acceleration_diff|| / elapsed_seconds.

    Requires 4 consecutive valid frames.
    """
    T = coords.shape[0]
    values = np.full(T, np.nan, dtype=np.float64)
    valid = np.zeros(T, dtype=bool)

    # Compute velocity vectors
    vel_vectors = np.full((T, 3), np.nan, dtype=np.float64)
    for t in range(1, T):
        if validity[t, lm] and validity[t - 1, lm]:
            dt = (timestamps[t] - timestamps[t - 1]) / 1000.0
            if dt > 0:
                vel_vectors[t] = (coords[t, lm] - coords[t - 1, lm]) / dt

    # Compute acceleration vectors
    acc_vectors = np.full((T, 3), np.nan, dtype=np.float64)
    for t in range(2, T):
        if np.all(np.isfinite(vel_vectors[t])) and np.all(np.isfinite(vel_vectors[t - 1])):
            dt = (timestamps[t] - timestamps[t - 1]) / 1000.0
            if dt > 0:
                acc_vectors[t] = (vel_vectors[t] - vel_vectors[t - 1]) / dt

    # Compute jerk
    for t in range(3, T):
        if np.all(np.isfinite(acc_vectors[t])) and np.all(np.isfinite(acc_vectors[t - 1])):
            dt = (timestamps[t] - timestamps[t - 1]) / 1000.0
            if dt <= 0:
                continue
            jrk = (acc_vectors[t] - acc_vectors[t - 1]) / dt
            values[t] = float(np.linalg.norm(jrk))
            valid[t] = True

    if reliability is not None:
        rel = np.full(T, np.nan, dtype=np.float64)
        for t in range(3, T):
            if valid[t]:
                rel[t] = min(reliability[t, lm], reliability[t-1, lm],
                           reliability[t-2, lm], reliability[t-3, lm])
    else:
        rel = np.where(valid, 1.0, np.nan)

    return FeatureSeries(
        values=values, valid=valid, reliability=rel,
        unit="coord_units/s^3", dependencies=[lm],
        name=f"jerk_{lm}",
    )
