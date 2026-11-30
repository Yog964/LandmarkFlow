"""Benchmark corruption generator — seeded, reproducible data corruption.

Implements PRD §14: Gaussian noise, random masking, contiguous gaps,
spikes, full-frame loss, and mixed corruption. All scaled relative
to torso length and seeded for reproducibility.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
from numpy.typing import NDArray

from landmarkflow.constants import NUM_LANDMARKS
from landmarkflow.geometry.skeleton import compute_limb_lengths


def _estimate_torso_length(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
) -> float:
    """Estimate median torso length from shoulder-hip distances."""
    torso_conns = [(11, 23), (12, 24), (11, 12), (23, 24)]
    lengths = compute_limb_lengths(coords, torso_conns)

    torso_valid = np.ones_like(lengths, dtype=bool)
    for idx, (a, b) in enumerate(torso_conns):
        torso_valid[:, idx] = validity[:, a] & validity[:, b]

    valid_lengths = lengths[torso_valid & np.isfinite(lengths)]
    if len(valid_lengths) == 0:
        return 0.3  # fallback
    return float(np.median(valid_lengths))


def add_gaussian_noise(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    scale: float,
    seed: int,
) -> tuple[NDArray[np.floating[Any]], NDArray[np.bool_]]:
    """Add Gaussian noise scaled by torso length.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    validity : ndarray [T, 33]
    scale : float — noise std as fraction of torso length
    seed : int

    Returns
    -------
    corrupted : ndarray [T, 33, 3]
    noise_mask : ndarray [T, 33] — which points were noised (all valid points)
    """
    rng = np.random.RandomState(seed)
    torso_len = _estimate_torso_length(coords, validity)

    corrupted = coords.copy()
    noise_mask = validity.copy()
    noise = rng.normal(0, scale * torso_len, size=coords.shape)

    corrupted[validity] += noise[validity]
    return corrupted, noise_mask


def add_random_masking(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    rate: float,
    seed: int,
) -> tuple[NDArray[np.floating[Any]], NDArray[np.bool_]]:
    """Randomly mask (NaN) a fraction of valid points.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    validity : ndarray [T, 33]
    rate : float — fraction of valid points to mask
    seed : int

    Returns
    -------
    corrupted : ndarray [T, 33, 3]
    mask : ndarray [T, 33] — which points were masked (True = was masked)
    """
    rng = np.random.RandomState(seed)
    corrupted = coords.copy()
    mask = np.zeros_like(validity, dtype=bool)

    valid_indices = np.argwhere(validity)
    n_mask = int(len(valid_indices) * rate)
    if n_mask == 0:
        return corrupted, mask

    chosen = rng.choice(len(valid_indices), size=n_mask, replace=False)
    for idx in chosen:
        t, lm = valid_indices[idx]
        corrupted[t, lm] = np.nan
        mask[t, lm] = True

    return corrupted, mask


def add_contiguous_gaps(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    gap_seconds: float,
    timestamps: NDArray[np.floating[Any]],
    seed: int,
    n_gaps: int = 3,
) -> tuple[NDArray[np.floating[Any]], NDArray[np.bool_]]:
    """Create contiguous missing gaps of specified duration.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    validity : ndarray [T, 33]
    gap_seconds : float
    timestamps : ndarray [T] in ms
    seed : int
    n_gaps : int

    Returns
    -------
    corrupted : ndarray [T, 33, 3]
    mask : ndarray [T, 33] — True where masked
    """
    rng = np.random.RandomState(seed)
    T = coords.shape[0]
    corrupted = coords.copy()
    mask = np.zeros_like(validity, dtype=bool)

    gap_ms = gap_seconds * 1000.0

    for _ in range(n_gaps):
        # Random start frame and landmark subset
        t_start = rng.randint(0, max(1, T - 5))
        lm_start = rng.randint(0, NUM_LANDMARKS)
        n_lms = rng.randint(1, min(6, NUM_LANDMARKS - lm_start + 1))
        lms = list(range(lm_start, min(lm_start + n_lms, NUM_LANDMARKS)))

        # Find end frame based on gap duration
        for t in range(t_start, T):
            if timestamps[t] - timestamps[t_start] >= gap_ms:
                break
            for lm in lms:
                corrupted[t, lm] = np.nan
                mask[t, lm] = True

    return corrupted, mask


def add_spikes(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    magnitude: float,
    rate: float,
    seed: int,
) -> tuple[NDArray[np.floating[Any]], NDArray[np.bool_]]:
    """Add sudden large displacement spikes.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    validity : ndarray [T, 33]
    magnitude : float — spike size as fraction of torso length
    rate : float — fraction of valid points to spike
    seed : int

    Returns
    -------
    corrupted : ndarray [T, 33, 3]
    mask : ndarray [T, 33] — True where spiked
    """
    rng = np.random.RandomState(seed)
    torso_len = _estimate_torso_length(coords, validity)
    corrupted = coords.copy()
    mask = np.zeros_like(validity, dtype=bool)

    valid_indices = np.argwhere(validity)
    n_spike = int(len(valid_indices) * rate)
    if n_spike == 0:
        return corrupted, mask

    chosen = rng.choice(len(valid_indices), size=n_spike, replace=False)
    for idx in chosen:
        t, lm = valid_indices[idx]
        # Random direction spike
        direction = rng.randn(3)
        direction /= max(np.linalg.norm(direction), 1e-9)
        corrupted[t, lm] += direction * magnitude * torso_len
        mask[t, lm] = True

    return corrupted, mask


def add_full_frame_loss(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    rate: float,
    seed: int,
) -> tuple[NDArray[np.floating[Any]], NDArray[np.bool_]]:
    """Remove entire frames (all landmarks NaN).

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    validity : ndarray [T, 33]
    rate : float — fraction of frames to remove
    seed : int

    Returns
    -------
    corrupted : ndarray [T, 33, 3]
    mask : ndarray [T, 33] — True where masked
    """
    rng = np.random.RandomState(seed)
    T = coords.shape[0]
    corrupted = coords.copy()
    mask = np.zeros_like(validity, dtype=bool)

    n_frames = max(1, int(T * rate))
    chosen_frames = rng.choice(T, size=n_frames, replace=False)

    for t in chosen_frames:
        corrupted[t, :, :] = np.nan
        mask[t, :] = True

    return corrupted, mask


@dataclass
class CorruptionResult:
    """Output of corruption."""
    corrupted_coords: NDArray
    corruption_mask: NDArray  # True where corrupted
    corruption_info: dict[str, Any]


def create_mixed_corruption(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    timestamps: NDArray[np.floating[Any]],
    config: dict[str, Any],
    seed: int,
) -> CorruptionResult:
    """Apply a combination of corruption types.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    validity : ndarray [T, 33]
    timestamps : ndarray [T]
    config : dict with keys like "gaussian_noise", "random_masking", etc.
    seed : int

    Returns
    -------
    CorruptionResult
    """
    corrupted = coords.copy()
    discrete_mask = np.zeros_like(validity, dtype=bool)
    noise_mask = np.zeros_like(validity, dtype=bool)
    info: dict[str, Any] = {"seed": seed, "types_applied": []}

    # Apply additive Gaussian noise first across valid coordinates without
    # blocking subsequent discrete corruptions (masking, spikes, gaps, frame loss).
    if "gaussian_noise" in config:
        c, m = add_gaussian_noise(corrupted, validity, config["gaussian_noise"], seed)
        corrupted = c
        noise_mask |= m
        info["types_applied"].append("gaussian_noise")

    if "random_masking" in config:
        c, m = add_random_masking(corrupted, validity & ~discrete_mask,
                                   config["random_masking"], seed + 1)
        corrupted = c
        discrete_mask |= m
        info["types_applied"].append("random_masking")

    if "spikes" in config:
        spike_cfg = config["spikes"]
        mag = spike_cfg.get("magnitude", 0.3)
        rate = spike_cfg.get("rate", 0.03)
        c, m = add_spikes(corrupted, validity & ~discrete_mask,
                          mag, rate, seed + 2)
        corrupted = c
        discrete_mask |= m
        info["types_applied"].append("spikes")

    if "contiguous_gaps" in config:
        c, m = add_contiguous_gaps(corrupted, validity & ~discrete_mask,
                                    config["contiguous_gaps"], timestamps, seed + 3)
        corrupted = c
        discrete_mask |= m
        info["types_applied"].append("contiguous_gaps")

    if "full_frame_loss" in config:
        c, m = add_full_frame_loss(corrupted, validity & ~discrete_mask,
                                    config["full_frame_loss"], seed + 4)
        corrupted = c
        discrete_mask |= m
        info["types_applied"].append("full_frame_loss")

    combined_mask = noise_mask | discrete_mask
    info["missing_mask"] = np.any(~np.isfinite(corrupted), axis=2) & validity
    info["discrete_mask"] = discrete_mask

    return CorruptionResult(
        corrupted_coords=corrupted,
        corruption_mask=combined_mask,
        corruption_info=info,
    )
