"""MediaPipe Pose skeleton topology utilities.

Provides canonical connection lists, incident-edge queries, limb-length
computation, robust reference-length estimation, and body-centric
normalization following PRD §10 and §9.1.

All coordinate arrays follow the convention ``[T, 33, 3]`` with NaN for
missing values.  Validity arrays are ``[T, 33]`` boolean masks.
"""

from __future__ import annotations

from typing import Any

import numpy as np
from numpy.typing import NDArray

# ---------------------------------------------------------------------------
# Canonical MediaPipe Pose connections (0-indexed landmark IDs)
# Source: https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker
# ---------------------------------------------------------------------------
MEDIAPIPE_POSE_CONNECTIONS: list[tuple[int, int]] = [
    (0, 1), (1, 2), (2, 3), (3, 7),        # right eye
    (0, 4), (4, 5), (5, 6), (6, 8),        # left eye
    (9, 10),                                 # mouth
    (11, 12),                                # shoulders
    (11, 13), (13, 15),                      # left arm
    (12, 14), (14, 16),                      # right arm
    (15, 17), (15, 19), (15, 21),            # left hand
    (16, 18), (16, 20), (16, 22),            # right hand
    (11, 23), (12, 24),                      # torso sides
    (23, 24),                                # hips
    (23, 25), (25, 27),                      # left leg
    (24, 26), (26, 28),                      # right leg
    (27, 29), (27, 31),                      # left foot
    (28, 30), (28, 32),                      # right foot
]

# Stable limb pairs for skeletal geometry constraints (PRD §9.1).
# These are approximately rigid-body segments whose lengths should remain
# roughly constant across a single-person sequence.
STABLE_LIMB_PAIRS: list[tuple[int, int]] = [
    (11, 13),  # left upper arm
    (13, 15),  # left forearm
    (12, 14),  # right upper arm
    (14, 16),  # right forearm
    (11, 23),  # left torso
    (12, 24),  # right torso
    (23, 25),  # left thigh
    (25, 27),  # left shin
    (24, 26),  # right thigh
    (26, 28),  # right shin
    (11, 12),  # shoulder width
    (23, 24),  # hip width
]

# Landmarks used for body-centric normalization
_LEFT_HIP = 23
_RIGHT_HIP = 24
_LEFT_SHOULDER = 11
_RIGHT_SHOULDER = 12


def get_incident_edges(
    landmark_id: int,
    connections: list[tuple[int, int]] | None = None,
) -> list[tuple[int, int]]:
    """Return all edges from *connections* incident to *landmark_id*.

    Parameters
    ----------
    landmark_id:
        MediaPipe landmark index (0–32).
    connections:
        Edge list; defaults to ``MEDIAPIPE_POSE_CONNECTIONS``.

    Returns
    -------
    list[tuple[int, int]]
        Subset of *connections* where at least one endpoint equals *landmark_id*.
    """
    if connections is None:
        connections = MEDIAPIPE_POSE_CONNECTIONS
    return [(a, b) for a, b in connections if a == landmark_id or b == landmark_id]


def compute_limb_lengths(
    coords: NDArray[np.floating[Any]],
    connections: list[tuple[int, int]] | None = None,
) -> NDArray[np.floating[Any]]:
    """Compute Euclidean limb lengths for each connection at every frame.

    Parameters
    ----------
    coords:
        Shape ``[T, 33, 3]``.  NaN for missing coordinates.
    connections:
        Edge list; defaults to ``MEDIAPIPE_POSE_CONNECTIONS``.

    Returns
    -------
    ndarray, shape ``[T, num_connections]``
        Euclidean distance for each edge at each frame.  NaN when either
        endpoint is NaN.
    """
    if connections is None:
        connections = MEDIAPIPE_POSE_CONNECTIONS

    T = coords.shape[0]
    num_conn = len(connections)
    lengths = np.full((T, num_conn), np.nan, dtype=np.float64)

    for idx, (a, b) in enumerate(connections):
        diff = coords[:, a, :] - coords[:, b, :]  # [T, 3]
        lengths[:, idx] = np.linalg.norm(diff, axis=1)  # NaN propagates

    return lengths


