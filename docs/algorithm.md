# LandmarkFlow Algorithm Documentation

## Overview

LandmarkFlow implements the **ALRR** (Assess → Label → Reconstruct → Refine) pipeline for automated spatiotemporal landmark quality assessment and repair.

---

## 1. Quality Signal Computation (FR06)

Four independent quality signals evaluate each landmark observation, producing a composite reliability score $R \in [0, 1]$.

### 1.1 Confidence Signal ($C$)

Derived from tracker-provided metadata (visibility, presence scores):

$$C_{t,j} = \frac{1}{|M|} \sum_{m \in M} m_{t,j}$$

Where $M$ is the set of metadata fields. If no metadata is available, $C$ is marked unavailable and its weight is redistributed.

### 1.2 Temporal Signal ($T$)

Measures temporal smoothness using rolling median residuals:

$$\tilde{x}_{t,j} = \text{median}(\{x_{s,j} : |s - t| \leq w/2, \text{valid}(s,j)\})$$

$$r_{t,j} = \|x_{t,j} - \tilde{x}_{t,j}\|_2$$

$$T_{t,j} = \max\left(0, 1 - \frac{r_{t,j}}{k \cdot \text{MAD}(r_j) + \epsilon}\right)$$

Where $w$ is the window size (default 11), $k = 3$ is the MAD scale factor, and $\epsilon$ is a small floor to prevent division by zero.

### 1.3 Geometry Signal ($G$)

Evaluates limb length consistency against robust reference lengths:

$$L_{t,p} = \|x_{t,a} - x_{t,b}\|_2 \quad \text{for limb pair } p = (a, b)$$

$$\hat{L}_p = \text{robust median of } L_{:,p}$$

$$G_{t,j} = \max\left(0, 1 - \frac{1}{|P_j|} \sum_{p \in P_j} \frac{|L_{t,p} - \hat{L}_p|}{\sigma_p + \epsilon}\right)$$

Where $P_j$ is the set of limb pairs involving landmark $j$, and $\sigma_p$ is the robust scale (IQR) for pair $p$.

### 1.4 Motion Prediction Signal ($M$)

Evaluates how well a constant-velocity model predicts the observation:

$$\hat{x}_{t,j} = x_{t-1,j} + v_{t-1,j} \cdot \Delta t$$

$$v_{t-1,j} = \frac{x_{t-1,j} - x_{t-2,j}}{\Delta t_{t-2 \to t-1}}$$

$$M_{t,j} = \max\left(0, 1 - \frac{\|x_{t,j} - \hat{x}_{t,j}\|_2}{\text{scale} + \epsilon}\right)$$

Requires 2+ prior valid observations. Unavailable otherwise.

### 1.5 Composite Reliability ($R$)

Weighted average with dynamic redistribution for unavailable signals:

$$R_{t,j} = \sum_{s \in \{C, T, G, M\}} w'_s \cdot s_{t,j}$$

Where $w'_s$ are the normalized weights after removing unavailable signals. Default weights: $w_C = w_T = w_G = w_M = 0.25$.

---

## 2. ALRR Decision Engine (FR07)

Threshold-based action assignment combined with anomaly checks and coherent motion verification:

| Condition | Action |
|-----------|--------|
| Missing / Non-finite coordinates, bounded gap ($\leq 0.2\text{ s}$) | **REPAIR** |
| Missing / Non-finite coordinates, gap $> 0.2\text{ s}$ | **FLAG** (`INSUFFICIENT_CONTEXT`) |
| Valid & $R_{t,j} \geq \tau_{high}$ (default 0.8), no unconfirmed spike | **RETAIN** |
| Valid & $\tau_{low} \leq R_{t,j} < \tau_{high}$ (default 0.4), geometry residual / low metadata | **REPAIR** |
| Valid & $\tau_{low} \leq R_{t,j} < \tau_{high}$, temporal jitter | **FILTER** |
| Valid & $R_{t,j} < \tau_{low}$ | **REPAIR** (or **FLAG** if unbracketed) |
| All signals unavailable ($R_{t,j}$ unknown) | **FLAG** (`INSUFFICIENT_CONTEXT`) |

### Coherent Motion Preservation

If a valid landmark exhibits a `TEMPORAL_SPIKE` while connected reliable skeleton neighbors have normalized coherent motion $m_{t,j} > 0.5$, genuine rapid movement is preserved rather than smoothed away (`COHERENT_MOTION`).

---

## 3. Reconstruction Candidates (FR08)

Three candidate reconstructions are generated for each point requiring REPAIR or FLAG:

### 3.1 Candidate A — Temporal Interpolation

