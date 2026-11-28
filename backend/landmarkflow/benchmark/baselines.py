"""Conventional baseline filtering and interpolation methods.

Implements PRD §14: moving average, fixed EMA, median filter,
Savitzky-Golay, One Euro, Kalman, and linear interpolation.
Each handles NaN gaps and returns filtered coords with NaN where unsupported.
"""

from __future__ import annotations

from typing import Any

import numpy as np
from numpy.typing import NDArray
from scipy.signal import savgol_filter
from scipy.ndimage import median_filter as _scipy_median_filter

from landmarkflow.constants import NUM_LANDMARKS


def _apply_per_landmark(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    fn,
    **kwargs,
) -> NDArray[np.floating[Any]]:
    """Apply a filtering function per-landmark, per-axis."""
    T, L, D = coords.shape
    result = coords.copy()
    for lm in range(L):
        for d in range(D):
            series = coords[:, lm, d].copy()
            valid = validity[:, lm].copy()
            filtered = fn(series, valid, **kwargs)
            result[:, lm, d] = filtered
    return result


def moving_average(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    window: int = 5,
) -> NDArray[np.floating[Any]]:
    """Simple moving average filter.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    validity : ndarray [T, 33]
    window : int

    Returns
    -------
    ndarray [T, 33, 3]
    """
    def _ma(series, valid, window=window):
        result = series.copy()
        half = window // 2
        for t in range(len(series)):
            if not valid[t]:
                continue
            start = max(0, t - half)
            end = min(len(series), t + half + 1)
            vals = series[start:end]
            mask = valid[start:end]
            if np.any(mask):
                result[t] = np.mean(vals[mask])
        return result

    return _apply_per_landmark(coords, validity, _ma)


def fixed_ema(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    alpha: float = 0.3,
) -> NDArray[np.floating[Any]]:
    """Fixed exponential moving average.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    validity : ndarray [T, 33]
    alpha : float — smoothing factor (0 = max smooth, 1 = no smooth)

    Returns
    -------
    ndarray [T, 33, 3]
    """
    def _ema(series, valid, alpha=alpha):
        result = series.copy()
        state = None
        for t in range(len(series)):
            if not valid[t]:
                continue
            if state is None:
                state = series[t]
            else:
                state = alpha * series[t] + (1 - alpha) * state
            result[t] = state
        return result

    return _apply_per_landmark(coords, validity, _ema)


def median_filter(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    window: int = 5,
) -> NDArray[np.floating[Any]]:
    """Median filter.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    validity : ndarray [T, 33]
    window : int

    Returns
    -------
    ndarray [T, 33, 3]
    """
    def _med(series, valid, window=window):
        result = series.copy()
        half = window // 2
        for t in range(len(series)):
            if not valid[t]:
                continue
            start = max(0, t - half)
            end = min(len(series), t + half + 1)
            vals = series[start:end]
            mask = valid[start:end]
            if np.any(mask):
                result[t] = np.median(vals[mask])
        return result

    return _apply_per_landmark(coords, validity, _med)


def savitzky_golay(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    window: int = 7,
    polyorder: int = 3,
) -> NDArray[np.floating[Any]]:
    """Savitzky-Golay filter.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    validity : ndarray [T, 33]
    window : int — must be odd
    polyorder : int

    Returns
    -------
    ndarray [T, 33, 3]
    """
    if window % 2 == 0:
        window += 1

    result = coords.copy()
    T, L, D = coords.shape

    for lm in range(L):
        for d in range(D):
            series = coords[:, lm, d].copy()
            valid = validity[:, lm]

            # Find contiguous valid segments
            valid_idx = np.where(valid)[0]
            if len(valid_idx) < window:
                continue

            # Apply to valid segments
            # Simple: interpolate gaps, filter, then restore NaNs
            interp = series.copy()
            invalid = ~valid
            if np.any(invalid) and np.any(valid):
                interp[invalid] = np.interp(
                    np.where(invalid)[0],
                    np.where(valid)[0],
                    series[valid],
                )

            w = min(window, len(interp))
            if w % 2 == 0:
                w -= 1
            if w < polyorder + 2:
                continue

            try:
                filtered = savgol_filter(interp, w, polyorder)
                result[:, lm, d] = np.where(valid, filtered, series)
            except Exception:
                pass

    return result


