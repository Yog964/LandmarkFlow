"""Geometry utilities for MediaPipe Pose skeleton topology and body-centric transforms."""

from landmarkflow.geometry.constraints import (
    check_limb_constraints,
    compute_geometry_residuals,
)
from landmarkflow.geometry.skeleton import (
    MEDIAPIPE_POSE_CONNECTIONS,
    STABLE_LIMB_PAIRS,
    body_centric_normalize,
    compute_limb_lengths,
    compute_robust_reference_lengths,
    get_incident_edges,
)

__all__ = [
    "MEDIAPIPE_POSE_CONNECTIONS",
    "STABLE_LIMB_PAIRS",
    "body_centric_normalize",
    "check_limb_constraints",
    "compute_geometry_residuals",
    "compute_limb_lengths",
    "compute_robust_reference_lengths",
    "get_incident_edges",
]
