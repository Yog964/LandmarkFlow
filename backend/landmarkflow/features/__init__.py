"""Quality-aware feature engine for spatiotemporal landmark analysis."""

from landmarkflow.features.engine import (
    FeatureSeries,
    compute_acceleration,
    compute_angle,
    compute_distance,
    compute_jerk,
    compute_speed,
    compute_velocity,
)
from landmarkflow.features.generator import FeaturesResult, generate_all_features
from landmarkflow.features.quality import (
    compute_feature_reliability,
    compute_frame_reliability,
    propagate_imputed_flags,
)

__all__ = [
    "FeatureSeries",
    "FeaturesResult",
    "compute_acceleration",
    "compute_angle",
    "compute_distance",
    "compute_feature_reliability",
    "compute_frame_reliability",
    "compute_jerk",
    "compute_speed",
    "compute_velocity",
    "generate_all_features",
    "propagate_imputed_flags",
]
