// Pure deterministic 3D highland valley terrain, forest cover, and line-of-sight math.
// Zero Three.js dependencies so simulation & unit tests share exact ground height and cover zones.

import type { ForestZone } from './types';

export const WORLD_HALF_X = 72;
export const WORLD_HALF_Z = 72;

export const PLAYABLE_HALF_X = 36;
export const PLAYABLE_HALF_Z = 27;

// Player deployment zone (southern valley half: z in [5, 24], x in [-30, 30])
export const DEPLOY_MIN_X = -30;
export const DEPLOY_MAX_X = 30;
export const DEPLOY_MIN_Z = 5;
export const DEPLOY_MAX_Z = 24;

export const WATER_LEVEL = -0.52;

/**
 * Tactical battlefield woodland cover groves.
 * Provide arrow protection, slow cavalry sharply, and block long-range line of sight for ambushes.
 */
export const FOREST_ZONES: ForestZone[] = [
  { id: 'west_woods', name: 'Westwald', x: -24.5, z: -3.5, radius: 7.4 },
  { id: 'north_grove', name: 'Nordhain', x: 10.5, z: -8.5, radius: 6.4 },
  { id: 'south_copse', name: 'Südgehölz', x: -23.0, z: 14.5, radius: 5.5 },
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Centerline X coordinate of the winding highland stream as a function of Z.
 */
export function riverCenterX(z: number): number {
  return 24.5 + Math.sin(z * 0.065) * 4.2 + Math.cos(z * 0.032) * 2.1;
}

/**
 * Half-width of the stream channel at a given Z.
 */
export function riverHalfWidth(z: number): number {
  return 3.4 + Math.sin(z * 0.11 + 1.2) * 0.55;
}

/**
 * True if (x, z) lies on the shallow stone ford or wooden bridge crossing.
 */
export function isFordAt(x: number, z: number): boolean {
  const cx = riverCenterX(z);
  const distToRiver = Math.abs(x - cx);
  if (distToRiver > riverHalfWidth(z) + 1.5) return false;
  // Stone ford near center-south (z in [-2, 6]) and timber bridge near north (z in [-15, -11])
  return (z >= -2.5 && z <= 5.5) || (z >= -15 && z <= -11);
}

/**
 * Deterministic realistic European valley heightfield.
 * - Tactical central knoll around (-7.5, -1.5) rising to ~2.1m for high-ground archery & LOS occlusion
 * - Gentle rolling meadow hills on west flank
 * - Carved stream channel on east flank (x ~ 24)
 * - Rising northern watchtower hill at (x: -12, z: -36)
 * - Natural mountain/cliff rim enclosing the valley beyond the playable area
 */
export function groundHeightAt(x: number, z: number): number {
  // Subtle multi-octave rolling hills
  let h =
    Math.sin(x * 0.055 + 0.4) * Math.cos(z * 0.06 - 0.2) * 0.72 +
    Math.sin(x * 0.12 - z * 0.09) * 0.24 +
    Math.cos(x * 0.03 + z * 0.04) * 0.35;

  // Central-west tactical ridge / knoll (great for archers & holding high ground)
  const knollDx = (x + 7.5) / 14.5;
  const knollDz = (z + 1.5) / 10.5;
  const knollDistSq = knollDx * knollDx + knollDz * knollDz;
  h += 1.95 * Math.exp(-knollDistSq * 1.15);

  // Secondary gentle rise on the southwest flank
  const swDx = (x + 21) / 13;
  const swDz = (z - 15) / 12;
  h += 1.15 * Math.exp(-(swDx * swDx + swDz * swDz));

  // Northern ridge where the ruined stone watchtower stands
  const towerDx = (x + 12) / 16;
  const towerDz = (z + 36) / 11;
  h += 4.8 * Math.exp(-(towerDx * towerDx + towerDz * towerDz));

  // Natural perimeter highlands outside playable rectangle (no floating box edges)
  const edgeX = Math.max(0, Math.abs(x) - (PLAYABLE_HALF_X + 2));
  const edgeZ = Math.max(0, Math.abs(z) - (PLAYABLE_HALF_Z + 2));
  const radialOut = Math.sqrt(edgeX * edgeX + edgeZ * edgeZ);
  if (radialOut > 0) {
    const rimFactor = smoothstep(0, 32, radialOut);
    const cragNoise =
      1.0 +
      0.38 * Math.sin(x * 0.14 + z * 0.11) +
      0.22 * Math.cos(x * 0.27 - z * 0.19);
    h += rimFactor * rimFactor * 14.5 * cragNoise;
  }

  // Carve the winding stream valley along the east flank
  const rx = riverCenterX(z);
  const rw = riverHalfWidth(z);
  const rDist = Math.abs(x - rx);
  if (rDist < rw + 6.5) {
    const bankBlend = 1 - smoothstep(rw * 0.45, rw + 6.0, rDist);
    // Keep stone ford shallower so troops wade across smoothly
    const fordShallow =
      z >= -3 && z <= 6 ? smoothstep(5, 0, Math.abs(z - 1.5)) * 0.72 : 0;
    const channelTarget = WATER_LEVEL - 0.85 + fordShallow * 0.62;
    h = h * (1 - bankBlend) + channelTarget * bankBlend;
  }

  return h;
}

/**
 * Approximate surface normal via finite differences.
 */
export function terrainNormalAt(
  x: number,
  z: number,
): { nx: number; ny: number; nz: number } {
  const eps = 0.35;
  const hL = groundHeightAt(x - eps, z);
  const hR = groundHeightAt(x + eps, z);
  const hD = groundHeightAt(x, z - eps);
  const hU = groundHeightAt(x, z + eps);
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  return { nx: nx / len, ny: ny / len, nz: nz / len };
}

/**
 * Returns the tactical forest zone covering (x, z), or null if in open ground.
 */
export function getForestAt(x: number, z: number): ForestZone | null {
  for (const f of FOREST_ZONES) {
    const dx = x - f.x;
    const dz = z - f.z;
    if (dx * dx + dz * dz <= f.radius * f.radius) {
      return f;
    }
  }
  return null;
}

/**
 * Symmetric line-of-sight & ambush concealment check used identically by BOTH player and AI.
 * - Clear weather (fogOfWar = false): full battlefield visibility.
 * - Fog of War stages: checks weather sight radius, forest concealment (hiding inside woods unless within 11.5m),
 *   and terrain ridge/knoll occlusion between observer eye height and target height.
 */
export function hasLineOfSight(
  observerX: number,
  observerZ: number,
  targetX: number,
  targetZ: number,
  visibilityRadius: number,
  fogOfWar: boolean,
  observerIsElevatedBonus = 0,
): boolean {
  if (!fogOfWar) return true;

  const dist = Math.hypot(targetX - observerX, targetZ - observerZ);
  // Point-blank proximity is always spotted (shouts, clanking steel)
  if (dist <= 9.5) return true;

  const targetForest = getForestAt(targetX, targetZ);
  const obsY = groundHeightAt(observerX, observerZ);
  const tgtY = groundHeightAt(targetX, targetZ);

  // High ground extends vision slightly
  const elevationVisionBonus = Math.max(0, obsY - 1.2) * 3.2 + observerIsElevatedBonus;
  const effectiveRadius = visibilityRadius + elevationVisionBonus;
  if (dist > effectiveRadius) return false;

  // Troops concealed inside a forest grove stay hidden beyond close scouting distance
  if (targetForest && dist > 12.5) {
    const depthInForest =
      targetForest.radius -
      Math.hypot(targetX - targetForest.x, targetZ - targetForest.z);
    if (depthInForest > 1.4) return false;
  }

  // Sample terrain ridge occlusion & intervening dense woodland along sightline
  const samples = Math.max(4, Math.min(12, Math.ceil(dist / 3.5)));
  const eyeObsY = obsY + 2.1;
  const eyeTgtY = tgtY + 2.0;
  let forestSteps = 0;

  for (let i = 1; i < samples; i++) {
    const t = i / samples;
    const sx = observerX + (targetX - observerX) * t;
    const sz = observerZ + (targetZ - observerZ) * t;
    const rayY = eyeObsY + (eyeTgtY - eyeObsY) * t;
    const groundY = groundHeightAt(sx, sz);

    // Ridge/knoll blocks sight when terrain rises above the eye-to-eye ray
    if (groundY > rayY + 0.35) {
      return false;
    }

    if (getForestAt(sx, sz)) {
      forestSteps++;
      if (forestSteps >= 2) return false;
    }
  }

  return true;
}

/**
 * True if the coordinate is submerged in deep stream water (excluding stone ford).
 */
export function isDeepWaterAt(x: number, z: number): boolean {
  if (isFordAt(x, z)) return false;
  return groundHeightAt(x, z) < WATER_LEVEL - 0.18;
}

/**
 * True if (x, z) is a valid placement position in the southern Bauphase deployment zone.
 */
export function isInDeploymentZone(x: number, z: number): boolean {
  if (
    x < DEPLOY_MIN_X ||
    x > DEPLOY_MAX_X ||
    z < DEPLOY_MIN_Z ||
    z > DEPLOY_MAX_Z
  ) {
    return false;
  }
  return !isDeepWaterAt(x, z);
}

/**
 * Clamps a tactical movement position to the playable valley bounds.
 */
export function clampToPlayable(
  x: number,
  z: number,
): { x: number; z: number } {
  return {
    x: Math.max(-PLAYABLE_HALF_X + 2, Math.min(PLAYABLE_HALF_X - 2, x)),
    z: Math.max(-PLAYABLE_HALF_Z + 2, Math.min(PLAYABLE_HALF_Z - 2, z)),
  };
}

/**
 * Dirt cart road centerline X for a given Z (links southern camp to northern watchtower).
 */
export function roadCenterX(z: number): number {
  return -3.5 + Math.sin(z * 0.055 + 0.5) * 6.5 - smoothstep(-10, -34, z) * 5.5;
}
