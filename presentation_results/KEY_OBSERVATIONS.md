# LandmarkFlow Key Findings, Tradeoffs & Research Assessment

This document synthesizes strictly empirical findings observed across **61 controlled benchmark experiments** (seeds `[11, 22, 33]`), **140-frame real-world video processing** (both 2D `image_normalized` and 3D `world` streams), **component ablation experiments**, and **repository/pipeline verification**.

---

## 1. Five Important Experimental Observations

1. **Precision-over-Blanket-Smoothing Dichotomy (`Original 42-Run` vs. `Expanded 61-Run` Suites):**
   Across the original 42-run suite (`benchmark_reference.csv`), ALRR achieved the lowest overall Mean Absolute Error (`0.001617`), narrowly outperforming the acausal centered median filter (`0.001620`, `+0.19%`) and beating all causal/standard baselines (`moving_average` `0.001797`, `+10.02%`; `linear_interpolation` `0.001809`; `kalman` `0.001892`; `savitzky_golay` `0.001946`; `one_euro` `0.003873`). When 18 additional high-noise/corrupted runs (`combined_true` + `rapid_movement_corrupted`) were added in the 61-run suite, unconditional smoothers `median` (`0.001951`) and `moving_average` (`0.002203`) edged out ALRR (`0.002270`) on global MAE—yet ALRR still outperformed `savitzky_golay` (`0.002380`, `+4.62%`), `raw` (`0.002580`, `+12.00%`), `linear_interpolation` (`0.002601`, `+12.73%`), `kalman` (`0.002725`, `+16.70%`), `fixed_ema` (`0.003568`, `+36.38%`), and `one_euro` (`0.005084`, `+55.35%`).

2. **Targeted Spike Rejection Without Signal Distortion (`spikes`, 9 runs):**
   On transient coordinate outliers (`0.1`, `0.3`, `0.5 × torso_length`), ALRR achieved **`MAE = 0.000385`**, representing a **`+59.98%` MAE reduction over the strongest baseline overall (`median` `0.000963`)** and **`+60.86%` to `+82.13%` over causal/polynomial baselines** (`raw/linear_interp` `0.000984`, `kalman` `0.001771`, `moving_average` `0.001964`, `savitzky_golay` `0.002155`). Because ALRR scores reliability per point and routes only detected anomalies to multi-candidate reconstruction (`RETAIN = 73.43%`, `FILTER = 21.16%`, `REPAIR = 5.40%` at `0.3`), clean landmarks suffer zero window-smearing distortion. Notice `median` achieved lower `Masked MAE` (`0.001748` vs. `0.005786`) because an acausal centered median replaces isolated 1-frame spikes cleanly if neighbors are spotless, whereas global `MAE` rewards ALRR for leaving healthy frames untouched.

3. **Unmatched Motion Preservation Under Rapid Articulated Motion (`rapid_movement_control`):**
   On uncorrupted fast sinusoidal arm/leg motion (`60` frames, `30 FPS`), ALRR retained `88.94%` of observations verbatim (`1761/1980 RETAIN`, `219 FILTER`), achieving **`MAE = 0.000078`**, **`Velocity RMSE = 0.0117 units/s`**, **`Peak Speed Attenuation = -3.81%`**, and **`Limb Deviation = 0.000000`**. By contrast, unconditional smoothers heavily damped rapid motion: `One Euro` lost **`43.81%` peak speed** (`MAE = 0.012099`, `VelRMSE = 0.2498`), `Fixed EMA` lost **`26.40%`** (`MAE = 0.007289`), `Moving Average` lost **`16.25%`** (`MAE = 0.001307`), and `Kalman` produced **`MAE = 0.002298`**.

4. **Honest Safety Abstention vs. Hallucinated Gap Filling (`contiguous_gaps`):**
   Within the configurable trust horizon (`max_interpolation_gap_s = 0.2 s`), ALRR achieved the **lowest `Masked MAE` (`0.001616`)** across all 9 contiguous-gap runs (`+20.06%` vs. `savitzky_golay` `0.002021`, `+21.97%` vs. `moving_average` `0.002071`, `+22.57%` vs. `linear_interpolation` `0.002087`, `+64.18%` vs. `kalman` `0.004512`). Crucially, when occlusions grew to **`0.3 s` (`9 frames`) and `0.5 s` (`15 frames`)**, ALRR intentionally **abstained (`FLAG`, `0.00%` forced fill)**—preventing unverified synthetic poses—whereas `kalman` (`Masked MAE = 0.006454` at `0.5 s`) and `linear_interpolation` (`0.002670`) filled the entire mid-occlusion gap without warning.

