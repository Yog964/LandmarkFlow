# LandmarkFlow Evaluation Metric Definitions & Protocols

**Source Implementation:** [`backend/landmarkflow/benchmark/metrics.py`](../backend/landmarkflow/benchmark/metrics.py) & [`backend/landmarkflow/benchmark/runner.py`](../backend/landmarkflow/benchmark/runner.py)  
**Benchmark Design Reference:** [`PRD.md`](../PRD.md) (§14 Evaluation Protocol)

---

## 1. Coordinate Systems & Units

LandmarkFlow supports three canonical coordinate representations defined in [`constants.py`](../backend/landmarkflow/constants.py):

| Space Identifier | Axis Semantics & Units | Where Used |
|---|---|---|
| `image_normalized` | $(x, y) \in [0, 1]^2$ normalized by image width/height (with $y$ downward); $z$ is MediaPipe-normalized relative hip-midpoint depth (comparable scale to $x$, **dimensionless normalized image units**). | All controlled reference benchmarks (`benchmark_reference.csv`, `rapid_motion_reference.csv`), `synthetic_landmarks.csv`, and MediaPipe 2D+z `recorded_video_image_normalized`. |
| `world` | Real-world metric coordinates $(X, Y, Z)$ in **meters (`m`)** centered at hip midpoint (`recorded_video_world`). | Real-world MediaPipe 3D world stream extraction (`video_adapter.py`). |
| `pixel` | Supported in schema (`image_width`, `image_height`), convertible to/from normalized coords; not used in the current benchmark corpus. | Optional ingestion adapter schema. |

Unless explicitly labeled `m` (meters, `recorded_video_world`), all spatial errors, jitter, and limb deviations reported in this evaluation are in **`image_normalized` units**, and speeds/velocity RMSEs are in **`image_normalized` units per second (`units/s`)**. Corruption noise $\sigma$ and outlier spike magnitudes are scaled relative to each sequence's median torso length $L_{\text{torso}}$ (mean of left and right shoulder-to-hip distances `(11,23)` and `(12,24)`).

---

## 2. Evaluation Conditions & Shared Baseline Policies

1. **Matched Valid Coordinate Mask (`common_mask`):**
   Following `compute_all_metrics()` (`metrics.py`), coordinate accuracy (`MAE`, `RMSE`, `Euclidean Error`, `Motion Preservation`) is evaluated strictly on the intersection mask
   $$M_{\text{common}}(t, l) = \text{finite}(\mathbf{p}^{\text{ref}}_{t,l}) \land \text{finite}(\mathbf{p}^{\text{est}}_{t,l}).$$
   **Important interpretation note:** Because `raw` leaves masked/occluded landmarks as `NaN`, in pure missingness scenarios (`random_masking`, `contiguous_gaps`, `full_frame_loss`) `raw` is scored only on uncorrupted frames ($M_{\text{common}}$ excludes all `NaN` entries), yielding `MAE = 0.0` alongside `0.0%` recovery coverage. Therefore, `MAE` must always be read alongside **Coverage**, **Recovery Rate**, and **Unresolved Rate**.

2. **Shared Imputation Policy for Non-Imputing Filters (PRD §14):**
   Pure temporal smoothers (`moving_average`, `fixed_ema`, `median`, `savitzky_golay`, `one_euro`) do not reconstruct missing (`NaN`) gaps natively. To compare filtering and reconstruction performance under identical input sequences (`runner.py`), missing frames for those five baselines are first pre-imputed via `linear_interpolation` (internal/bounded gaps; boundary `NaN`s remain unrecovered) before temporal filtering. Native end-to-end methods (`raw`, `kalman`, `linear_interpolation`, `alrr`, and `alrr_*` ablations) process the raw corrupted input directly. Because of linear pre-imputation, edge frames `t=0` or `t=T-1` remain `NaN` across interpolation-based baselines (~3.1% unresolved in `random_masking`, ~14.0% across `contiguous_gaps`), whereas `kalman` forward-propagates velocity across boundary gaps (~1.1% overall unresolved) and `alrr` explicitly `FLAG`s any gap exceeding `max_interpolation_gap_s = 0.2 s` or lacking valid neighbor context (`abstain_on_underconstrained = True`).

3. **Reproducibility & Sample Sizes:**
   All controlled benchmarks use deterministic NumPy seeds `[11, 22, 33]` across $61$ total runs ($42$ original PR suite runs + $3$ extended `0.5 s` `contiguous_gaps` + $9$ genuine multi-artifact `combined_true` + $1$ uncorrupted `rapid_movement_control` + $6$ `rapid_movement_corrupted`).

