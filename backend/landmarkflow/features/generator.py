"""Feature generator — compute all standard features from landmark data.

Implements PRD §10: elbow/knee angles, limb lengths, joint velocities,
accelerations, jerk, movement intensity, stationary jitter, skeletal symmetry,
and sequence quality summaries.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd
from numpy.typing import NDArray

from landmarkflow.constants import NUM_LANDMARKS, STABLE_LIMB_PAIRS
from landmarkflow.features.engine import (
    FeatureSeries,
    compute_distance,
    compute_angle,
    compute_velocity,
    compute_acceleration,
    compute_jerk,
)
from landmarkflow.features.quality import (
    compute_feature_reliability,
    compute_frame_reliability,
    propagate_imputed_flags,
)


@dataclass
class FeaturesResult:
    """Output of the feature generator."""
    features: list[FeatureSeries]
    dataframe: pd.DataFrame
    frame_reliability: NDArray
    summary: dict[str, Any]


# Standard angle definitions: (name, lm_a, lm_b, lm_c) — angle at lm_b
STANDARD_ANGLES = [
    ("left_elbow_angle", 11, 13, 15),
    ("right_elbow_angle", 12, 14, 16),
    ("left_knee_angle", 23, 25, 27),
    ("right_knee_angle", 24, 26, 28),
    ("left_shoulder_angle", 13, 11, 23),
    ("right_shoulder_angle", 14, 12, 24),
    ("left_hip_angle", 11, 23, 25),
    ("right_hip_angle", 12, 24, 26),
]

# Standard distance definitions: (name, lm_a, lm_b)
STANDARD_DISTANCES = [
    ("left_upper_arm", 11, 13),
    ("right_upper_arm", 12, 14),
    ("left_forearm", 13, 15),
    ("right_forearm", 14, 16),
    ("left_thigh", 23, 25),
    ("right_thigh", 24, 26),
    ("left_shin", 25, 27),
    ("right_shin", 26, 28),
    ("shoulder_width", 11, 12),
    ("hip_width", 23, 24),
]

# Key joints for derivative features
KEY_JOINTS = {
    "left_wrist": 15,
    "right_wrist": 16,
    "left_ankle": 27,
    "right_ankle": 28,
    "nose": 0,
}

# Symmetry pairs: (left, right)
SYMMETRY_PAIRS = [
    (11, 12),  # shoulders
    (13, 14),  # elbows
    (15, 16),  # wrists
    (23, 24),  # hips
    (25, 26),  # knees
    (27, 28),  # ankles
]


def generate_all_features(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    reliability: NDArray[np.floating[Any]] | None = None,
    is_imputed: NDArray[np.bool_] | None = None,
    sequence_id: str = "",
    frame_ids: NDArray | None = None,
    coordinate_space: str = "image_normalized",
) -> FeaturesResult:
    """Generate all standard features from landmark data.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    timestamps : ndarray [T] in ms
    validity : ndarray [T, 33]
    reliability : ndarray [T, 33] or None
    is_imputed : ndarray [T, 33] or None
    sequence_id : str
    frame_ids : ndarray [T] or None
    coordinate_space : str

    Returns
    -------
    FeaturesResult
    """
    T = coords.shape[0]
    if frame_ids is None:
        frame_ids = np.arange(T)
    if reliability is None:
        reliability = np.where(validity, 1.0, np.nan).astype(np.float64)
    if is_imputed is None:
        is_imputed = np.zeros((T, NUM_LANDMARKS), dtype=bool)

    all_features: list[FeatureSeries] = []

    # 1. Angles
    for name, a, b, c in STANDARD_ANGLES:
        feat = compute_angle(coords, a, b, c, validity, reliability)
        feat.name = name
        all_features.append(feat)

    # 2. Distances (limb lengths)
    for name, a, b in STANDARD_DISTANCES:
        feat = compute_distance(coords, a, b, validity, reliability)
        feat.name = name
        all_features.append(feat)

    # 3. Derivatives for key joints
    for joint_name, lm in KEY_JOINTS.items():
        vel = compute_velocity(coords, timestamps, lm, validity, reliability)
        vel.name = f"{joint_name}_velocity"
        all_features.append(vel)

        acc = compute_acceleration(coords, timestamps, lm, validity, reliability)
        acc.name = f"{joint_name}_acceleration"
        all_features.append(acc)

        jrk = compute_jerk(coords, timestamps, lm, validity, reliability)
        jrk.name = f"{joint_name}_jerk"
        all_features.append(jrk)

    # 4. Movement intensity: mean speed of all valid joints
    all_speeds = np.full((T, NUM_LANDMARKS), np.nan, dtype=np.float64)
    for lm in range(NUM_LANDMARKS):
        v = compute_velocity(coords, timestamps, lm, validity, reliability)
        all_speeds[:, lm] = v.values

    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        movement_intensity = np.nanmean(all_speeds, axis=1)
    mi_valid = np.any(np.isfinite(all_speeds), axis=1)
    mi_rel = compute_frame_reliability(reliability, validity) if reliability is not None else np.where(mi_valid, 1.0, np.nan)

    all_features.append(FeatureSeries(
        values=movement_intensity, valid=mi_valid, reliability=mi_rel,
        unit="coord_units/s", dependencies=list(range(NUM_LANDMARKS)),
        name="movement_intensity",
    ))

    # 5. Stationary jitter: RMS frame-to-frame displacement on low-motion frames
    speed_threshold = 0.005  # configurable
    jitter_values = np.full(T, np.nan, dtype=np.float64)
    for t in range(1, T):
        if not mi_valid[t]:
            continue
        if movement_intensity[t] > speed_threshold:
            continue  # not stationary
        # RMS displacement of all valid landmarks
        displacements = []
        for lm in range(NUM_LANDMARKS):
            if validity[t, lm] and validity[t - 1, lm]:
                d = np.linalg.norm(coords[t, lm] - coords[t - 1, lm])
                displacements.append(d ** 2)
        if displacements:
            jitter_values[t] = float(np.sqrt(np.mean(displacements)))

    jitter_valid = np.isfinite(jitter_values)
    all_features.append(FeatureSeries(
        values=jitter_values, valid=jitter_valid,
        reliability=mi_rel, unit="coord_units",
        dependencies=list(range(NUM_LANDMARKS)),
        name="stationary_jitter",
    ))

    # 6. Skeletal symmetry: left/right limb length ratio
    for left_lm, right_lm in SYMMETRY_PAIRS:
        # Find matching distance features
        left_dist = None
        right_dist = None
        for feat in all_features:
            if len(feat.dependencies) == 2:
                if set(feat.dependencies) == {left_lm, left_lm - 2 if left_lm > 11 else left_lm + 2}:
                    # This is a rough heuristic — better to use explicit pairs
                    pass

        # Compute symmetry directly
        left_pos = coords[:, left_lm, :]
        right_pos = coords[:, right_lm, :]
        sym_ratio = np.full(T, np.nan, dtype=np.float64)
        sym_valid_mask = validity[:, left_lm] & validity[:, right_lm]

        # Symmetry as ratio of distances from body center to each side
        center = (coords[:, 23, :] + coords[:, 24, :]) / 2.0  # hip center
        for t in range(T):
            if not sym_valid_mask[t]:
                continue
            if not (validity[t, 23] and validity[t, 24]):
                continue
            d_left = np.linalg.norm(left_pos[t] - center[t])
            d_right = np.linalg.norm(right_pos[t] - center[t])
            if d_right > 1e-9:
                sym_ratio[t] = d_left / d_right

        sym_valid = np.isfinite(sym_ratio)
        sym_rel = compute_feature_reliability(reliability, [left_lm, right_lm])

        all_features.append(FeatureSeries(
            values=sym_ratio, valid=sym_valid, reliability=sym_rel,
            unit="ratio", dependencies=[left_lm, right_lm],
            name=f"symmetry_{left_lm}_{right_lm}",
        ))

    # Build DataFrame
    rows = []
    for feat in all_features:
        feat_imputed = propagate_imputed_flags(is_imputed, feat.dependencies)
        for t in range(T):
            if not feat.valid[t]:
                continue
            rows.append({
                "sequence_id": sequence_id,
                "frame_id": int(frame_ids[t]),
                "timestamp_ms": float(timestamps[t]),
                "feature_id": feat.name,
                "value": float(feat.values[t]),
                "unit": feat.unit,
                "coordinate_space": coordinate_space,
                "reliability": float(feat.reliability[t]) if np.isfinite(feat.reliability[t]) else None,
                "is_imputed": bool(feat_imputed[t]),
                "valid": True,
                "dependencies": ",".join(str(d) for d in feat.dependencies),
            })

    df = pd.DataFrame(rows) if rows else pd.DataFrame(columns=[
        "sequence_id", "frame_id", "timestamp_ms", "feature_id",
        "value", "unit", "coordinate_space", "reliability", "is_imputed", "valid", "dependencies",
    ])

    # Frame reliability
    frame_rel = compute_frame_reliability(reliability, validity)

    # Summary statistics
    summary = {
        "total_features": len(all_features),
        "total_observations": len(rows),
        "mean_frame_reliability": float(np.nanmean(frame_rel)),
        "coverage": float(np.mean(validity)),
    }

    return FeaturesResult(
        features=all_features,
        dataframe=df,
        frame_reliability=frame_rel,
        summary=summary,
    )