def one_euro_filter(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    min_cutoff: float = 1.0,
    beta: float = 0.007,
    d_cutoff: float = 1.0,
) -> NDArray[np.floating[Any]]:
    """One Euro filter — low-pass with speed-dependent cutoff.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    timestamps : ndarray [T] in ms
    validity : ndarray [T, 33]
    min_cutoff : float
    beta : float
    d_cutoff : float

    Returns
    -------
    ndarray [T, 33, 3]
    """
    result = coords.copy()
    T, L, D = coords.shape

    def _alpha(cutoff: float, dt: float) -> float:
        tau = 1.0 / (2.0 * np.pi * cutoff)
        return 1.0 / (1.0 + tau / max(dt, 1e-9))

    for lm in range(L):
        prev_x = None
        prev_dx = None
        prev_t = None

        for t in range(T):
            if not validity[t, lm]:
                continue

            x = coords[t, lm].copy()

            if prev_x is None:
                prev_x = x.copy()
                prev_dx = np.zeros(D)
                prev_t = timestamps[t]
                continue

            dt = max((timestamps[t] - prev_t) / 1000.0, 1e-6)

            # Derivative
            dx = (x - prev_x) / dt
            a_d = _alpha(d_cutoff, dt)
            dx_hat = a_d * dx + (1 - a_d) * prev_dx

            # Speed-dependent cutoff
            speed = np.linalg.norm(dx_hat)
            cutoff = min_cutoff + beta * speed

            a_x = _alpha(cutoff, dt)
            x_hat = a_x * x + (1 - a_x) * prev_x

            result[t, lm] = x_hat
            prev_x = x_hat.copy()
            prev_dx = dx_hat.copy()
            prev_t = timestamps[t]

    return result


def kalman_filter(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    process_noise: float = 0.01,
    measurement_noise: float = 0.1,
) -> NDArray[np.floating[Any]]:
    """Simple constant-velocity Kalman filter per landmark per axis.

    State: [position, velocity]. Predicts with constant velocity model.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    validity : ndarray [T, 33]
    process_noise : float
    measurement_noise : float

    Returns
    -------
    ndarray [T, 33, 3]
    """
    result = coords.copy()
    T, L, D = coords.shape

    for lm in range(L):
        for d in range(D):
            # State: [pos, vel]
            x = np.array([0.0, 0.0])
            P = np.eye(2) * 1.0
            F = np.array([[1, 1], [0, 1]], dtype=np.float64)  # state transition
            H = np.array([[1, 0]], dtype=np.float64)  # observation
            Q = np.eye(2) * process_noise
            R = np.array([[measurement_noise]])
            initialized = False

            for t in range(T):
                if not validity[t, lm]:
                    # Predict only
                    if initialized:
                        x = F @ x
                        P = F @ P @ F.T + Q
                        result[t, lm, d] = x[0]
                    continue

                z = coords[t, lm, d]

                if not initialized:
                    x = np.array([z, 0.0])
                    P = np.eye(2) * 1.0
                    initialized = True
                    continue

                # Predict
                x_pred = F @ x
                P_pred = F @ P @ F.T + Q

                # Update
                y = z - H @ x_pred
                S = H @ P_pred @ H.T + R
                K = P_pred @ H.T @ np.linalg.inv(S)
                x = x_pred + K.flatten() * y.flatten()[0]
                P = (np.eye(2) - K @ H) @ P_pred

                result[t, lm, d] = x[0]

    return result


def linear_interpolation(
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
) -> NDArray[np.floating[Any]]:
    """Linear interpolation of NaN gaps.

    Only interpolates; does not extrapolate beyond the first/last valid frame.

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    validity : ndarray [T, 33]

    Returns
    -------
    ndarray [T, 33, 3]
    """
    result = coords.copy()
    T, L, D = coords.shape

    for lm in range(L):
        valid_idx = np.where(validity[:, lm])[0]
        if len(valid_idx) < 2:
            continue

        for d in range(D):
            valid_vals = coords[valid_idx, lm, d]
            # Interpolate between first and last valid
            interp_range = np.arange(valid_idx[0], valid_idx[-1] + 1)
            interp_vals = np.interp(interp_range, valid_idx, valid_vals)
            result[interp_range, lm, d] = interp_vals

    return result


# Registry for easy access
BASELINE_METHODS = {
    "raw": lambda c, v, **kw: c.copy(),
    "moving_average": moving_average,
    "fixed_ema": fixed_ema,
    "median": median_filter,
    "savitzky_golay": savitzky_golay,
    "one_euro": lambda c, v, **kw: one_euro_filter(c, kw.get("timestamps", np.arange(c.shape[0]) * 33.33), v, **{k: v2 for k, v2 in kw.items() if k != "timestamps"}),
    "kalman": kalman_filter,
    "linear_interpolation": linear_interpolation,
}
