"""LandmarkFlow constants — MediaPipe Pose landmark definitions, connections, and enums.

This module defines:
- 33 MediaPipe Pose landmark names and IDs
- POSE_CONNECTIONS: canonical skeleton edges matching MediaPipe Pose
- STABLE_LIMB_PAIRS: subset used for geometry constraints (rigid limbs)
- ReasonCode enum: anomaly/decision reason codes
- Action enum: per-landmark processing actions
"""

from __future__ import annotations

from enum import Enum, IntEnum, unique
from typing import Dict, FrozenSet, List, Tuple

# ---------------------------------------------------------------------------
# MediaPipe Pose landmark names (33 landmarks, 0-indexed)
# Reference: https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker
# ---------------------------------------------------------------------------

NUM_LANDMARKS: int = 33
NUM_COORDS: int = 3  # x, y, z

LANDMARK_NAMES: Dict[int, str] = {
    0: "nose",
    1: "left_eye_inner",
    2: "left_eye",
    3: "left_eye_outer",
    4: "right_eye_inner",
    5: "right_eye",
    6: "right_eye_outer",
    7: "left_ear",
    8: "right_ear",
    9: "mouth_left",
    10: "mouth_right",
    11: "left_shoulder",
    12: "right_shoulder",
    13: "left_elbow",
    14: "right_elbow",
    15: "left_wrist",
    16: "right_wrist",
    17: "left_pinky",
    18: "right_pinky",
    19: "left_index",
    20: "right_index",
    21: "left_thumb",
    22: "right_thumb",
    23: "left_hip",
    24: "right_hip",
    25: "left_knee",
    26: "right_knee",
    27: "left_ankle",
    28: "right_ankle",
    29: "left_heel",
    30: "right_heel",
    31: "left_foot_index",
    32: "right_foot_index",
}

LANDMARK_NAME_TO_ID: Dict[str, int] = {v: k for k, v in LANDMARK_NAMES.items()}

# ---------------------------------------------------------------------------
# POSE_CONNECTIONS — canonical MediaPipe Pose skeleton edges
# Each tuple is (from_landmark_id, to_landmark_id).
# These match the official MediaPipe POSE_CONNECTIONS set.
# ---------------------------------------------------------------------------

POSE_CONNECTIONS: List[Tuple[int, int]] = [
    # Face
    (0, 1),   # nose -> left_eye_inner
    (1, 2),   # left_eye_inner -> left_eye
    (2, 3),   # left_eye -> left_eye_outer
    (3, 7),   # left_eye_outer -> left_ear
    (0, 4),   # nose -> right_eye_inner
    (4, 5),   # right_eye_inner -> right_eye
    (5, 6),   # right_eye -> right_eye_outer
    (6, 8),   # right_eye_outer -> right_ear
    (9, 10),  # mouth_left -> mouth_right
    # Torso
    (11, 12),  # left_shoulder -> right_shoulder
    (11, 23),  # left_shoulder -> left_hip
    (12, 24),  # right_shoulder -> right_hip
    (23, 24),  # left_hip -> right_hip
    # Left arm
    (11, 13),  # left_shoulder -> left_elbow
    (13, 15),  # left_elbow -> left_wrist
    (15, 17),  # left_wrist -> left_pinky
    (15, 19),  # left_wrist -> left_index
    (15, 21),  # left_wrist -> left_thumb
    (17, 19),  # left_pinky -> left_index
    # Right arm
    (12, 14),  # right_shoulder -> right_elbow
    (14, 16),  # right_elbow -> right_wrist
    (16, 18),  # right_wrist -> right_pinky
    (16, 20),  # right_wrist -> right_index
    (16, 22),  # right_wrist -> right_thumb
    (18, 20),  # right_pinky -> right_index
    # Left leg
    (23, 25),  # left_hip -> left_knee
    (25, 27),  # left_knee -> left_ankle
    (27, 29),  # left_ankle -> left_heel
    (27, 31),  # left_ankle -> left_foot_index
    (29, 31),  # left_heel -> left_foot_index
    # Right leg
    (24, 26),  # right_hip -> right_knee
    (26, 28),  # right_knee -> right_ankle
    (28, 30),  # right_ankle -> right_heel
    (28, 32),  # right_ankle -> right_foot_index
    (30, 32),  # right_heel -> right_foot_index
]

# ---------------------------------------------------------------------------
# STABLE_LIMB_PAIRS — subset of connections for geometry constraints
# These are approximately rigid limb segments: upper arms, forearms,
# thighs, shins, shoulders, hips. Used for limb-length deviation checks.
# ---------------------------------------------------------------------------

STABLE_LIMB_PAIRS: List[Tuple[int, int]] = [
    # Upper arms
    (11, 13),  # left_shoulder -> left_elbow
    (12, 14),  # right_shoulder -> right_elbow
    # Forearms
    (13, 15),  # left_elbow -> left_wrist
    (14, 16),  # right_elbow -> right_wrist
    # Thighs
    (23, 25),  # left_hip -> left_knee
    (24, 26),  # right_hip -> right_knee
    # Shins
    (25, 27),  # left_knee -> left_ankle
    (26, 28),  # right_knee -> right_ankle
    # Shoulders
    (11, 12),  # left_shoulder -> right_shoulder
    # Hips
    (23, 24),  # left_hip -> right_hip
]

