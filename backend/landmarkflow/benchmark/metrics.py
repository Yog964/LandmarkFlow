"""Benchmark metrics — evaluation of landmark processing methods.

Implements PRD §14: MAE, RMSE, Euclidean error, recovery coverage,
unresolved rate, jitter, motion preservation, limb deviation.
All metrics operate on matched valid coordinate masks.
"""

from __future__ import annotations

from typing import Any

import numpy as np
from numpy.typing import NDArray

from landmarkflow.geometry.skeleton import compute_limb_lengths


def compute_mae(
    reference: NDArray[np.floating[Any]],
    estimated: NDArray[np.floating[Any]],
    mask: NDArray[np.bool_] | None = None,
) -> dict[str, float]:
    """Per-axis and overall MAE on matched valid coordinates.

    Parameters
    ----------
    reference : ndarray [T, 33, 3]
    estimated : ndarray [T, 33, 3]
    mask : ndarray [T, 33] — True where both reference and estimated are valid

    Returns
    -------
    dict with keys: mae_x, mae_y, mae_z, mae_overall
    """
    if mask is None:
        mask = (np.all(np.isfinite(reference), axis=2) &
                np.all(np.isfinite(estimated), axis=2))

    if not np.any(mask):
        return {"mae_x": float("nan"), "mae_y": float("nan"),
                "mae_z": float("nan"), "mae_overall": float("nan")}

    diff = np.abs(reference - estimated)  # [T, 33, 3]
    return {
        "mae_x": float(np.mean(diff[mask, 0])),
        "mae_y": float(np.mean(diff[mask, 1])),
        "mae_z": float(np.mean(diff[mask, 2])),
        "mae_overall": float(np.mean(diff[mask])),
    }


def compute_rmse(
    reference: NDArray[np.floating[Any]],
    estimated: NDArray[np.floating[Any]],
    mask: NDArray[np.bool_] | None = None,
) -> dict[str, float]:
    """Per-axis and overall RMSE on matched valid coordinates."""
    if mask is None:
        mask = (np.all(np.isfinite(reference), axis=2) &
                np.all(np.isfinite(estimated), axis=2))

    if not np.any(mask):
        return {"rmse_x": float("nan"), "rmse_y": float("nan"),
                "rmse_z": float("nan"), "rmse_overall": float("nan")}

    diff_sq = (reference - estimated) ** 2
    return {
        "rmse_x": float(np.sqrt(np.mean(diff_sq[mask, 0]))),
        "rmse_y": float(np.sqrt(np.mean(diff_sq[mask, 1]))),
        "rmse_z": float(np.sqrt(np.mean(diff_sq[mask, 2]))),
        "rmse_overall": float(np.sqrt(np.mean(diff_sq[mask]))),
    }


def compute_euclidean_error(
    reference: NDArray[np.floating[Any]],
    estimated: NDArray[np.floating[Any]],
    mask: NDArray[np.bool_] | None = None,
) -> dict[str, float]:
    """Mean Euclidean point error.

    Returns
    -------
    dict with mean_euclidean_error and per-frame array
    """
    if mask is None:
        mask = (np.all(np.isfinite(reference), axis=2) &
                np.all(np.isfinite(estimated), axis=2))

    diff = reference - estimated  # [T, 33, 3]
    point_errors = np.linalg.norm(diff, axis=2)  # [T, 33]
    point_errors[~mask] = np.nan

    return {
        "mean_euclidean_error": float(np.nanmean(point_errors)),
        "median_euclidean_error": float(np.nanmedian(point_errors)),
        "max_euclidean_error": float(np.nanmax(point_errors)) if np.any(mask) else float("nan"),
    }


def compute_recovery_coverage(
    original_missing: NDArray[np.bool_],
    result_valid: NDArray[np.bool_],
) -> float:
    """Fraction of originally missing points that were successfully recovered.

    Parameters
    ----------
    original_missing : ndarray [T, 33] — True where originally missing
    result_valid : ndarray [T, 33] — True where result has valid coords

    Returns
    -------
    float — recovery rate in [0, 1]
    """
    n_missing = int(np.sum(original_missing))
    if n_missing == 0:
        return 1.0

    n_recovered = int(np.sum(original_missing & result_valid))
    return n_recovered / n_missing


def compute_unresolved_rate(
    original_missing: NDArray[np.bool_],
    result_valid: NDArray[np.bool_],
) -> float:
    """Fraction of originally missing points still missing."""
    n_missing = int(np.sum(original_missing))
    if n_missing == 0:
        return 0.0

    n_still_missing = int(np.sum(original_missing & ~result_valid))
    return n_still_missing / n_missing


def compute_jitter(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    stationary_threshold: float = 0.005,
) -> float:
    """RMS frame-to-frame displacement on stationary segments.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    timestamps : ndarray [T]
    validity : ndarray [T, 33]
    stationary_threshold : float — speed below this = stationary

    Returns
    -------
    float — RMS jitter
    """
    T, L, _ = coords.shape
    displacements = []

    for t in range(1, T):
        dt = (timestamps[t] - timestamps[t - 1]) / 1000.0
        if dt <= 0:
            continue

        frame_disps = []
        for lm in range(L):
            if validity[t, lm] and validity[t - 1, lm]:
                d = np.linalg.norm(coords[t, lm] - coords[t - 1, lm])
                speed = d / dt
                if speed < stationary_threshold:
                    frame_disps.append(d ** 2)

        displacements.extend(frame_disps)

    if not displacements:
        return 0.0

    return float(np.sqrt(np.mean(displacements)))


