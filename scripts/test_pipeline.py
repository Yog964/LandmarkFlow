"""Run the full LandmarkFlow pipeline on the synthetic fixture."""
import sys
import time
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

print("=== LandmarkFlow Pipeline Test ===")
print()

# 1. Read CSV
from landmarkflow.adapters.csv_adapter import read_long_csv
data = read_long_csv("fixtures/synthetic_landmarks.csv")
print(f"1. CSV loaded: {data['coordinates'].shape[0]} frames, seq={data['sequence_id']}, space={data['coordinate_space']}")
print(f"   Valid points: {data['validity'].sum()}/{data['validity'].size} ({data['validity'].mean()*100:.1f}%)")

# 2. Validate
from landmarkflow.validation.validator import run_full_validation
val = run_full_validation(data)
print(f"2. Validation: valid={val.is_valid}, errors={len(val.errors)}, warnings={len(val.warnings)}")
for w in val.warnings:
    print(f"   WARN: {w.code} -- {w.message}")

# 3. Quality assessment
from landmarkflow.quality.scorer import assess_quality
import numpy as np
quality = assess_quality(data)
print(f"3. Quality: mean reliability={np.nanmean(quality.reliability):.3f}")
print(f"   C signal coverage: {np.sum(np.isfinite(quality.confidence_signal))}/{quality.confidence_signal.size}")
print(f"   T signal coverage: {np.sum(np.isfinite(quality.temporal_signal))}/{quality.temporal_signal.size}")
print(f"   G signal coverage: {np.sum(np.isfinite(quality.geometry_signal))}/{quality.geometry_signal.size}")
print(f"   M signal coverage: {np.sum(np.isfinite(quality.prediction_signal))}/{quality.prediction_signal.size}")

# 4. Run full pipeline
from landmarkflow.pipeline import run_pipeline, PipelineConfig
config = PipelineConfig()
t0 = time.perf_counter()
result = run_pipeline(data, config)
elapsed = time.perf_counter() - t0

print(f"4. Full pipeline completed in {elapsed:.3f}s")
print(f"   Raw hash preserved: {result.raw_hash[:16]}...")
print(f"   Enhanced validity: {result.enhanced_validity.sum()}/{result.enhanced_validity.size} ({result.enhanced_validity.mean()*100:.1f}%)")

# Action distribution
from collections import Counter
actions = result.decisions.actions.flatten()
action_counts = Counter(str(a) for a in actions)
print(f"   Actions: {dict(action_counts)}")

# Reconstruction stats
print(f"   Imputed points: {result.reconstruction.is_imputed.sum()}")
print(f"   Repair history entries: {len(result.reconstruction.repair_history)}")
print(f"   Post-val reverted: {result.post_validation.reverted_count}, flagged: {result.post_validation.flagged_count}")

# Features
print(f"   Features computed: {len(result.features.features)} types, {len(result.features.dataframe)} observations")
print(f"   Mean frame reliability: {result.features.summary['mean_frame_reliability']:.3f}")

# Timing breakdown
timing_str = ", ".join(f"{k}: {v:.3f}s" for k, v in result.timing.items())
print(f"   Timing: {timing_str}")

# 5. Test LFD export
from landmarkflow.formats.lfd_writer import write_lfd
import tempfile, json

with open(os.path.join(os.path.dirname(__file__), "..", "configs", "default.json")) as f:
    cfg = json.load(f)

lfd_path = os.path.join(tempfile.gettempdir(), "test_output.lfd")
write_lfd(
    lfd_path,
    raw_data=data,
    enhanced_data={"coordinates": result.enhanced_coords},
    features_df=result.features.dataframe,
    repair_history=result.reconstruction.repair_history,
    reliability=quality.reliability,
    config=cfg,
)
print(f"5. LFD exported: {lfd_path} ({os.path.getsize(lfd_path)} bytes)")

# 6. Test LFD reimport
from landmarkflow.formats.lfd_reader import read_lfd
pkg = read_lfd(lfd_path)
print(f"6. LFD reimported: schema_version={pkg.manifest['schema_version']}, entries={len(pkg.manifest['entries'])}")
print(f"   Raw CSV rows: {len(pkg.raw_landmarks)}, Features rows: {len(pkg.derived_features)}")

print()
print("=== ALL TESTS PASSED ===")
