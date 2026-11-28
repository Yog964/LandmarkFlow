"""LFD (LandmarkFlow Dataset) writer — ZIP container format.

Implements PRD §11: Create a documented ZIP container with manifest,
metadata, skeleton info, configuration, and all CSV data files.
Atomic write (temp file + rename). SHA-256 hashes for integrity.
"""

from __future__ import annotations

import hashlib
import json
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from zipfile import ZipFile, ZIP_DEFLATED
import io

import numpy as np
import pandas as pd

from landmarkflow.constants import LANDMARK_NAMES, POSE_CONNECTIONS, STABLE_LIMB_PAIRS


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _df_to_csv_bytes(df: pd.DataFrame) -> bytes:
    buf = io.StringIO()
    df.to_csv(buf, index=False, float_format="%.8f")
    return buf.getvalue().encode("utf-8")


def _json_bytes(obj: Any) -> bytes:
    return json.dumps(obj, indent=2, default=str, ensure_ascii=False).encode("utf-8")


def write_lfd(
    output_path: str | Path,
    raw_data: dict[str, Any],
    enhanced_data: dict[str, Any],
    features_df: pd.DataFrame,
    repair_history: list[dict],
    reliability: Any,
    config: dict[str, Any],
    metadata_extra: dict[str, Any] | None = None,
    evaluation: dict[str, Any] | None = None,
) -> str:
    """Write an LFD v1 ZIP package.

    Parameters
    ----------
    output_path : str or Path
    raw_data : dict — raw landmark data
    enhanced_data : dict — enhanced landmark data
    features_df : DataFrame — derived features
    repair_history : list of dicts
    reliability : ndarray [T, 33] or similar
    config : dict — ALRR configuration used
    metadata_extra : dict — additional metadata
    evaluation : dict — optional evaluation results

    Returns
    -------
    str — path to created LFD file
    """
    output_path = Path(output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    run_id = str(uuid.uuid4())

    # Prepare all entries
    entries: dict[str, bytes] = {}

    # 1. Raw landmarks CSV
    raw_df = _build_raw_df(raw_data)
    entries["raw_landmarks.csv"] = _df_to_csv_bytes(raw_df)

    # 2. Enhanced landmarks CSV
    enhanced_df = _build_enhanced_df(enhanced_data, raw_data)
    entries["enhanced_landmarks.csv"] = _df_to_csv_bytes(enhanced_df)

    # 3. Reliability map CSV
    rel_df = _build_reliability_df(raw_data, reliability)
    entries["reliability_map.csv"] = _df_to_csv_bytes(rel_df)

    # 4. Derived features CSV
    entries["derived_features.csv"] = _df_to_csv_bytes(features_df)

    # 5. Repair history CSV
    repair_df = pd.DataFrame(repair_history) if repair_history else pd.DataFrame(
        columns=["frame_id", "landmark_id", "candidates", "selected", "rejection_reason"]
    )
    entries["repair_history.csv"] = _df_to_csv_bytes(repair_df)

    # 6. Skeleton JSON
    skeleton = {
        "num_landmarks": 33,
        "landmark_names": LANDMARK_NAMES,
        "connections": POSE_CONNECTIONS,
        "stable_limb_pairs": STABLE_LIMB_PAIRS,
    }
    entries["skeleton.json"] = _json_bytes(skeleton)

    # 7. Configuration JSON
    entries["configuration.json"] = _json_bytes(config)

    # 8. Metadata JSON
    raw_hash = hashlib.sha256(raw_data["coordinates"].tobytes()).hexdigest()
    metadata = {
        "schema_version": "1.0",
        "source_hash": raw_hash,
        "coordinate_conventions": {
            "coordinate_space": raw_data.get("coordinate_space", "image_normalized"),
            "num_landmarks": 33,
            "num_coords": 3,
        },
        "timestamps": {
            "unit": "milliseconds",
            "count": int(len(raw_data.get("timestamps", []))),
        },
        "detector_version": "mediapipe_pose",
        "software_version": "landmarkflow_0.1.0",
        "creation_time": datetime.now(timezone.utc).isoformat(),
        "run_id": run_id,
    }
    if metadata_extra:
        metadata.update(metadata_extra)
    entries["metadata.json"] = _json_bytes(metadata)

    # 9. Optional evaluation
    if evaluation:
        entries["evaluation.json"] = _json_bytes(evaluation)

    # 10. Manifest (created last with hashes of everything)
    manifest_entries = []
    for rel_path, data in entries.items():
        manifest_entries.append({
            "relative_path": rel_path,
            "byte_size": len(data),
            "sha256_hash": _sha256(data),
        })

    manifest = {
        "schema_version": "1.0",
        "run_id": run_id,
        "entries": manifest_entries,
    }
    manifest_bytes = _json_bytes(manifest)

    # Atomic write: write to temp, then rename
    temp_path = output_path.with_suffix(".tmp")
    try:
        with ZipFile(temp_path, "w", ZIP_DEFLATED) as zf:
            zf.writestr("manifest.json", manifest_bytes)
            for rel_path, data in entries.items():
                zf.writestr(rel_path, data)

        temp_path.replace(output_path)
    except Exception:
        if temp_path.exists():
            temp_path.unlink()
        raise

    return str(output_path)


def _build_raw_df(data: dict[str, Any]) -> pd.DataFrame:
    """Build raw landmarks DataFrame from data dict."""
    coords = data["coordinates"]
    T = coords.shape[0]
    timestamps = data.get("timestamps", np.arange(T) * 33.33)
    frame_ids = data.get("frame_ids", np.arange(T))
    seq_id = data.get("sequence_id", "")
    space = data.get("coordinate_space", "image_normalized")
    visibility = data.get("visibility")
    presence = data.get("presence")

    rows = []
    for t in range(T):
        for lm in range(33):
            row = {
                "sequence_id": seq_id,
                "frame_id": int(frame_ids[t]),
                "timestamp_ms": float(timestamps[t]),
                "landmark_id": lm,
                "coordinate_space": space,
                "x": coords[t, lm, 0],
                "y": coords[t, lm, 1],
                "z": coords[t, lm, 2],
            }
            if visibility is not None:
                row["visibility"] = visibility[t, lm]
            if presence is not None:
                row["presence"] = presence[t, lm]
            rows.append(row)

    return pd.DataFrame(rows)


def _build_enhanced_df(enhanced: dict[str, Any], raw: dict[str, Any]) -> pd.DataFrame:
    """Build enhanced landmarks DataFrame."""
    coords = enhanced.get("coordinates", raw["coordinates"])
    raw_coords = raw["coordinates"]
    T = coords.shape[0]
    timestamps = raw.get("timestamps", np.arange(T) * 33.33)
    frame_ids = raw.get("frame_ids", np.arange(T))
    seq_id = raw.get("sequence_id", "")
    space = raw.get("coordinate_space", "image_normalized")

    rows = []
    for t in range(T):
        for lm in range(33):
            row = {
                "sequence_id": seq_id,
                "frame_id": int(frame_ids[t]),
                "timestamp_ms": float(timestamps[t]),
                "landmark_id": lm,
                "coordinate_space": space,
                "x_raw": raw_coords[t, lm, 0],
                "y_raw": raw_coords[t, lm, 1],
                "z_raw": raw_coords[t, lm, 2],
                "x_clean": coords[t, lm, 0],
                "y_clean": coords[t, lm, 1],
                "z_clean": coords[t, lm, 2],
            }
            rows.append(row)
    return pd.DataFrame(rows)


def _build_reliability_df(data: dict[str, Any], reliability: Any) -> pd.DataFrame:
    """Build reliability map DataFrame."""
    T = data["coordinates"].shape[0]
    frame_ids = data.get("frame_ids", np.arange(T))
    seq_id = data.get("sequence_id", "")

    if isinstance(reliability, np.ndarray) and reliability.ndim == 2:
        rel = reliability
    else:
        rel = np.full((T, 33), np.nan)

    rows = []
    for t in range(T):
        for lm in range(33):
            rows.append({
                "sequence_id": seq_id,
                "frame_id": int(frame_ids[t]),
                "landmark_id": lm,
                "reliability": rel[t, lm],
            })
    return pd.DataFrame(rows)