def compute_motion_preservation(
    ref_coords: NDArray[np.floating[Any]],
    est_coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    mask: NDArray[np.bool_] | None = None,
) -> dict[str, float]:
    """Velocity RMSE, peak speed attenuation, and angle error.

    Parameters
    ----------
    ref_coords : ndarray [T, 33, 3]
    est_coords : ndarray [T, 33, 3]
    timestamps : ndarray [T]
    mask : ndarray [T, 33]

    Returns
    -------
    dict with velocity_rmse, peak_speed_attenuation
    """
    T, L, _ = ref_coords.shape

    if mask is None:
        mask = (np.all(np.isfinite(ref_coords), axis=2) &
                np.all(np.isfinite(est_coords), axis=2))

    # Compute velocities
    ref_speeds = np.full((T, L), np.nan)
    est_speeds = np.full((T, L), np.nan)

    for t in range(1, T):
        dt = (timestamps[t] - timestamps[t - 1]) / 1000.0
        if dt <= 0:
            continue
        for lm in range(L):
            if mask[t, lm] and mask[t - 1, lm]:
                ref_speeds[t, lm] = np.linalg.norm(ref_coords[t, lm] - ref_coords[t - 1, lm]) / dt
                est_speeds[t, lm] = np.linalg.norm(est_coords[t, lm] - est_coords[t - 1, lm]) / dt

    valid_vel = np.isfinite(ref_speeds) & np.isfinite(est_speeds)

    if not np.any(valid_vel):
        return {"velocity_rmse": float("nan"), "peak_speed_attenuation": float("nan")}

    vel_diff = (ref_speeds[valid_vel] - est_speeds[valid_vel]) ** 2
    velocity_rmse = float(np.sqrt(np.mean(vel_diff)))

    # Peak speed attenuation: ratio of estimated peak to reference peak
    ref_peak = float(np.max(ref_speeds[valid_vel]))
    est_peak = float(np.max(est_speeds[valid_vel]))
    peak_attenuation = (ref_peak - est_peak) / max(ref_peak, 1e-9)

    return {
        "velocity_rmse": velocity_rmse,
        "peak_speed_attenuation": peak_attenuation,
    }


def compute_limb_deviation(
    coords: NDArray[np.floating[Any]],
    ref_lengths: NDArray[np.floating[Any]],
    connections: list[tuple[int, int]],
    validity: NDArray[np.bool_],
) -> float:
    """Mean absolute limb length deviation from reference."""
    limb_lengths = compute_limb_lengths(coords, connections)
    T, C = limb_lengths.shape

    deviations = []
    for c in range(C):
        if np.isnan(ref_lengths[c]):
            continue
        for t in range(T):
            a, b = connections[c]
            if validity[t, a] and validity[t, b] and np.isfinite(limb_lengths[t, c]):
                deviations.append(abs(limb_lengths[t, c] - ref_lengths[c]))

    return float(np.mean(deviations)) if deviations else float("nan")


def compute_all_metrics(
    reference: NDArray[np.floating[Any]],
    estimated: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    original_validity: NDArray[np.bool_],
    result_validity: NDArray[np.bool_],
    corruption_mask: NDArray[np.bool_] | None = None,
    ref_lengths: NDArray[np.floating[Any]] | None = None,
    connections: list[tuple[int, int]] | None = None,
) -> dict[str, Any]:
    """Compute all benchmark metrics.

    Returns
    -------
    dict with all metric values
    """
    # Common valid mask: both reference and estimated valid
    common_mask = (np.all(np.isfinite(reference), axis=2) &
                   np.all(np.isfinite(estimated), axis=2))

    results: dict[str, Any] = {}
    results.update(compute_mae(reference, estimated, common_mask))
    results.update(compute_rmse(reference, estimated, common_mask))
    results.update(compute_euclidean_error(reference, estimated, common_mask))

    if corruption_mask is not None:
        results["recovery_coverage"] = compute_recovery_coverage(corruption_mask, result_validity)
        results["unresolved_rate"] = compute_unresolved_rate(corruption_mask, result_validity)
        masked_valid = corruption_mask & common_mask
        if np.any(masked_valid):
            masked_mae = compute_mae(reference, estimated, masked_valid)
            masked_rmse = compute_rmse(reference, estimated, masked_valid)
            masked_eucl = compute_euclidean_error(reference, estimated, masked_valid)
            results["masked_mae"] = masked_mae["mae_overall"]
            results["masked_rmse"] = masked_rmse["rmse_overall"]
            results["masked_euclidean_error"] = masked_eucl["mean_euclidean_error"]
        else:
            results["masked_mae"] = float("nan")
            results["masked_rmse"] = float("nan")
            results["masked_euclidean_error"] = float("nan")

    results["jitter"] = compute_jitter(estimated, timestamps, result_validity)
    results.update(compute_motion_preservation(reference, estimated, timestamps, common_mask))

    if ref_lengths is not None and connections is not None:
        results["limb_deviation"] = compute_limb_deviation(estimated, ref_lengths, connections, result_validity)

    results["n_valid_points"] = int(np.sum(common_mask))
    results["coverage"] = float(np.mean(result_validity))

    return results