4. **Controlled vs. Real-World Protocol:**
   - **Controlled Reference Evaluation:** Ground-truth coordinates $\mathbf{p}^{\text{ref}}$ are known; full error and dynamics metrics (`MAE`, `RMSE`, `Masked MAE`, `Velocity RMSE`, `Peak Speed Attenuation`) are computable.
   - **Real-World Video Evaluation (`recorded_video.mp4`):** No independent motion-capture ground truth exists. Therefore reference-dependent metrics (`MAE`, `RMSE`, `Masked MAE`, `Velocity RMSE`, `Peak Speed Attenuation`) are reported strictly as **`N/A`** (never `0`). Evaluation relies on **reference-free geometric/temporal quality indicators**: `Coverage Before/After`, `Limb-Length Deviation` (self-referenced against median frame limb lengths), `Stationary Jitter`, `Mean Speed / Speed Retention vs. Raw`, `Latency`, `Throughput (FPS)`, and ALRR action breakdown.

---

## 3. Metric Mathematical Definitions

Let $T$ be the number of frames, $L = 33$ be the number of pose landmarks, $\mathbf{p}^{\text{ref}}_{t,l} = (x^{\text{ref}}_{t,l}, y^{\text{ref}}_{t,l}, z^{\text{ref}}_{t,l}) \in \mathbb{R}^3$ be the ground truth, $\mathbf{p}^{\text{est}}_{t,l}$ be the method output, and $V^{\text{est}}_{t,l} \in \{\text{True}, \text{False}\}$ denote finite output validity.

### 3.1 Coordinate Accuracy Metrics

1. **Per-Axis & Overall Mean Absolute Error (`MAE`):**
   $$\text{MAE}_a = \frac{1}{|M_{\text{common}}|} \sum_{(t,l)\in M_{\text{common}}} \left| p^{\text{ref}}_{t,l,a} - p^{\text{est}}_{t,l,a} \right|, \quad a \in \{x, y, z\}$$
   $$\text{MAE}_{\text{overall}} = \frac{1}{3|M_{\text{common}}|} \sum_{(t,l)\in M_{\text{common}}} \sum_{a \in \{x,y,z\}} \left| p^{\text{ref}}_{t,l,a} - p^{\text{est}}_{t,l,a} \right|$$
   - Units: `image_normalized` coordinates. Lower is better.

2. **Per-Axis & Overall Root Mean Squared Error (`RMSE`):**
   $$\text{RMSE}_{\text{overall}} = \sqrt{\frac{1}{3|M_{\text{common}}|} \sum_{(t,l)\in M_{\text{common}}} \sum_{a \in \{x,y,z\}} \left( p^{\text{ref}}_{t,l,a} - p^{\text{est}}_{t,l,a} \right)^2}$$
   - Units: `image_normalized` coordinates. Sensitive to residual spikes/outliers; lower is better.

3. **Mean / Median / Max 3D Euclidean Error (`MEE`):**
   $$e_{t,l} = \left\| \mathbf{p}^{\text{ref}}_{t,l} - \mathbf{p}^{\text{est}}_{t,l} \right\|_2, \quad \text{MEE} = \frac{1}{|M_{\text{common}}|} \sum_{(t,l)\in M_{\text{common}}} e_{t,l}$$
   - Units: 3D Euclidean distance in `image_normalized` space. Approximately $\approx 2 \times \text{MAE}_{\text{overall}}$ on isotropic error.

### 3.2 Missing / Corrupted Landmark Recovery Metrics

Let $C_{t,l} \in \{\text{True}, \text{False}\}$ denote `corruption_mask` (points modified or masked by the corruption injector).

4. **Masked / Reconstruction Error (`Masked MAE`, `Masked RMSE`, `Masked Euclidean Error`):**
   Same error formulas as §3.1, restricted to the corrupted-and-recovered subset:
   $$M_{\text{masked}} = C \land M_{\text{common}}$$
   - Evaluates error **only** on points targeted by noise, spikes, or missingness (preventing clean landmarks from diluting error). Undefined (`NaN` / `N/A`) if $|M_{\text{masked}}| = 0$ (e.g., when a method like ALRR abstains on all `> 0.2 s` gaps, or uncorrupted controls).

5. **Missing-Landmark Recovery Rate (`recovery_coverage`):**
   $$\text{RecoveryRate} = \frac{\sum_{t,l} \mathbb{I}(C_{t,l} \land V^{\text{est}}_{t,l})}{\sum_{t,l} \mathbb{I}(C_{t,l})}$$
   - Dimensionless ratio in $[0, 1]$ (often expressed as `%`). Notice: on additive/value corruptions (`gaussian_noise`, `spikes`, `rapid_movement_corrupted`) where coordinates remain finite, $V^{\text{est}}$ is `True` for all methods (`100%`). It differentiates imputation vs. abstention specifically on masking/gap/combined scenarios.

6. **Unrecovered Landmark Rate (`unresolved_rate`):**
   $$\text{UnresolvedRate} = 1 - \text{RecoveryRate} = \frac{\sum_{t,l} \mathbb{I}(C_{t,l} \land \neg V^{\text{est}}_{t,l})}{\sum_{t,l} \mathbb{I}(C_{t,l})}$$

7. **Sequence Coverage (`coverage`):**
   $$\text{Coverage} = \frac{1}{T \cdot L} \sum_{t=0}^{T-1}\sum_{l=0}^{L-1} \mathbb{I}(V^{\text{est}}_{t,l})$$

### 3.3 Temporal Smoothness & Dynamics Preservation Metrics