def compute_robust_reference_lengths(
    limb_lengths: NDArray[np.floating[Any]],
    validity_mask: NDArray[np.bool_] | None = None,
) -> tuple[NDArray[np.floating[Any]], NDArray[np.floating[Any]]]:
    """Compute robust per-limb reference lengths using median and MAD scale.

    Parameters
    ----------
    limb_lengths:
        Shape ``[T, num_connections]``.  NaN for missing.
    validity_mask:
        Shape ``[T, num_connections]``.  ``True`` → frame/limb is reliable.
        If ``None``, all finite values are considered valid.

    Returns
    -------
    ref_lengths : ndarray, shape ``[num_connections]``
        Median limb length from reliable frames.  NaN when fewer than 3
        valid observations exist.
    mad_scale : ndarray, shape ``[num_connections]``
        Median absolute deviation (MAD × 1.4826 for Gaussian consistency).
        Floored at 1e-6 to avoid division by zero.
    """
    num_conn = limb_lengths.shape[1]
    ref_lengths = np.full(num_conn, np.nan, dtype=np.float64)
    mad_scale = np.full(num_conn, np.nan, dtype=np.float64)

    _MAD_K = 1.4826  # consistency constant for Gaussian
    _MIN_VALID = 3
    _SCALE_FLOOR = 1e-6

    for c in range(num_conn):
        col = limb_lengths[:, c].copy()

        if validity_mask is not None:
            col[~validity_mask[:, c]] = np.nan

        finite_vals = col[np.isfinite(col)]
        if len(finite_vals) < _MIN_VALID:
            continue

        med = np.median(finite_vals)
        mad_raw = np.median(np.abs(finite_vals - med))
        ref_lengths[c] = med
        mad_scale[c] = max(mad_raw * _MAD_K, _SCALE_FLOOR)

    return ref_lengths, mad_scale


