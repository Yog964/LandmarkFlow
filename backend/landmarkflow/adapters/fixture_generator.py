"""Generate synthetic landmark test fixtures with known properties.

Creates a CSV in long format with controlled motion patterns and
injected anomalies for testing the full pipeline.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
from pathlib import Path

from landmarkflow.constants import NUM_LANDMARKS, LONG_CSV_COLUMNS


def generate_synthetic_fixture(
    output_path: str | Path | None = None,
    num_frames: int = 30,
    fps: float = 30.0,
    sequence_id: str = "test_001",
    seed: int = 42,
) -> pd.DataFrame:
    """Generate a synthetic landmarks CSV with known anomalies.

    Motion pattern:
    - Base positions spread across [0.2, 0.8] in a body-like layout
    - Smooth sinusoidal oscillation per landmark
    - Known injected anomalies for testing

    Injected anomalies:
    - Frame 10, landmark 0: NaN coordinates (MISSING)
    - Frame 15, landmarks 5-10: spike +0.5 (TEMPORAL_SPIKE)
    - Frames 20-22, landmarks 15-20: NaN (MISSING gap)
    - Landmark 25: visibility=0.1 throughout (LOW_METADATA)

    Parameters
    ----------
    output_path : str or Path or None
        If provided, write CSV to this path.
    num_frames : int
    fps : float
    sequence_id : str
    seed : int

    Returns
    -------
    pd.DataFrame in long CSV format
    """
    rng = np.random.RandomState(seed)

    # Base positions for 33 landmarks (rough body layout in image_normalized space)
    base_positions = np.zeros((NUM_LANDMARKS, 3), dtype=np.float64)

    # Head region (landmarks 0-10)
    base_positions[0] = [0.50, 0.15, 0.0]   # nose
    base_positions[1] = [0.48, 0.13, 0.0]   # left_eye_inner
    base_positions[2] = [0.46, 0.13, 0.0]   # left_eye
    base_positions[3] = [0.44, 0.13, 0.0]   # left_eye_outer
    base_positions[4] = [0.52, 0.13, 0.0]   # right_eye_inner
    base_positions[5] = [0.54, 0.13, 0.0]   # right_eye
    base_positions[6] = [0.56, 0.13, 0.0]   # right_eye_outer
    base_positions[7] = [0.42, 0.14, 0.0]   # left_ear
    base_positions[8] = [0.58, 0.14, 0.0]   # right_ear
    base_positions[9] = [0.48, 0.17, 0.0]   # mouth_left
    base_positions[10] = [0.52, 0.17, 0.0]  # mouth_right

    # Torso (landmarks 11-12, 23-24)
    base_positions[11] = [0.40, 0.30, 0.0]  # left_shoulder
    base_positions[12] = [0.60, 0.30, 0.0]  # right_shoulder
    base_positions[23] = [0.42, 0.55, 0.0]  # left_hip
    base_positions[24] = [0.58, 0.55, 0.0]  # right_hip

    # Left arm (13, 15, 17, 19, 21)
    base_positions[13] = [0.35, 0.40, 0.0]  # left_elbow
    base_positions[15] = [0.30, 0.50, 0.0]  # left_wrist
    base_positions[17] = [0.28, 0.52, 0.0]  # left_pinky
    base_positions[19] = [0.29, 0.51, 0.0]  # left_index
    base_positions[21] = [0.31, 0.49, 0.0]  # left_thumb

    # Right arm (14, 16, 18, 20, 22)
    base_positions[14] = [0.65, 0.40, 0.0]  # right_elbow
    base_positions[16] = [0.70, 0.50, 0.0]  # right_wrist
    base_positions[18] = [0.72, 0.52, 0.0]  # right_pinky
    base_positions[20] = [0.71, 0.51, 0.0]  # right_index
    base_positions[22] = [0.69, 0.49, 0.0]  # right_thumb

    # Left leg (25, 27, 29, 31)
    base_positions[25] = [0.43, 0.70, 0.0]  # left_knee
    base_positions[27] = [0.44, 0.85, 0.0]  # left_ankle
    base_positions[29] = [0.43, 0.88, 0.0]  # left_heel
    base_positions[31] = [0.46, 0.88, 0.0]  # left_foot_index

    # Right leg (26, 28, 30, 32)
    base_positions[26] = [0.57, 0.70, 0.0]  # right_knee
    base_positions[28] = [0.56, 0.85, 0.0]  # right_ankle
    base_positions[30] = [0.57, 0.88, 0.0]  # right_heel
    base_positions[32] = [0.54, 0.88, 0.0]  # right_foot_index

    rows = []
    for frame in range(num_frames):
        timestamp_ms = frame * (1000.0 / fps)

        for lm in range(NUM_LANDMARKS):
            # Smooth sinusoidal motion
            phase = 2 * np.pi * frame / num_frames + lm * 0.1
            amplitude = 0.02
            x = base_positions[lm, 0] + amplitude * np.sin(phase)
            y = base_positions[lm, 1] + amplitude * np.cos(phase * 0.7)
            z = base_positions[lm, 2] + 0.01 * np.sin(phase * 0.5)

            # Add tiny noise for realism
            x += rng.normal(0, 0.002)
            y += rng.normal(0, 0.002)
            z += rng.normal(0, 0.001)

            visibility = 0.9
            presence = 0.9
            observed = 1

            # --- Inject anomalies ---

            # Frame 10, landmark 0: NaN (MISSING)
            if frame == 10 and lm == 0:
                x, y, z = float("nan"), float("nan"), float("nan")
                observed = 0

            # Frame 15, landmarks 5-10: spike
            if frame == 15 and 5 <= lm <= 10:
                x += 0.5
                y += 0.3

            # Frames 20-22, landmarks 15-20: gap (MISSING)
            if 20 <= frame <= 22 and 15 <= lm <= 20:
                x, y, z = float("nan"), float("nan"), float("nan")
                observed = 0

            # Landmark 25: low visibility throughout
            if lm == 25:
                visibility = 0.1

            rows.append({
                "sequence_id": sequence_id,
                "frame_id": frame,
                "timestamp_ms": round(timestamp_ms, 3),
                "landmark_id": lm,
                "coordinate_space": "image_normalized",
                "x": round(x, 8) if np.isfinite(x) else x,
                "y": round(y, 8) if np.isfinite(y) else y,
                "z": round(z, 8) if np.isfinite(z) else z,
                "visibility": visibility,
                "presence": presence,
                "observed": observed,
            })

    df = pd.DataFrame(rows, columns=LONG_CSV_COLUMNS)

    if output_path is not None:
        path = Path(output_path)
        path.parent.mkdir(parents=True, exist_ok=True)
        df.to_csv(path, index=False)

    return df


if __name__ == "__main__":
    import sys
    output = sys.argv[1] if len(sys.argv) > 1 else "fixtures/synthetic_landmarks.csv"
    df = generate_synthetic_fixture(output)
    print(f"Generated {len(df)} rows ({len(df) // NUM_LANDMARKS} frames) -> {output}")