5. **Real-World Video Behavior (`recorded_video.mp4`, 140 frames @ 10 FPS):**
   In 2D (`image_normalized`), ALRR detected `2,956/4,620` unreliable or noisy points (`mean reliability = 0.7056`), executing `1,630 RETAIN` (`35.28%`), `1,267 FILTER` (`27.42%`), `1,690 REPAIR` (`36.58%`), and `33 FLAG` (`0.71%` boundary Frame 0). Compared to raw MediaPipe output, ALRR reduced stationary jitter (`0.000342 -> 0.000299`, `-12.57%`) and limb-length deviation (`0.033745 -> 0.032389`, `-4.02%` in 2D; `0.019656 m -> 0.018378 m`, `-6.50%` in 3D world) while preserving **`83.63%`** of raw mean velocity (vs. `33.2%–47.0%` for Moving Average, Fixed EMA, Median, One Euro, and Savitzky–Golay).

---

## 2. Three Strongest Advantages of LandmarkFlow

1. **Selective Action Routing (Zero Over-Smoothing on Clean Fast Motion):**
   Reliability-gated execution (`RETAIN / FILTER / REPAIR / FLAG`) protects healthy frames from gratuitous attenuation, preserving fast joint kinematics (`-3.8%` peak attenuation, `83.6%` real-video speed retention vs. `33%–44%` lag in blanket filters) and rejecting isolated spikes by **`60%–82%` MAE**.
2. **Anatomical Geometry Constraint & Uncertainty Abstention:**
   Unlike purely temporal 1D coordinate filters, ALRR couples cross-joint candidate generation (Candidate C via SciPy `least_squares` on 10 limb pairs—accounting for an **`11.4%` improvement in limb consistency** when ablating geometry `0.003940 -> 0.004390`) with dual boundary/duration safety guards (`FLAG` instead of hallucination on Frame 0 or `>0.2 s` gaps).
3. **Audit-Ready End-to-End Provenance & Derived Biomechanics:**
   Rather than outputting silent coordinate arrays, LandmarkFlow records per-point repair candidate residuals, reason codes (`LOW_METADATA`, `TEMPORAL_SPIKE`, `GEOMETRY_RESIDUAL`, `INSUFFICIENT_CONTEXT`), post-repair anatomical checks, 41 quality-propagated biomechanical features, and SHA-256 checksummed `.lfd` archives.

---

## 3. Regime Comparison: When ALRR vs. Conventional Methods Win

| Operating Regime | Stronger Choice | Measured Quantitative Evidence |
|---|---|---|
| **Sudden tracking glitches / isolated spikes** (`spikes`) | **LandmarkFlow ALRR** | `MAE = 0.000385` vs. `0.000963` (`median`, `+60.0%`), `0.001771` (`kalman`), `0.001964` (`MA`), `0.002155` (`SG`). |
| **Clean or intermittent fast athletic/gesture motion** (`rapid_movement_control`, real video speed) | **LandmarkFlow ALRR** | Clean rapid `MAE = 0.000078`, `VelRMSE = 0.0117` vs. `0.0252` (`median`), `0.0297` (`SG`), `0.2498` (`One Euro`, `43.8%` peak attenuation). |
| **Bounded short occlusion recovery** ($\le 0.2\text{ s}$) | **LandmarkFlow ALRR** | `Masked MAE = 0.001616` (`+20.1%` over best baseline `savitzky_golay` `0.002021`). |
| **Safety-critical analytics requiring abstention on long occlusion** ($> 0.2\text{ s}$) | **LandmarkFlow ALRR** | Explicitly `FLAG`s unrecoverable spans instead of fabricating mid-gap trajectories (`kalman` error grows `2.48×` from `0.1s -> 0.5s`: `0.002602 -> 0.006454`). |
| **Pervasive high-variance stationary Gaussian jitter** (`gaussian_noise`, `combined_true`) | **Moving Average / Median** | `Moving Avg` `MAE = 0.002737` (`-75.2%` better than ALRR `0.004794` on Gaussian noise); `Median` `MAE = 0.003555` vs. ALRR `0.005298` on `combined_true`. |
| **Hard real-time >100 FPS streaming or `100%` gap fill regardless of uncertainty** | **One Euro / Savitzky–Golay / Kalman** | `One Euro` (`1,636 FPS`), `Savitzky–Golay` (`959 FPS`), `Kalman` (`277 FPS`, `98.94%` recovery) vs. ALRR (`31.50 FPS`, `31.75 ms/frame`). |

---

## 4. Identified Limitations & Implementation Gaps

