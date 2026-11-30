import type { CompareLandmark } from '../types';

export const LANDMARK_NAMES: Record<number, string> = {
  0: 'nose',
  1: 'left_eye_inner',
  2: 'left_eye',
  3: 'left_eye_outer',
  4: 'right_eye_inner',
  5: 'right_eye',
  6: 'right_eye_outer',
  7: 'left_ear',
  8: 'right_ear',
  9: 'mouth_left',
  10: 'mouth_right',
  11: 'left_shoulder',
  12: 'right_shoulder',
  13: 'left_elbow',
  14: 'right_elbow',
  15: 'left_wrist',
  16: 'right_wrist',
  17: 'left_pinky',
  18: 'right_pinky',
  19: 'left_index',
  20: 'right_index',
  21: 'left_thumb',
  22: 'right_thumb',
  23: 'left_hip',
  24: 'right_hip',
  25: 'left_knee',
  26: 'right_knee',
  27: 'left_ankle',
  28: 'right_ankle',
  29: 'left_heel',
  30: 'right_heel',
  31: 'left_foot_index',
  32: 'right_foot_index',
};

export function formatLandmarkName(id: number, rawName?: string): string {
  const slug = rawName && !rawName.startsWith('landmark_') ? rawName : LANDMARK_NAMES[id] || `landmark_${id}`;
  return slug
    .split('_')
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export const POSE_CONNECTIONS: [number, number][] = [
  // Face
  [0, 1], [1, 2], [2, 3], [3, 7],
  [0, 4], [4, 5], [5, 6], [6, 8],
  [9, 10],
  // Torso
  [11, 12], [11, 23], [12, 24], [23, 24],
  // Left arm
  [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19],
  // Right arm
  [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20],
  // Left leg
  [23, 25], [25, 27], [27, 29], [27, 31], [29, 31],
  // Right leg
  [24, 26], [26, 28], [28, 30], [28, 32], [30, 32],
];

export const REASON_METADATA: Record<string, { label: string; description: string; tone: string }> = {
  MISSING: {
    label: 'Missing Observation',
    description: 'Coordinate was absent (NaN) in raw input and required reconstruction.',
    tone: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 border-red-200 dark:border-red-900',
  },
  NONFINITE: {
    label: 'Non-Finite Value',
    description: 'Raw coordinate contained Inf/NaN values.',
    tone: 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 border-red-200 dark:border-red-900',
  },
  LOW_METADATA: {
    label: 'Low Detector Confidence',
    description: 'Detector visibility/presence fell below reliability threshold (< 0.5).',
    tone: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-900',
  },
  TEMPORAL_SPIKE: {
    label: 'Temporal Spike Outlier',
    description: 'Sudden spatial jump (>4σ MAD from local rolling median).',
    tone: 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300 border-orange-200 dark:border-orange-900',
  },
  GEOMETRY_RESIDUAL: {
    label: 'Limb Geometry Violation',
    description: 'Incident limb length deviated >2 MAD from sequence reference anatomy.',
    tone: 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 border-purple-200 dark:border-purple-900',
  },
  COHERENT_MOTION: {
    label: 'Coherent Motion',
    description: 'Neighbors exhibited consistent velocity; genuine motion preserved.',
    tone: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900',
  },
  INSUFFICIENT_CONTEXT: {
    label: 'Insufficient Context',
    description: 'Gap exceeded interpolation horizon or lacked bracketing frames.',
    tone: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  },
  AMBIGUOUS_REPAIR: {
    label: 'Candidate Disagreement',
    description: 'Reconstruction candidates diverged above disagreement tolerance.',
    tone: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-900',
  },
};

export const METHOD_LABELS: Record<string, string> = {
  temporal_interp: 'Temporal Interpolation',
  const_velocity: 'Constant-Velocity Prediction',
  geometry_assisted: 'Geometry-Assisted Optimization',
  adaptive_ema: 'Adaptive Motion-Aware EMA',
  abstain: 'Abstained',
  none: 'Direct Observation',
};

export function formatMethodLabel(method: string | null | undefined): string {
  if (!method) return '—';
  return METHOD_LABELS[method] || method.replace(/_/g, ' ');
}

export function describeLandmarkChange(lm: CompareLandmark): string {
  const parts: string[] = [];
  if (lm.reason_codes.length > 0) {
    const reasonsText = lm.reason_codes
      .map(code => REASON_METADATA[code]?.label || code)
      .join(' + ');
    parts.push(reasonsText);
  } else if (lm.status_category === 'filtered') {
    parts.push('Moderate reliability noise detected');
  } else if (lm.status_category === 'reconstructed') {
    parts.push('Low composite reliability (< threshold)');
  }

  const methodLabel = formatMethodLabel(lm.method);
  if (!lm.valid_raw && lm.valid_clean) {
    parts.push(`Reconstructed from missing via ${methodLabel}`);
  } else if (lm.status_category === 'reconstructed') {
    parts.push(`Repaired via ${methodLabel}`);
  } else if (lm.status_category === 'filtered') {
    parts.push(`Smoothed via ${methodLabel}`);
  }
  return parts.join(' → ') || 'Engine modification';
}

export function fmtCoord(v: number | null | undefined, digits = 4): string {
  return v !== null && v !== undefined && Number.isFinite(v) ? v.toFixed(digits) : 'NaN';
}

export function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${(v * 100).toFixed(digits)}%`;
}

export function fmtNum(v: number | null | undefined, digits = 3): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

export function compute2DDelta(lm: CompareLandmark): number | null {
  if (lm.dx === null || lm.dy === null || !Number.isFinite(lm.dx) || !Number.isFinite(lm.dy)) {
    return null;
  }
  return Math.hypot(lm.dx, lm.dy);
}

export function getPlotlyTheme(isDark: boolean) {
  return {
    paper_bgcolor: 'transparent',
    plot_bgcolor: 'transparent',
    font: {
      family: 'Inter, system-ui, sans-serif',
      color: isDark ? '#94a3b8' : '#475569',
      size: 11,
    },
    gridColor: isDark ? '#1e293b' : '#e2e8f0',
    lineColor: isDark ? '#334155' : '#cbd5e1',
    hoverlabel: {
      bgcolor: isDark ? '#0f172a' : '#ffffff',
      bordercolor: isDark ? '#334155' : '#cbd5e1',
      font: { color: isDark ? '#f1f5f9' : '#0f172a', size: 11 },
    },
  };
}
