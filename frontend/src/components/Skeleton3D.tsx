import { useMemo } from 'react';
import type { Landmark } from '../types';

const CONNECTIONS: [number, number][] = [
  [0,1],[1,2],[2,3],[3,7],[0,4],[4,5],[5,6],[6,8],
  [9,10],[11,12],[11,13],[13,15],[15,17],[15,19],[15,21],
  [12,14],[14,16],[16,18],[16,20],[16,22],
  [11,23],[12,24],[23,24],[23,25],[25,27],[27,29],[27,31],
  [24,26],[26,28],[28,30],[28,32],
];

interface Props {
  landmarks: Landmark[];
  selectedLandmark?: number | null;
}

function reliabilityColor(r: number): string {
  if (r >= 0.8) return '#22c55e';
  if (r >= 0.4) return '#f59e0b';
  return '#ef4444';
}

function isDrawable(lm?: Landmark): lm is Landmark & { x: number; y: number } {
  return Boolean(lm && lm.valid && lm.x !== null && lm.y !== null && Number.isFinite(lm.x) && Number.isFinite(lm.y));
}

export default function Skeleton3D({ landmarks, selectedLandmark = null }: Props) {
  const linePositions = useMemo(() => {
    const pts: number[] = [];
    for (const [a, b] of CONNECTIONS) {
      if (a >= landmarks.length || b >= landmarks.length) continue;
      const la = landmarks[a];
      const lb = landmarks[b];
      if (!isDrawable(la) || !isDrawable(lb)) continue;
      pts.push((la.x - 0.5) * 3, -(la.y - 0.5) * 3, (la.z ?? 0) * 3);
      pts.push((lb.x - 0.5) * 3, -(lb.y - 0.5) * 3, (lb.z ?? 0) * 3);
    }
    return new Float32Array(pts);
  }, [landmarks]);

  return (
    <group>
      {/* Joint spheres */}
      {landmarks.map((lm) => {
        if (!isDrawable(lm)) return null;
        const isSel = selectedLandmark === lm.landmark_id;
        const color = isSel
          ? '#fde047'
          : lm.reliability !== undefined && lm.reliability !== null
          ? reliabilityColor(lm.reliability)
          : lm.is_imputed
          ? '#f59e0b'
          : '#3b82f6';
        return (
          <mesh
            key={lm.landmark_id}
            position={[(lm.x - 0.5) * 3, -(lm.y - 0.5) * 3, (lm.z ?? 0) * 3]}
          >
            <sphereGeometry args={[isSel ? 0.05 : 0.032, 12, 12]} />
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
          <lineBasicMaterial color="#60a5fa" linewidth={1} />
        </lineSegments>
      )}
    </group>
  );
}
