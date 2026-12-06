import {
  clampToPlayable,
  getForestAt,
  groundHeightAt,
  isDeepWaterAt,
  isFordAt,
  riverCenterX,
} from './terrain';
import type {
  Regiment,
  RegimentMindState,
  TacticalStance,
  Waypoint,
  WeatherConfig,
} from './types';
import { UNIT_DEFINITIONS } from './units';

export const MIND_STATE_LABELS: Record<RegimentMindState, string> = {
  obeying: 'Befehlstreu',
  bracing: 'Speerabwehr!',
  skirmish_evade: 'Weicht aus',
  shield_turn: 'Flankenschutz',
  eager_pursuit: 'Eigensturm!',
  flank_rescue: 'Flankenhilfe!',
  holding_fire: 'Feuer gestoppt',
  cautious_hesitate: 'Zögert',
  waiting_signal: 'Wartet [G]',
  routing: 'Flieht!',
  rallied: 'Gesammelt',
};

export const STANCE_LABELS: Record<TacticalStance, string> = {
  hold: 'Halten',
  balanced: 'Taktisch',
  aggressive: 'Sturm',
};

export const STANCE_DESCRIPTIONS: Record<TacticalStance, string> = {
  hold: 'Strenge Disziplin: hält Position & Route, verfolgt keine Feinde.',
  balanced: 'Ausgewogen: sichert Flanken, Schützen weichen bei Gefahr aus.',
  aggressive: 'Freie Initiative: greift Schwachstellen eigenständig an.',
};

export function cycleStance(current: TacticalStance): TacticalStance {
  if (current === 'hold') return 'balanced';
  if (current === 'balanced') return 'aggressive';
  return 'hold';
}

/**
 * Nudges a waypoint out of deep river water to the nearest dry bank or ford.
 */
export function sanitizeNavigablePoint(x: number, z: number): Waypoint {
  const clamped = clampToPlayable(x, z);
  if (!isDeepWaterAt(clamped.x, clamped.z)) {
    return clamped;
  }
  const rx = riverCenterX(clamped.z);
  const side = clamped.x <= rx ? -1 : 1;
  for (let offset = 1.5; offset <= 10; offset += 1.5) {
    const candidate = clampToPlayable(rx + side * (3.8 + offset), clamped.z);
    if (!isDeepWaterAt(candidate.x, candidate.z)) {
      return candidate;
    }
  }
  return clampToPlayable(rx - 6.5, clamped.z);
}

/**
 * Simplifies raw freehand terrain drag samples into a crisp, terrain-safe sequence of exact waypoints.
 */
export function simplifyWaypointPath(
  rawPoints: Waypoint[],
  minSpacing = 2.8,
  maxPoints = 18,
): Waypoint[] {
  if (rawPoints.length === 0) return [];

  const cleaned: Waypoint[] = [sanitizeNavigablePoint(rawPoints[0].x, rawPoints[0].z)];

  for (let i = 1; i < rawPoints.length; i++) {
    const pt = sanitizeNavigablePoint(rawPoints[i].x, rawPoints[i].z);
    const prev = cleaned[cleaned.length - 1];
    const dist = Math.hypot(pt.x - prev.x, pt.z - prev.z);
    if (dist >= minSpacing) {
      cleaned.push(pt);
    }
  }

  // Always preserve the exact final target point the Feldherr released on
  const lastRaw = sanitizeNavigablePoint(
    rawPoints[rawPoints.length - 1].x,
    rawPoints[rawPoints.length - 1].z,
  );
  const lastKept = cleaned[cleaned.length - 1];
  if (Math.hypot(lastRaw.x - lastKept.x, lastRaw.z - lastKept.z) >= 0.9) {
    cleaned.push(lastRaw);
  }

  // Downsample evenly if overly long while preserving first & last waypoint
  if (cleaned.length <= maxPoints) {
    return cleaned;
  }

  const sampled: Waypoint[] = [cleaned[0]];
  const step = (cleaned.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) {
    sampled.push(cleaned[Math.round(i * step)]);
  }
  sampled.push(cleaned[cleaned.length - 1]);
  return sampled;
}

/**
 * Offsets a drawn path laterally so multiple selected regiments march side-by-side along the curve.
 */
