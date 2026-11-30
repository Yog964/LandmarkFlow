import { useEffect, useRef, type MouseEvent } from 'react';
import type { Landmark } from '../types';
import { POSE_CONNECTIONS, formatLandmarkName } from '../lib/landmarks';

export interface Extended2DLandmark extends Landmark {
  name?: string;
  status_category?: string;
  is_modified?: boolean;
  delta_magnitude?: number | null;
}

export interface ViewportBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface Props {
  landmarks: Extended2DLandmark[];
  width?: number;
  height?: number;
  selectedLandmark?: number | null;
  onSelectLandmark?: (id: number) => void;
  mode?: 'standard' | 'before-diff' | 'after-diff';
  overlayLandmarks?: Extended2DLandmark[];
  targetLandmarks?: Extended2DLandmark[];
  showVectors?: boolean;
  vectorScale?: number;
  muteUnchanged?: boolean;
  showLabels?: boolean;
  viewport?: ViewportBounds | null;
}

function isDrawable(lm?: Extended2DLandmark): lm is Extended2DLandmark & { x: number; y: number } {
  return Boolean(lm && lm.valid && lm.x !== null && lm.y !== null && Number.isFinite(lm.x) && Number.isFinite(lm.y));
}

function getJointStyle(
  lm: Extended2DLandmark,
  mode: 'standard' | 'before-diff' | 'after-diff',
  isSelected: boolean,
  muteUnchanged: boolean,
) {
  if (isSelected) {
    return { fill: '#facc15', stroke: '#ffffff', radius: 7.5, alpha: 1 };
  }

  if (mode === 'before-diff') {
    if (lm.is_modified) {
      return { fill: '#f59e0b', stroke: '#fef3c7', radius: 6, alpha: 1 };
    }
    if (muteUnchanged) {
      return { fill: '#64748b', stroke: '#94a3b8', radius: 3, alpha: 0.4 };
    }
    return { fill: '#94a3b8', stroke: '#f1f5f9', radius: 3.8, alpha: 0.92 };
  }

  if (mode === 'after-diff') {
    if (lm.status_category === 'reconstructed' || lm.is_imputed) {
      return { fill: '#3b82f6', stroke: '#dbeafe', radius: 6, alpha: 1 };
    }
    if (lm.status_category === 'filtered' || lm.is_modified) {
      return { fill: '#06b6d4', stroke: '#cffafe', radius: 5.5, alpha: 1 };
    }
    if (muteUnchanged) {
      return { fill: '#475569', stroke: '#64748b', radius: 3, alpha: 0.35 };
    }
    return { fill: '#94a3b8', stroke: '#f1f5f9', radius: 3.8, alpha: 0.92 };
  }

  // Standard mode
  if (lm.status_category === 'reconstructed' || lm.is_imputed) {
    return { fill: '#3b82f6', stroke: '#ffffff', radius: 5, alpha: 1 };
  }
  if (lm.status_category === 'filtered') {
    return { fill: '#06b6d4', stroke: '#ffffff', radius: 4.5, alpha: 1 };
  }
  if (lm.reliability !== undefined && lm.reliability !== null) {
    const r = Math.max(0, Math.min(1, lm.reliability));
    if (r >= 0.8) return { fill: '#10b981', stroke: '#ffffff', radius: 4, alpha: 1 };
    if (r >= 0.4) return { fill: '#f59e0b', stroke: '#ffffff', radius: 4.5, alpha: 1 };
    return { fill: '#ef4444', stroke: '#ffffff', radius: 4.5, alpha: 1 };
  }
  return { fill: '#3b82f6', stroke: '#ffffff', radius: 4, alpha: 1 };
}

export function computeSharedViewport(frames: Extended2DLandmark[][]): ViewportBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const list of frames) {
    for (const lm of list) {
      if (!isDrawable(lm)) continue;
      if (lm.x < minX) minX = lm.x;
      if (lm.x > maxX) maxX = lm.x;
      if (lm.y < minY) minY = lm.y;
      if (lm.y > maxY) maxY = lm.y;
    }
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, maxX: 1, minY: 0, maxY: 1 };
  }

  const spanX = Math.max(0.15, maxX - minX);
  const spanY = Math.max(0.15, maxY - minY);
  const span = Math.max(spanX, spanY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const half = (span * 1.24) / 2;
  return {
    minX: cx - half,
    maxX: cx + half,
    minY: cy - half,
    maxY: cy + half,
  };
}

