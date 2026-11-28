# LFD (LandmarkFlow Dataset) Format Specification — v1

## Overview

The LFD format (`.lfd`) is a documented, self-contained ZIP archive that bundles raw landmarks, enhanced landmarks, derived features, repair history, quality reliability maps, skeleton topology, configuration, and metadata with SHA-256 integrity hashes (PRD §11).

## File Extension

`.lfd` — Standard deflated ZIP archive with a root `manifest.json`.

## ZIP Structure

```text
archive.lfd (ZIP)
├── manifest.json              ← Required: entry listing, byte sizes, SHA-256 hashes
├── raw_landmarks.csv          ← Required: original unsmoothed landmark observations
├── enhanced_landmarks.csv     ← Required: raw vs clean landmark coordinates
├── reliability_map.csv        ← Required: per-frame, per-landmark composite reliability
├── derived_features.csv       ← Required: extracted quality-aware feature time series
├── repair_history.csv         ← Required: reconstruction candidates, decisions, rejections
├── skeleton.json              ← Required: canonical 33-landmark topology & stable limbs
├── configuration.json         ← Required: processing pipeline configuration
├── metadata.json              ← Required: dataset provenance, spaces, software version
└── evaluation.json            ← Optional: run summary / benchmark evaluation metrics
```

## Entry Specifications

### `manifest.json`
Root index listing every entry with its SHA-256 digest and size:

```json
{
  "schema_version": "1.0",
  "run_id": "uuid-v4-string",
  "entries": [
    {
      "relative_path": "raw_landmarks.csv",
      "byte_size": 12345,
      "sha256_hash": "64-char-hex-digest"
    }
  ]
}
```

### `raw_landmarks.csv`
Long-format input landmarks (one row per landmark per frame):
- Columns: `sequence_id, frame_id, timestamp_ms, landmark_id, coordinate_space, x, y, z` plus optional `visibility`, `presence`
- Missing detections preserved as `NaN` (empty cell), never zero-filled.

### `enhanced_landmarks.csv`
Side-by-side raw and enhanced coordinates:
- Columns: `sequence_id, frame_id, timestamp_ms, landmark_id, coordinate_space, x_raw, y_raw, z_raw, x_clean, y_clean, z_clean`

### `reliability_map.csv`
Per-point composite reliability score `R` in `[0, 1]`:
- Columns: `sequence_id, frame_id, landmark_id, reliability`

### `derived_features.csv`
Extracted features in long format:
- Columns: `sequence_id, frame_id, timestamp_ms, feature_id, value, unit, coordinate_space, reliability, is_imputed, valid, dependencies`

### `repair_history.csv`
Per-point ALRR reconstruction log (`frame_id, landmark_id, candidates, selected, rejection_reason` and enriched coordinate/residual fields when present).

### `skeleton.json`
Canonical topology (`num_landmarks: 33`, `landmark_names`, `connections`, `stable_limb_pairs`).

### `configuration.json`
Serialized ALRR pipeline configuration used during processing.

### `metadata.json`
Provenance & conventions (`schema_version`, `source_hash` SHA-256 of raw coordinates, `coordinate_conventions`, `timestamps`, `detector_version`, `software_version`, `creation_time`, `run_id`).

## Integrity & Security Validation

`read_lfd()` validates every archive on import:
1. Confirms valid ZIP container and absence of duplicate entries.
2. Rejects path traversal (`..`, leading `/`), absolute paths, and symlink attributes.
3. Enforces maximum uncompressed size limit (`1 GB`) against ZIP bombs.
4. Verifies all 9 required entries are present.
5. Recomputes SHA-256 digest and byte size for every manifest entry and raises `LFDValidationError` on mismatch.
6. Writes atomically via a `.tmp` file rename in `write_lfd()`.

## Usage

```python
from landmarkflow.formats.lfd_writer import write_lfd
from landmarkflow.formats.lfd_reader import read_lfd

write_lfd(
    "output.lfd",
    raw_data=data,
    enhanced_data={"coordinates": enhanced_coords},
    features_df=features_df,
    repair_history=repair_list,
    reliability=reliability_array,
    config=config_dict,
)

pkg = read_lfd("output.lfd")
```
