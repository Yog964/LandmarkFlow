"""Geometry constraint checking for skeletal limb lengths.

Checks whether limb lengths are within tolerance of reference values
and computes signed deviations. Used for post-repair validation and
anomaly detection.
"""

from __future__ import annotations

from typing import Any

import numpy as np
from numpy.typing import NDArray

from landmarkflow.geometry.skeleton import compute_limb_lengths


def check_limb_constraints(
    coords: NDArray[np.floating[Any]],
    ref_lengths: NDArray[np.floating[Any]],
    connections: list[tuple[int, int]],
    tolerance_mad: float = 2.0,
    ref_scales: NDArray[np.floating[Any]] | None = None,
) -> NDArray[np.bool_]:
    """Check if limb lengths are within tolerance of reference lengths.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    ref_lengths : ndarray [num_connections]
        Reference median limb lengths.
    connections : list of (a, b)
    tolerance_mad : float
        Maximum deviation in MAD-scale units.
    ref_scales : ndarray [num_connections] or None
        MAD scales. If None, use 10% of ref_lengths as tolerance.

    Returns
    -------
    ndarray [T, num_connections] bool — True if within tolerance
    """
    limb_lengths = compute_limb_lengths(coords, connections)
    T, C = limb_lengths.shape

    within = np.ones((T, C), dtype=bool)

    for c in range(C):
        if np.isnan(ref_lengths[c]):
            continue

        if ref_scales is not None and np.isfinite(ref_scales[c]) and ref_scales[c] > 0:
            tol = tolerance_mad * ref_scales[c]
        else:
            tol = 0.1 * ref_lengths[c]  # fallback: 10%

        deviation = np.abs(limb_lengths[:, c] - ref_lengths[c])
        within[:, c] = np.where(np.isfinite(deviation), deviation <= tol, True)

    return within


def compute_geometry_residuals(
    coords: NDArray[np.floating[Any]],
    ref_lengths: NDArray[np.floating[Any]],
    connections: list[tuple[int, int]],
) -> NDArray[np.floating[Any]]:
    """Compute signed deviation of current limb lengths from reference.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    ref_lengths : ndarray [num_connections]
    connections : list of (a, b)

    Returns
    -------
    ndarray [T, num_connections] float64 — signed deviation (positive = longer than reference)
    """
    limb_lengths = compute_limb_lengths(coords, connections)
    residuals = limb_lengths - ref_lengths[np.newaxis, :]
    return residuals
