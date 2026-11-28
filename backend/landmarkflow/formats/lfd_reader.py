"""LFD (LandmarkFlow Dataset) reader — verify and parse ZIP containers.

Implements PRD §11: Verify manifest, SHA-256 hashes, required entries,
reject path traversal and ZIP bombs. Parse all entries into structured data.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from zipfile import ZipFile, is_zipfile
import io

import numpy as np
import pandas as pd

from landmarkflow.adapters.csv_adapter import read_long_csv


def _safe_read_csv(data: bytes) -> pd.DataFrame:
    """Read CSV from bytes, returning empty DataFrame if no content."""
    try:
        return pd.read_csv(io.BytesIO(data))
    except pd.errors.EmptyDataError:
        return pd.DataFrame()


REQUIRED_ENTRIES = [
    "manifest.json",
    "metadata.json",
    "skeleton.json",
    "configuration.json",
    "raw_landmarks.csv",
    "enhanced_landmarks.csv",
    "reliability_map.csv",
    "derived_features.csv",
    "repair_history.csv",
]

MAX_UNCOMPRESSED_SIZE = 1 * 1024 * 1024 * 1024  # 1 GB


class LFDValidationError(Exception):
    """Raised when an LFD file fails validation."""


@dataclass
class LFDPackage:
    """Parsed LFD package."""
    manifest: dict[str, Any]
    metadata: dict[str, Any]
    skeleton: dict[str, Any]
    configuration: dict[str, Any]
    raw_landmarks: pd.DataFrame
    enhanced_landmarks: pd.DataFrame
    reliability_map: pd.DataFrame
    derived_features: pd.DataFrame
    repair_history: pd.DataFrame
    evaluation: dict[str, Any] | None = None
    path: str = ""


def read_lfd(path: str | Path) -> LFDPackage:
    """Read and validate an LFD package.

    Parameters
    ----------
    path : str or Path

    Returns
    -------
    LFDPackage

    Raises
    ------
    LFDValidationError on any validation failure
    """
    path = Path(path)
    if not path.exists():
        raise FileNotFoundError(f"LFD file not found: {path}")

    if not is_zipfile(path):
        raise LFDValidationError(f"Not a valid ZIP file: {path}")

    with ZipFile(path, "r") as zf:
        # Security checks
        _check_security(zf)

        # Check required entries
        names = set(zf.namelist())
        missing = set(REQUIRED_ENTRIES) - names
        if missing:
            raise LFDValidationError(f"Missing required entries: {missing}")

        # Read and verify manifest
        manifest = json.loads(zf.read("manifest.json"))

        # Verify hashes
        for entry in manifest.get("entries", []):
            rel_path = entry["relative_path"]
            expected_hash = entry["sha256_hash"]
            expected_size = entry["byte_size"]

            if rel_path not in names:
                raise LFDValidationError(f"Manifest entry not found in ZIP: {rel_path}")

            data = zf.read(rel_path)
            actual_hash = hashlib.sha256(data).hexdigest()
            if actual_hash != expected_hash:
                raise LFDValidationError(
                    f"Hash mismatch for {rel_path}: expected {expected_hash}, got {actual_hash}"
                )
            if len(data) != expected_size:
                raise LFDValidationError(
                    f"Size mismatch for {rel_path}: expected {expected_size}, got {len(data)}"
                )

        # Parse all entries
        metadata = json.loads(zf.read("metadata.json"))
        skeleton = json.loads(zf.read("skeleton.json"))
        configuration = json.loads(zf.read("configuration.json"))

        raw_landmarks = _safe_read_csv(zf.read("raw_landmarks.csv"))
        enhanced_landmarks = _safe_read_csv(zf.read("enhanced_landmarks.csv"))
        reliability_map = _safe_read_csv(zf.read("reliability_map.csv"))
        derived_features = _safe_read_csv(zf.read("derived_features.csv"))
        repair_history = _safe_read_csv(zf.read("repair_history.csv"))

        evaluation = None
        if "evaluation.json" in names:
            evaluation = json.loads(zf.read("evaluation.json"))

    return LFDPackage(
        manifest=manifest,
        metadata=metadata,
        skeleton=skeleton,
        configuration=configuration,
        raw_landmarks=raw_landmarks,
        enhanced_landmarks=enhanced_landmarks,
        reliability_map=reliability_map,
        derived_features=derived_features,
        repair_history=repair_history,
        evaluation=evaluation,
        path=str(path),
    )


def _check_security(zf: ZipFile) -> None:
    """Check for path traversal, symlinks, and ZIP bombs."""
    total_size = 0

    for info in zf.infolist():
        # Path traversal
        if ".." in info.filename or info.filename.startswith("/"):
            raise LFDValidationError(f"Path traversal detected: {info.filename}")

        # Absolute paths
        if Path(info.filename).is_absolute():
            raise LFDValidationError(f"Absolute path in ZIP: {info.filename}")

        # Symlinks (external_attr check)
        if info.external_attr >> 28 == 0xA:
            raise LFDValidationError(f"Symlink detected: {info.filename}")

        # ZIP bomb check
        total_size += info.file_size
        if total_size > MAX_UNCOMPRESSED_SIZE:
            raise LFDValidationError(
                f"Uncompressed size exceeds limit ({total_size} > {MAX_UNCOMPRESSED_SIZE})"
            )

    # Duplicate entries
    names = [info.filename for info in zf.infolist()]
    if len(names) != len(set(names)):
        raise LFDValidationError("Duplicate entries in ZIP")
