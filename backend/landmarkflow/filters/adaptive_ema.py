"""Motion-aware adaptive EMA filter.

Implements PRD §9.4: EMA with alpha_t adaptive to coherent motion.
S_t = alpha_t * X_t + (1 - alpha_t) * S_prev
alpha_t = clip(alpha_min + (alpha_max - alpha_min) * m_t, alpha_min, alpha_max)

Applied only to points with FILTER decision. Resets state after long gaps.
Preserves original values and logs filter strength.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
from numpy.typing import NDArray

from landmarkflow.constants import (
    NUM_LANDMARKS,
    ADJACENCY,
    Action,
    DEFAULT_ALPHA_MIN,
    DEFAULT_ALPHA_MAX,
    DEFAULT_RESET_GAP_S,
)


@dataclass
class FilterResult:
    """Output of adaptive EMA filtering."""
    filtered_coords: NDArray     # [T, 33, 3]
    filter_strengths: NDArray    # [T, 33] — alpha values used
    was_filtered: NDArray        # [T, 33] bool


def compute_motion_signal(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    reliability: NDArray[np.floating[Any]] | None = None,
) -> NDArray[np.floating[Any]]:
    """Compute normalized coherent motion magnitude per landmark per frame.

    Motion = median speed of reliable connected joints, normalized to [0, 1].

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    timestamps : ndarray [T] in ms
    validity : ndarray [T, 33]
    reliability : ndarray [T, 33] or None

    Returns
    -------
    ndarray [T, 33] float64 in [0, 1]
    """
    T, L, _ = coords.shape
    motion = np.zeros((T, L), dtype=np.float64)

    if T < 2:
        return motion

    # Compute per-landmark speeds
    speeds = np.full((T, L), np.nan, dtype=np.float64)
    for t in range(1, T):
        dt = (timestamps[t] - timestamps[t - 1]) / 1000.0
        if dt <= 0:
            continue
        for lm in range(L):
            if validity[t, lm] and validity[t - 1, lm]:
                speeds[t, lm] = np.linalg.norm(coords[t, lm] - coords[t - 1, lm]) / dt

    # Normalize
    finite_speeds = speeds[np.isfinite(speeds)]
    if len(finite_speeds) == 0:
        return motion

    s_median = float(np.median(finite_speeds))
    s_mad = float(np.median(np.abs(finite_speeds - s_median))) * 1.4826
    s_scale = max(s_mad * 3.0, 1e-9)

    for t in range(1, T):
        for lm in range(L):
            neighbor_speeds = []
            for nbr in ADJACENCY.get(lm, []):
                if np.isfinite(speeds[t, nbr]):
                    if reliability is None or (np.isfinite(reliability[t, nbr]) and reliability[t, nbr] > 0.5):
                        neighbor_speeds.append(speeds[t, nbr])

            if np.isfinite(speeds[t, lm]):
                neighbor_speeds.append(speeds[t, lm])

            if neighbor_speeds:
                motion[t, lm] = np.clip(float(np.median(neighbor_speeds)) / s_scale, 0.0, 1.0)

    return motion


def adaptive_ema(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    decisions: NDArray,
    motion: NDArray[np.floating[Any]],
    alpha_min: float = DEFAULT_ALPHA_MIN,
    alpha_max: float = DEFAULT_ALPHA_MAX,
    gap_reset_seconds: float = DEFAULT_RESET_GAP_S,
) -> FilterResult:
    """Apply adaptive EMA filter to FILTER-decision points.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    timestamps : ndarray [T] in ms
    validity : ndarray [T, 33]
    decisions : ndarray [T, 33] of Action values
    motion : ndarray [T, 33] motion magnitude in [0, 1]
    alpha_min, alpha_max : float
    gap_reset_seconds : float
        Reset EMA state if time gap exceeds this.

    Returns
    -------
    FilterResult
    """
    T, L, D = coords.shape
    filtered = coords.copy()
    strengths = np.full((T, L), np.nan, dtype=np.float64)
    was_filtered = np.zeros((T, L), dtype=bool)

    # EMA state per landmark
    ema_state = np.full((L, D), np.nan, dtype=np.float64)
    last_valid_time = np.full(L, -np.inf, dtype=np.float64)

    for t in range(T):
        for lm in range(L):
            if decisions[t, lm] != Action.FILTER:
                # Update EMA state for non-filtered valid points
                if validity[t, lm] and np.all(np.isfinite(coords[t, lm])):
                    ema_state[lm] = coords[t, lm].copy()
                    last_valid_time[lm] = timestamps[t]
                continue

            if not validity[t, lm] or not np.all(np.isfinite(coords[t, lm])):
                continue  # Can't filter an invalid point

            # Check if we need to reset
            dt = (timestamps[t] - last_valid_time[lm]) / 1000.0 if np.isfinite(last_valid_time[lm]) else float("inf")

            if dt > gap_reset_seconds or not np.all(np.isfinite(ema_state[lm])):
                # Reset: use current value as initial state
                ema_state[lm] = coords[t, lm].copy()
                last_valid_time[lm] = timestamps[t]
                strengths[t, lm] = 1.0  # no filtering
                continue

            # Compute adaptive alpha
            m_t = motion[t, lm]
            alpha_t = np.clip(alpha_min + (alpha_max - alpha_min) * m_t, alpha_min, alpha_max)

            # Apply EMA
            ema_state[lm] = alpha_t * coords[t, lm] + (1.0 - alpha_t) * ema_state[lm]
            filtered[t, lm] = ema_state[lm].copy()
            strengths[t, lm] = alpha_t
            was_filtered[t, lm] = True
            last_valid_time[lm] = timestamps[t]

    return FilterResult(
        filtered_coords=filtered,
        filter_strengths=strengths,
        was_filtered=was_filtered,
    )
