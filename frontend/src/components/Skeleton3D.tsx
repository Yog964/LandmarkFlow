import { useMemo } from 'react';
import type { Landmark } from '../types';
import { POSE_CONNECTIONS } from '../lib/landmarks';

export interface ExtendedLandmark extends Landmark {
  status_category?: string;
}

export interface Transform3D {
  cx: number;
  cy: number;
  cz: number;
  scale: number;
}

interface Props {
  landmarks: ExtendedLandmark[];
  selectedLandmark?: number | null;
  onSelectLandmark?: (id: number) => void;
  trajectory?: [number, number, number][];
  overlayLandmarks?: ExtendedLandmark[];
  showVectors?: boolean;
  lineColor?: string;
  transform?: Transform3D | null;
}

function getLandmarkColor(lm: ExtendedLandmark, isSel: boolean): string {
  if (isSel) return '#facc15';
  if (!lm.valid || lm.status_category === 'unresolved' || lm.status_category === 'missing') {
    return '#ef4444';
  }
  if (lm.status_category === 'reconstructed' || lm.is_imputed) {
    return '#3b82f6';
  }
  if (lm.status_category === 'filtered') {
    return '#06b6d4';
  }
  if (lm.status_category === 'unreliable' || (lm.reliability !== undefined && lm.reliability !== null && lm.reliability < 0.8)) {
    return '#f59e0b';
  }
  return '#10b981';
}

function isDrawable(lm?: ExtendedLandmark): lm is ExtendedLandmark & { x: number; y: number } {
  return Boolean(lm && lm.valid && lm.x !== null && lm.y !== null && Number.isFinite(lm.x) && Number.isFinite(lm.y));
}

export function to3D(
  x: number,
  y: number,
  z: number | null,
  transform?: Transform3D | null,
): [number, number, number] {
  if (!transform) {
    return [(x - 0.5) * 3, -(y - 0.5) * 3, (z ?? 0) * 3];
  }
  return [
    (x - transform.cx) * transform.scale,
    -(y - transform.cy) * transform.scale,
    ((z ?? transform.cz) - transform.cz) * transform.scale,
  ];
}

export function computeShared3DTransform(
  frames: Array<{ landmarks: Array<{ x?: number | null; y?: number | null; z?: number | null; valid?: boolean; x_raw?: number | null; y_raw?: number | null; z_raw?: number | null; valid_raw?: boolean; x_clean?: number | null; y_clean?: number | null; z_clean?: number | null; valid_clean?: boolean }> }>,
): Transform3D | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let sumZ = 0;
  let countZ = 0;

  const sampleEvery = Math.max(1, Math.floor(frames.length / 40));
  for (let i = 0; i < frames.length; i += sampleEvery) {
    for (const lm of frames[i].landmarks) {
      const candidates: Array<[number | null | undefined, number | null | undefined, number | null | undefined, boolean | undefined]> = [
        [lm.x, lm.y, lm.z, lm.valid],
        [lm.x_raw, lm.y_raw, lm.z_raw, lm.valid_raw],
        [lm.x_clean, lm.y_clean, lm.z_clean, lm.valid_clean],
      ];
      for (const [x, y, z, valid] of candidates) {
        if (!valid || x === null || x === undefined || y === null || y === undefined) continue;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (z !== null && z !== undefined && Number.isFinite(z)) {
          sumZ += z;
          countZ += 1;
        }
      }
    }
  }

  if (!Number.isFinite(minX)) return null;
  const span = Math.max(0.25, maxX - minX, maxY - minY);
  return {
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    cz: countZ > 0 ? sumZ / countZ : 0,
    scale: 2.2 / span,
  };
}