def body_centric_normalize(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    align_axes: bool = False,
) -> tuple[NDArray[np.floating[Any]], dict[str, Any]]:
    """Body-centric normalization: hip-center translation + torso-length scaling.

    Follows PRD §10:
    - Subtract hip midpoint (landmarks 23, 24).
    - Scale by robust torso length (mean of four shoulder-hip segment distances).
    - Optionally align shoulder–hip axes to canonical orientation.
    - Store inverse transform parameters.

    Parameters
    ----------
    coords:
        Shape ``[T, 33, 3]``.
    validity:
        Shape ``[T, 33]``.
    align_axes:
        If ``True``, rotate each frame so that the shoulder–hip plane
        aligns to the XY plane with shoulders along +X.  Requires all
        four torso landmarks valid; frames without them remain unrotated.

    Returns
    -------
    normalized : ndarray, shape ``[T, 33, 3]``
        Normalized coordinates.  Frames where hip midpoint is unavailable
        remain NaN.
    inverse_params : dict
        ``hip_midpoints`` [T, 3], ``torso_scale`` float,
        ``rotations`` [T, 3, 3] (identity when not aligned or unavailable),
        ``valid_frames`` [T] bool mask of frames that were successfully
        transformed.
    """
    T = coords.shape[0]
    normalized = np.full_like(coords, np.nan, dtype=np.float64)

    hip_midpoints = np.full((T, 3), np.nan, dtype=np.float64)
    rotations = np.tile(np.eye(3, dtype=np.float64), (T, 1, 1))  # [T, 3, 3]
    valid_frames = np.zeros(T, dtype=bool)

    # --- Compute hip midpoints for frames where both hips are valid ---
    both_hips_valid = validity[:, _LEFT_HIP] & validity[:, _RIGHT_HIP]
    left_hip = coords[:, _LEFT_HIP, :]  # [T, 3]
    right_hip = coords[:, _RIGHT_HIP, :]  # [T, 3]

    hip_mid = (left_hip + right_hip) / 2.0  # [T, 3]
    hip_midpoints[both_hips_valid] = hip_mid[both_hips_valid]

    # --- Compute robust torso length ---
    # Four torso segments: L_shoulder→L_hip, R_shoulder→R_hip,
    # L_shoulder→R_shoulder, L_hip→R_hip  (PRD says "shoulder-hip distances")
    torso_connections = [
        (_LEFT_SHOULDER, _LEFT_HIP),
        (_RIGHT_SHOULDER, _RIGHT_HIP),
        (_LEFT_SHOULDER, _RIGHT_SHOULDER),
        (_LEFT_HIP, _RIGHT_HIP),
    ]
    torso_limb_lengths = compute_limb_lengths(coords, torso_connections)  # [T, 4]

    # Validity mask for torso segments
    torso_validity = np.ones((T, 4), dtype=bool)
    for idx, (a, b) in enumerate(torso_connections):
        torso_validity[:, idx] = validity[:, a] & validity[:, b]

    # Use robust median across all valid segment/frame observations
    all_valid_torso = torso_limb_lengths.copy()
    all_valid_torso[~torso_validity] = np.nan
    finite_torso = all_valid_torso[np.isfinite(all_valid_torso)]

    if len(finite_torso) >= 3:
        torso_scale: float = float(np.median(finite_torso))
    else:
        # Fallback: cannot normalize
        torso_scale = 1.0

    if torso_scale < 1e-9:
        torso_scale = 1.0  # degenerate skeleton guard

    # --- Translate and scale ---
    for t in range(T):
        if not both_hips_valid[t]:
            continue

        translated = coords[t, :, :] - hip_midpoints[t]  # [33, 3]
        scaled = translated / torso_scale

        # Apply rotation if requested and all 4 torso landmarks are valid
        if align_axes:
            torso_lms_valid = (
                validity[t, _LEFT_SHOULDER]
                and validity[t, _RIGHT_SHOULDER]
                and validity[t, _LEFT_HIP]
                and validity[t, _RIGHT_HIP]
            )
            if torso_lms_valid:
                rot = _compute_torso_alignment_rotation(
                    scaled[_LEFT_SHOULDER],
                    scaled[_RIGHT_SHOULDER],
                    scaled[_LEFT_HIP],
                    scaled[_RIGHT_HIP],
                )
                if rot is not None:
                    scaled = (rot @ scaled.T).T  # [33, 3]
                    rotations[t] = rot

        normalized[t] = scaled
        valid_frames[t] = True

    inverse_params: dict[str, Any] = {
        "hip_midpoints": hip_midpoints,
        "torso_scale": torso_scale,
        "rotations": rotations,
        "valid_frames": valid_frames,
    }
    return normalized, inverse_params


def _compute_torso_alignment_rotation(
    left_shoulder: NDArray[np.floating[Any]],
    right_shoulder: NDArray[np.floating[Any]],
    left_hip: NDArray[np.floating[Any]],
    right_hip: NDArray[np.floating[Any]],
) -> NDArray[np.floating[Any]] | None:
    """Build a rotation that aligns the torso plane to XY with shoulders along +X.

    Returns ``None`` on degeneracy (collinear / zero-length vectors).
    """
    # Shoulder axis → target +X
    shoulder_vec = right_shoulder - left_shoulder
    shoulder_len = np.linalg.norm(shoulder_vec)
    if shoulder_len < 1e-9:
        return None

    x_axis = shoulder_vec / shoulder_len

    # Spine direction (hip midpoint → shoulder midpoint) → guides +Y
    hip_mid = (left_hip + right_hip) / 2.0
    shoulder_mid = (left_shoulder + right_shoulder) / 2.0
    spine_vec = shoulder_mid - hip_mid
    spine_len = np.linalg.norm(spine_vec)
    if spine_len < 1e-9:
        return None

    # z = x × spine  (normal to torso plane)
    z_axis = np.cross(x_axis, spine_vec)
    z_len = np.linalg.norm(z_axis)
    if z_len < 1e-9:
        return None
    z_axis = z_axis / z_len

    # y = z × x  (orthogonal, points roughly along spine)
    y_axis = np.cross(z_axis, x_axis)

    # Rotation matrix: rows are the new basis vectors
    rot = np.stack([x_axis, y_axis, z_axis], axis=0)  # [3, 3]
    return rot.astype(np.float64)
