# Slide 12: Results and Visualizations

## Slide Title
**Experimental Results: ALRR Quality Enhancement & Real-World Pose Recovery**

---

## Core Quantitative Bullets (Ready for Slide)
- **End-to-End Platform Verified:** `10` core Python modules, FastAPI async API, `13`-page React/3D UI, `.lfd` SHA-256 export (`48/48` pytest + `2/2` Vitest + `0` TS errors passing).
- **Controlled Accuracy (`42`-Run Original Suite):** ALRR achieved the **lowest overall MAE (`0.001617`)** and **lowest 3D Euclidean Error (`0.003244`)** with **`99.56%` coverage** (`Masked MAE = 0.003548` vs. `0.017193` raw).
- **Targeted Anomaly Repair & Safety Abstention (`61`-Run Extended Suite):**
  - **Spikes (`0.1–0.5 L_torso`):** Cuts overall MAE by **`+59.98%`** vs. best baseline (`0.000385` vs. `0.000963`), routing only corrupted joints (`5.4%` at `0.3`).
  - **Short Contiguous Gaps (`≤ 0.2 s`):** Achieves best **`Masked MAE = 0.001616`** (`+20.1%` over best baseline) while safely **`FLAG`-abstaining on `0.3–0.5 s` gaps** (`0%` fabricated mid-gap hallucination).
  - **Clean Rapid Motion:** Retains **`88.94%`** raw frames untouched -> **`MAE = 0.000078`**, **`LimbDev = 0.000000`**, and only **`-3.81%` peak speed attenuation**.
- **Real-World Video Evaluation (`140`-frame MP4 @ `10 FPS`, 4,620 records/stream, no MoCap GT):**
  - Detected **`2,956`** low-reliability observations in 2D (`mean reliability = 0.7056`) -> **`1,690 REPAIR` (`36.6%`)**, **`1,267 FILTER` (`27.4%`)**, **`1,630 RETAIN` (`35.3%`)**, **`33 FLAG` (`0.7%`)**.
  - Cut stationary jitter (`0.000342 → 0.000299`, **`-12.6%`**) and limb-length error (`0.0337 → 0.0324` in 2D; `0.0197 → 0.0184 m`, **`-6.5%`** in 3D world) while preserving **`83.6%`** of raw motion speed (`28.98–29.59 FPS` single-stream ALRR).
  - Generated **`41` derived biomechanical features** (`5,529` feature rows per video stream) with quality propagation and exported verified `.lfd` (`441.8 KB`) + CSV + HTML packages.

---

## Recommended Top 3 Visualizations for Slide 12
1. **Primary Figure — Raw vs. Enhanced 2D & 3D Skeleton Comparison ([`01_raw_vs_enhanced_2d_skeleton.png`](./visualizations/01_raw_vs_enhanced_2d_skeleton.png) & [`02_raw_vs_enhanced_3d_skeleton.png`](./visualizations/02_raw_vs_enhanced_3d_skeleton.png)):**
   Visual proof showing `6` missing landmarks recovered at `synthetic_landmarks.csv` Frame 20 in 2D and noisy 3D world torso/limb geometry stabilized on real video Frame 1.
2. **Quality & Trajectory Evidence — Reliability Heatmap or X/Y/Z Trajectories ([`04_reliability_heatmap.png`](./visualizations/04_reliability_heatmap.png) or [`03_xyz_trajectories.png`](./visualizations/03_xyz_trajectories.png)):**
   Demonstrates the `33 × 140` multi-signal reliability diagnostics across upper vs. lower-body landmarks on `recorded_video_image_normalized` and smooth outlier suppression along `right_ankle` trajectories.
3. **Selectivity Insight — ALRR Action Distribution ([`13_alrr_action_distribution.png`](./visualizations/13_alrr_action_distribution.png)) or Missing Landmarks Before/After ([`05_missing_landmarks_before_after.png`](./visualizations/05_missing_landmarks_before_after.png)):**
   Explains *how* ALRR works differently across clean kinematics (`88.9% RETAIN`) vs. noisy video (`36.6% REPAIR`) and bounded occlusion (`33/33` missing in Frame 0 intentionally `FLAG`ged).

*UI Demo Backup:* Live app screenshots [`03_comparison_studio.png`](./screenshots/03_comparison_studio.png) and [`04_quality_analyzer.png`](./screenshots/04_quality_analyzer.png) can be overlaid as a compact software callout.

---

## Speaker Notes
- Emphasize the distinction between **controlled reference testing** (where ground truth allows exact MAE/RMSE calculation) and **unlabelled real-world MediaPipe video** (where reference errors are reported honestly as `N/A`, and quality is tracked via jitter reduction, limb-length deviation in pixels/meters, speed retention, and flagged uncertainty).
- Highlight that Frame 0 in `recorded_video.mp4` (`33` completely undetected landmarks) remains intentionally `FLAG`ged rather than extrapolated backward from thin air.
