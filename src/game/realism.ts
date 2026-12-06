import {
  getForestAt,
  groundHeightAt,
  PLAYABLE_HALF_X,
  PLAYABLE_HALF_Z,
} from './terrain';
import {
  type AutonomyEvaluationResult,
  sanitizeNavigablePoint,
} from './tactics';
import type {
  BattleState,
  FireRiskStatus,
  Fortification,
  Regiment,
  RegimentTemperament,
  UnitType,
  Waypoint,
  WeatherConfig,
} from './types';
import { UNIT_DEFINITIONS } from './units';

export const COMMANDER_AURA_RADIUS = 16.0;
export const HORN_DIRECT_RADIUS = 11.0;
export const MESSENGER_SPEED = 16.5;

export const TEMPERAMENT_LABELS: Record<RegimentTemperament, string> = {
  stoic: 'Stoisch',
  hotheaded: 'Hitzköpfig',
  cautious: 'Vorsichtig',
};

export const TEMPERAMENT_DESCRIPTIONS: Record<RegimentTemperament, string> = {
  stoic: 'Standhaft in der Linie, geringe Eigensturm-Neigung, hohe Disziplin.',
  hotheaded: 'Stürmt eigenmächtig nach, sucht Durchbrüche — schwer zurückzuhalten.',
  cautious: 'Meidet Eigenbeschuss und Fallen, weicht bei Übermacht früher aus.',
};

/**
 * Deterministic Mulberry32 PRNG step mutating state.rngState so every battle
 * has organic probabilities while remaining reproducible in unit tests.
 */
