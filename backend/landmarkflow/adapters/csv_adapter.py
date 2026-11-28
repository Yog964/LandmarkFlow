"""CSV adapter — read and write long-format landmark CSV files.

Implements the PRD §8 long CSV schema:
    sequence_id, frame_id, timestamp_ms, landmark_id, coordinate_space,
    x, y, z, visibility, presence, observed

Returns structured dicts with numpy arrays shaped [T, 33, 3] etc.
Missing coordinates become NaN, never zero-filled.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from numpy.typing import NDArray

from landmarkflow.constants import (
    LONG_CSV_COLUMNS,
    LONG_CSV_REQUIRED_COLUMNS,
    NUM_COORDS,
    NUM_LANDMARKS,
    VALID_COORDINATE_SPACES,
)


class CSVValidationError(Exception):
    """Raised when a CSV file fails schema validation."""


def read_long_csv(path: str | Path) -> dict[str, Any]:
    """Read a long-format landmark CSV into structured arrays.

    Parameters
    ----------
    path : str or Path
        Path to the CSV file.

    Returns
    -------
    dict with keys:
        - coordinates: ndarray [T, 33, 3] float64
        - validity: ndarray [T, 33] bool
        - visibility: ndarray [T, 33] float64 (NaN if unavailable)
        - presence: ndarray [T, 33] float64 (NaN if unavailable)
        - timestamps: ndarray [T] float64 in milliseconds
        - frame_ids: ndarray [T] int64
        - sequence_id: str
        - coordinate_space: str
    """
    path = Path(path)
    if not path.exists():
        raise FileNotFoundError(f"CSV file not found: {path}")

    df = pd.read_csv(path, dtype={"sequence_id": str})

    # Validate required columns
    missing_cols = set(LONG_CSV_REQUIRED_COLUMNS) - set(df.columns)
    if missing_cols:
        raise CSVValidationError(f"Missing required columns: {missing_cols}")

    # Determine coordinate space
    if "coordinate_space" in df.columns:
        spaces = df["coordinate_space"].dropna().unique()
        if len(spaces) == 0:
            coord_space = "image_normalized"
        elif len(spaces) == 1:
            coord_space = str(spaces[0])
        else:
            # Multiple spaces: filter to first one, caller can request others
            coord_space = str(spaces[0])
            df = df[df["coordinate_space"] == coord_space].copy()
    else:
        coord_space = "image_normalized"

    # Determine sequence ID
    seq_ids = df["sequence_id"].dropna().unique()
    if len(seq_ids) == 0:
        raise CSVValidationError("No sequence_id found")
    sequence_id = str(seq_ids[0])
    if len(seq_ids) > 1:
        df = df[df["sequence_id"] == sequence_id].copy()

    # Get sorted unique frames
    frame_ids_unique = np.sort(df["frame_id"].unique()).astype(np.int64)
    T = len(frame_ids_unique)

    if T == 0:
        raise CSVValidationError("No frames found in CSV")

    # Build frame_id -> index mapping
    frame_to_idx = {int(fid): i for i, fid in enumerate(frame_ids_unique)}

    # Get timestamps
    timestamps = np.full(T, np.nan, dtype=np.float64)
    for _, row in df[["frame_id", "timestamp_ms"]].drop_duplicates("frame_id").iterrows():
        idx = frame_to_idx.get(int(row["frame_id"]))
        if idx is not None:
            timestamps[idx] = float(row["timestamp_ms"])

    # Allocate output arrays
    coordinates = np.full((T, NUM_LANDMARKS, NUM_COORDS), np.nan, dtype=np.float64)
    validity = np.zeros((T, NUM_LANDMARKS), dtype=bool)
    visibility = np.full((T, NUM_LANDMARKS), np.nan, dtype=np.float64)
    presence = np.full((T, NUM_LANDMARKS), np.nan, dtype=np.float64)

    # Fill arrays from dataframe
    for _, row in df.iterrows():
        fid = int(row["frame_id"])
        lid = int(row["landmark_id"])
        t_idx = frame_to_idx.get(fid)

        if t_idx is None or lid < 0 or lid >= NUM_LANDMARKS:
            continue

        x = _safe_float(row.get("x"))
        y = _safe_float(row.get("y"))
        z = _safe_float(row.get("z"))

        coordinates[t_idx, lid, 0] = x
        coordinates[t_idx, lid, 1] = y
        coordinates[t_idx, lid, 2] = z

        # A point is valid if all 3 coordinates are finite
        validity[t_idx, lid] = np.isfinite(x) and np.isfinite(y) and np.isfinite(z)

        if "visibility" in row.index:
            visibility[t_idx, lid] = _safe_float(row["visibility"])
        if "presence" in row.index:
            presence[t_idx, lid] = _safe_float(row["presence"])

    return {
        "coordinates": coordinates,
        "validity": validity,
        "visibility": visibility,
        "presence": presence,
        "timestamps": timestamps,
        "frame_ids": frame_ids_unique,
        "sequence_id": sequence_id,
        "coordinate_space": coord_space,
    }


def read_long_csv_all_spaces(path: str | Path) -> dict[str, dict[str, Any]]:
    """Read a long CSV that may contain multiple coordinate spaces.

    Returns
    -------
    dict mapping coordinate_space -> structured arrays dict
    """
    path = Path(path)
    df = pd.read_csv(path, dtype={"sequence_id": str})

    if "coordinate_space" not in df.columns:
        return {"image_normalized": read_long_csv(path)}

    spaces = df["coordinate_space"].dropna().unique()
    result = {}
    for space in spaces:
        space_df = df[df["coordinate_space"] == space]
        # Write temp file and re-read (simpler than refactoring)
        # Actually, let's just filter the data inline
        result[str(space)] = _parse_dataframe(space_df, str(space))

    return result


def _parse_dataframe(df: pd.DataFrame, coord_space: str) -> dict[str, Any]:
    """Parse a filtered dataframe into structured arrays."""
    seq_ids = df["sequence_id"].dropna().unique()
    sequence_id = str(seq_ids[0]) if len(seq_ids) > 0 else "unknown"

    frame_ids_unique = np.sort(df["frame_id"].unique()).astype(np.int64)
    T = len(frame_ids_unique)
    frame_to_idx = {int(fid): i for i, fid in enumerate(frame_ids_unique)}

    timestamps = np.full(T, np.nan, dtype=np.float64)
    for _, row in df[["frame_id", "timestamp_ms"]].drop_duplicates("frame_id").iterrows():
        idx = frame_to_idx.get(int(row["frame_id"]))
        if idx is not None:
            timestamps[idx] = float(row["timestamp_ms"])

    coordinates = np.full((T, NUM_LANDMARKS, NUM_COORDS), np.nan, dtype=np.float64)
    validity = np.zeros((T, NUM_LANDMARKS), dtype=bool)
    visibility = np.full((T, NUM_LANDMARKS), np.nan, dtype=np.float64)
    presence = np.full((T, NUM_LANDMARKS), np.nan, dtype=np.float64)

    for _, row in df.iterrows():
        fid = int(row["frame_id"])
        lid = int(row["landmark_id"])
        t_idx = frame_to_idx.get(fid)
        if t_idx is None or lid < 0 or lid >= NUM_LANDMARKS:
            continue

        x, y, z = _safe_float(row.get("x")), _safe_float(row.get("y")), _safe_float(row.get("z"))
        coordinates[t_idx, lid] = [x, y, z]
        validity[t_idx, lid] = np.isfinite(x) and np.isfinite(y) and np.isfinite(z)

        if "visibility" in row.index:
            visibility[t_idx, lid] = _safe_float(row["visibility"])
        if "presence" in row.index:
            presence[t_idx, lid] = _safe_float(row["presence"])

    return {
        "coordinates": coordinates,
        "validity": validity,
        "visibility": visibility,
        "presence": presence,
        "timestamps": timestamps,
        "frame_ids": frame_ids_unique,
        "sequence_id": sequence_id,
        "coordinate_space": coord_space,
    }


def write_long_csv(path: str | Path, data: dict[str, Any]) -> None:
    """Write structured arrays to a long-format CSV.

    Parameters
    ----------
    path : str or Path
        Output file path.
    data : dict
        Must contain: coordinates [T,33,3], timestamps [T], frame_ids [T],
        sequence_id, coordinate_space. Optional: visibility, presence.
    """
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)

    coords = data["coordinates"]  # [T, 33, 3]
    T = coords.shape[0]
    timestamps = data["timestamps"]
    frame_ids = data["frame_ids"]
    seq_id = data["sequence_id"]
    coord_space = data.get("coordinate_space", "image_normalized")
    visibility = data.get("visibility")
    presence = data.get("presence")
    validity = data.get("validity")

    rows = []
    for t in range(T):
        for lm in range(NUM_LANDMARKS):
            row = {
                "sequence_id": seq_id,
                "frame_id": int(frame_ids[t]),
                "timestamp_ms": float(timestamps[t]),
                "landmark_id": lm,
                "coordinate_space": coord_space,
                "x": coords[t, lm, 0],
                "y": coords[t, lm, 1],
                "z": coords[t, lm, 2],
            }

            if visibility is not None:
                row["visibility"] = visibility[t, lm]
            if presence is not None:
                row["presence"] = presence[t, lm]
            if validity is not None:
                row["observed"] = int(validity[t, lm])

            rows.append(row)

    df = pd.DataFrame(rows)
    # Use repr for NaN (empty string in CSV)
    df.to_csv(path, index=False, float_format="%.8f")


def write_enhanced_csv(
    path: str | Path,
    data: dict[str, Any],
    enhanced_coords: NDArray[np.floating[Any]],
    reliability_before: NDArray[np.floating[Any]],
    reliability_after: NDArray[np.floating[Any]],
    actions: NDArray,
    reason_codes: list[list[list[str]]],
    methods: NDArray,
    is_imputed: NDArray[np.bool_],
    uncertainty: NDArray[np.floating[Any]],
) -> None:
    """Write enhanced CSV per PRD §8 schema."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)

    coords = data["coordinates"]
    T = coords.shape[0]
    timestamps = data["timestamps"]
    frame_ids = data["frame_ids"]
    seq_id = data["sequence_id"]
    coord_space = data.get("coordinate_space", "image_normalized")

    rows = []
    for t in range(T):
        for lm in range(NUM_LANDMARKS):
            is_modified = not np.allclose(
                coords[t, lm], enhanced_coords[t, lm], equal_nan=True
            )
            corr_mag = float(np.linalg.norm(
                enhanced_coords[t, lm] - coords[t, lm]
            )) if is_modified and np.all(np.isfinite(enhanced_coords[t, lm])) else 0.0

            row = {
                "sequence_id": seq_id,
                "frame_id": int(frame_ids[t]),
                "timestamp_ms": float(timestamps[t]),
                "landmark_id": lm,
                "coordinate_space": coord_space,
                "x_raw": coords[t, lm, 0],
                "y_raw": coords[t, lm, 1],
                "z_raw": coords[t, lm, 2],
                "x_clean": enhanced_coords[t, lm, 0],
                "y_clean": enhanced_coords[t, lm, 1],
                "z_clean": enhanced_coords[t, lm, 2],
                "reliability_before": reliability_before[t, lm],
                "reliability_after": reliability_after[t, lm],
                "action": actions[t, lm] if isinstance(actions[t, lm], str) else str(actions[t, lm]),
                "reason_codes": ";".join(reason_codes[t][lm]) if t < len(reason_codes) and lm < len(reason_codes[t]) else "",
                "method": methods[t, lm] if isinstance(methods[t, lm], str) else str(methods[t, lm]),
                "is_imputed": int(is_imputed[t, lm]),
                "is_modified": int(is_modified),
                "uncertainty_proxy": uncertainty[t, lm],
                "correction_magnitude": corr_mag,
                "valid_output": int(np.all(np.isfinite(enhanced_coords[t, lm]))),
            }
            rows.append(row)

    df = pd.DataFrame(rows)
    df.to_csv(path, index=False, float_format="%.8f")


