"""Quality scoring module — ALRR reliability assessment.

Implements PRD §9.1: compute four quality signals (C, T, G, M) and
combine into a composite reliability score R per landmark per frame.

All scores are in [0, 1]. Missing/unavailable signals are excluded
from the weighted average. Missing/invalid points are separately flagged.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
from numpy.typing import NDArray

from landmarkflow.constants import (
    NUM_LANDMARKS,
    STABLE_LIMB_PAIRS,
    DEFAULT_WEIGHTS,
    DEFAULT_SCALE_FLOOR,
    DEFAULT_MIN_GEOMETRY_SAMPLES,
    DEFAULT_TEMPORAL_WINDOW,
    DEFAULT_MIN_PREDICTION_NEIGHBORS,
)
from landmarkflow.geometry.skeleton import (
    compute_limb_lengths,
    compute_robust_reference_lengths,
    get_incident_edges,
)


@dataclass
class QualityResult:
    """Output of quality scoring."""
    confidence_signal: NDArray  # [T, 33] float64
    temporal_signal: NDArray    # [T, 33] float64
    geometry_signal: NDArray    # [T, 33] float64
    prediction_signal: NDArray  # [T, 33] float64
    reliability: NDArray        # [T, 33] float64
    signals_used: NDArray       # [T, 33, 4] bool — which signals contributed
    ref_limb_lengths: NDArray   # [num_limbs] reference lengths
    ref_limb_scales: NDArray    # [num_limbs] MAD scales


def _exp_score(residual: float, scale: float) -> float:
    """Gaussian-kernel score: exp(-e²/(2s²)), clamped to [0, 1]."""
    if scale <= 0 or not np.isfinite(residual) or not np.isfinite(scale):
        return np.nan
    return float(np.exp(-(residual ** 2) / (2.0 * scale ** 2)))


def compute_confidence_signal(
    visibility: NDArray[np.floating[Any]] | None,
    presence: NDArray[np.floating[Any]] | None,
    validity: NDArray[np.bool_],
) -> NDArray[np.floating[Any]]:
    """Compute confidence signal C from detector metadata.

    C = mean of available visibility and presence values.
    NaN when both are unavailable or point is invalid.

    Parameters
    ----------
    visibility : ndarray [T, 33] or None
    presence : ndarray [T, 33] or None
    validity : ndarray [T, 33] bool

    Returns
    -------
    ndarray [T, 33] float64 in [0, 1]
    """
    T, L = validity.shape
    C = np.full((T, L), np.nan, dtype=np.float64)

    for t in range(T):
        for lm in range(L):
            if not validity[t, lm]:
                continue

            values = []
            if visibility is not None and np.isfinite(visibility[t, lm]):
                values.append(float(visibility[t, lm]))
            if presence is not None and np.isfinite(presence[t, lm]):
                values.append(float(presence[t, lm]))

            if values:
                C[t, lm] = np.clip(np.mean(values), 0.0, 1.0)

    return C


def compute_temporal_signal(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    window: int = DEFAULT_TEMPORAL_WINDOW,
    scale_floor: float = DEFAULT_SCALE_FLOOR,
) -> NDArray[np.floating[Any]]:
    """Compute temporal signal T from robust local temporal residual.

    For each valid point, compute the deviation from a local rolling median
    of valid observations. Score = exp(-e²/(2s²)) where s is estimated
    from MAD with a configurable floor.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    timestamps : ndarray [T]
    validity : ndarray [T, 33]
    window : int
        Rolling window size for local median.
    scale_floor : float
        Minimum scale to prevent division by zero.

    Returns
    -------
    ndarray [T, 33] float64 in [0, 1]
    """
    T, L, _ = coords.shape
    half_win = window // 2
    T_signal = np.full((T, L), np.nan, dtype=np.float64)

    for lm in range(L):
        traj = coords[:, lm, :]  # [T, 3]

        for t in range(T):
            if not validity[t, lm]:
                continue

            # Local window
            t_start = max(0, t - half_win)
            t_end = min(T, t + half_win + 1)

            # Gather valid observations in window
            win_mask = validity[t_start:t_end, lm]
            win_vals = traj[t_start:t_end][win_mask]

            if len(win_vals) < 3:
                continue

            local_median = np.median(win_vals, axis=0)  # [3]
            residual = np.linalg.norm(traj[t] - local_median)

            # Estimate scale from MAD of valid points in window
            deviations = np.linalg.norm(win_vals - local_median, axis=1)
            mad = float(np.median(deviations))
            scale = max(mad * 1.4826, scale_floor)

            T_signal[t, lm] = _exp_score(residual, scale)

    return T_signal


def compute_geometry_signal(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    connections: list[tuple[int, int]] | None = None,
    min_reliable_samples: int = DEFAULT_MIN_GEOMETRY_SAMPLES,
    scale_floor: float = DEFAULT_SCALE_FLOOR,
) -> tuple[NDArray[np.floating[Any]], NDArray[np.floating[Any]], NDArray[np.floating[Any]]]:
    """Compute geometry signal G from skeletal edge-length deviations.

    For each landmark, compute the mean exp(-e²/(2s²)) across incident
    edges, where e is the deviation of the current limb length from
    the robust median and s is the MAD scale.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    validity : ndarray [T, 33]
    connections : list of (a, b) tuples
        Defaults to STABLE_LIMB_PAIRS.
    min_reliable_samples : int
        Minimum valid observations to establish reference length.
    scale_floor : float

    Returns
    -------
    G_signal : ndarray [T, 33] float64
    ref_lengths : ndarray [num_connections]
    ref_scales : ndarray [num_connections]
    """
    if connections is None:
        connections = STABLE_LIMB_PAIRS

    T, L, _ = coords.shape
    G = np.full((T, L), np.nan, dtype=np.float64)

    # Compute all limb lengths
    limb_lengths = compute_limb_lengths(coords, connections)  # [T, num_conn]
    # Validity mask for limbs
    limb_valid = np.ones((T, len(connections)), dtype=bool)
    for idx, (a, b) in enumerate(connections):
        limb_valid[:, idx] = validity[:, a] & validity[:, b]

    ref_lengths, ref_scales = compute_robust_reference_lengths(limb_lengths, limb_valid)

    # For each landmark, find incident edges and compute score
    for lm in range(L):
        incident = []
        for idx, (a, b) in enumerate(connections):
            if a == lm or b == lm:
                incident.append(idx)

        if not incident:
            continue

        for t in range(T):
            if not validity[t, lm]:
                continue

            scores = []
            for edge_idx in incident:
                if np.isnan(ref_lengths[edge_idx]):
                    continue
                if not limb_valid[t, edge_idx]:
                    continue

                ll = limb_lengths[t, edge_idx]
                if np.isnan(ll):
                    continue

                deviation = abs(ll - ref_lengths[edge_idx])
                scale = max(ref_scales[edge_idx], scale_floor)
                scores.append(_exp_score(deviation, scale))

            if scores:
                # Filter out NaN scores
                finite_scores = [s for s in scores if np.isfinite(s)]
                if finite_scores:
                    G[t, lm] = float(np.mean(finite_scores))

    return G, ref_lengths, ref_scales


def compute_prediction_signal(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    min_neighbors: int = DEFAULT_MIN_PREDICTION_NEIGHBORS,
    scale_floor: float = DEFAULT_SCALE_FLOOR,
) -> NDArray[np.floating[Any]]:
    """Compute prediction signal M from constant-velocity prediction residual.

    For each point, predict position from at least two prior reliable
    observations using timestamp-aware constant velocity. Score = exp(-e²/(2s²)).

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    timestamps : ndarray [T] in ms
    validity : ndarray [T, 33]
    min_neighbors : int
        Minimum prior reliable observations for prediction.
    scale_floor : float

    Returns
    -------
    ndarray [T, 33] float64 in [0, 1]
    """
    T, L, _ = coords.shape
    M = np.full((T, L), np.nan, dtype=np.float64)

    for lm in range(L):
        # Collect indices of valid frames for this landmark
        valid_frames = np.where(validity[:, lm])[0]

        if len(valid_frames) < min_neighbors + 1:
            continue

        for i, t in enumerate(valid_frames):
            if i < min_neighbors:
                continue  # not enough prior observations

            # Use the two most recent prior valid frames
            t_prev1 = valid_frames[i - 1]
            t_prev2 = valid_frames[i - 2]

            dt1 = (timestamps[t] - timestamps[t_prev1]) / 1000.0  # seconds
            dt01 = (timestamps[t_prev1] - timestamps[t_prev2]) / 1000.0

            if dt1 <= 0 or dt01 <= 0:
                continue

            # Constant velocity prediction
            v = (coords[t_prev1, lm] - coords[t_prev2, lm]) / dt01  # velocity
            predicted = coords[t_prev1, lm] + v * dt1

            residual = np.linalg.norm(coords[t, lm] - predicted)

            # Scale from prediction residuals of previous points
            if i >= min_neighbors + 2:
                prev_residuals = []
                for j in range(max(0, i - 10), i):
                    if j < 2:
                        continue
                    t_j = valid_frames[j]
                    t_j1 = valid_frames[j - 1]
                    t_j2 = valid_frames[j - 2]
                    dtj = (timestamps[t_j] - timestamps[t_j1]) / 1000.0
                    dtj01 = (timestamps[t_j1] - timestamps[t_j2]) / 1000.0
                    if dtj <= 0 or dtj01 <= 0:
                        continue
                    vj = (coords[t_j1, lm] - coords[t_j2, lm]) / dtj01
                    pred_j = coords[t_j1, lm] + vj * dtj
                    prev_residuals.append(np.linalg.norm(coords[t_j, lm] - pred_j))

                if prev_residuals:
                    scale = max(float(np.median(prev_residuals)) * 1.4826, scale_floor)
                else:
                    scale = scale_floor
            else:
                scale = max(residual * 2.0, scale_floor)

            M[t, lm] = _exp_score(residual, scale)

    return M


def compute_reliability(
    signals: dict[str, NDArray[np.floating[Any]]],
    weights: dict[str, float] | None = None,
    validity: NDArray[np.bool_] | None = None,
) -> tuple[NDArray[np.floating[Any]], NDArray[np.bool_]]:
    """Compute composite reliability R from available quality signals.

    R = sum(w_k * s_k for available signals) / sum(w_k for available signals)

    Parameters
    ----------
    signals : dict
        Keys: "confidence", "temporal", "geometry", "prediction".
        Values: ndarray [T, 33] float64. NaN = unavailable.
    weights : dict
        Weight per signal. Defaults to equal 0.25 each.
    validity : ndarray [T, 33] bool or None
        If provided, invalid points get NaN reliability.

    Returns
    -------
    reliability : ndarray [T, 33] float64
        Composite score in [0, 1]. NaN when no signals available.
    signals_used : ndarray [T, 33, 4] bool
        Which signals contributed to each point's score.
    """
    if weights is None:
        weights = DEFAULT_WEIGHTS

    signal_names = ["confidence", "temporal", "geometry", "prediction"]
    if "motion_prediction" in weights:
        weights = dict(weights)
        weights["prediction"] = weights.pop("motion_prediction")

    # Get shape from first available signal
    shape = None
    for name in signal_names:
        if name in signals:
            shape = signals[name].shape
            break
    if shape is None:
        raise ValueError("No signals provided")

    T, L = shape
    R = np.full((T, L), np.nan, dtype=np.float64)
    used = np.zeros((T, L, len(signal_names)), dtype=bool)

    for t in range(T):
        for lm in range(L):
            if validity is not None and not validity[t, lm]:
                continue

            weighted_sum = 0.0
            weight_sum = 0.0
            for i, name in enumerate(signal_names):
                if name not in signals:
                    continue
                val = signals[name][t, lm]
                if np.isfinite(val):
                    w = weights.get(name, 0.25)
                    weighted_sum += w * val
                    weight_sum += w
                    used[t, lm, i] = True

            if weight_sum > 0:
                R[t, lm] = np.clip(weighted_sum / weight_sum, 0.0, 1.0)

    return R, used


def assess_quality(
    data: dict[str, Any],
    weights: dict[str, float] | None = None,
    scale_floor: float = DEFAULT_SCALE_FLOOR,
    min_geometry_samples: int = DEFAULT_MIN_GEOMETRY_SAMPLES,
    temporal_window: int = DEFAULT_TEMPORAL_WINDOW,
) -> QualityResult:
    """Run the full quality assessment pipeline.

    Parameters
    ----------
    data : dict
        Structured landmark data from CSV adapter.
    weights : dict
        Signal weights for reliability computation.
    scale_floor : float
    min_geometry_samples : int
    temporal_window : int

    Returns
    -------
    QualityResult
    """
    coords = data["coordinates"]
    validity = data["validity"]
    timestamps = data["timestamps"]
    visibility = data.get("visibility")
    presence = data.get("presence")

    # 1. Confidence signal
    C = compute_confidence_signal(visibility, presence, validity)

    # 2. Temporal signal
    T_sig = compute_temporal_signal(coords, timestamps, validity,
                                     window=temporal_window, scale_floor=scale_floor)

    # 3. Geometry signal
    G, ref_lengths, ref_scales = compute_geometry_signal(
        coords, validity,
        min_reliable_samples=min_geometry_samples,
        scale_floor=scale_floor,
    )

    # 4. Prediction signal
    M = compute_prediction_signal(coords, timestamps, validity,
                                   scale_floor=scale_floor)

    # 5. Composite reliability
    signals = {
        "confidence": C,
        "temporal": T_sig,
        "geometry": G,
        "prediction": M,
    }
    R, used = compute_reliability(signals, weights, validity)

    return QualityResult(
        confidence_signal=C,
        temporal_signal=T_sig,
        geometry_signal=G,
        prediction_signal=M,
        reliability=R,
        signals_used=used,
        ref_limb_lengths=ref_lengths,
        ref_limb_scales=ref_scales,
    )
