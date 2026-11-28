# LandmarkFlow Experimental Results & Benchmark Report

**Date:** 2026-11-28  
**Script:** [run_benchmark.py](file:///d:/VIT/Project/LandmarkFlow-Sync/scripts/run_benchmark.py)  
**Raw Results Artifact:** [benchmark_results.json](file:///d:/VIT/Project/LandmarkFlow-Sync/results/benchmark_results.json)  
**Execution Hardware:** Local CPU (Windows 11, Python 3.11.9, NumPy 1.26.4, SciPy 1.17.1)

---

## 1. Experimental Protocol (PRD §14)

- **Reference Sequence:** Clean 60-frame, 33-landmark synthetic pose sequence (`fixtures/benchmark_reference.csv`, 30 FPS, 1,980/1,980 valid landmarks, normalized coordinates in `[0.2, 0.8]`, visibility/presence `0.95`).
- **Seeds:** `[11, 22, 33]`
- **Corruptions (42 experiments total):**
  - `gaussian_noise`: scale `[0.01, 0.03, 0.05]` torso-length std
  - `random_masking`: rate `[0.05, 0.15, 0.30]`
  - `contiguous_gaps`: duration `[0.1, 0.3]` seconds (3 gaps per sequence)
  - `spikes`: magnitude `[0.1, 0.3, 0.5]` torso-length displacement at `3%` rate
  - `full_frame_loss`: rate `[0.05, 0.10]` whole frames dropped
  - `mixed`: scale `0.03`
- **Methods Compared (13 total):**
  - Baselines (8): `raw`, `moving_average`, `fixed_ema`, `median`, `savitzky_golay`, `one_euro`, `kalman`, `linear_interpolation`
  - Proposed (1): `alrr` (`PipelineConfig()` defaults)
  - Ablations (4): `alrr_no_geometry`, `alrr_no_adaptive_filter`, `alrr_no_prediction`, `alrr_no_reliability_gating`
- **Shared Imputation Policy:** Non-imputing baseline filters (`moving_average`, `fixed_ema`, `median`, `savitzky_golay`, `one_euro`) are paired with `linear_interpolation` on missing frames (matching PRD §14).
- **Total Wall-Clock Runtime:** `479.0 s`

---

## 2. Aggregated Summary Across All 42 Experiments

| Method | MAE (overall) | Masked MAE | RMSE (overall) | Mean Euclidean | Coverage | Jitter | Limb Dev | Time / seq (s) |
|--------|--------------:|-----------:|---------------:|---------------:|---------:|-------:|---------:|---------------:|
| `raw` | 0.001729 | 0.017193 | 0.003302 | 0.003456 | 0.9497 | 0.000074 | 0.004637 | 0.0001 |
| `moving_average` | 0.001797 | 0.003051 | 0.002496 | 0.003637 | 0.9981 | 0.000075 | 0.002782 | 0.0848 |
| `fixed_ema` | 0.002662 | 0.004769 | 0.003543 | 0.005384 | 0.9981 | 0.000106 | 0.002709 | 0.0045 |
| `median` | 0.001620 | **0.002060** | **0.002246** | 0.003403 | 0.9981 | 0.000051 | 0.002819 | 0.2003 |
| `savitzky_golay` | 0.001946 | 0.004308 | 0.002812 | 0.003923 | 0.9981 | 0.000093 | 0.003338 | 0.0732 |
| `one_euro` | 0.003873 | 0.004646 | 0.004912 | 0.007773 | 0.9981 | 0.000101 | **0.002359** | 0.0430 |
| `kalman` | 0.001892 | 0.006553 | 0.003034 | 0.003814 | **0.9993** | **0.000007** | 0.003722 | 0.2473 |
| `linear_interpolation` | 0.001809 | 0.009422 | 0.003604 | 0.003618 | 0.9981 | 0.000077 | 0.004615 | 0.0014 |
| **`alrr` (full)** | **0.001617** | 0.003548 | 0.002619 | **0.003244** | 0.9956 | 0.000069 | 0.003455 | 2.1518 |

---

## 3. Ablation Study

| Variant | MAE (overall) | Masked MAE | RMSE (overall) | Mean Euclidean | Coverage | Limb Dev |
|---------|--------------:|-----------:|---------------:|---------------:|---------:|---------:|
| `alrr` (full) | 0.001617 | **0.003548** | 0.002619 | 0.003244 | 0.9956 | 0.003455 |
| `alrr_no_geometry` | 0.001605 | 0.003552 | 0.002595 | 0.003216 | 0.9955 | 0.003859 |
| `alrr_no_adaptive_filter` | **0.001572** | **0.003153** | **0.002505** | **0.003160** | 0.9956 | **0.003200** |
| `alrr_no_prediction` | 0.001676 | 0.006607 | 0.003104 | 0.003358 | 0.9956 | 0.003482 |
| `alrr_no_reliability_gating` | 0.001798 | 0.009751 | 0.003543 | 0.003596 | 0.9955 | 0.004611 |

### Key Ablation Observations
1. **Reliability gating is the single highest-impact ALRR component on corrupted points:** removing reliability gating (`alrr_no_reliability_gating`) degrades Masked MAE from `0.003548` to `0.009751` (+174.8%) and increases limb deviation from `0.003455` to `0.004611` (+33.5%).
2. **Motion prediction signal is essential for outlier detection:** removing prediction scoring (`alrr_no_prediction`) nearly doubles Masked MAE from `0.003548` to `0.006607`.
3. **Geometry scoring/constraints reduce skeletal distortion:** removing geometry terms (`alrr_no_geometry`) increases mean limb deviation from `0.003455` to `0.003859` (+11.7%).
4. **Adaptive EMA vs no adaptive filter on smooth sine trajectories:** disabling adaptive filtering (`alrr_no_adaptive_filter`) slightly reduces MAE on this sinusoidal synthetic trajectory (`0.001572` vs `0.001617`) because clean uncorrupted frames benefit from zero smoothing lag.

---

## 4. Per-Corruption Breakdown (Selected Methods)

### 4.1 Spikes (`0.1, 0.3, 0.5` torso length @ 3%)
| Method | Overall MAE | Masked MAE | RMSE | Coverage | Limb Dev |
|--------|------------:|-----------:|-----:|---------:|---------:|
| `raw` | 0.000984 | 0.033032 | 0.006569 | 1.0000 | 0.004307 |
| `median` | 0.000963 | **0.001748** | **0.001531** | 1.0000 | **0.002113** |
| `moving_average` | 0.001964 | 0.007063 | 0.003417 | 1.0000 | 0.003128 |
| `kalman` | 0.001771 | 0.019978 | 0.004807 | 1.0000 | 0.003808 |
| **`alrr`** | **0.000385** | 0.005786 | 0.002276 | 1.0000 | 0.002453 |

ALRR achieves the **lowest overall MAE (`0.000385`)** on spike corruption—60% lower than `median` (`0.000963`)—because reliability gating isolates corrupted points for repair while preserving clean observations unchanged (`RETAIN`).

### 4.2 Contiguous Gaps (`0.1s` and `0.3s`)
| Method | Overall MAE | Masked MAE | RMSE | Coverage | Limb Dev |
|--------|------------:|-----------:|-----:|---------:|---------:|
| `raw` | 0.000000 | — | 0.000000 | 0.9726 | 0.002709 |
| `linear_interpolation` | 0.000047 | 0.001795 | 0.000355 | 0.9960 | 0.002706 |
| `moving_average` | 0.001186 | 0.001704 | 0.001560 | 0.9960 | **0.001904** |
| **`alrr`** | 0.000215 | **0.001616** | 0.000670 | 0.9795 | 0.002264 |

ALRR achieves the **lowest Masked MAE (`0.001616`)** across reconstructed gap points while intentionally **abstaining** on `0.3 s` gaps exceeding `max_interpolation_gap_seconds = 0.2 s` (`0.9795` coverage vs `0.9960` for blind interpolation).

### 4.3 Random Masking (`5%, 15%, 30%`)
| Method | Overall MAE | Masked MAE | RMSE | Coverage | Limb Dev |
|--------|------------:|-----------:|-----:|---------:|---------:|
| `raw` | 0.000000 | — | 0.000000 | 0.8333 | 0.002744 |
| `moving_average` | 0.001219 | **0.001475** | 0.001598 | 0.9939 | **0.001964** |
| `linear_interpolation` | **0.000262** | 0.001601 | **0.000798** | 0.9939 | 0.002665 |
| `alrr` | 0.000420 | 0.001604 | 0.000995 | 0.9929 | 0.002315 |

### 4.4 Gaussian Noise (`0.01, 0.03, 0.05` torso length)
| Method | Overall MAE | RMSE | Coverage | Limb Dev |
|--------|------------:|-----:|---------:|---------:|
| `raw` | 0.005315 | 0.006631 | 1.0000 | 0.008270 |
| **`moving_average`** | **0.002737** | **0.003447** | 1.0000 | **0.004038** |
| `median` | 0.003205 | 0.004048 | 1.0000 | 0.004708 |
| `kalman` | 0.003851 | 0.004845 | 1.0000 | 0.006065 |
| `alrr` | 0.004794 | 0.005965 | 1.0000 | 0.006296 |

### 4.5 Full-Frame Loss (`5%, 10%` of frames)
| Method | Overall MAE | Masked MAE | RMSE | Coverage | Limb Dev |
|--------|------------:|-----------:|-----:|---------:|---------:|
| `raw` | 0.000000 | — | 0.000000 | 0.9250 | 0.002731 |
| `linear_interpolation` | **0.000119** | **0.001581** | **0.000561** | 1.0000 | 0.002695 |
| `alrr` | 0.000306 | **0.001581** | 0.000830 | 1.0000 | 0.002263 |

---

## 5. Documented Limitations & Failure Analysis (PRD §14 Requirement)

1. **Pervasive Gaussian Noise:** Conventional unconditional smoothing (`moving_average`: MAE `0.002737`, `median`: `0.003205`) outperforms `alrr` (`0.004794`) under uniform Gaussian noise. Because synthetic confidence metadata remained `0.95` and global temporal MAD scales rose proportionally with pervasive noise, many noisy points stayed above `reliability_high = 0.8` (`RETAIN`) rather than routing to `FILTER`.
2. **Mixed Corruption Masking Overlap:** In `create_mixed_corruption()` (`corruption.py`), `add_gaussian_noise()` marks all valid coordinates in `noise_mask`, causing subsequent `random_masking` and `spikes` steps filtered by `validity & ~combined_mask` to skip those points—so `mixed` evaluated the same points as `gaussian_noise` at level `0.03`.
3. **Processing Latency:** ALRR averages `2.15 s` per 60-frame sequence (~`27.9` FPS) vs `0.001–0.25 s` for baseline filters, primarily because `BenchmarkRunner` executes the full `run_pipeline()` including all 41 feature computations and SciPy `least_squares` optimization even when only coordinate metrics are evaluated.
4. **Dataset Scope:** These controlled metrics use a synthetic 60-frame reference sequence rather than real motion-capture ground truth or multi-subject public pose video benchmarks; real-video ground-truth generalization remains unmeasured until a permitted dataset is selected.