1. **Pervasive Gaussian Noise Under-Filtering (MAD Scale Inflation + High Confidence Metadata):**
   In `gaussian_noise` (`σ = 0.01–0.05 L_torso`), synthetic metadata `confidence` stays `0.95` while global MAD velocity/prediction scales adapt upward with the uniform noise floor. Consequently, ALRR leaves `66.4%` of points in `RETAIN` and only filters `31.2%`, trailing unconditional spatial-temporal averaging (`Moving Avg` `0.002737` vs. ALRR `0.004794`).
2. **Throughput Bottleneck (`~29–46 FPS` single-sequence algorithm speed):**
   Pure-Python frame/landmark iteration and per-point SciPy `least_squares` optimization (`Candidate C`) take `1.905 s` per `60`-frame sequence (`31.75 ms/frame`, `31.50 FPS`)—`~50×` slower than vectorized One Euro (`0.61 ms/frame`). Whole-pipeline API runs with feature computation + LFD/HTML/CSV serialization run at `13.95–15.26 FPS` (`benchmark_reference`/`rapid_motion_reference`) and `6.71–30.86 FPS` (`recorded_video`).
3. **Conservative Recovery Ceiling on Long Occlusions & Boundaries:**
   Because `max_interpolation_gap_s = 0.2 s` (`6 frames @ 30 FPS`) triggers abstention (`FLAG`) and edge frames (`t=0` or `t=T-1`) lack bracketing context (`INSUFFICIENT_CONTEXT`), ALRR achieves `87.83%` overall recovery coverage vs. `98.94%` for Kalman (`all_controlled`).
4. **Repository Bugs & Partially Implemented Items Found During Audit:**
   - **Built-in `create_mixed_corruption()` Bug ([`corruption.py`](../backend/landmarkflow/benchmark/corruption.py) L268–305):** Adding Gaussian noise marks every valid entry in `combined_mask`, causing `validity & ~combined_mask` to skip subsequent `random_masking`, `spikes`, `contiguous_gaps`, and `full_frame_loss` (producing identical errors to pure `gaussian_noise`). Documented and independently tested via `combined_true` without modifying core code.
   - **Zero Stationary Jitter Return Artifact ([`metrics.py`](../backend/landmarkflow/benchmark/metrics.py) L174–175):** `compute_jitter()` returns `0.0` whenever zero frame pairs fall below `0.005 units/s` (occurring under uniform `gaussian_noise` and `combined_true`).
   - **Ablation Caveats ([`runner.py`](../backend/landmarkflow/benchmark/runner.py) L107–118):** `alrr_no_adaptive_filter` fixes `alpha_min = alpha_max = 0.5` rather than bypassing EMA; `no_feature_quality_propagation` in `configs/default.json` is not yet wired into `BenchmarkRunner`.
   - **Post-Validation Tight Scale on Exact Synthetic Limbs:** On noiseless rigid synthetic sequences (`rapid_motion_reference.csv`), MAD limb length variance equals `0`, clamping `scale` to `1e-6`; minor adaptive EMA shifts triggered `58` post-validation limb flags despite `LimbDev = 0.000000`.
   - **MediaPipe / Protobuf Dependency Conflict & API Surface Gaps:** Global environment has `tensorflow==2.15.1` (`protobuf==3.20.3`), raising `AttributeError: GetMessageClass` on real video frames unless `protobuf>=4.25.5` is isolated (`PYTHONPATH`). Additionally, `video` upload in [`processing_service.py`](../backend/app/services/processing_service.py) processes only `image_normalized` (leaving `world` unrouted via REST), and writes the same `reliability` array to both `reliability_before` and `reliability_after` in `enhanced_landmarks.csv`.
   - **Synthetic Ground-Truth Scope:** Controlled ground truth rests on two `60`-frame synthetic trajectories rather than an external optical motion-capture corpus (e.g., Human3.6M / AMASS).

---

## 5. Assessment Against Research Objectives

The experimental evidence **partially but compellingly supports** LandmarkFlow's core hypothesis: *reliability-aware, hybrid temporal-geometric processing eliminates the over-smoothing vs. artifact-rejection tradeoff on clean kinematics (`+99%` clean accuracy vs. One Euro), isolated spikes (`+60%` vs. best baseline), and bounded short occlusions (`+20%` masked accuracy over best baseline), while providing transparent uncertainty flags and anatomical consistency (`+11.4%` limb consistency from Candidate C geometry)*. Conversely, under **ubiquitous stationary Gaussian noise** or **high-frame-rate >100 FPS latency budgets**, conventional uniform low-pass filters (`Moving Average`, `Median`, `One Euro`) remain stronger and more computationally efficient—pointing directly to adaptive noise-floor calibration and Cython/vectorized optimization as clear future work.
