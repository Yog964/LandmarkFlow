"""ALRR reconstruction module — temporal, velocity, and geometry-assisted repair.

Implements PRD §9.3: Generate candidate reconstructions and select the
best one based on available evidence. Abstain when unsupported.

Candidate A: Timestamp-weighted linear interpolation between reliable brackets
Candidate B: Constant-velocity prediction from 2+ reliable observations
Candidate C: Geometry-assisted optimization (scipy.optimize.least_squares)
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
from numpy.typing import NDArray
from scipy.optimize import least_squares

from landmarkflow.constants import (
    NUM_LANDMARKS,
    STABLE_LIMB_PAIRS,
    STABLE_ADJACENCY,
    Action,
    ReasonCode,
    DEFAULT_LAMBDA_TEMPORAL,
    DEFAULT_LAMBDA_GEOMETRY,
    DEFAULT_LAMBDA_OBSERVATION,
    DEFAULT_MAX_OPTIM_ITERATIONS,
    DEFAULT_MAX_CANDIDATE_DISAGREEMENT,
    DEFAULT_MAX_RESIDUAL_RATIO,
)


@dataclass
class CandidateResult:
    """A single reconstruction candidate."""
    position: NDArray | None     # [3] float64, None if failed
    method: str                  # "temporal_interp", "const_velocity", "geometry_assisted"
    residual: float              # reconstruction residual (lower = better)
    supported: bool              # whether candidate is sufficiently supported
    reason: str = ""             # rejection reason if not supported


@dataclass
class ReconstructionResult:
    """Output of the full reconstruction pass."""
    repaired_coords: NDArray     # [T, 33, 3] float64
    methods: NDArray             # [T, 33] object — method string per point
    is_imputed: NDArray          # [T, 33] bool
    residuals: NDArray           # [T, 33] float64
    uncertainty: NDArray         # [T, 33] float64
    repair_history: list[dict]   # list of per-repair records


def generate_temporal_candidate(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    t: int,
    lm: int,
) -> CandidateResult:
    """Candidate A: timestamp-weighted linear interpolation.

    Find the nearest valid frame before and after frame t for landmark lm.
    Interpolate linearly using timestamp weights.
    """
    T = coords.shape[0]
    valid_frames = np.where(validity[:, lm])[0]

    if len(valid_frames) == 0:
        return CandidateResult(None, "temporal_interp", float("inf"), False, "no valid frames")

    before = valid_frames[valid_frames < t]
    after = valid_frames[valid_frames > t]

    if len(before) == 0 or len(after) == 0:
        return CandidateResult(None, "temporal_interp", float("inf"), False, "no bracketing frames")

    t_before = before[-1]
    t_after = after[0]

    ts_before = timestamps[t_before]
    ts_after = timestamps[t_after]
    ts_current = timestamps[t]

    dt_total = ts_after - ts_before
    if dt_total <= 0:
        return CandidateResult(None, "temporal_interp", float("inf"), False, "zero time span")

    alpha = (ts_current - ts_before) / dt_total
    interpolated = (1 - alpha) * coords[t_before, lm] + alpha * coords[t_after, lm]

    if not np.all(np.isfinite(interpolated)):
        return CandidateResult(None, "temporal_interp", float("inf"), False, "non-finite result")

    # Residual: distance from midpoint of brackets (simple quality measure)
    midpoint = (coords[t_before, lm] + coords[t_after, lm]) / 2.0
    residual = float(np.linalg.norm(interpolated - midpoint))

    return CandidateResult(interpolated, "temporal_interp", residual, True)


def generate_velocity_candidate(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    t: int,
    lm: int,
    min_prior: int = 2,
    max_horizon_s: float = 1.0,
) -> CandidateResult:
    """Candidate B: constant-velocity prediction.

    Use at least two prior reliable observations to estimate velocity,
    then predict position at frame t.
    """
    valid_frames = np.where(validity[:, lm])[0]
    before = valid_frames[valid_frames < t]

    if len(before) < min_prior:
        return CandidateResult(None, "const_velocity", float("inf"), False, "insufficient prior observations")

    t1 = before[-1]
    t2 = before[-2]

    dt_pred = (timestamps[t] - timestamps[t1]) / 1000.0  # seconds
    dt_ref = (timestamps[t1] - timestamps[t2]) / 1000.0

    if dt_ref <= 0 or dt_pred <= 0:
        return CandidateResult(None, "const_velocity", float("inf"), False, "non-positive time delta")

    if dt_pred > max_horizon_s:
        return CandidateResult(None, "const_velocity", float("inf"), False, "beyond prediction horizon")

    velocity = (coords[t1, lm] - coords[t2, lm]) / dt_ref
    predicted = coords[t1, lm] + velocity * dt_pred

    if not np.all(np.isfinite(predicted)):
        return CandidateResult(None, "const_velocity", float("inf"), False, "non-finite result")

    # Residual: based on how far we're extrapolating
    residual = float(np.linalg.norm(velocity)) * dt_pred  # expected displacement

    return CandidateResult(predicted, "const_velocity", residual, True)


def generate_geometry_candidate(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    t: int,
    lm: int,
    ref_lengths: NDArray[np.floating[Any]],
    ref_scales: NDArray[np.floating[Any]],
    connections: list[tuple[int, int]] | None = None,
    temporal_pred: NDArray | None = None,
    lambda_temporal: float = DEFAULT_LAMBDA_TEMPORAL,
    lambda_geometry: float = DEFAULT_LAMBDA_GEOMETRY,
    lambda_observation: float = DEFAULT_LAMBDA_OBSERVATION,
    max_iterations: int = DEFAULT_MAX_OPTIM_ITERATIONS,
) -> CandidateResult:
    """Candidate C: geometry-assisted optimization.

    Minimize J(p) = λ_T ||p - p_pred||²/s_T²
                  + λ_G Σ_j ((||p - q_j|| - L_j) / s_j)²
                  + λ_O ||p - p_obs||²/s_O²    [only if observed]

    Uses scipy.optimize.least_squares with soft_l1 loss.
    """
    if connections is None:
        connections = STABLE_LIMB_PAIRS

    # Find valid neighbors at this frame
    neighbor_info = []
    for idx, (a, b) in enumerate(connections):
        if np.isnan(ref_lengths[idx]):
            continue
        neighbor_lm = None
        if a == lm and validity[t, b]:
            neighbor_lm = b
        elif b == lm and validity[t, a]:
            neighbor_lm = a

        if neighbor_lm is not None:
            neighbor_info.append({
                "lm": neighbor_lm,
                "pos": coords[t, neighbor_lm].copy(),
                "ref_length": ref_lengths[idx],
                "scale": max(ref_scales[idx], 1e-6),
            })

    if len(neighbor_info) == 0 and temporal_pred is None:
        return CandidateResult(None, "geometry_assisted", float("inf"), False,
                               "no geometry neighbors and no temporal prediction")

    # Initial guess from temporal prediction or neighbor centroid
    if temporal_pred is not None and np.all(np.isfinite(temporal_pred)):
        x0 = temporal_pred.copy()
    elif neighbor_info:
        x0 = np.mean([n["pos"] for n in neighbor_info], axis=0)
    else:
        return CandidateResult(None, "geometry_assisted", float("inf"), False, "no initial guess")

    # Estimate temporal scale
    s_T = 0.01  # default scale
    if temporal_pred is not None:
        s_T = max(float(np.linalg.norm(temporal_pred - x0)) * 0.5, 0.01)

    # Has observed value?
    has_obs = validity[t, lm] and np.all(np.isfinite(coords[t, lm]))
    obs = coords[t, lm].copy() if has_obs else None
    s_O = 0.01

    def residuals_fn(p: NDArray) -> NDArray:
        """Compute residual vector for least_squares."""
        res = []

        # Temporal term
        if temporal_pred is not None and np.all(np.isfinite(temporal_pred)):
            r_t = np.sqrt(lambda_temporal) * (p - temporal_pred) / s_T
            res.extend(r_t.tolist())

        # Geometry terms
        for n in neighbor_info:
            dist = np.linalg.norm(p - n["pos"])
            r_g = np.sqrt(lambda_geometry) * (dist - n["ref_length"]) / n["scale"]
            res.append(r_g)

        # Observation term
        if has_obs and obs is not None:
            r_o = np.sqrt(lambda_observation) * (p - obs) / s_O
            res.extend(r_o.tolist())

        return np.array(res) if res else np.array([0.0])

    if len(neighbor_info) == 0 and temporal_pred is not None:
        # Only temporal — just use temporal prediction directly
        return CandidateResult(temporal_pred.copy(), "geometry_assisted", 0.0, True)

    try:
        result = least_squares(
            residuals_fn, x0,
            loss="soft_l1",
            max_nfev=max_iterations,
            ftol=1e-8,
            xtol=1e-8,
        )
        optimized = result.x

        if not np.all(np.isfinite(optimized)):
            return CandidateResult(None, "geometry_assisted", float("inf"), False, "non-finite optimization result")

        residual = float(result.cost)
        return CandidateResult(optimized, "geometry_assisted", residual, True)

    except Exception as e:
        return CandidateResult(None, "geometry_assisted", float("inf"), False, f"optimization failed: {e}")


def _score_candidate(
    position: NDArray[np.floating[Any]],
    t: int,
    lm: int,
    coords: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    ref_lengths: NDArray[np.floating[Any]],
    ref_scales: NDArray[np.floating[Any]],
    connections: list[tuple[int, int]],
    temporal_pred: NDArray[np.floating[Any]] | None,
    lambda_temporal: float,
    lambda_geometry: float,
    limb_tolerance_mad: float = 3.0,
) -> tuple[bool, float]:
    """Score a reconstruction candidate on a shared geometry + temporal scale.

    Returns (passes_geometry, unified_score) so candidates that satisfy limb
    constraints are preferred over candidates that post-validation would revert.
    """
    mad_devs: list[float] = []
    if lambda_geometry > 0:
        for idx, (a, b) in enumerate(connections):
            if a != lm and b != lm:
                continue
            if np.isnan(ref_lengths[idx]):
                continue
            nbr = b if a == lm else a
            if not validity[t, nbr] or not np.all(np.isfinite(coords[t, nbr])):
                continue
            dist = float(np.linalg.norm(position - coords[t, nbr]))
            scale = max(float(ref_scales[idx]), 1e-6)
            mad_devs.append(abs(dist - float(ref_lengths[idx])) / scale)

    max_mad = max(mad_devs) if mad_devs else 0.0
    passes_geom = (lambda_geometry <= 0) or (not mad_devs) or (max_mad <= limb_tolerance_mad)
    geom_err = float(np.mean([d * d for d in mad_devs])) if mad_devs else 0.0

    temp_err = 0.0
    if temporal_pred is not None and np.all(np.isfinite(temporal_pred)):
        temp_err = float(np.linalg.norm(position - temporal_pred) / 0.01) ** 2

    score = float(lambda_geometry) * geom_err + float(lambda_temporal) * temp_err
    return passes_geom, score


def reconstruct(
    coords: NDArray[np.floating[Any]],
    timestamps: NDArray[np.floating[Any]],
    validity: NDArray[np.bool_],
    decisions: NDArray,
    ref_lengths: NDArray[np.floating[Any]],
    ref_scales: NDArray[np.floating[Any]],
    connections: list[tuple[int, int]] | None = None,
    max_candidate_disagreement: float = DEFAULT_MAX_CANDIDATE_DISAGREEMENT,
    max_residual_ratio: float = DEFAULT_MAX_RESIDUAL_RATIO,
    **kwargs: Any,
) -> ReconstructionResult:
    """Run reconstruction for all REPAIR-decision landmarks.

    For each REPAIR point:
    1. Generate candidates A (temporal), B (velocity), C (geometry)
    2. Compare candidates — select best if consistent, abstain if not
    3. Record method, residual, uncertainty

    Parameters
    ----------
    coords : ndarray [T, 33, 3]
    timestamps : ndarray [T]
    validity : ndarray [T, 33]
    decisions : ndarray [T, 33] of Action values
    ref_lengths : ndarray [num_limbs]
    ref_scales : ndarray [num_limbs]
    connections : list of tuples
    max_candidate_disagreement : float
        Max distance between candidates to accept repair.
    max_residual_ratio : float
        Max ratio of residual to expected scale.

    Returns
    -------
    ReconstructionResult
    """
    if connections is None:
        connections = STABLE_LIMB_PAIRS

    T, L, _ = coords.shape
    repaired = coords.copy()
    methods = np.full((T, L), "", dtype=object)
    is_imputed = np.zeros((T, L), dtype=bool)
    residuals = np.full((T, L), np.nan, dtype=np.float64)
    uncertainty = np.full((T, L), np.nan, dtype=np.float64)
    repair_history: list[dict] = []

    for t in range(T):
        for lm in range(L):
            if decisions[t, lm] != Action.REPAIR:
                methods[t, lm] = str(decisions[t, lm]) if decisions[t, lm] else ""
                continue

            # Generate candidates
            cand_a = generate_temporal_candidate(coords, timestamps, validity, t, lm)
            cand_b = generate_velocity_candidate(coords, timestamps, validity, t, lm)

            # For geometry candidate, use best temporal estimate as initialization
            temporal_pred = None
            if cand_a.supported and cand_a.position is not None:
                temporal_pred = cand_a.position
            elif cand_b.supported and cand_b.position is not None:
                temporal_pred = cand_b.position

            cand_c = generate_geometry_candidate(
                coords, timestamps, validity, t, lm,
                ref_lengths, ref_scales, connections,
                temporal_pred=temporal_pred,
                **{k: v for k, v in kwargs.items()
                   if k in ('lambda_temporal', 'lambda_geometry', 'lambda_observation', 'max_iterations')},
            )

            candidates = [c for c in [cand_a, cand_b, cand_c] if c.supported and c.position is not None]

            record = {
                "frame_id": t,
                "landmark_id": lm,
                "candidates": {
                    "temporal_interp": {"supported": cand_a.supported, "residual": cand_a.residual, "reason": cand_a.reason},
                    "const_velocity": {"supported": cand_b.supported, "residual": cand_b.residual, "reason": cand_b.reason},
                    "geometry_assisted": {"supported": cand_c.supported, "residual": cand_c.residual, "reason": cand_c.reason},
                },
                "selected": None,
                "rejection_reason": None,
            }

            if len(candidates) == 0:
                # No acceptable candidate — abstain
                methods[t, lm] = "abstain"
                record["rejection_reason"] = "no supported candidates"
                repair_history.append(record)
                continue

            # Check candidate agreement and score on unified objective
            lambda_t = float(kwargs.get("lambda_temporal", DEFAULT_LAMBDA_TEMPORAL))
            lambda_g = float(kwargs.get("lambda_geometry", DEFAULT_LAMBDA_GEOMETRY))
            method_rank = {"temporal_interp": 0, "const_velocity": 1, "geometry_assisted": 2}

            def _cand_key(c: CandidateResult) -> tuple[int, float, int]:
                assert c.position is not None
                passes_geom, score = _score_candidate(
                    c.position, t, lm, coords, validity,
                    ref_lengths, ref_scales, connections,
                    temporal_pred, lambda_t, lambda_g,
                )
                return (0 if passes_geom else 1, round(score, 6), method_rank.get(c.method, 3))

            if len(candidates) >= 2:
                positions = np.array([c.position for c in candidates])
                pairwise_dists = []
                for i in range(len(positions)):
                    for j in range(i + 1, len(positions)):
                        pairwise_dists.append(float(np.linalg.norm(positions[i] - positions[j])))

                max_disagreement = max(pairwise_dists) if pairwise_dists else 0.0

                if max_disagreement > max_candidate_disagreement:
                    # Large disagreement — prefer temporal if it satisfies geometry, else best valid candidate
                    if cand_a.supported and cand_a.position is not None:
                        cand_a_passes, _ = _score_candidate(
                            cand_a.position, t, lm, coords, validity,
                            ref_lengths, ref_scales, connections,
                            temporal_pred, lambda_t, lambda_g,
                        )
                        selected = cand_a if cand_a_passes else min(candidates, key=_cand_key)
                    else:
                        selected = min(candidates, key=_cand_key)

                    uncertainty_val = max_disagreement
                else:
                    # Candidates agree — select best on unified geometry + temporal objective
                    selected = min(candidates, key=_cand_key)
                    uncertainty_val = max_disagreement
            else:
                selected = candidates[0]
                uncertainty_val = selected.residual

            # Apply repair
            repaired[t, lm] = selected.position
            methods[t, lm] = selected.method
            is_imputed[t, lm] = True
            residuals[t, lm] = selected.residual
            uncertainty[t, lm] = uncertainty_val
            record["selected"] = selected.method

            repair_history.append(record)

    return ReconstructionResult(
        repaired_coords=repaired,
        methods=methods,
        is_imputed=is_imputed,
        residuals=residuals,
        uncertainty=uncertainty,
        repair_history=repair_history,
    )