# Pre-computed adjacency: for each landmark, which landmarks it connects to
# via POSE_CONNECTIONS (undirected).
ADJACENCY: Dict[int, List[int]] = {i: [] for i in range(NUM_LANDMARKS)}
for _a, _b in POSE_CONNECTIONS:
    ADJACENCY[_a].append(_b)
    ADJACENCY[_b].append(_a)

# Pre-computed adjacency for stable limbs only
STABLE_ADJACENCY: Dict[int, List[int]] = {i: [] for i in range(NUM_LANDMARKS)}
for _a, _b in STABLE_LIMB_PAIRS:
    STABLE_ADJACENCY[_a].append(_b)
    STABLE_ADJACENCY[_b].append(_a)

# Set of landmark IDs that participate in at least one stable limb pair
STABLE_LANDMARKS: FrozenSet[int] = frozenset(
    lm for lm in range(NUM_LANDMARKS) if len(STABLE_ADJACENCY[lm]) > 0
)


# ---------------------------------------------------------------------------
# ReasonCode — anomaly and decision reason codes
# ---------------------------------------------------------------------------

@unique
class ReasonCode(str, Enum):
    """Reason codes for anomalies and processing decisions.

    Each value is a human-readable string suitable for CSV export.
    """

    MISSING = "MISSING"
    NONFINITE = "NONFINITE"
    LOW_METADATA = "LOW_METADATA"
    TEMPORAL_SPIKE = "TEMPORAL_SPIKE"
    GEOMETRY_RESIDUAL = "GEOMETRY_RESIDUAL"
    COHERENT_MOTION = "COHERENT_MOTION"
    INSUFFICIENT_CONTEXT = "INSUFFICIENT_CONTEXT"
    AMBIGUOUS_REPAIR = "AMBIGUOUS_REPAIR"


# ---------------------------------------------------------------------------
# Action — per-landmark processing decision
# ---------------------------------------------------------------------------

@unique
class Action(str, Enum):
    """Processing action assigned to each landmark at each frame.

    RETAIN  — high reliability, no anomaly detected, keep original observation.
    FILTER  — moderate noise without coherent motion, apply adaptive smoothing.
    REPAIR  — low reliability or missing, attempt reconstruction.
    FLAG    — uncertain or unsupported, mark but do not alter.
    """

    RETAIN = "RETAIN"
    FILTER = "FILTER"
    REPAIR = "REPAIR"
    FLAG = "FLAG"


# ---------------------------------------------------------------------------
# Coordinate spaces
# ---------------------------------------------------------------------------

COORDINATE_SPACE_IMAGE_NORMALIZED = "image_normalized"
COORDINATE_SPACE_WORLD = "world"
VALID_COORDINATE_SPACES = {COORDINATE_SPACE_IMAGE_NORMALIZED, COORDINATE_SPACE_WORLD}

# ---------------------------------------------------------------------------
# Long-CSV column names (PRD §8)
# ---------------------------------------------------------------------------

LONG_CSV_COLUMNS = [
    "sequence_id",
    "frame_id",
    "timestamp_ms",
    "landmark_id",
    "coordinate_space",
    "x",
    "y",
    "z",
    "visibility",
    "presence",
    "observed",
]

# Required columns for validation (minimum set)
LONG_CSV_REQUIRED_COLUMNS = [
    "sequence_id",
    "frame_id",
    "timestamp_ms",
    "landmark_id",
    "x",
    "y",
    "z",
]

# ---------------------------------------------------------------------------
# Default parameters (PRD §9)
# ---------------------------------------------------------------------------

DEFAULT_WEIGHTS = {
    "confidence": 0.25,
    "temporal": 0.25,
    "geometry": 0.25,
    "motion_prediction": 0.25,
}

DEFAULT_RELIABILITY_HIGH = 0.8
DEFAULT_RELIABILITY_LOW = 0.4
DEFAULT_MAX_INTERP_GAP_S = 0.2
DEFAULT_MIN_GEOMETRY_SAMPLES = 10
DEFAULT_SPIKE_Z_SCORE = 4.0
DEFAULT_SCALE_FLOOR = 1e-6

DEFAULT_ALPHA_MIN = 0.2
DEFAULT_ALPHA_MAX = 0.9
DEFAULT_RESET_GAP_S = 0.5

DEFAULT_LAMBDA_TEMPORAL = 1.0
DEFAULT_LAMBDA_GEOMETRY = 1.0
DEFAULT_LAMBDA_OBSERVATION = 1.0
DEFAULT_MAX_OPTIM_ITERATIONS = 100
DEFAULT_MAX_CANDIDATE_DISAGREEMENT = 0.1
DEFAULT_MAX_RESIDUAL_RATIO = 3.0

DEFAULT_LOW_METADATA_THRESHOLD = 0.5
DEFAULT_TEMPORAL_WINDOW = 11  # frames for rolling median
DEFAULT_MIN_PREDICTION_NEIGHBORS = 2