def read_wide_csv(
    path: str | Path,
    column_mapping: dict[str, str],
    sequence_id: str | None = None,
    coordinate_space: str = "image_normalized",
    fps: float = 30.0,
) -> dict[str, Any]:
    """Read a wide-format CSV using explicit column mapping (no silent guessing).

    ``column_mapping`` maps semantic keys to CSV column names:
    - Optional ``"frame_id"`` and ``"timestamp_ms"``
    - ``"lm_{i}_x"``, ``"lm_{i}_y"``, ``"lm_{i}_z"`` (and optional ``"lm_{i}_visibility"``)
      for landmark indices ``0 <= i < 33``.
    """
    path = Path(path)
    if not path.exists():
        raise FileNotFoundError(f"CSV file not found: {path}")

    df = pd.read_csv(path)
    T = len(df)
    if T == 0:
        raise CSVValidationError("No rows found in wide CSV")

    if "frame_id" in column_mapping:
        fid_col = column_mapping["frame_id"]
        if fid_col not in df.columns:
            raise CSVValidationError(f"Mapped frame_id column '{fid_col}' not found")
        frame_ids = df[fid_col].astype(np.int64).to_numpy()
    else:
        frame_ids = np.arange(T, dtype=np.int64)

    if "timestamp_ms" in column_mapping:
        ts_col = column_mapping["timestamp_ms"]
        if ts_col not in df.columns:
            raise CSVValidationError(f"Mapped timestamp_ms column '{ts_col}' not found")
        timestamps = df[ts_col].astype(np.float64).to_numpy()
    else:
        timestamps = frame_ids.astype(np.float64) * (1000.0 / max(fps, 1e-6))

    coordinates = np.full((T, NUM_LANDMARKS, NUM_COORDS), np.nan, dtype=np.float64)
    validity = np.zeros((T, NUM_LANDMARKS), dtype=bool)
    visibility = np.full((T, NUM_LANDMARKS), np.nan, dtype=np.float64)
    presence = np.full((T, NUM_LANDMARKS), np.nan, dtype=np.float64)

    for lm in range(NUM_LANDMARKS):
        x_key, y_key, z_key = f"lm_{lm}_x", f"lm_{lm}_y", f"lm_{lm}_z"
        if x_key in column_mapping and y_key in column_mapping:
            x_col = column_mapping[x_key]
            y_col = column_mapping[y_key]
            z_col = column_mapping.get(z_key)
            if x_col not in df.columns or y_col not in df.columns:
                raise CSVValidationError(f"Mapped coordinate column missing for landmark {lm}")
            for t in range(T):
                x = _safe_float(df.iloc[t][x_col])
                y = _safe_float(df.iloc[t][y_col])
                z = _safe_float(df.iloc[t][z_col]) if (z_col and z_col in df.columns) else 0.0
                coordinates[t, lm] = [x, y, z]
                validity[t, lm] = np.isfinite(x) and np.isfinite(y) and np.isfinite(z)

            vis_col = column_mapping.get(f"lm_{lm}_visibility")
            if vis_col and vis_col in df.columns:
                for t in range(T):
                    visibility[t, lm] = _safe_float(df.iloc[t][vis_col])

    return {
        "coordinates": coordinates,
        "validity": validity,
        "visibility": visibility,
        "presence": presence,
        "timestamps": timestamps,
        "frame_ids": frame_ids,
        "sequence_id": sequence_id or path.stem,
        "coordinate_space": coordinate_space,
    }


def _safe_float(val: Any) -> float:
    """Convert a value to float, returning NaN for non-numeric values."""
    if val is None:
        return float("nan")
    try:
        f = float(val)
        return f
    except (ValueError, TypeError):
        return float("nan")
