"""Feature quality propagation.

Implements PRD §10:
- Frame reliability = mean available point scores + coverage
- Feature reliability = minimum reliability of required points (conservative)
- Imputed dependency flag propagation
"""

from __future__ import annotations

from typing import Any

import numpy as np
from numpy.typing import NDArray

from landmarkflow.constants import NUM_LANDMARKS


def compute_frame_reliability(
    reliability: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
) -> NDArray[np.floating[Any]]:
    """Compute per-frame reliability score.

    Frame reliability = mean of valid point reliabilities.
    Coverage = fraction of valid landmarks.
    Combined = mean_reliability * coverage_fraction

    Parameters
    ----------
    reliability : ndarray [T, 33] float64
    validity : ndarray [T, 33] bool

    Returns
    -------
    ndarray [T] float64 — combined frame reliability
    """
    T = reliability.shape[0]
    frame_rel = np.full(T, np.nan, dtype=np.float64)

    for t in range(T):
        valid_mask = validity[t] & np.isfinite(reliability[t])
        n_valid = int(np.sum(valid_mask))

        if n_valid == 0:
            frame_rel[t] = 0.0
            continue

        mean_rel = float(np.mean(reliability[t, valid_mask]))
        coverage = n_valid / NUM_LANDMARKS
        frame_rel[t] = mean_rel * coverage

    return frame_rel


def compute_feature_reliability(
    reliability: NDArray[np.floating[Any]],
    landmark_ids: list[int],
) -> NDArray[np.floating[Any]]:
    """Compute feature reliability as min of required landmark reliabilities.

    This is a conservative heuristic: a feature is only as reliable as
    its least reliable input.

    Parameters
    ----------
    reliability : ndarray [T, 33] float64
    landmark_ids : list of int — landmarks required for this feature

    Returns
    -------
    ndarray [T] float64
    """
    T = reliability.shape[0]

    if not landmark_ids:
        return np.full(T, np.nan, dtype=np.float64)

    # Stack relevant landmark reliabilities
    stacked = np.stack([reliability[:, lm] for lm in landmark_ids], axis=1)  # [T, len(ids)]
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        return np.nanmin(stacked, axis=1)


def propagate_imputed_flags(
    is_imputed: NDArray[np.bool_],
    landmark_ids: list[int],
) -> NDArray[np.bool_]:
    """Propagate imputation flags: any required landmark imputed → flag.

    Parameters
    ----------
    is_imputed : ndarray [T, 33] bool
    landmark_ids : list of int

    Returns
    -------
    ndarray [T] bool — True if any required landmark was imputed
    """
    T = is_imputed.shape[0]

    if not landmark_ids:
        return np.zeros(T, dtype=bool)

    stacked = np.stack([is_imputed[:, lm] for lm in landmark_ids], axis=1)
    return np.any(stacked, axis=1)