export default function Skeleton3D({
  landmarks,
  selectedLandmark = null,
  onSelectLandmark,
  trajectory = [],
  overlayLandmarks,
  showVectors = false,
  lineColor = '#60a5fa',
  transform = null,
}: Props) {
  const linePositions = useMemo(() => {
    const pts: number[] = [];
    for (const [a, b] of POSE_CONNECTIONS) {
      if (a >= landmarks.length || b >= landmarks.length) continue;
      const la = landmarks[a];
      const lb = landmarks[b];
      if (!isDrawable(la) || !isDrawable(lb)) continue;
      pts.push(...to3D(la.x, la.y, la.z, transform));
      pts.push(...to3D(lb.x, lb.y, lb.z, transform));
    }
    return new Float32Array(pts);
  }, [landmarks, transform]);

  const overlayPositions = useMemo(() => {
    if (!overlayLandmarks || overlayLandmarks.length === 0) return new Float32Array(0);
    const pts: number[] = [];
    for (const [a, b] of POSE_CONNECTIONS) {
      if (a >= overlayLandmarks.length || b >= overlayLandmarks.length) continue;
      const la = overlayLandmarks[a];
      const lb = overlayLandmarks[b];
      if (!isDrawable(la) || !isDrawable(lb)) continue;
      pts.push(...to3D(la.x, la.y, la.z, transform));
      pts.push(...to3D(lb.x, lb.y, lb.z, transform));
    }
    return new Float32Array(pts);
  }, [overlayLandmarks, transform]);

  const vectorPositions = useMemo(() => {
    if (!showVectors || !overlayLandmarks || overlayLandmarks.length === 0) return new Float32Array(0);
    const pts: number[] = [];
    for (const lm of landmarks) {
      if (!isDrawable(lm)) continue;
      const raw = overlayLandmarks[lm.landmark_id];
      if (!isDrawable(raw)) continue;
      const p1 = to3D(raw.x, raw.y, raw.z, transform);
      const p2 = to3D(lm.x, lm.y, lm.z, transform);
      if (Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]) > 1e-4) {
        pts.push(...p1, ...p2);
      }
    }
    return new Float32Array(pts);
  }, [landmarks, overlayLandmarks, showVectors, transform]);

  const trajectoryPositions = useMemo(() => {
    if (trajectory.length < 2) return new Float32Array(0);
    const pts: number[] = [];
    for (let i = 0; i < trajectory.length - 1; i++) {
      pts.push(...trajectory[i], ...trajectory[i + 1]);
    }
    return new Float32Array(pts);
  }, [trajectory]);

  return (
    <group>
      {/* Optional Raw Overlay Wireframe */}
      {overlayPositions.length > 0 && (
        <lineSegments>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[overlayPositions, 3]} />
          </bufferGeometry>
          <lineBasicMaterial color="#94a3b8" transparent opacity={0.4} />
        </lineSegments>
      )}

      {/* Optional 3D Displacement Vectors */}
      {vectorPositions.length > 0 && (
        <lineSegments>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[vectorPositions, 3]} />
          </bufferGeometry>
          <lineBasicMaterial color="#facc15" />
        </lineSegments>
      )}

      {/* Selected Landmark Trajectory */}
      {trajectoryPositions.length > 0 && (
        <lineSegments>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[trajectoryPositions, 3]} />
          </bufferGeometry>
          <lineBasicMaterial color="#fde047" />
        </lineSegments>
      )}

      {/* Joint spheres */}
      {landmarks.map((lm) => {
        if (!isDrawable(lm)) return null;
        const isSel = selectedLandmark === lm.landmark_id;
        const color = getLandmarkColor(lm, isSel);
        return (
          <mesh
            key={lm.landmark_id}
            position={to3D(lm.x, lm.y, lm.z, transform)}
            onClick={(e) => {
              if (onSelectLandmark) {
                e.stopPropagation();
                onSelectLandmark(lm.landmark_id);
              }
            }}
          >
            <sphereGeometry args={[isSel ? 0.052 : 0.03, 12, 12]} />
            <meshStandardMaterial color={color} />
          </mesh>
        );
      })}

      {/* Limb lines */}
      {linePositions.length > 0 && (
        <lineSegments>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[linePositions, 3]} />
          </bufferGeometry>
          <lineBasicMaterial color={lineColor} />
        </lineSegments>
      )}
    </group>
  );
}