export function buildOffsetWaypoints(
  basePath: Waypoint[],
  lateralOffset: number,
): Waypoint[] {
  if (basePath.length === 0) return [];
  if (Math.abs(lateralOffset) < 0.05) {
    return basePath.map((p) => ({ x: p.x, z: p.z }));
  }

  return basePath.map((pt, idx) => {
    const prev = basePath[Math.max(0, idx - 1)];
    const next = basePath[Math.min(basePath.length - 1, idx + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.001) {
      return sanitizeNavigablePoint(pt.x + lateralOffset, pt.z);
    }
    const facing = Math.atan2(dx, dz);
    // Right vector in world coords for facing = (-cosF, sinF)
    const rx = -Math.cos(facing);
    const rz = Math.sin(facing);
    return sanitizeNavigablePoint(
      pt.x + rx * lateralOffset,
      pt.z + rz * lateralOffset,
    );
  });
}

/**
 * Computes realistic slope, weather-slip, woodland cover, & shallow-ford movement/charge/fatigue modifiers.
 */
export function computeTerrainMovementModifiers(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  weather?: WeatherConfig,
  isCavalry = false,
): {
  slope: number;
  speedMult: number;
  chargeMult: number;
  fatigueRateMult: number;
  inFord: boolean;
  inForest: boolean;
} {
  const horiz = Math.hypot(toX - fromX, toZ - fromZ);
  const y0 = groundHeightAt(fromX, fromZ);
  const y1 = groundHeightAt(toX, toZ);
  const slope = horiz > 0.05 ? (y1 - y0) / horiz : 0; // positive = uphill, negative = downhill
  const inFord = isFordAt(fromX, fromZ);
  const inForest = getForestAt(fromX, fromZ) !== null;
  const slipMult = weather ? weather.slopeSlipMult : 1.0;

  let speedMult = 1.0;
  let chargeMult = 1.0;
  let fatigueRateMult = 1.0;

  if (slope > 0.04) {
    // Uphill slows march, saps charge momentum, and accelerates exhaustion (amplified in rain!)
    const climb = Math.min(0.45, slope);
    speedMult -= climb * 0.72 * slipMult;
    chargeMult -= climb * 0.95 * slipMult;
    fatigueRateMult += climb * 2.1 * slipMult;
  } else if (slope < -0.04) {
    // Downhill boosts charge impact and speeds march slightly (slightly less steady in slick rain)
    const drop = Math.min(0.45, -slope);
    speedMult += drop * 0.25;
    chargeMult += drop * (0.85 / Math.sqrt(slipMult));
    fatigueRateMult -= drop * 0.35;
  }

  if (inFord) {
    speedMult *= 0.66;
    chargeMult *= 0.55;
    fatigueRateMult *= 1.35;
  }

  if (inForest) {
    if (isCavalry) {
      speedMult *= 0.54;
      chargeMult *= 0.45;
      fatigueRateMult *= 1.3;
    } else {
      speedMult *= 0.88;
      chargeMult *= 0.82;
    }
  }

  return {
    slope,
    speedMult: Math.max(0.35, Math.min(1.22, speedMult)),
    chargeMult: Math.max(0.35, Math.min(1.42, chargeMult)),
    fatigueRateMult: Math.max(0.6, fatigueRateMult),
    inFord,
    inForest,
  };
}

/**
 * Converts exhaustion (0 = Fresh, 100 = Exhausted) into combat and movement multipliers.
 */
export function computeStaminaMultipliers(fatigue: number): {
  speedMult: number;
  cooldownMult: number;
  chargeMult: number;
  attackMult: number;
  moraleResistPenalty: number;
  label: string;
} {
  const f = Math.max(0, Math.min(100, fatigue));
  if (f < 25) {
    return {
      speedMult: 1.0,
      cooldownMult: 1.0,
      chargeMult: 1.0,
      attackMult: 1.0,
      moraleResistPenalty: 0,
      label: 'Frisch',
    };
  }
  if (f < 55) {
    const t = (f - 25) / 30;
    return {
      speedMult: 1.0 - t * 0.1,
      cooldownMult: 1.0 + t * 0.12,
      chargeMult: 1.0 - t * 0.14,
      attackMult: 1.0 - t * 0.06,
      moraleResistPenalty: t * 0.1,
      label: 'Warm',
    };
  }
  if (f < 80) {
    const t = (f - 55) / 25;
    return {
      speedMult: 0.9 - t * 0.14,
      cooldownMult: 1.12 + t * 0.18,
      chargeMult: 0.86 - t * 0.24,
      attackMult: 0.94 - t * 0.11,
      moraleResistPenalty: 0.1 + t * 0.2,
      label: 'Müde',
    };
  }
  const t = (f - 80) / 20;
  return {
    speedMult: 0.76 - t * 0.1,
    cooldownMult: 1.3 + t * 0.22,
    chargeMult: 0.62 - t * 0.22,
    attackMult: 0.83 - t * 0.11,
    moraleResistPenalty: 0.3 + t * 0.25,
    label: 'Erschöpft',
  };
}

export function getMoraleTier(morale: number): 'steady' | 'shaken' | 'routing' {
  if (morale < 28) return 'routing';
  if (morale < 54) return 'shaken';
  return 'steady';
}

export interface AutonomyEvaluationResult {
  mindState: RegimentMindState;
  reason: string;
  overrideTargetRegimentId?: number | null;
  overrideTargetPos?: Waypoint;
  overrideFacing?: number;
  overrideFormation?: 'shieldwall' | 'line' | 'wedge';
  speedScale?: number;
  dispatchText?: string;
}

/**
 * Evaluates a regiment's own battlefield instincts ("eigener Kopf").
 * Soldiers respect orders when disciplined, steady, and unthreatened —
 * but react organically to charging cavalry, close melee danger, flank shocks,
 * exhaustion, low morale, and tempting exposed targets!
 */
export function evaluateRegimentAutonomy(
  reg: Regiment,
  allies: Regiment[],
  enemies: Regiment[],
  effectiveRanged: boolean,
): AutonomyEvaluationResult {
  const def = UNIT_DEFINITIONS[reg.type];

  // 1. Broken morale overrides all orders -> Flee!
  if (reg.isRouting || reg.morale < 28) {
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

  // Recently rallied troops obey strictly for a short window
  if (reg.mindState === 'rallied' && reg.mindTimer > 0) {
    return {
      mindState: 'rallied',
      reason: 'Durch Signalhorn neu gefasst',
    };
  }

  // Scan nearby enemies
  let nearestEnemy: Regiment | null = null;
  let nearestEnemyDist = Infinity;
  let nearestMelee: Regiment | null = null;
  let nearestMeleeDist = Infinity;
  let chargingCavalry: Regiment | null = null;
  let chargingCavDist = Infinity;
  let juicyTarget: Regiment | null = null;
  let juicyTargetDist = Infinity;

  for (const e of enemies) {
    if (e.aliveCount <= 0) continue;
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
    // Exposed archers/skirmishers or routing foes tempt aggressive warriors
    if (
      (eDef.isRanged || e.isRouting) &&
      d < juicyTargetDist
    ) {
      juicyTargetDist = d;
      juicyTarget = e;
    }
  }

  // 2. Spearmen / Housecarls automatically pivot & brace against incoming cavalry!
  if (
    (reg.type === 'spearman' || reg.type === 'housecarl') &&
    chargingCavalry &&
    chargingCavDist < 13.5 &&
    !reg.inCombat
  ) {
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

  // 3. Ranged troops instinctively fall back if hostile melee rushes too close
  //    (unless Feldherr explicitly ordered strict 'hold' or switched to melee altMode)
  if (
    effectiveRanged &&
    reg.stance !== 'hold' &&
    nearestMelee &&
    nearestMeleeDist < 9.2
  ) {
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

  // 4. Flanked regiment instinctively turns shields toward the flanker if not strictly holding
  if (
    reg.flankedTimer > 0 &&
    nearestEnemy &&
    nearestEnemyDist < 10.5 &&
    reg.stance !== 'hold' &&
    !def.isRanged
  ) {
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

  // 5. Exhausted or shaken troops hesitate when ordered into heavy fights without close ally support
  const nearbySupport = allies.some(
    (a) => a.id !== reg.id && a.aliveCount > 0 && !a.isRouting && Math.hypot(a.x - reg.x, a.z - reg.z) < 12,
  );
  if (
    (reg.morale < 46 || reg.fatigue > 78) &&
    nearestEnemy &&
    nearestEnemyDist < 12 &&
    !nearbySupport &&
    def.discipline < 0.88
  ) {
    return {
      mindState: 'cautious_hesitate',
      reason: reg.fatigue > 78 ? 'Erschöpft — rücken zögernd vor' : 'Wankend — sichern sich vorsichtig ab',
      speedScale: 0.65,
      dispatchText:
        reg.mindState !== 'cautious_hesitate'
          ? `${def.name} [${reg.slotNumber}] zögern ohne Flankendeckung (${reg.fatigue > 78 ? 'erschöpft' : 'Moral schwach'}).`
          : undefined,
    };
  }

  // 6. Hot-blooded / aggressive melee units can surge on their own initiative ("Kampfrausch / Eigensturm")
  //    when morale is high, discipline is lower, and exposed archers or routing foes are nearby!
  const impulseThreshold =
    reg.stance === 'aggressive'
      ? 12.5
      : reg.stance === 'balanced'
        ? 9.5
        : 0; // 'hold' suppresses reckless surges!
  if (
    !def.isRanged &&
    impulseThreshold > 0 &&
    def.discipline <= 0.75 &&
    reg.morale >= 66 &&
    reg.fatigue < 68 &&
    !reg.inCombat &&
    juicyTarget &&
    juicyTargetDist < impulseThreshold &&
    reg.targetRegimentId !== juicyTarget.id
  ) {
    const faceTgt = Math.atan2(juicyTarget.x - reg.x, juicyTarget.z - reg.z);
    return {
      mindState: 'eager_pursuit',
      reason: 'Stürmen eigenmächtig auf entblößten Feind!',
      overrideTargetRegimentId: juicyTarget.id,
      overrideTargetPos: { x: juicyTarget.x, z: juicyTarget.z },
      overrideFacing: faceTgt,
      speedScale: 1.08,
      dispatchText:
        reg.mindState !== 'eager_pursuit'
          ? `${def.name} [${reg.slotNumber}] brechen aus eigenem Antrieb zum Sturm auf ${UNIT_DEFINITIONS[juicyTarget.type].name} vor!`
          : undefined,
    };
  }

  return {
    mindState: 'obeying',
    reason: reg.waypoints.length > 0 ? 'Folgt vorgegebenem Laufweg' : 'Befehlstreu',
  };
}
