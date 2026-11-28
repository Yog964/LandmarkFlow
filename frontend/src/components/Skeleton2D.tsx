import { useEffect, useRef } from 'react';
import type { Landmark } from '../types';

// MediaPipe Pose 33-landmark connections
const CONNECTIONS: [number, number][] = [
  [0,1],[1,2],[2,3],[3,7],[0,4],[4,5],[5,6],[6,8],
  [9,10],[11,12],[11,13],[13,15],[15,17],[15,19],[15,21],
  [12,14],[14,16],[16,18],[16,20],[16,22],
  [11,23],[12,24],[23,24],[23,25],[25,27],[27,29],[27,31],
  [24,26],[26,28],[28,30],[28,32],
];

interface Props {
  landmarks: Landmark[];
  width?: number;
  height?: number;
  selectedLandmark?: number | null;
}

function reliabilityColor(r: number): string {
  const clamped = Math.max(0, Math.min(1, r));
  if (clamped >= 0.8) return '#22c55e';
  if (clamped >= 0.4) return '#f59e0b';
  return '#ef4444';
}

function isDrawable(lm?: Landmark): lm is Landmark & { x: number; y: number } {
  return Boolean(lm && lm.valid && lm.x !== null && lm.y !== null && Number.isFinite(lm.x) && Number.isFinite(lm.y));
}

export default function Skeleton2D({ landmarks, width = 400, height = 400, selectedLandmark = null }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, width, height);

    if (!landmarks.length) return;

    const sx = (x: number) => x * width;
    const sy = (y: number) => y * height;

    // Draw connections only when both endpoints are valid
    ctx.lineWidth = 2;
    for (const [a, b] of CONNECTIONS) {
      if (a >= landmarks.length || b >= landmarks.length) continue;
      const la = landmarks[a];
      const lb = landmarks[b];
      if (!isDrawable(la) || !isDrawable(lb)) continue;

      ctx.strokeStyle = la.is_imputed || lb.is_imputed ? '#f59e0b' : '#60a5fa';
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(sx(la.x), sy(la.y));
      ctx.lineTo(sx(lb.x), sy(lb.y));
      ctx.stroke();
    }

    // Draw joints
    ctx.globalAlpha = 1;
    let missingCount = 0;
    landmarks.forEach((lm) => {
      if (!isDrawable(lm)) {
        missingCount += 1;
        return;
      }
      const isSelected = selectedLandmark === lm.landmark_id;
      const color =
        lm.reliability !== undefined && lm.reliability !== null
          ? reliabilityColor(lm.reliability)
          : lm.is_imputed
          ? '#f59e0b'
          : '#3b82f6';

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx(lm.x), sy(lm.y), isSelected ? 7 : 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isSelected ? '#fde047' : '#ffffff';
      ctx.lineWidth = isSelected ? 2 : 1;
      ctx.stroke();
    });

    if (missingCount > 0) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.9)';
      ctx.font = '11px sans-serif';
      ctx.fillText(`Missing landmarks: ${missingCount}`, 10, height - 10);
    }
  }, [landmarks, width, height, selectedLandmark]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className="border border-gray-300 dark:border-gray-600 rounded-lg bg-gray-900 max-w-full"
    />
  );
}
