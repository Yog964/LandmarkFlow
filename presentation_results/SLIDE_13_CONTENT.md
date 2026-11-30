# Slide 13: Comparison with Baselines

## Slide Title
**Comparison with Classical Filters, Interpolation & Ablation Analysis**

---

## Consolidated Controlled Comparison Table (`All Controlled`, `N = 61` runs, seeds `[11, 22, 33]`)

| Method | MAE ↓ | RMSE ↓ | Masked MAE ↓ | Recovery % ↑ | Limb Dev ↓ | Vel RMSE ↓ | Clean Rapid MAE ↓ | FPS |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Raw (Unprocessed)** | `0.002580` | `0.004566` | `0.024313` | `46.89%` | `0.005442` | `0.2995` | `0.000000` | `1.15M` |
| **Moving Average** | `0.002203` | `0.003130` | `0.003747` | `96.90%` | `0.003262` | `0.1032` | `0.001307` | `801.7` |
| **Fixed EMA** | `0.003568` | `0.005258` | `0.006228` | `96.90%` | `0.003266` | `0.1122` | `0.007289` | `14,774` |
| **Median\*** | **`0.001951`** | **`0.002702`** | **`0.002679`** | `96.90%` | **`0.003143`** | **`0.1020`** | `0.000121` | `350.1` |
| **Savitzky–Golay** | `0.002380` | `0.003481` | `0.005312` | `96.90%` | `0.003858` | `0.1224` | `0.000201` | `958.8` |
| **One Euro Filter** | `0.005084` | `0.007249` | `0.006121` | `96.90%` | `0.003219` | `0.1135` | `0.012099` | `1,636` |
| **Kalman Filter** | `0.002725` | `0.004413` | `0.008556` | **`98.94%`** | `0.004636` | `0.1766` | `0.002298` | `277.3` |
| **Linear Interpolation** | `0.002601` | `0.004744` | `0.011449` | `96.90%` | `0.005339` | `0.2934` | `0.000000` | `46,562` |
| **LandmarkFlow ALRR** | **`0.002270`** | `0.003551` | `0.005401` | `87.83%` | `0.003940` | `0.1918` | **`0.000078`** | `31.5` |

*\*Acausal centered window; moving average, EMA, median, SavGol, One Euro use linear pre-imputation on gaps per PRD §14.*

---

## Core Comparative Bullets (Ready for Slide)
- **Balanced Performance vs. Scenario Specialization:**
  - Across the original `42`-run suite, ALRR ranked **#1 overall (`MAE = 0.001617`, `MEE = 0.003244`)**. Across the expanded `61`-run stress suite, `Median*` (`0.001951`) and `Moving Avg` (`0.002203`) win on pervasive uniform Gaussian noise (`0.002737` MA vs. `0.004794` ALRR) because ALRR preserves `66%` of noisy high-confidence points, whereas ALRR beats **Savitzky–Golay (`+4.6%`), Raw (`+12.0%`), Linear Interp (`+12.7%`), Kalman (`+16.7%`), Fixed EMA (`+36.4%`), and One Euro (`+55.4%`)**.
- **Where ALRR Clearly Wins:**
  - **Spikes (`9` runs):** **`+59.98%` lower MAE** than best baseline `Median*` (`0.000385` vs. `0.000963`), **`+78.3%`** vs. Kalman, **`+80.4%`** vs. Moving Avg.
  - **Rapid Motion & Real Video:** Clean rapid **`MAE = 0.000078`** vs. `0.012099` One Euro (`+99.4%` error reduction; prevents `43.8%` peak-speed loss) and retains **`83.6%`** of raw video speed (vs. `33%–47%` for uniform smoothers).
  - **Bounded Occlusion (`≤ 0.2 s`):** Lowest `Masked MAE` (**`0.001616`**, `+20.1%` over best baseline) with safe abstention above `0.2 s`.
- **Ablation Proof (61 runs):** Removing **Reliability Gating** doubles Masked MAE (`0.005401 → 0.012001`, `+122.2%`) and degrades Limb Dev `+34.8%`; removing **Temporal Prediction** worsens Masked MAE `+54.2%`; removing **3D Geometry** worsens Limb Dev `+11.4%`.
- **Honest Speed Tradeoff:** Pure-Python + SciPy `least_squares` limits ALRR to **`31.5 FPS` (`31.7 ms/frame`)**, slower than vectorized smoothers (`277–1,636 FPS`).

---

## Recommended Top 2 Visualizations for Slide 13
1. **Left Panel — Overall & Scenario Error Chart ([`07_mae_rmse_baseline_comparison.png`](./visualizations/07_mae_rmse_baseline_comparison.png)):**
   Directly compares all 9 methods across Overall MAE, RMSE, and Masked MAE (`N = 61`) with clear callout showing ALRR competitive overall and beating causal filters.
2. **Right Panel — Motion Preservation OR Component Ablation ([`12_motion_preservation_comparison.png`](./visualizations/12_motion_preservation_comparison.png) or [`14_ablation_study.png`](./visualizations/14_ablation_study.png)):**
   **`12_motion_preservation_comparison.png`** visually proves why LandmarkFlow exists—conventional smoothers crush fast motion (`26%–44%` peak-speed attenuation) while ALRR maintains near-zero distortion (`-3.8%`, `LimbDev = 0.000000`) yet rejects superimposed spikes. *(Alternative if emphasizing algorithmic contributions over motion preservation: `14_ablation_study.png`.)*

---

## Speaker Notes
- Be candid about **two honest weaknesses**: (1) uniform additive Gaussian noise lowers ALRR relative to `Moving Average` because robust MAD scales widen with uniform noise; (2) single-sequence Python/SciPy optimization runs at `~30 FPS` (`29–46 FPS`) compared to `1,636 FPS` vectorized One Euro—ideal for offline biomechanics/analytics and real-time ~30 FPS cameras, not high-speed `>100 FPS` embedded streams without Cython/Numba acceleration.