export function nextRandom(state: { rngState: number }): number {
  let t = (state.rngState = (state.rngState + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function createSeededRng(seed: number): () => number {
  const box = { rngState: seed | 0 };
  return () => nextRandom(box);
}

/**
 * Assigns a regiment's battlefield temperament with probabilistic variation
 * so even regiments of the same unit class do not all react identically.
 */
export function assignRegimentTemperament(
  type: UnitType,
  rng: () => number,
): RegimentTemperament {
  if (type === 'commander') return 'stoic';
  const def = UNIT_DEFINITIONS[type];
  const roll = rng();
  if (roll < 0.72) return def.defaultTemperament;
  if (roll < 0.86) {
    return def.defaultTemperament === 'stoic' ? 'cautious' : 'stoic';
  }
  return def.defaultTemperament === 'hotheaded' ? 'cautious' : 'hotheaded';
}

/**
 * Computes realistic courier / horn order delivery delay (seconds).
 * - Within direct horn/voice range (<= 11m): brisk 0.18s reaction.
 * - Beyond horn range: mounted messenger rides from Feldherr to regiment.
 * - If the army's Feldherr has fallen: chain-of-command slows by 2x!
 */
export function computeMessengerEta(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  commanderAlive: boolean,
  inCombat: boolean,
): { eta: number; needsRider: boolean } {
  const dist = Math.hypot(toX - fromX, toZ - fromZ);
  const combatFriction = inCombat ? 0.25 : 0;

  if (commanderAlive && dist <= HORN_DIRECT_RADIUS) {
    return {
      eta: Math.max(0.16, 0.18 + combatFriction * 0.6),
      needsRider: false,
    };
  }

  const baseRide = Math.max(0.38, Math.min(2.65, dist / MESSENGER_SPEED + 0.14));
  const penalty = commanderAlive ? 1.0 : 2.0;
  return {
    eta: Math.min(4.8, baseRide * penalty + combatFriction),
    needsRider: true,
  };
}

export interface FriendlyFireAssessment {
  risk: number; // 0..1 estimated probability of hitting allies along arc
  status: FireRiskStatus;
  decision: 'fire' | 'hold_fire' | 'switch_target' | 'reposition';
  alternativeTargetId?: number;
  repositionPos?: Waypoint;
}

/**
 * Computes ballistic friendly-fire risk along a parabolic arc from shooterReg to targetReg.
 * Archers on higher elevation or firing long high arcs clear friendly shields safely;
 * flat shots into dense friendly melee carry high risk.
 */
export function computeArcFriendlyFireRisk(
  shooterReg: Regiment,
  targetReg: Regiment,
  allies: Regiment[],
  weather: WeatherConfig,
): number {
  const def = UNIT_DEFINITIONS[shooterReg.type];
  const dx = targetReg.x - shooterReg.x;
  const dz = targetReg.z - shooterReg.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1.65) return 0.9;

  const dirX = dx / dist;
  const dirZ = dz / dist;
  const gravity = 16.5;

  const shooterGroundY = groundHeightAt(shooterReg.x, shooterReg.z);
  const startY = shooterGroundY + 1.55;
  const endY = groundHeightAt(targetReg.x, targetReg.z) + 1.0;
  // Arrows loft steeply at range (>6.5m) to clear friendly shields; javelins fly much flatter!
  const loftSpeed =
    def.projectileType === 'arrow' && dist > 6.5
      ? 14.5
      : Math.max(14, def.projectileSpeed || 19.5);
  const arcFlightTime = Math.max(0.26, dist / loftSpeed);
  const vy =
    (endY - startY + 0.5 * gravity * arcFlightTime * arcFlightTime) /
    arcFlightTime;

  let maxRisk = 0;

  for (const ally of allies) {
    if (ally.id === shooterReg.id || ally.aliveCount <= 0) continue;

    const ax = ally.x - shooterReg.x;
    const az = ally.z - shooterReg.z;
    const along = ax * dirX + az * dirZ;
    const perp = Math.abs(ax * -dirZ + az * dirX);

    // Point-blank self-defense (< 4.8m, unengaged threat): only block if an ally stands directly BETWEEN shooter and enemy!
    if (dist < 4.8 && (!targetReg.inCombat || dist < 3.6)) {
      if (along > 0.7 && along < dist - 0.5 && perp < 1.85) {
        maxRisk = Math.max(maxRisk, 0.78);
      }
      continue;
    }

    // Genuine close melee tangle with target (never triggered by allies standing behind/beside the shooter or 4m away!)
    const distToTarget = Math.hypot(ally.x - targetReg.x, ally.z - targetReg.z);
    const baseTangle = def.projectileType === 'javelin' ? 2.9 : 2.6;
    const tangleRadius = ally.inCombat && targetReg.inCombat ? baseTangle + 0.65 : baseTangle;
    if (distToTarget < tangleRadius && along > 1.2) {
      const tangleRisk =
        0.72 + Math.max(0, (tangleRadius - distToTarget) / tangleRadius) * 0.25;
      maxRisk = Math.max(maxRisk, Math.min(0.98, tangleRisk));
      continue;
    }

    const t = along / dist;
    if (t < 0.1 || t > 1.08) continue;

    // Perpendicular firing lane width + wind drift (wider for flat javelins than steep arrows)
    const baseCorridor = def.projectileType === 'javelin' ? 3.8 : 3.3;
    const corridorHalf = baseCorridor + Math.min(1.0, weather.windSpeed * 0.22);
    if (perp > corridorHalf) continue;

    // Height of projectile arc at ally's distance
    const timeAtAlly = Math.max(
      0.05,
      Math.min(arcFlightTime * 1.06, t * arcFlightTime),
    );
    const arcY =
      startY + vy * timeAtAlly - 0.5 * gravity * timeAtAlly * timeAtAlly;
    const allyGroundY = groundHeightAt(ally.x, ally.z);
    const highGroundAdvantage = Math.max(0, shooterGroundY - allyGroundY);
    const clearance = arcY - allyGroundY + highGroundAdvantage * 0.35;

    // Overhead clearance: if arrow clears ~2.45m (above 1.85m soldiers & shields) and ally is not locked on target
    if (clearance > 2.45 && distToTarget >= tangleRadius) {
      // Safe overhead volley from high ground or steep arc!
      maxRisk = Math.max(maxRisk, 0.08);
      continue;
    }

    // Flat shot directly through friendly ranks standing in front
    if (clearance <= 2.15) {
      const lateralFactor = 1 - perp / corridorHalf;
      const flatRisk = 0.52 + lateralFactor * 0.38 + (clearance < 1.65 ? 0.1 : 0);
      maxRisk = Math.max(maxRisk, Math.min(0.96, flatRisk));
    } else {
      // Marginal clearance (2.15..2.45m)
      maxRisk = Math.max(maxRisk, 0.32);
    }
  }

  return Math.max(0, Math.min(1, maxRisk));
}

/**
 * Risk-aware Friendly Fire decision for ranged regiments ("handeln auch nicht dumm"):
 * Evaluates arc clearance over allies, checks safer targets in range, and probabilistically
 * decides whether to fire, switch target, hold fire, or sidestep for a clearer firing lane.
 */
export function evaluateFriendlyFireRisk(
  shooterReg: Regiment,
  targetReg: Regiment,
  allies: Regiment[],
  enemies: Regiment[],
  weather: WeatherConfig,
  effectiveRange: number,
  rng: () => number,
): FriendlyFireAssessment {
  if (shooterReg.maxAmmo > 0 && shooterReg.ammo <= 0) {
    return { risk: 0, status: 'empty', decision: 'hold_fire' };
  }

  const risk = computeArcFriendlyFireRisk(shooterReg, targetReg, allies, weather);

  if (risk < 0.24) {
    return { risk, status: 'clear', decision: 'fire' };
  }

  // Look for a cleaner spotted enemy target within range (prefer closest clear target!)
  let bestAlt: Regiment | null = null;
  let bestAltRisk = risk - 0.16;
  let bestAltDist = Infinity;
  for (const e of enemies) {
    if (e.id === targetReg.id || e.aliveCount <= 0) continue;
    if (shooterReg.team === 'player' && !e.spottedByPlayer) continue;
    if (shooterReg.team === 'enemy' && !e.spottedByEnemy) continue;
    const d = Math.hypot(e.x - shooterReg.x, e.z - shooterReg.z);
    if (d > effectiveRange || d < 1.7) continue;
    const altRisk = computeArcFriendlyFireRisk(shooterReg, e, allies, weather);
    const clearlySafer = altRisk < 0.24 && (bestAltRisk >= 0.24 || d < bestAltDist);
    if (clearlySafer || (altRisk < bestAltRisk - 0.05)) {
      bestAltRisk = altRisk;
      bestAltDist = d;
      bestAlt = e;
    }
  }

  const tempHoldBias =
    shooterReg.temperament === 'cautious'
      ? 0.16
      : shooterReg.temperament === 'hotheaded'
        ? -0.22
        : 0.06;
  const stanceHoldBias =
    shooterReg.stance === 'aggressive'
      ? -0.22
      : shooterReg.stance === 'hold'
        ? 0.12
        : 0;
  const auraDiscipline = shooterReg.underCommanderAura ? 0.08 : 0;

  // High risk (>= 0.56): smart archers prefer switching to an obvious clear target, holding fire, or stepping aside
  if (risk >= 0.56) {
    if (bestAlt && bestAltRisk < 0.36) {
      const switchProb =
        bestAltRisk < 0.24
          ? 0.96
          : Math.max(0.35, Math.min(0.96, 0.82 + tempHoldBias + auraDiscipline));
      if (rng() < switchProb) {
        return {
          risk,
          status: 'risky',
          decision: 'switch_target',
          alternativeTargetId: bestAlt.id,
        };
      }
    }

    const holdProb =
      risk >= 0.72 &&
      shooterReg.temperament !== 'hotheaded' &&
      shooterReg.stance !== 'aggressive'
        ? 0.96
        : Math.max(
            0.25,
            Math.min(0.97, 0.88 + tempHoldBias + stanceHoldBias + auraDiscipline),
          );
    if (rng() < holdProb) {
      // If allowed to maneuver (balanced stance, no custom waypoints), occasionally step sideways for a clear lane
      if (
        shooterReg.stance === 'balanced' &&
        shooterReg.waypoints.length === 0 &&
        rng() < 0.32
      ) {
        const dx = targetReg.x - shooterReg.x;
        const dz = targetReg.z - shooterReg.z;
        const len = Math.hypot(dx, dz) || 1;
        const side = rng() < 0.5 ? 1 : -1;
        const perpX = (-dz / len) * side * 5.2;
        const perpZ = (dx / len) * side * 5.2;
        return {
          risk,
          status: 'blocked',
          decision: 'reposition',
          repositionPos: sanitizeNavigablePoint(
            shooterReg.x + perpX,
            shooterReg.z + perpZ,
          ),
        };
      }
      return { risk, status: 'blocked', decision: 'hold_fire' };
    }

    // Reckless or aggressive fire despite high risk
    return { risk, status: 'risky', decision: 'fire' };
  }

  // Moderate risk (0.22..0.56): switch target if easy, otherwise usually fire with caution
  if (bestAlt && bestAltRisk < 0.16 && rng() < 0.65 + tempHoldBias) {
    return {
      risk,
      status: 'risky',
      decision: 'switch_target',
      alternativeTargetId: bestAlt.id,
    };
  }

  const cautiousHoldProb = Math.max(
    0.05,
    Math.min(0.75, 0.26 + tempHoldBias + stanceHoldBias),
  );
  if (rng() < cautiousHoldProb) {
    return { risk, status: 'blocked', decision: 'hold_fire' };
  }

  return { risk, status: 'risky', decision: 'fire' };
}

export interface BallisticAimSolution {
  aimX: number;
  aimZ: number;
  leadX: number;
  leadZ: number;
  vx: number;
  vy: number;
  vz: number;
  flightTime: number;
  maxScatterRadius: number;
}

/**
 * Computes a realistic ballistic firing solution with iterative target-motion lead aiming,
 * human estimation variance, partial crosswind compensation, and distance-scaled bell-curve scatter.
 * Applies symmetrically to both archers (lofted arrows) and skirmishers (flatter javelins).
 */
export function computeBallisticAimSolution(params: {
  shooterX: number;
  shooterZ: number;
  targetX: number;
  targetZ: number;
  targetVx: number;
  targetVz: number;
  projectileType: 'arrow' | 'javelin';
  projectileSpeed: number;
  shooterMorale: number;
  shooterFatigue: number;
  shooterSpeed: number;
  shooterTemperament: RegimentTemperament;
  underCommanderAura: boolean;
  weather: WeatherConfig;
  rng: () => number;
}): BallisticAimSolution {
  const {
    shooterX,
    shooterZ,
    targetX,
    targetZ,
    targetVx,
    targetVz,
    projectileType,
    projectileSpeed,
    shooterMorale,
    shooterFatigue,
    shooterSpeed,
    shooterTemperament,
    underCommanderAura,
    weather,
    rng,
  } = params;

  const isArrow = projectileType === 'arrow';
  const gravity = 16.5;

  // Human lead-estimation efficiency: disciplined/fresh/close shooters lead well; panicked/tired/long-range err slightly
  const baseDist = Math.hypot(targetX - shooterX, targetZ - shooterZ) || 1;
  const speedForDist = (d: number) =>
    isArrow && d > 6.5 ? 14.5 : Math.max(14, projectileSpeed || 19.5);

  const rangeErr = Math.min(0.14, (baseDist / 26) * 0.11);
  const stressErr =
    (shooterMorale < 50 ? 0.08 : 0) +
    (shooterFatigue > 68 ? 0.06 : 0) +
    (shooterTemperament === 'hotheaded' ? 0.06 : 0) -
    (underCommanderAura ? 0.04 : 0);
  const leadJitterSpan = Math.max(0.05, 0.07 + rangeErr + stressErr);
  // Centered human estimate around ~0.95 (slightly conservative lead, triangular variance)
  const leadFactor = Math.max(
    0.58,
    Math.min(1.16, 0.95 + (rng() - rng()) * leadJitterSpan),
  );

  // 2-pass iterative intercept solver for moving targets (infantry & galloping cavalry)
  const cappedVx = Math.max(-7.5, Math.min(7.5, targetVx));
  const cappedVz = Math.max(-7.5, Math.min(7.5, targetVz));
  const t0 = Math.max(0.2, Math.min(2.3, baseDist / speedForDist(baseDist)));
  let leadX = targetX + cappedVx * t0 * leadFactor;
  let leadZ = targetZ + cappedVz * t0 * leadFactor;

  const dist1 = Math.hypot(leadX - shooterX, leadZ - shooterZ) || 1;
  const launchSpeed = speedForDist(dist1);
  const flightTime = Math.max(0.22, Math.min(2.35, dist1 / launchSpeed));
  leadX = targetX + cappedVx * flightTime * leadFactor;
  leadZ = targetZ + cappedVz * flightTime * leadFactor;

  // Experienced shooters partially compensate for crosswind (~44% for arrows, ~35% for javelins)
  const windComp =
    (isArrow ? 0.44 : 0.35) * (underCommanderAura ? 1.15 : 1.0);
  const windDriftHalfT2 = 0.5 * flightTime * flightTime;
  const windCompX = -weather.windX * windDriftHalfT2 * (isArrow ? 0.55 : 0.25) * windComp;
  const windCompZ = -weather.windZ * windDriftHalfT2 * (isArrow ? 0.55 : 0.25) * windComp;

  // Distance-scaled realistic max scatter radius
  const normRange = isArrow
    ? Math.min(1.15, dist1 / 25.5)
    : Math.min(1.15, dist1 / 15.0);
  const baseMaxScatter = isArrow
    ? 0.32 + normRange * 1.38
    : 0.24 + normRange * 0.68;
  const moraleMult = shooterMorale < 50 ? 1.3 : 1.0;
  const fatigueMult =
    shooterFatigue > 55 ? 1 + ((shooterFatigue - 55) / 45) * 0.22 : 1.0;
  const windMult = 1 + weather.windSpeed * (isArrow ? 0.13 : 0.05);
  const moveMult = shooterSpeed > 0.6 ? 1.24 : 1.0;
  const auraMult = underCommanderAura ? 0.9 : 1.0;

  const maxScatterRadius =
    baseMaxScatter * moraleMult * fatigueMult * windMult * moveMult * auraMult;

  // True centered bell-shaped disk distribution (mode at 0, mean ~0.33 * maxScatterRadius — NEVER a hollow ring!)
  const scatterAngle = rng() * Math.PI * 2;
  const radialSample = Math.abs(rng() - rng());
  const scatterDist = radialSample * maxScatterRadius;

  const aimX = leadX + windCompX + Math.cos(scatterAngle) * scatterDist;
  const aimZ = leadZ + windCompZ + Math.sin(scatterAngle) * scatterDist;

  const startY = groundHeightAt(shooterX, shooterZ) + 1.45;
  const targetY = groundHeightAt(aimX, aimZ) + 1.0;

  const dx = aimX - shooterX;
  const dz = aimZ - shooterZ;
  const finalDist = Math.hypot(dx, dz) || 1;
  const finalFlightTime = Math.max(0.22, finalDist / speedForDist(finalDist));

  const vx = dx / finalFlightTime;
  const vz = dz / finalFlightTime;
  const vy =
    (targetY - startY + 0.5 * gravity * finalFlightTime * finalFlightTime) /
    finalFlightTime;

  return {
    aimX,
    aimZ,
    leadX,
    leadZ,
    vx,
    vy,
    vz,
    flightTime: finalFlightTime,
    maxScatterRadius,
  };
}

export interface RangedFireDiscipline {
  holdToConserve: boolean;
  cooldownMult: number;
  priorityPenalty: number; // Added to effective target distance when auto-picking targets (lower = preferred)
  reason?: string;
}

/**
 * Models realistic ammo conservation and target-value discipline for archers (18 volleys)
 * and skirmishers (8 armor-piercing javelins), symmetrically for both armies.
 */
export function computeRangedFireDiscipline(
  shooterReg: Regiment,
  targetReg: Regiment,
  dist: number,
  effectiveRange: number,
): RangedFireDiscipline {
  const shooterDef = UNIT_DEFINITIONS[shooterReg.type];
  const targetDef = UNIT_DEFINITIONS[targetReg.type];
  const isJavelin = shooterDef.projectileType === 'javelin';
  const ammoRatio =
    shooterReg.maxAmmo > 0 ? shooterReg.ammo / shooterReg.maxAmmo : 1;

  // Determine whether the shot hits the target's frontal shields or exposed flank/rear
  const toShooterX = shooterReg.x - targetReg.x;
  const toShooterZ = shooterReg.z - targetReg.z;
  const len = Math.hypot(toShooterX, toShooterZ) || 1;
  const tFwdX = Math.sin(targetReg.facing);
  const tFwdZ = Math.cos(targetReg.facing);
  const frontDot = (toShooterX * tFwdX + toShooterZ * tFwdZ) / len;
  const hittingFrontalShieldwall =
    targetReg.formation === 'shieldwall' && targetDef.hasShield && frontDot > 0.25;
  const isFlankShot = frontDot < -0.15;

  // Target priority score adjustment for smart auto-targeting (lower = more attractive target)
  let priorityPenalty = 0;
  if (isFlankShot) priorityPenalty -= 4.5;
  if (!targetDef.hasShield) priorityPenalty -= 3.5;
  if (hittingFrontalShieldwall) {
    priorityPenalty += isJavelin ? 1.5 : 8.5;
  }
  if (isJavelin && (targetReg.type === 'housecarl' || targetDef.isCavalry)) {
    priorityPenalty -= 4.0;
  }
  if (isJavelin && targetDef.isRanged && dist > 11.0) {
    priorityPenalty += 6.5;
  }

  // Aggressive stance fires at full tempo without holding back ammo
  if (shooterReg.stance === 'aggressive') {
    return {
      holdToConserve: false,
      cooldownMult: 0.95,
      priorityPenalty,
    };
  }

  const manualOrder = shooterReg.targetRegimentId === targetReg.id;
  const extremeRange = dist > effectiveRange * 0.78;
  const closeKillingZone = dist <= effectiveRange * 0.58 || isFlankShot;

  if (!isJavelin) {
    // ARCHERS (18 volleys): conserve arrows against locked frontal shieldwalls & extreme distance!
    if (hittingFrontalShieldwall && dist > 10.5) {
      if (!manualOrder && ammoRatio <= 0.38) {
        return {
          holdToConserve: true,
          cooldownMult: 1.85,
          priorityPenalty,
          reason: 'Spart letzte Pfeile gegen frontalen Schildwall',
        };
      }
      return {
        holdToConserve: false,
        cooldownMult: extremeRange ? 1.85 : 1.58,
        priorityPenalty,
      };
    }
    if (extremeRange) {
      return {
        holdToConserve: false,
        cooldownMult: ammoRatio <= 0.35 ? 1.65 : 1.38,
        priorityPenalty,
      };
    }
    return {
      holdToConserve: false,
      cooldownMult: closeKillingZone ? 0.96 : 1.08,
      priorityPenalty,
    };
  }

  // SKIRMISHERS (8 armor-piercing javelins): save scarce javelins for effective range & armored/close foes!
  if (!manualOrder && dist > effectiveRange * 0.84 && targetDef.isRanged && ammoRatio <= 0.75) {
    return {
      holdToConserve: true,
      cooldownMult: 1.6,
      priorityPenalty,
      reason: 'Spart Wurfspeere für nähere oder gepanzerte Ziele',
    };
  }
  if (extremeRange) {
    return {
      holdToConserve: false,
      cooldownMult: 1.42,
      priorityPenalty,
    };
  }
  if (targetReg.type === 'housecarl' || targetDef.isCavalry || closeKillingZone) {
    return {
      holdToConserve: false,
      cooldownMult: 0.95,
      priorityPenalty,
    };
  }
  return {
    holdToConserve: false,
    cooldownMult: 1.12,
    priorityPenalty,
  };
}

/**
 * Computes Push-of-Pike physical ground pressure between engaged melee formations.
 * Heavier, fresher, higher-cohesion, uphill formations slowly shove lighter/tired foes back.
 */
export function computePushOfPikeForce(
  reg: Regiment,
  opposingRegs: Regiment[],
): { fx: number; fz: number } {
  const def = UNIT_DEFINITIONS[reg.type];
  if (def.isRanged || reg.aliveCount <= 0 || reg.isRouting) {
    return { fx: 0, fz: 0 };
  }

  const regWeight =
    reg.aliveCount *
    def.mass *
    (0.62 + reg.cohesion / 200) *
    (1 - reg.fatigue / 280) *
    (reg.formation === 'shieldwall' ? 1.24 : reg.formation === 'wedge' ? 1.12 : 1.0);
  const regY = groundHeightAt(reg.x, reg.z);

  let fx = 0;
  let fz = 0;

  for (const opp of opposingRegs) {
    if (opp.aliveCount <= 0 || opp.isRouting) continue;
    const oppDef = UNIT_DEFINITIONS[opp.type];
    if (oppDef.isRanged) continue;

    const dx = reg.x - opp.x;
    const dz = reg.z - opp.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.2 || dist > 6.2) continue;

    const oppWeight =
      opp.aliveCount *
      oppDef.mass *
      (0.62 + opp.cohesion / 200) *
      (1 - opp.fatigue / 280) *
      (opp.formation === 'shieldwall' ? 1.24 : opp.formation === 'wedge' ? 1.12 : 1.0);

    const elevBias = (groundHeightAt(opp.x, opp.z) - regY) * 2.2;
    const netPressure = oppWeight - regWeight + elevBias;
    if (netPressure > 1.8) {
      const strength = Math.min(1.05, (netPressure / Math.max(6, regWeight)) * 0.9);
      fx += (dx / dist) * strength;
      fz += (dz / dist) * strength;
    }
  }

  const mag = Math.hypot(fx, fz);
  if (mag > 1.1) {
    fx = (fx / mag) * 1.1;
    fz = (fz / mag) * 1.1;
  }
  return { fx, fz };
}

/**
 * True if a steady allied regiment stands close enough to cover this regiment's withdrawal.
 */
export function hasAllyDisengageCover(
  reg: Regiment,
  allies: Regiment[],
  enemies: Regiment[],
): boolean {
  let nearestThreat: Regiment | null = null;
  let bestDist = Infinity;
  for (const e of enemies) {
    if (e.aliveCount <= 0 || e.isRouting) continue;
    const d = Math.hypot(e.x - reg.x, e.z - reg.z);
    if (d < bestDist) {
      bestDist = d;
      nearestThreat = e;
    }
  }
  if (!nearestThreat || bestDist > 7.5) return true;

  for (const a of allies) {
    if (a.id === reg.id || a.aliveCount <= 0 || a.isRouting) continue;
    const distToReg = Math.hypot(a.x - reg.x, a.z - reg.z);
    const distToThreat = Math.hypot(a.x - nearestThreat.x, a.z - nearestThreat.z);
    if (distToReg < 9.5 && distToThreat < bestDist + 4.5) {
      return true;
    }
  }
  return false;
}

/**
 * Periodically rotates tired or wounded front-rank soldiers into rear slots while
 * fresher comrades step forward to hold the shieldwall.
 */
export function rotateSoldierRanks(
  reg: Regiment,
  rng: () => number,
): boolean {
  if (reg.isRouting || reg.cohesion < 48 || reg.aliveCount < 6) return false;
  const alive = reg.soldiers.filter((s) => s.alive);
  if (alive.length < 6) return false;

  alive.sort((a, b) => a.slotIndex - b.slotIndex);
  const split = Math.floor(alive.length / 2);
  const front = alive.slice(0, split);
  const rear = alive.slice(split);

  let rotated = false;
  for (let i = 0; i < Math.min(front.length, rear.length); i++) {
    const f = front[i];
    const r = rear[rear.length - 1 - i];
    const fRatio = f.hp / f.maxHp;
    const rRatio = r.hp / r.maxHp;
    if (fRatio < 0.65 && rRatio > fRatio + 0.18 && rng() < 0.72) {
      const tmp = f.slotIndex;
      f.slotIndex = r.slotIndex;
      r.slotIndex = tmp;
      rotated = true;
    }
  }
  if (rotated) {
    // Rotating fresh men forward slightly eases regiment fatigue pressure
    reg.fatigue = Math.max(0, reg.fatigue - 2.4);
  }
  return rotated;
}

/**
 * Probabilistic regiment autonomy ("Eigener Kopf"):
 * Incorporates temperament, commander aura, neighbor flank rescue, sync-wait discipline,
 * and hotheaded over-pursuit traps so troops never react like identical robots.
 */
export function evaluateProbabilisticAutonomy(
  reg: Regiment,
  allies: Regiment[],
  enemies: Regiment[],
  effectiveRanged: boolean,
  fortifications: Fortification[],
  rng: () => number,
): AutonomyEvaluationResult {
  const def = UNIT_DEFINITIONS[reg.type];
  const auraDisciplineBonus = reg.underCommanderAura ? 0.12 : 0;

  // 1. Broken morale overrides all orders -> Flee!
  if (reg.isRouting || reg.morale < 26) {
    const retreatZ = reg.team === 'player' ? 24.5 : -24.5;
    const retreatX = Math.max(-30, Math.min(30, reg.x));
    return {
      mindState: 'routing',
      reason: 'Moral gebrochen — Rückzug!',
      overrideTargetRegimentId: null,
      overrideTargetPos: sanitizeNavigablePoint(retreatX, retreatZ),
      overrideFacing: Math.atan2(retreatX - reg.x, retreatZ - reg.z),
      speedScale: 1.12,
      dispatchText:
        reg.mindState !== 'routing'
          ? `${def.name} [${reg.slotNumber}] verlieren die Nerven und fliehen!`
          : undefined,
    };
  }

  // 2. Recently rallied troops hold discipline strictly
  if (reg.mindState === 'rallied' && reg.mindTimer > 0) {
    return {
      mindState: 'rallied',
      reason: 'Durch Signalhorn neu gefasst',
    };
  }

  // Filter enemies visible to this side (Fog of War symmetry!)
  const visibleEnemies = enemies.filter((e) => {
    if (e.aliveCount <= 0) return false;
    return reg.team === 'player' ? e.spottedByPlayer : e.spottedByEnemy;
  });

  // Scan nearby visible enemies
  let nearestEnemy: Regiment | null = null;
  let nearestEnemyDist = Infinity;
  let nearestMelee: Regiment | null = null;
  let nearestMeleeDist = Infinity;
  let chargingCavalry: Regiment | null = null;
  let chargingCavDist = Infinity;
  let juicyTarget: Regiment | null = null;
  let juicyTargetDist = Infinity;

  for (const e of visibleEnemies) {
    const eDef = UNIT_DEFINITIONS[e.type];
    const d = Math.hypot(e.x - reg.x, e.z - reg.z);
    if (d < nearestEnemyDist) {
      nearestEnemyDist = d;
      nearestEnemy = e;
    }
    if (!eDef.isRanged && d < nearestMeleeDist) {
      nearestMeleeDist = d;
      nearestMelee = e;
    }
    if (eDef.isCavalry && (e.isCharging || d < 12.5) && d < chargingCavDist) {
      chargingCavDist = d;
      chargingCavalry = e;
    }
    if ((eDef.isRanged || e.isRouting) && d < juicyTargetDist) {
      juicyTargetDist = d;
      juicyTarget = e;
    }
  }

  // 3. Waiting for coordinated Sync Signal ([G])
  if (reg.waitingForSync) {
    // Only break sync wait if directly assaulted at close range or hotheaded loses patience
    if (nearestEnemy && nearestEnemyDist < 6.8) {
      const breakChance =
        reg.temperament === 'hotheaded' ? 0.78 : reg.temperament === 'cautious' ? 0.45 : 0.25;
      if (rng() < breakChance) {
        return {
          mindState: 'obeying',
          reason: 'Feind zu nah — reagiert selbstständig!',
          overrideFacing: Math.atan2(nearestEnemy.x - reg.x, nearestEnemy.z - reg.z),
        };
      }
    }
    return {
      mindState: 'waiting_signal',
      reason: 'Wartet auf Angriff-Signal [G]',
      speedScale: 0,
    };
  }

  // 4. Spearmen / Housecarls probabilistically brace against incoming cavalry
  if (
    (reg.type === 'spearman' || reg.type === 'housecarl') &&
    chargingCavalry &&
    chargingCavDist < 13.8 &&
    !reg.inCombat
  ) {
    const braceProb = Math.min(
      0.98,
      (reg.temperament === 'stoic' ? 0.92 : reg.temperament === 'cautious' ? 0.82 : 0.68) +
        auraDisciplineBonus,
    );
    if (reg.mindState === 'bracing' || rng() < braceProb) {
      const faceCav = Math.atan2(
        chargingCavalry.x - reg.x,
        chargingCavalry.z - reg.z,
      );
      return {
        mindState: 'bracing',
        reason: 'Drehen selbstständig gegen Reiter ein',
        overrideFacing: faceCav,
        overrideFormation: 'shieldwall',
        speedScale: 0.35,
        dispatchText:
          reg.mindState !== 'bracing'
            ? `${def.name} [${reg.slotNumber}] senken eigenständig die Waffen gegen anstürmende Reiter!`
            : undefined,
      };
    }
  }

  // 5. Ranged troops instinctively fall back if hostile melee rushes too close
  if (
    effectiveRanged &&
    reg.stance !== 'hold' &&
    nearestMelee &&
    nearestMeleeDist < 9.2
  ) {
    const evadeProb =
      reg.temperament === 'cautious'
        ? 0.92
        : reg.temperament === 'stoic'
          ? 0.76
          : 0.52;
    if (reg.mindState === 'skirmish_evade' || rng() < evadeProb) {
      const awayX = reg.x - nearestMelee.x;
      const awayZ = reg.z - nearestMelee.z;
      const awayLen = Math.hypot(awayX, awayZ) || 1;
      const evadeDest = sanitizeNavigablePoint(
        reg.x + (awayX / awayLen) * 6.5,
        reg.z + (awayZ / awayLen) * 6.5,
      );
      const faceEnemy = Math.atan2(
        nearestMelee.x - reg.x,
        nearestMelee.z - reg.z,
      );
      return {
        mindState: 'skirmish_evade',
        reason: 'Weichen vor nahem Nahkampf aus',
        overrideTargetPos: evadeDest,
        overrideFacing: faceEnemy,
        overrideTargetRegimentId: null,
        dispatchText:
          reg.mindState !== 'skirmish_evade'
            ? `${def.name} [${reg.slotNumber}] weichen eigenständig vor nahenden Nahkämpfern zurück.`
            : undefined,
      };
    }
  }

  // 5b. Uncommanded Feldherr-Leibgarde stays symmetrically positioned ~8.5m behind its steady frontline
  //     and steps away from immediate melee threats without fleeing to map corners
  if (
    reg.isCommander &&
    reg.waypoints.length === 0 &&
    reg.targetRegimentId === null
  ) {
    const steadyAllies = allies.filter(
      (a) => !a.isCommander && a.aliveCount > 0 && !a.isRouting,
    );
    if (steadyAllies.length > 0) {
      const frontAvgX =
        steadyAllies.reduce((s, a) => s + a.x, 0) / steadyAllies.length;
      const frontAvgZ =
        steadyAllies.reduce((s, a) => s + a.z, 0) / steadyAllies.length;
      const dirBack = reg.team === 'player' ? 1 : -1;
      let desiredX = Math.max(-24, Math.min(24, frontAvgX));
      let desiredZ = Math.max(-23, Math.min(23, frontAvgZ + dirBack * 8.5));

      if (nearestMelee && nearestMeleeDist < 6.8) {
        const awayX = reg.x - nearestMelee.x;
        const awayZ = reg.z - nearestMelee.z;
        const awayLen = Math.hypot(awayX, awayZ) || 1;
        desiredX = Math.max(
          -22,
          Math.min(22, desiredX * 0.55 + (reg.x + (awayX / awayLen) * 5.0) * 0.45),
        );
        desiredZ = Math.max(
          -23,
          Math.min(23, desiredZ * 0.55 + (reg.z + (awayZ / awayLen) * 5.0) * 0.45),
        );
      }

      if (Math.hypot(desiredX - reg.x, desiredZ - reg.z) > 2.6) {
        const safePt = sanitizeNavigablePoint(desiredX, desiredZ);
        return {
          mindState: nearestMelee && nearestMeleeDist < 6.8 ? 'skirmish_evade' : 'obeying',
          reason:
            nearestMelee && nearestMeleeDist < 6.8
              ? 'Leibgarde sichert das Schlachtbanner'
              : 'Hält Feldherr-Aura hinter der Front',
          overrideTargetPos: safePt,
          overrideFacing: reg.team === 'player' ? Math.PI : 0,
          overrideTargetRegimentId: null,
          speedScale: 0.92,
        };
      }
    }
  }

  // 6. Flanked regiment turns shields toward threat (probabilistic)
  if (
    reg.flankedTimer > 0 &&
    nearestEnemy &&
    nearestEnemyDist < 10.5 &&
    reg.stance !== 'hold' &&
    !def.isRanged
  ) {
    const turnProb = Math.min(
      0.95,
      0.66 + def.discipline * 0.22 + auraDisciplineBonus,
    );
    if (reg.mindState === 'shield_turn' || rng() < turnProb) {
      const faceThreat = Math.atan2(
        nearestEnemy.x - reg.x,
        nearestEnemy.z - reg.z,
      );
      return {
        mindState: 'shield_turn',
        reason: 'Schwenken Schilde gegen Flankenangriff',
        overrideFacing: faceThreat,
        speedScale: 0.72,
        dispatchText:
          reg.mindState !== 'shield_turn'
            ? `${def.name} [${reg.slotNumber}] werfen die Schilde herum, um ihre Flanke zu decken!`
            : undefined,
      };
    }
  }

  // 7. Neighbor Flank Rescue ("Nachbarschaftshilfe"): idle melee regiment wheels to save a flanked ally!
  if (
    !def.isRanged &&
    !reg.isCommander &&
    !reg.inCombat &&
    reg.stance !== 'hold' &&
    reg.waypoints.length === 0 &&
    reg.morale >= 52 &&
    reg.fatigue < 72
  ) {
    const flankedAlly = allies.find(
      (a) =>
        a.id !== reg.id &&
        a.aliveCount > 0 &&
        !a.isRouting &&
        a.flankedTimer > 0.6 &&
        Math.hypot(a.x - reg.x, a.z - reg.z) < 13.5,
    );
    if (flankedAlly) {
      // Find the visible enemy attacking that ally
      let flanker: Regiment | null = null;
      let flankerDist = 11.5;
      for (const e of visibleEnemies) {
        const d = Math.hypot(e.x - flankedAlly.x, e.z - flankedAlly.z);
        if (d < flankerDist) {
          flankerDist = d;
          flanker = e;
        }
      }
      if (flanker) {
        const rescueProb = Math.min(
          0.9,
          (reg.temperament === 'hotheaded'
            ? 0.64
            : reg.temperament === 'stoic'
              ? 0.56
              : 0.34) + auraDisciplineBonus,
        );
        if (reg.mindState === 'flank_rescue' || rng() < rescueProb) {
          return {
            mindState: 'flank_rescue',
            reason: `Hilft flankierten ${UNIT_DEFINITIONS[flankedAlly.type].shortName}!`,
            overrideTargetRegimentId: flanker.id,
            overrideTargetPos: { x: flanker.x, z: flanker.z },
            overrideFacing: Math.atan2(flanker.x - reg.x, flanker.z - reg.z),
            speedScale: 1.04,
            dispatchText:
              reg.mindState !== 'flank_rescue'
                ? `${def.name} [${reg.slotNumber}] schwenken eigenständig ein, um flankierte Kameraden zu decken!`
                : undefined,
          };
        }
      }
    }
  }

  // 8. Exhausted or shaken troops probabilistically hesitate without close ally support
  const nearbySupport = allies.some(
    (a) =>
      a.id !== reg.id &&
      a.aliveCount > 0 &&
      !a.isRouting &&
      Math.hypot(a.x - reg.x, a.z - reg.z) < 12.5,
  );
  if (
    (reg.morale < 48 || reg.fatigue > 76) &&
    nearestEnemy &&
    nearestEnemyDist < 12.5 &&
    !nearbySupport &&
    !reg.underCommanderAura
  ) {
    const hesitateProb =
      reg.temperament === 'cautious'
        ? 0.84
        : reg.temperament === 'stoic'
          ? 0.42
          : 0.24;
    if (reg.mindState === 'cautious_hesitate' || rng() < hesitateProb) {
      return {
        mindState: 'cautious_hesitate',
        reason:
          reg.fatigue > 76
            ? 'Erschöpft — rücken zögernd vor'
            : 'Wankend — sichern sich vorsichtig ab',
        speedScale: 0.65,
        dispatchText:
          reg.mindState !== 'cautious_hesitate'
            ? `${def.name} [${reg.slotNumber}] zögern ohne Flankendeckung (${reg.fatigue > 76 ? 'erschöpft' : 'Moral schwach'}).`
            : undefined,
      };
    }
  }

  // 9. Hot-blooded / aggressive melee units probabilistically surge after archers or routing foes!
  //    Cautious troops check for stakes/spears first; hotheaded troops can fall for feigned-retreat traps!
  const impulseRange =
    reg.stance === 'aggressive'
      ? 13.5
      : reg.stance === 'balanced'
        ? 10.2
        : 0;
  if (
    !def.isRanged &&
    !reg.isCommander &&
    impulseRange > 0 &&
    reg.morale >= 64 &&
    reg.fatigue < 70 &&
    !reg.inCombat &&
    juicyTarget &&
    juicyTargetDist < impulseRange &&
    reg.targetRegimentId !== juicyTarget.id
  ) {
    // Check if pursuing crosses enemy stakes or braced spears
    const hasTrapAhead =
      fortifications.some(
        (f) =>
          !f.destroyed &&
          f.team !== reg.team &&
          f.type === 'stakes' &&
          Math.hypot(f.x - juicyTarget!.x, f.z - juicyTarget!.z) < 6.5,
      ) ||
      visibleEnemies.some(
        (e) =>
          e.type === 'spearman' &&
          e.id !== juicyTarget!.id &&
          Math.hypot(e.x - juicyTarget!.x, e.z - juicyTarget!.z) < 7.0,
      );

    let surgeProb =
      reg.temperament === 'hotheaded'
        ? 0.68
        : reg.temperament === 'stoic'
          ? 0.14
          : 0.08;
    if (reg.stance === 'aggressive') surgeProb += 0.22;
    if (reg.underCommanderAura) surgeProb -= 0.18; // Feldherr keeps nearby troops steady
    if (hasTrapAhead && reg.temperament !== 'hotheaded') surgeProb *= 0.25;

    if (rng() < Math.max(0.02, Math.min(0.92, surgeProb))) {
      const faceTgt = Math.atan2(juicyTarget.x - reg.x, juicyTarget.z - reg.z);
      return {
        mindState: 'eager_pursuit',
        reason: hasTrapAhead
          ? 'Verfolgen blindlings — Vorsicht vor Falle!'
          : 'Stürmen eigenmächtig auf entblößten Feind!',
        overrideTargetRegimentId: juicyTarget.id,
        overrideTargetPos: { x: juicyTarget.x, z: juicyTarget.z },
        overrideFacing: faceTgt,
        speedScale: 1.08,
        dispatchText:
          reg.mindState !== 'eager_pursuit'
            ? `${def.name} [${reg.slotNumber}] (${TEMPERAMENT_LABELS[reg.temperament]}) brechen eigenmächtig zum Sturm auf ${UNIT_DEFINITIONS[juicyTarget.type].name} vor!`
            : undefined,
      };
    }
  }

  return {
    mindState: 'obeying',
    reason: reg.waypoints.length > 0 ? 'Folgt vorgegebenem Laufweg' : 'Befehlstreu',
  };
}

export type EnemyOrderDispatchFn = (
  reg: Regiment,
  kind: 'move' | 'attack',
  destX: number,
  destZ: number,
  facing: number,
  targetRegimentId: number | null,
) => void;

/**
 * Symmetrical, human & fallible Enemy Feldherr AI:
 * - Sees ONLY player regiments spotted under Fog of War (or fading last-known echoes).
 * - Thinks on human reaction cadence (2.4–4.2s, slower if enemy Feldherr fell).
 * - Deliberately imperfect (~20% flank oversight, noisy target scoring, delayed reserves).
 * - Every order travels through the SAME mounted messenger queue as the player's!
 */
export function stepSymmetricalEnemyCommander(
  state: BattleState,
  dt: number,
  dispatchOrder: EnemyOrderDispatchFn,
  triggerEnemyRally: () => void,
): void {
  const brain = state.enemyBrain;
  brain.rallyCooldown = Math.max(0, brain.rallyCooldown - dt);

  if (state.elapsedCombatTime < brain.nextThinkTime) {
    return;
  }

  const rng = () => nextRandom(state);
  const commanderAlive = state.enemyCommanderAlive;
  const level = state.weather.enemyCommanderLevel;

  // Human think cadence (2.4..4.2s), degraded when enemy Feldherr falls
  const baseCadence = 2.4 + rng() * 1.8 + (commanderAlive ? 0 : 1.35);
  brain.nextThinkTime = state.elapsedCombatTime + baseCadence;

  const enemyRegs = state.regiments.filter(
    (r) => r.team === 'enemy' && r.aliveCount > 0,
  );
  if (enemyRegs.length === 0) return;

  const playerRegs = state.regiments.filter(
    (r) => r.team === 'player' && r.aliveCount > 0,
  );
  if (playerRegs.length === 0) return;

  // STRICT Fog of War symmetry: AI only sees player regiments spotted by enemy scouts/units!
  const spottedPlayers = playerRegs.filter((p) => p.spottedByEnemy);

  // Enemy Signalhorn (imperfect human timing — Stage II & III, only if enemy Feldherr alive)
  if (commanderAlive && level >= 2 && brain.rallyCooldown <= 0) {
    const routingEnemies = enemyRegs.filter((r) => r.isRouting);
    const shakenEnemies = enemyRegs.filter((r) => !r.isRouting && r.morale < 42);
    // ~25% chance the enemy commander hesitates a cycle before blowing the horn
    if (
      (routingEnemies.length >= 1 || shakenEnemies.length >= 2) &&
      rng() < 0.74
    ) {
      triggerEnemyRally();
      brain.rallyCooldown = 18;
      brain.hornUsedCount++;
    }
  }

  // Stage III reserve commitment logic (with human delay)
  if (level >= 3 && !brain.committedReserve && brain.reserveRegimentIds.length > 0) {
    const anyFrontEngaged = enemyRegs.some(
      (r) => !brain.reserveRegimentIds.includes(r.id) && (r.inCombat || r.flankedTimer > 0),
    );
    if (
      (anyFrontEngaged && state.elapsedCombatTime > 9 && rng() < 0.65) ||
      state.elapsedCombatTime > 26
    ) {
      brain.committedReserve = true;
    }
  }

  // Human fallibility: ~20% chance per cycle to overlook a flanking maneuver!
  const overlookedFlank = rng() < 0.2;

  // Identify spotted player cavalry for counter-spear logic (Stage III)
  const spottedPlayerCav = !overlookedFlank
    ? spottedPlayers.find((p) => UNIT_DEFINITIONS[p.type].isCavalry)
    : undefined;

  // Compute enemy battle line center to position enemy Feldherr realistically behind front
  const regularEnemies = enemyRegs.filter((r) => !r.isCommander && !r.isRouting);
  const frontAvgX =
    regularEnemies.length > 0
      ? regularEnemies.reduce((s, r) => s + r.x, 0) / regularEnemies.length
      : 0;
  const frontAvgZ =
    regularEnemies.length > 0
      ? regularEnemies.reduce((s, r) => s + r.z, 0) / regularEnemies.length
      : -12;

  for (const reg of enemyRegs) {
    if (reg.isRouting) continue;

    // Enemy Feldherr-Leibgarde keeps a commanding spot ~9m behind the front line (not suicidal, not omniscient)
    if (reg.isCommander) {
      const safeZ = Math.max(-PLAYABLE_HALF_Z + 3, Math.min(16, frontAvgZ - 9.0));
      const safeX = Math.max(-PLAYABLE_HALF_X + 6, Math.min(PLAYABLE_HALF_X - 6, frontAvgX));
      const dest = sanitizeNavigablePoint(safeX, safeZ);
      if (Math.hypot(dest.x - reg.x, dest.z - reg.z) > 3.5) {
        dispatchOrder(reg, 'move', dest.x, dest.z, 0, null);
      }
      continue;
    }

    // Hold Stage III reserve slightly behind center until committed
    if (
      level >= 3 &&
      !brain.committedReserve &&
      brain.reserveRegimentIds.includes(reg.id)
    ) {
      const holdPt = sanitizeNavigablePoint(frontAvgX * 0.6, Math.max(-21, frontAvgZ - 5.5));
      if (Math.hypot(holdPt.x - reg.x, holdPt.z - reg.z) > 3.2) {
        dispatchOrder(reg, 'move', holdPt.x, holdPt.z, 0, null);
      }
      continue;
    }

    // If enemy currently sees NO player regiments (Fog of War!), advance cautiously toward
    // either the last-known echo or central ridge / valley road to scout!
    if (spottedPlayers.length === 0) {
      const remembered = playerRegs.find(
        (p) => p.lastKnownX !== null && p.lastKnownZ !== null && p.lastSeenTimer > 0,
      );
      const scoutX = remembered?.lastKnownX ?? (reg.x * 0.65 + (rng() - 0.5) * 6);
      const scoutZ = remembered?.lastKnownZ ?? Math.min(6, reg.z + 9.5);
      const dest = sanitizeNavigablePoint(scoutX, scoutZ);
      const ang = Math.atan2(dest.x - reg.x, dest.z - reg.z);
      dispatchOrder(reg, 'move', dest.x, dest.z, ang, null);
      continue;
    }

    // Human-noisy target evaluation over SPOTTED players only
    const def = UNIT_DEFINITIONS[reg.type];
    let bestTarget: Regiment | null = null;
    let bestScore = -Infinity;

    for (const p of spottedPlayers) {
      const dist = Math.hypot(p.x - reg.x, p.z - reg.z);
      const pDef = UNIT_DEFINITIONS[p.type];
      // Deliberate human misjudgment noise (±4.5 score)
      let score = -dist + (rng() - 0.5) * 9.0;
      if (p.isRouting) score -= 9;

      if (reg.aiPolicy === 'flanker') {
        if (pDef.isRanged) score += 22;
        if (p.type === 'spearman') score -= 16;
        // Cavalry avoids deep woods when possible (unless hotheaded mistakes)
        if (getForestAt(p.x, p.z) && rng() < 0.72) score -= 14;
      } else if (reg.aiPolicy === 'kiter') {
        if (!pDef.hasShield) score += 11;
        if (dist < def.attackRange * state.weather.bowRangeMult) score += 9;
      } else if (reg.aiPolicy === 'breacher') {
        if (p.type === 'spearman' || p.type === 'infantry') score += 8;
      } else {
        if (reg.type === 'spearman' && pDef.isCavalry) score += 20;
      }

      if (score > bestScore) {
        bestScore = score;
        bestTarget = p;
      }
    }

    // Stage III counter-spear reaction if player cavalry spotted & not overlooked
    if (
      level >= 3 &&
      reg.type === 'spearman' &&
      spottedPlayerCav &&
      !reg.inCombat &&
      rng() < 0.78
    ) {
      bestTarget = spottedPlayerCav;
    }

    if (!bestTarget) continue;

    const dx = bestTarget.x - reg.x;
    const dz = bestTarget.z - reg.z;
    const dist = Math.hypot(dx, dz) || 1;
    const angleToTarget = Math.atan2(dx, dz);

    // Effective ranged weapon (respects limited ammo & weather!)
    const effectiveRanged = def.isRanged && !reg.altMode && (reg.maxAmmo === 0 || reg.ammo > 0);
    const effRange = def.attackRange * (def.projectileType === 'arrow' ? state.weather.bowRangeMult : 1);

    if (reg.aiPolicy === 'kiter' && effectiveRanged) {
      let nearestMeleeDist = Infinity;
      let nearestMelee: Regiment | null = null;
      for (const p of spottedPlayers) {
        if (!UNIT_DEFINITIONS[p.type].isRanged) {
          const md = Math.hypot(p.x - reg.x, p.z - reg.z);
          if (md < nearestMeleeDist) {
            nearestMeleeDist = md;
            nearestMelee = p;
          }
        }
      }
      if (nearestMelee && nearestMeleeDist < 9.5 && reg.z > -23) {
        const awayX = reg.x - nearestMelee.x;
        const awayZ = reg.z - nearestMelee.z;
        const awayLen = Math.hypot(awayX, awayZ) || 1;
        const retreat = sanitizeNavigablePoint(
          reg.x + (awayX / awayLen) * 7.5,
          reg.z + (awayZ / awayLen) * 7.5,
        );
        dispatchOrder(
          reg,
          'move',
          retreat.x,
          retreat.z,
          Math.atan2(nearestMelee.x - reg.x, nearestMelee.z - reg.z),
          null,
        );
      } else if (dist > effRange * 0.86) {
        const stopDist = effRange * 0.74;
        const dest = sanitizeNavigablePoint(
          bestTarget.x - (dx / dist) * stopDist,
          bestTarget.z - (dz / dist) * stopDist,
        );
        dispatchOrder(reg, 'move', dest.x, dest.z, angleToTarget, bestTarget.id);
      } else {
        dispatchOrder(reg, 'attack', reg.x, reg.z, angleToTarget, bestTarget.id);
      }
    } else if (reg.aiPolicy === 'flanker' && !overlookedFlank) {
      const flankSide = reg.x >= 0 ? 1 : -1;
      const needsSwing = reg.z < bestTarget.z - 5;
      if (needsSwing && Math.abs(reg.x - bestTarget.x) < 15 && dist > 13.5) {
        const waypoint = sanitizeNavigablePoint(
          flankSide * 21.5,
          Math.min(18, bestTarget.z + 2),
        );
        dispatchOrder(
          reg,
          'move',
          waypoint.x,
          waypoint.z,
          Math.atan2(waypoint.x - reg.x, waypoint.z - reg.z),
          null,
        );
      } else {
        dispatchOrder(reg, 'attack', bestTarget.x, bestTarget.z, angleToTarget, bestTarget.id);
      }
    } else {
      dispatchOrder(reg, 'attack', bestTarget.x, bestTarget.z, angleToTarget, bestTarget.id);
    }
  }
}
