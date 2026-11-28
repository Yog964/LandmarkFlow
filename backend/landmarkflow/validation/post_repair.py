"""Post-repair validation — verify repaired coordinates are acceptable.

Implements PRD §9.4 (end) and §7 FR10: Validate repaired coordinates,
check finite values, geometry constraints, correction magnitude.
Revert or flag failed repairs. Preserve unresolved missingness.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
from numpy.typing import NDArray

from landmarkflow.constants import (
    NUM_LANDMARKS,
    STABLE_LIMB_PAIRS,
    Action,
    ReasonCode,
)
from landmarkflow.geometry.skeleton import compute_limb_lengths


@dataclass
class PostValidationResult:
    """Output of post-repair validation."""
    validated_coords: NDArray     # [T, 33, 3]
    validated_actions: NDArray    # [T, 33] — updated actions
    reverted_count: int           # number of repairs reverted
    flagged_count: int            # number of repairs flagged
    validation_notes: list[dict]  # per-repair validation records


def post_validate(
    original_coords: NDArray[np.floating[Any]],
    repaired_coords: NDArray[np.floating[Any]],
    decisions: NDArray,
    is_imputed: NDArray[np.bool_],
    ref_lengths: NDArray[np.floating[Any]],
    ref_scales: NDArray[np.floating[Any]],
    connections: list[tuple[int, int]] | None = None,
    max_correction_magnitude: float = 0.3,
    limb_tolerance_mad: float = 3.0,
) -> PostValidationResult:
    """Post-validate repaired coordinates.

    Checks:
    1. Finite values — revert non-finite repairs
    2. Correction magnitude — flag if repair moved point too far
    3. Geometry constraints — check limb lengths after repair
    4. Preserve unresolved missingness (don't create fake data)

    Parameters
    ----------
    original_coords : ndarray [T, 33, 3]
    repaired_coords : ndarray [T, 33, 3]
    decisions : ndarray [T, 33]
    is_imputed : ndarray [T, 33] bool
    ref_lengths : ndarray [num_limbs]
    ref_scales : ndarray [num_limbs]
    connections : list of tuples
    max_correction_magnitude : float
        Maximum acceptable distance between original and repaired.
    limb_tolerance_mad : float
        Maximum limb length deviation in MAD units.

    Returns
    -------
    PostValidationResult
    """
    if connections is None:
        connections = STABLE_LIMB_PAIRS

    T, L, _ = repaired_coords.shape
    validated = repaired_coords.copy()
    actions = decisions.copy()
    reverted = 0
    flagged = 0
    notes: list[dict] = []

    for t in range(T):
        for lm in range(L):
            if not is_imputed[t, lm]:
                continue

            note: dict[str, Any] = {"frame": t, "landmark": lm, "checks": []}
            failed = False

            # Check 1: Finite values
            if not np.all(np.isfinite(validated[t, lm])):
                note["checks"].append("non-finite")
                failed = True

            # Check 2: Correction magnitude
            if not failed and np.all(np.isfinite(original_coords[t, lm])):
                correction = float(np.linalg.norm(validated[t, lm] - original_coords[t, lm]))
                if correction > max_correction_magnitude:
                    note["checks"].append(f"correction_too_large: {correction:.4f}")
                    failed = True

            # Check 3: Geometry — check incident limb lengths
            if not failed:
                repaired_limbs = compute_limb_lengths(
                    validated[t:t+1], connections
                )  # [1, num_conn]
                for idx, (a, b) in enumerate(connections):
                    if a != lm and b != lm:
                        continue
                    if np.isnan(ref_lengths[idx]):
                        continue
                    if np.isnan(repaired_limbs[0, idx]):
                        continue

                    deviation = abs(repaired_limbs[0, idx] - ref_lengths[idx])
                    if ref_scales[idx] > 0 and deviation > limb_tolerance_mad * ref_scales[idx]:
                        note["checks"].append(f"geometry_violation: limb {a}-{b}")
                        failed = True
                        break

            if failed:
                # Revert to original
                if np.all(np.isfinite(original_coords[t, lm])):
                    validated[t, lm] = original_coords[t, lm]
                    actions[t, lm] = Action.FLAG
                    flagged += 1
                else:
                    validated[t, lm] = np.nan
                    actions[t, lm] = Action.FLAG
                    reverted += 1
                note["result"] = "reverted" if np.any(np.isnan(validated[t, lm])) else "flagged"
            else:
                note["result"] = "passed"

            notes.append(note)

    return PostValidationResult(
        validated_coords=validated,
        validated_actions=actions,
        reverted_count=reverted,
        flagged_count=flagged,
        validation_notes=notes,
    )