Let $\Delta t_t = (t_{\text{ms}}[t] - t_{\text{ms}}[t-1]) / 1000.0$ (seconds) for $t \ge 1$, and inter-frame Euclidean speed
$$v_{t,l} = \frac{\left\|\mathbf{p}_{t,l} - \mathbf{p}_{t-1,l}\right\|_2}{\Delta t_t}.$$

8. **Stationary Temporal Jitter (`jitter`):**
   Collect squared displacements $d_{t,l}^2 = \|\mathbf{p}^{\text{est}}_{t,l} - \mathbf{p}^{\text{est}}_{t-1,l}\|_2^2$ over consecutive valid pairs $(t-1, t)$ where estimated speed satisfies $v^{\text{est}}_{t,l} < v_{\text{stat}}$ (`stationary_speed_threshold = 0.005` units/s):
   $$\text{Jitter} = \sqrt{\frac{1}{|S_{\text{stat}}|} \sum_{(t,l)\in S_{\text{stat}}} d_{t,l}^2}.$$
   - **Implementation Caveat (`metrics.py` L174-175):** If $S_{\text{stat}} = \emptyset$ (common under continuous uniform `gaussian_noise` where frame-to-frame noise jumps keep apparent speeds above `0.005`), `compute_jitter()` returns `0.0`. Therefore, controlled jitter comparisons exclude uniform Gaussian-noise runs and report jitter on low-noise/gap/spike/control runs plus real-world video.

9. **Velocity RMSE (`velocity_rmse`):**
   Across all valid consecutive pairs $(t-1, t)$ in $M_{\text{common}}$:
   $$\text{VelocityRMSE} = \sqrt{\text{mean}\left[\left(v^{\text{ref}}_{t,l} - v^{\text{est}}_{t,l}\right)^2\right]}.$$
   - Units: `units/s`. Measures how faithfully a method preserves true inter-frame human motion velocity without over-damping or noise differentiation.

10. **Peak Speed Attenuation (`peak_speed_attenuation`):**
    $$\text{PeakAtten} = \frac{v^{\text{ref}}_{\max} - v^{\text{est}}_{\max}}{\max(v^{\text{ref}}_{\max}, 10^{-9})}.$$
    - Dimensionless ratio (reported in `%` as `100 × PeakAtten`). Positive values mean **over-smoothing / peak motion loss** (e.g., `One Euro` $= +43.8\%$ on clean rapid movement); negative values indicate **noise/spike velocity inflation** relative to reference peak velocity; $0\%$ is ideal preservation.

11. **Mean Speed & Speed Retention (Real-World Video Auxiliary Metric):**
    On unlabelled real video, we compute mean speed $\bar{v}^{\text{est}}$ across valid consecutive frames and **Speed Retention vs. Raw** $= \bar{v}^{\text{est}} / \bar{v}^{\text{raw}} \times 100\%$, quantifying motion damping without ground truth.

### 3.4 Anatomical Geometry Consistency Metric

12. **Bone-Length / Limb-Length Deviation (`limb_deviation`):**
    Over the 10 `STABLE_LIMB_PAIRS` in [`constants.py`](../backend/landmarkflow/constants.py) (upper/lower arms, thighs, shins, shoulders, hips), compute reference segment length $L^{\text{ref}}_c$ as the median valid length across the clean reference sequence (or across the sequence itself on real-world video), then average absolute frame-wise deviation:
    $$\text{LimbDev} = \text{mean}_{c, t : V_{t,a}\land V_{t,b}} \left| \left\|\mathbf{p}^{\text{est}}_{t,a} - \mathbf{p}^{\text{est}}_{t,b}\right\|_2 - L^{\text{ref}}_c \right|.$$
    - Units: `image_normalized` (controlled & 2D real video) or `meters` (`recorded_video_world`). Lower is better.

### 3.5 Runtime Performance Metrics

13. **Processing Latency (`latency_seq_s`, `latency_ms_per_frame`):**
    Wall-clock execution time measured via `time.perf_counter()` per sequence (`60` frames controlled; `140` frames real video) and normalized per frame:
    $$\text{Latency}_{\text{ms/frame}} = \frac{\text{latency\_seq\_s}}{T} \times 1000.$$

14. **Throughput (`throughput_fps`):**
    $$\text{FPS} = \frac{T}{\text{latency\_seq\_s}}.$$
    - **Note:** Python library benchmark timing measures pure algorithm execution on in-memory NumPy arrays (`runner.py`), whereas API pipeline audit latency in `DATASET_STATISTICS.csv` includes CSV parsing, validation, feature extraction (41 features × 12 frames), LFD/HTML/CSV generation, and disk serialization.

15. **Improvement Over Strongest Applicable Baseline:**
    For lower-is-better error metrics $E$:
    $$\text{Improvement \%} = \frac{E_{\text{best baseline}} - E_{\text{ALRR}}}{E_{\text{best baseline}}} \times 100\%.$$
    We report comparisons honestly both overall and **per scenario**, distinguishing all 8 baselines (including non-real-time acausal centered `median`) and causal/interpolation baselines.
