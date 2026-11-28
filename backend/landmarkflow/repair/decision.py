"""ALRR decision engine — per-landmark action selection.

Implements PRD §9.2: For each landmark at each frame, decide RETAIN,
FILTER, REPAIR, or FLAG based on reliability scores, anomaly codes,
and coherent motion detection.

High reliability + no anomaly → RETAIN
Moderate + jitter without coherent motion → FILTER
Low / missing + bounded gap → REPAIR
Otherwise → FLAG
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
from numpy.typing import NDArray

from landmarkflow.constants import (
    NUM_LANDMARKS,
    ADJACENCY,
    Action,
    ReasonCode,
    DEFAULT_RELIABILITY_HIGH,
    DEFAULT_RELIABILITY_LOW,
    DEFAULT_MAX_INTERP_GAP_S,
    DEFAULT_ALPHA_MIN,
)


@dataclass
class DecisionResult:
    """Output of the decision engine."""
    actions: NDArray             # [T, 33] object array of Action enum values
    reason_codes: list[list[list[str]]]  # [T][33][list of strings]
    coherent_motion: NDArray     # [T, 33] float64 — motion magnitude per point
    gap_durations: NDArray       # [T, 33] float64 — gap duration in seconds if missing


def detect_coherent_motion(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    reliability: NDArray[np.floating[Any]],
    high_threshold: float = DEFAULT_RELIABILITY_HIGH,
) -> NDArray[np.floating[Any]]:
    """Detect coherent motion using velocities of reliable connected joints.

    For each landmark at each frame, compute the median velocity magnitude
    of its reliable skeleton neighbors. High median velocity suggests
    genuine motion rather than noise.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    timestamps : ndarray [T] in ms
    validity : ndarray [T, 33]
    reliability : ndarray [T, 33]
    high_threshold : float
        Minimum reliability for a neighbor to be considered "reliable".

    Returns
    -------
    ndarray [T, 33] float64 — motion magnitude (normalized [0, 1])
    """
    T, L, _ = coords.shape
    motion = np.zeros((T, L), dtype=np.float64)

    if T < 2:
        return motion

    # Compute velocities for each landmark
    velocities = np.full((T, L), np.nan, dtype=np.float64)
    for t in range(1, T):
        dt = (timestamps[t] - timestamps[t - 1]) / 1000.0  # seconds
        if dt <= 0:
            continue
        for lm in range(L):
            if validity[t, lm] and validity[t - 1, lm]:
                v = np.linalg.norm(coords[t, lm] - coords[t - 1, lm]) / dt
                velocities[t, lm] = v

    # Normalize velocities to [0, 1] using robust scaling
    finite_v = velocities[np.isfinite(velocities)]
    if len(finite_v) == 0:
        return motion

    v_median = float(np.median(finite_v))
    v_mad = float(np.median(np.abs(finite_v - v_median))) * 1.4826
    v_scale = max(v_mad * 3.0, 1e-9)  # 3 MAD as "high motion" reference

    for t in range(1, T):
        for lm in range(L):
            # Gather velocities of reliable neighbors
            neighbor_vels = []
            for nbr in ADJACENCY.get(lm, []):
                if (validity[t, nbr] and
                    np.isfinite(reliability[t, nbr]) and
                    reliability[t, nbr] >= high_threshold and
                    np.isfinite(velocities[t, nbr])):
                    neighbor_vels.append(velocities[t, nbr])

            # Also include own velocity if available
            if np.isfinite(velocities[t, lm]):
                neighbor_vels.append(velocities[t, lm])

            if neighbor_vels:
                median_vel = float(np.median(neighbor_vels))
                motion[t, lm] = np.clip(median_vel / v_scale, 0.0, 1.0)

    return motion


def compute_gap_durations(
    validity: NDArray[np.bool_],
    timestamps: NDArray[np.floating[Any]],
) -> NDArray[np.floating[Any]]:
    """For each invalid point, compute the gap duration in seconds.

    Gap duration = time from last valid observation to next valid observation.

    Parameters
    ----------
    validity : ndarray [T, 33]
    timestamps : ndarray [T] in ms

    Returns
    -------
    ndarray [T, 33] float64 — gap duration in seconds (0 for valid points)
    """
    T, L = validity.shape
    gaps = np.zeros((T, L), dtype=np.float64)

    for lm in range(L):
        valid_indices = np.where(validity[:, lm])[0]

        if len(valid_indices) == 0:
            # All missing — set to infinity
            for t in range(T):
                if not validity[t, lm]:
                    gaps[t, lm] = float("inf")
            continue

        for t in range(T):
            if validity[t, lm]:
                continue

            # Find bracketing valid frames
            before = valid_indices[valid_indices < t]
            after = valid_indices[valid_indices > t]

            if len(before) > 0 and len(after) > 0:
                t_before = before[-1]
                t_after = after[0]
                gaps[t, lm] = (timestamps[t_after] - timestamps[t_before]) / 1000.0
            elif len(before) > 0:
                # No valid frame after — extrapolation territory
                gaps[t, lm] = float("inf")
            elif len(after) > 0:
                # No valid frame before — extrapolation territory
                gaps[t, lm] = float("inf")
            else:
                gaps[t, lm] = float("inf")

    return gaps


def make_decisions(
    coords: NDArray[np.floating[Any]],
    reliability: NDArray[np.floating[Any]],
    anomalies: list[list[list[str]]],
    timestamps: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    high_threshold: float = DEFAULT_RELIABILITY_HIGH,
    low_threshold: float = DEFAULT_RELIABILITY_LOW,
    max_gap_seconds: float = DEFAULT_MAX_INTERP_GAP_S,
) -> DecisionResult:
    """Make per-landmark processing decisions.

    Decision logic (PRD §9.2):
    1. Invalid / MISSING / NONFINITE → REPAIR if bounded gap, else FLAG
    2. High reliability + no anomaly → RETAIN
    3. High reliability + COHERENT_MOTION → RETAIN (genuine fast motion)
    4. Moderate reliability + TEMPORAL_SPIKE without coherent motion → FILTER
    5. Low reliability or multiple anomalies → REPAIR if bounded, else FLAG

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    reliability : ndarray [T, 33]
    anomalies : list[T][33][list of reason code strings]
    timestamps : ndarray [T] in ms
    validity : ndarray [T, 33]
    high_threshold, low_threshold : float
    max_gap_seconds : float

    Returns
    -------
    DecisionResult
    """
    T = coords.shape[0]
    L = NUM_LANDMARKS

    actions = np.empty((T, L), dtype=object)
    reason_codes: list[list[list[str]]] = [[[] for _ in range(L)] for _ in range(T)]

    # Compute motion and gap info
    motion = detect_coherent_motion(coords, timestamps, validity, reliability, high_threshold)
    gap_durations = compute_gap_durations(validity, timestamps)

    for t in range(T):
        for lm in range(L):
            reasons = list(anomalies[t][lm])  # copy

            # Case 1: Point is missing or non-finite
            if not validity[t, lm]:
                if gap_durations[t, lm] <= max_gap_seconds:
                    actions[t, lm] = Action.REPAIR
                    if not reasons:
                        reasons.append(ReasonCode.MISSING.value)
                else:
                    actions[t, lm] = Action.FLAG
                    if not reasons:
                        reasons.append(ReasonCode.MISSING.value)
                    reasons.append(ReasonCode.INSUFFICIENT_CONTEXT.value)
                reason_codes[t][lm] = reasons
                continue

            r = reliability[t, lm]
            has_spike = ReasonCode.TEMPORAL_SPIKE.value in reasons
            has_geometry = ReasonCode.GEOMETRY_RESIDUAL.value in reasons
            has_low_meta = ReasonCode.LOW_METADATA.value in reasons
            is_coherent = motion[t, lm] > 0.5  # above median motion

            # Case 2: Reliable point
            if np.isfinite(r) and r >= high_threshold:
                if has_spike and not is_coherent:
                    actions[t, lm] = Action.FILTER
                else:
                    actions[t, lm] = Action.RETAIN
                    if is_coherent and has_spike:
                        reasons.append(ReasonCode.COHERENT_MOTION.value)

            # Case 3: Moderate reliability
            elif np.isfinite(r) and r >= low_threshold:
                if has_spike and not is_coherent:
                    actions[t, lm] = Action.FILTER
                elif has_geometry or has_low_meta:
                    actions[t, lm] = Action.REPAIR
                else:
                    actions[t, lm] = Action.FILTER

            # Case 4: Low reliability
            elif np.isfinite(r) and r < low_threshold:
                if gap_durations[t, lm] <= max_gap_seconds or validity[t, lm]:
                    actions[t, lm] = Action.REPAIR
                else:
                    actions[t, lm] = Action.FLAG
                    reasons.append(ReasonCode.INSUFFICIENT_CONTEXT.value)

            # Case 5: Unknown reliability (no signals)
            else:
                actions[t, lm] = Action.FLAG
                if not reasons:
                    reasons.append(ReasonCode.INSUFFICIENT_CONTEXT.value)

            reason_codes[t][lm] = reasons

    return DecisionResult(
        actions=actions,
        reason_codes=reason_codes,
        coherent_motion=motion,
        gap_durations=gap_durations,
    )