Timestamp-weighted linear interpolation between the nearest valid observations before and after the gap:

$$\hat{x}_A = x_{prev} + \frac{t - t_{prev}}{t_{next} - t_{prev}} \cdot (x_{next} - x_{prev})$$

Requires at least one valid point on each side of the gap.

### 3.2 Candidate B — Constant-Velocity Prediction

$$\hat{x}_B = x_{t-1} + v_{t-1} \cdot (t - t_{t-1})$$

Requires 2+ prior valid observations for velocity estimation. Bounded by a maximum prediction horizon (default 100ms).

### 3.3 Candidate C — Geometry-Assisted Optimization

Solves a nonlinear least-squares problem using `scipy.optimize.least_squares` with `soft_l1` loss:

$$\min_{x} \left[ \lambda_T \|x - \hat{x}_A\|^2 + \lambda_G \sum_{p \in P_j} \left(\|x - x_{neighbor}\| - \hat{L}_p\right)^2 + \lambda_O \|x - x_{obs}\|^2 \right]$$

Initialized from Candidate A (if available) or the observation itself.

### 3.4 Candidate Selection

- Compute residual for each candidate: $r_c = \|x_c - x_{ref}\|$ (using temporal or geometry check)
- Select candidate with lowest residual
- **Abstention**: If the best residual exceeds `abstention_residual` (default 0.15), the repair is rejected and the point is marked as imputed with high uncertainty

---

## 4. Adaptive EMA Filter (FR09)

Motion-aware Exponential Moving Average applied selectively to points assigned `Action.FILTER`:

$$S_t = \alpha_t \cdot X_t + (1 - \alpha_t) \cdot S_{t-1}$$

The smoothing factor adapts linearly to normalized coherent motion $m_t \in [0, 1]$ from connected reliable joints:

$$\alpha_t = \text{clip}\left(\alpha_{\min} + (\alpha_{\max} - \alpha_{\min}) \cdot m_t,\ \alpha_{\min},\ \alpha_{\max}\right)$$

Where defaults are $\alpha_{\min} = 0.2$ and $\alpha_{\max} = 0.9$.

**Gap Reset**: If elapsed time since the previous valid observation exceeds `gap_reset_seconds` (default $0.5\text{ s}$), filter state resets to the current observation to prevent stale lag.

---

## 5. Feature Engineering (FR11)

41 quality-aware features are computed from enhanced coordinates using exact millisecond timestamps converted to elapsed seconds ($\Delta t = (t_k - t_{k-1}) / 1000$):

### 5.1 Primitive Functions

| Function | Formula | Unit |
|----------|---------|------|
| **Distance** | $d = \|p_a - p_b\|_2$ | `coordinate_units` |
| **Angle** | $\theta = \arccos\left(\text{clip}\left(\frac{(p_a - p_b) \cdot (p_c - p_b)}{\|p_a - p_b\| \|p_c - p_b\|}, -1, 1\right)\right)$ | `radians` |
| **Velocity (Speed)** | $v_t = \frac{\|p_t - p_{t-1}\|_2}{\Delta t}$ | `coord_units/s` |
| **Acceleration** | $a_t = \frac{\|v_t - v_{t-1}\|_2}{\Delta t}$ | `coord_units/s²` |
| **Jerk** | $j_t = \frac{\|a_t - a_{t-1}\|_2}{\Delta t}$ | `coord_units/s³` |

### 5.2 Feature Catalog (41 features)

| Category | Count | Features |
|----------|-------|----------|
| Joint Angles | 8 | `left/right_elbow_angle`, `left/right_knee_angle`, `left/right_shoulder_angle`, `left/right_hip_angle` |
| Distances | 10 | `left/right_upper_arm`, `left/right_forearm`, `left/right_thigh`, `left/right_shin`, `shoulder_width`, `hip_width` |
| Derivatives (Vel / Accel / Jerk) | 15 | Velocity, acceleration, and jerk for 5 key joints: `left_wrist`, `right_wrist`, `left_ankle`, `right_ankle`, `nose` |
| Sequence Aggregates | 2 | `movement_intensity`, `stationary_jitter` |
| Bilateral Symmetry Ratios | 6 | `symmetry_11_12`, `symmetry_13_14`, `symmetry_15_16`, `symmetry_23_24`, `symmetry_25_26`, `symmetry_27_28` |

### 5.3 Quality Propagation

Each feature inherits conservative reliability as the minimum across its dependency landmarks (`compute_feature_reliability`), propagates `is_imputed` whenever any dependency was repaired, and emits `NaN` rather than filling missing inputs.