export default function Skeleton2D({
  landmarks,
  width = 400,
  height = 400,
  selectedLandmark = null,
  onSelectLandmark,
  mode = 'standard',
  overlayLandmarks,
  targetLandmarks,
  showVectors = false,
  vectorScale = 1,
  muteUnchanged = false,
  showLabels = false,
  viewport = null,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const projectPoint = (x: number, y: number): [number, number] => {
    if (!viewport) return [x * width, y * height];
    const pad = 20;
    const drawW = Math.max(1, width - pad * 2);
    const drawH = Math.max(1, height - pad * 2);
    const spanX = Math.max(1e-6, viewport.maxX - viewport.minX);
    const spanY = Math.max(1e-6, viewport.maxY - viewport.minY);
    return [
      pad + ((x - viewport.minX) / spanX) * drawW,
      pad + ((y - viewport.minY) / spanY) * drawH,
    ];
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.save?.();
    ctx.setTransform?.(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // Subtle reference grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const step = 40;
    for (let gx = step; gx < width; gx += step) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, height);
      ctx.stroke();
    }
    for (let gy = step; gy < height; gy += step) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(width, gy);
      ctx.stroke();
    }

    if (!landmarks.length) {
      ctx.restore?.();
      return;
    }

    // Optional ghost raw overlay skeleton (used in after-diff / compare)
    if (overlayLandmarks && overlayLandmarks.length > 0) {
      ctx.save?.();
      ctx.setLineDash?.([4, 4]);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.42)';
      ctx.lineWidth = 1.5;
      for (const [a, b] of POSE_CONNECTIONS) {
        const la = overlayLandmarks[a];
        const lb = overlayLandmarks[b];
        if (!isDrawable(la) || !isDrawable(lb)) continue;
        const [ax, ay] = projectPoint(la.x, la.y);
        const [bx, by] = projectPoint(lb.x, lb.y);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      ctx.restore?.();
    }

    // Main skeleton connections
    for (const [a, b] of POSE_CONNECTIONS) {
      if (a >= landmarks.length || b >= landmarks.length) continue;
      const la = landmarks[a];
      const lb = landmarks[b];
      if (!isDrawable(la) || !isDrawable(lb)) continue;

      const [ax, ay] = projectPoint(la.x, la.y);
      const [bx, by] = projectPoint(lb.x, lb.y);

      const touchesMod = Boolean(la.is_modified || lb.is_modified || la.is_imputed || lb.is_imputed);
      if (mode === 'before-diff') {
        if (touchesMod) {
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
          ctx.lineWidth = 2.4;
        } else {
          ctx.strokeStyle = muteUnchanged ? 'rgba(100, 116, 139, 0.28)' : 'rgba(96, 165, 250, 0.72)';
          ctx.lineWidth = muteUnchanged ? 1.3 : 1.9;
        }
      } else if (mode === 'after-diff') {
        if (touchesMod) {
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
          ctx.lineWidth = 2.5;
        } else {
          ctx.strokeStyle = muteUnchanged ? 'rgba(100, 116, 139, 0.25)' : 'rgba(96, 165, 250, 0.72)';
          ctx.lineWidth = muteUnchanged ? 1.3 : 1.9;
        }
      } else {
        ctx.strokeStyle = la.is_imputed || lb.is_imputed ? '#f59e0b' : '#60a5fa';
        ctx.lineWidth = 2;
      }

      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }

    // Displacement vectors from raw overlay -> clean position (supports vector magnification)
    const vecScale = Math.max(1, vectorScale);
    let vectorsDrawn = 0;
    if (showVectors && overlayLandmarks && overlayLandmarks.length > 0) {
      ctx.globalAlpha = 0.95;
      const minPx = vecScale > 1 ? 0.12 : 0.4;
      for (const lm of landmarks) {
        if (!isDrawable(lm) || !lm.is_modified) continue;
        const rawLm = overlayLandmarks[lm.landmark_id];
        if (!isDrawable(rawLm)) continue;
        const [rx, ry] = projectPoint(rawLm.x, rawLm.y);
        const [cx, cy] = projectPoint(lm.x, lm.y);
        const rawPxDist = Math.hypot(cx - rx, cy - ry);
        if (rawPxDist < minPx) continue;

        const ex = rx + (cx - rx) * vecScale;
        const ey = ry + (cy - ry) * vecScale;
        vectorsDrawn += 1;

        // Ghost raw dot
        ctx.fillStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.beginPath();
        ctx.arc(rx, ry, 3.2, 0, Math.PI * 2);
        ctx.fill();

        // Vector shaft
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        // Small directional arrowhead at tip
        const tipDist = Math.hypot(ex - rx, ey - ry);
        if (tipDist >= 4) {
          const ang = Math.atan2(ey - ry, ex - rx);
          const headLen = Math.min(6, Math.max(3.5, tipDist * 0.3));
          ctx.beginPath();
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - headLen * Math.cos(ang - 0.55), ey - headLen * Math.sin(ang - 0.55));
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - headLen * Math.cos(ang + 0.55), ey - headLen * Math.sin(ang + 0.55));
          ctx.stroke();
        }
      }
    }

    // Missing landmark target markers in before-diff mode (shows where missing joint should be)
    let missingCount = 0;
    if (mode === 'before-diff' && targetLandmarks && targetLandmarks.length > 0) {
      for (const lm of landmarks) {
        if (isDrawable(lm)) continue;
        missingCount += 1;
        const target = targetLandmarks[lm.landmark_id];
        if (!isDrawable(target)) continue;
        const [tx, ty] = projectPoint(target.x, target.y);

        ctx.save?.();
        ctx.setLineDash?.([3, 3]);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(tx, ty, 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash?.([]);

        // Crosshair inside missing marker
        ctx.beginPath();
        ctx.moveTo(tx - 3.5, ty - 3.5);
        ctx.lineTo(tx + 3.5, ty + 3.5);
        ctx.moveTo(tx + 3.5, ty - 3.5);
        ctx.lineTo(tx - 3.5, ty + 3.5);
        ctx.stroke();
        ctx.restore?.();
      }
    }

    // Draw joints
    landmarks.forEach((lm) => {
      if (!isDrawable(lm)) {
        if (mode !== 'before-diff') missingCount += 1;
        return;
      }
      const isSelected = selectedLandmark === lm.landmark_id;
      const [px, py] = projectPoint(lm.x, lm.y);
      const style = getJointStyle(lm, mode, isSelected, muteUnchanged);

      ctx.globalAlpha = style.alpha;

      // Halo ring on modified or selected joints
      if (isSelected || ((mode === 'before-diff' || mode === 'after-diff') && lm.is_modified)) {
        ctx.beginPath();
        ctx.arc(px, py, style.radius + 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = isSelected ? '#facc15' : style.fill;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      ctx.fillStyle = style.fill;
      ctx.beginPath();
      ctx.arc(px, py, style.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = style.stroke;
      ctx.lineWidth = isSelected ? 2 : 1;
      ctx.stroke();

      if (showLabels && (isSelected || lm.is_modified)) {
        ctx.globalAlpha = 0.95;
        const text = isSelected ? formatLandmarkName(lm.landmark_id, lm.name) : `#${lm.landmark_id}`;
        ctx.font = isSelected ? '600 10px Inter, sans-serif' : '500 9px JetBrains Mono, monospace';
        const tx = px + style.radius + 5;
        const ty = py + 3;
        if (isSelected && ctx.fillRect && ctx.measureText) {
          const w = ctx.measureText(text).width + 8;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
          ctx.fillRect(tx - 4, ty - 10, w, 14);
        }
        ctx.fillStyle = isSelected ? '#fde047' : '#cbd5e1';
        ctx.fillText(text, tx, ty);
      }
    });

    ctx.globalAlpha = 1;
    if (vectorsDrawn > 0 && vecScale > 1) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.9)';
      ctx.font = '600 10px Inter, sans-serif';
      ctx.fillText(`Vectors ${vecScale}× magnified`, 10, 18);
    }
    if (missingCount > 0) {
      ctx.fillStyle = 'rgba(248, 113, 113, 0.95)';
      ctx.font = '600 11px Inter, sans-serif';
      ctx.fillText(`Missing landmarks: ${missingCount}`, 10, height - 10);
    }
    ctx.restore?.();
  }, [landmarks, width, height, selectedLandmark, mode, overlayLandmarks, targetLandmarks, showVectors, vectorScale, muteUnchanged, showLabels, viewport]);

  const handleClick = (e: MouseEvent<HTMLCanvasElement>) => {
    if (!onSelectLandmark || !landmarks.length) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = width / Math.max(1, rect.width);
    const scaleY = height / Math.max(1, rect.height);
    const mx = (e.clientX - rect.left) * scaleX;
    const my = (e.clientY - rect.top) * scaleY;

    let bestId: number | null = null;
    let bestDist = 18;
    for (const lm of landmarks) {
      if (!isDrawable(lm)) continue;
      const [px, py] = projectPoint(lm.x, lm.y);
      const dist = Math.hypot(px - mx, py - my);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = lm.landmark_id;
      }
    }
    if (bestId !== null) {
      onSelectLandmark(bestId);
    }
  };

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      onClick={handleClick}
      style={{ width: '100%', maxWidth: `${width}px`, aspectRatio: `${width} / ${height}` }}
      className={`border border-slate-200 dark:border-slate-800 rounded-xl bg-[#0d1320] block mx-auto ${
        onSelectLandmark ? 'cursor-pointer' : ''
      }`}
    />
  );
}
