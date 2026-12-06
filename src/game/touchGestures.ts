import type {
  BattlePhase,
  BuildSelection,
  MobileCombatTool,
} from './types';

export interface TouchPoint {
  x: number;
  y: number;
}

export interface TwoFingerDelta {
  panDx: number;
  panDy: number;
  zoomRatio: number;
  rotateDelta: number;
}

export interface PinchMetrics {
  cx: number;
  cy: number;
  dist: number;
  angle: number;
}

export function computePinchMetrics(
  p1: TouchPoint,
  p2: TouchPoint,
): PinchMetrics {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return {
    cx: (p1.x + p2.x) * 0.5,
    cy: (p1.y + p2.y) * 0.5,
    dist: Math.hypot(dx, dy),
    angle: Math.atan2(dy, dx),
  };
}

function wrapAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Calculates pan, pinch-zoom ratio, and twist-rotation delta between two 2-finger frames.
 * In screen coords (+X right, +Y down), a clockwise finger twist yields a POSITIVE rotateDelta.
 */
export function computeTwoFingerDelta(
  prevP1: TouchPoint,
  prevP2: TouchPoint,
  nextP1: TouchPoint,
  nextP2: TouchPoint,
): TwoFingerDelta {
  const prev = computePinchMetrics(prevP1, prevP2);
  const next = computePinchMetrics(nextP1, nextP2);
  const safePrevDist = Math.max(12, prev.dist);
  const safeNextDist = Math.max(12, next.dist);

  return {
    panDx: next.cx - prev.cx,
    panDy: next.cy - prev.cy,
    zoomRatio: safePrevDist / safeNextDist, // > 1 means fingers pinched closer (zoom out), < 1 means spread apart (zoom in)
    rotateDelta: wrapAngleDelta(next.angle - prev.angle),
  };
}

/**
 * Maps screen-space two-finger twist angle (positive = clockwise on screen) to camera orbit yaw delta.
 * Because camX = targetX + sin(yaw)*D and camZ = targetZ + cos(yaw)*D, INCREASING yaw rotates the
 * visible 3D map clockwise on screen (North moves from Top toward Right).
 * Therefore yaw delta MUST share the exact same sign as rotateDelta (never inverted!).
 */
export function computeTwoFingerYawDelta(rotateDelta: number): number {
  const abs = Math.abs(rotateDelta);
  if (abs < 0.008 || abs > 0.45) return 0;
  const adjusted = abs - 0.008;
  return Math.sign(rotateDelta) * adjusted;
}

/**
 * Computes exact ground-plane world units per screen pixel so the 3D terrain tracks 1:1 under the user's finger.
 */
export function computeGroundPanScale(
  distance: number,
  fovDeg: number,
  viewportHeight: number,
  pitchRad: number,
): { scaleX: number; scaleY: number } {
  const fovRad = (fovDeg * Math.PI) / 180;
  const visibleHeightWorld = 2 * distance * Math.tan(fovRad * 0.5);
  const scaleX = visibleHeightWorld / Math.max(300, viewportHeight);
  const scaleY = scaleX / Math.max(0.58, Math.sin(pitchRad));
  return { scaleX, scaleY };
}

export type MobileTapAction =
  | 'place_unit'
  | 'place_fort'
  | 'select_regiment'
  | 'move_regiment'
  | 'erase_regiment'
  | 'erase_fort'
  | 'order_attack'
  | 'order_move'
  | 'noop';

export interface MobileTapContext {
  phase: BattlePhase;
  buildSelection: BuildSelection;
  combatTool: MobileCombatTool;
  hitPlayerRegiment: boolean;
  hitEnemyRegiment: boolean;
  hitFortification: boolean;
  hasSelectedRegiments: boolean;
}

/**
 * Deterministic single-tap resolver for Mobile/Touch mode (zero mode-switching friction!).
 * - Bauphase: tapping an existing blue regiment ALWAYS selects it (unless Erase is active),
 *   so you can immediately adjust formation, rotate, drag, or refund without switching tools.
 *   Tapping empty ground places the selected unit or fortification.
 * - Kampfphase: tapping an ally selects it; tapping an enemy attacks; tapping ground moves
 *   (and auto-selects all living regiments if none were selected so taps never feel dead).
 */
export function resolveMobileTapAction(ctx: MobileTapContext): MobileTapAction {
  if (ctx.phase === 'build') {
    if (ctx.buildSelection.kind === 'erase') {
      if (ctx.hitPlayerRegiment) return 'erase_regiment';
      if (ctx.hitFortification) return 'erase_fort';
      return 'noop';
    }
    // Tapping an existing own regiment always selects it for direct inspection/rotation/formation
    if (ctx.hitPlayerRegiment) return 'select_regiment';
    if (ctx.buildSelection.kind === 'unit') return 'place_unit';
    if (ctx.buildSelection.kind === 'fort') return 'place_fort';
    // 'move' tool tapping empty ground moves the selected regiment there
    if (ctx.hasSelectedRegiments) return 'move_regiment';
    return 'noop';
  }

  // Kampfphase single-tap semantics: never ignore a tap on an enemy or open ground
  if (ctx.hitPlayerRegiment) return 'select_regiment';
  if (ctx.hitEnemyRegiment) return 'order_attack';
  return 'order_move';
}

/**
 * Detects whether the current viewport / input device prefers mobile mode by default.
 */
export function detectInitialControlMode(
  viewportWidth: number,
  isCoarsePointer: boolean,
): 'desktop' | 'mobile' {
  if (isCoarsePointer || viewportWidth < 860) {
    return 'mobile';
  }
  return 'desktop';
}

export interface BattleResultEvalInput {
  victory: boolean;
  playerAlive: number;
  playerTotal: number;
  enemyDefeated: number;
  enemyTotal: number;
  flankHits: number;
  hadSpearsOrStakes: boolean;
  enemyHadCavalry: boolean;
  hasNextStage: boolean;
}

export interface BattleResultEvaluation {
  stars: 0 | 1 | 2 | 3;
  ratingLabel: string;
  tacticalTip: string;
}

/**
 * Computes deterministic battle outcome rating (stars + German label) and an actionable tactical tip.
 */
export function evaluateBattleResult(
  input: BattleResultEvalInput,
): BattleResultEvaluation {
  const survivalRatio =
    input.playerTotal > 0 ? input.playerAlive / input.playerTotal : 0;
  const defeatRatio =
    input.enemyTotal > 0 ? input.enemyDefeated / input.enemyTotal : 0;

  if (input.victory) {
    if (survivalRatio >= 0.65 || (survivalRatio >= 0.5 && input.flankHits >= 6)) {
      return {
        stars: 3,
        ratingLabel: 'Überragender Sieg',
        tacticalTip: input.hasNextStage
          ? 'Meisterhafte Führung! Im nächsten Schlachtfeld warten zähere Formationen auf dich.'
          : 'Du hast alle Schlachten mit überlegener Formationstaktik gemeistert.',
      };
    }
    if (survivalRatio >= 0.35) {
      return {
        stars: 2,
        ratingLabel: 'Klarer Sieg',
        tacticalTip:
          input.flankHits < 4
            ? 'Tipp: Flankenstürme mit Kavallerie oder Schwertkämpfern senken deine Verluste deutlich.'
            : 'Starke Formation! Nutze Hügelkämme für zusätzlichen Fernkampfvorteil.',
      };
    }
    return {
      stars: 1,
      ratingLabel: 'Knapper Sieg',
      tacticalTip:
        'Tipp: Schütze deine Bogenschützen hinter einem Schildwall aus Huskarlen oder Speerträgern.',
    };
  }

  // Defeat evaluation
  if (input.enemyHadCavalry && !input.hadSpearsOrStakes) {
    return {
      stars: 0,
      ratingLabel: defeatRatio >= 0.65 ? 'Knappe Niederlage' : 'Niederlage',
      tacticalTip:
        'Tipp: Stelle Speerträger oder Holzpfähle an den Flanken auf, um feindliche Reiter zu stoppen.',
    };
  }
  if (input.flankHits < 3) {
    return {
      stars: 0,
      ratingLabel: defeatRatio >= 0.65 ? 'Knappe Niederlage' : 'Niederlage',
      tacticalTip:
        'Tipp: Greife feindliche Reihen seitlich an — Flankentreffer verursachen deutlich mehr Schaden.',
    };
  }
  return {
    stars: 0,
    ratingLabel: defeatRatio >= 0.65 ? 'Knappe Niederlage' : 'Niederlage',
    tacticalTip:
      'Tipp: Nutze das Gelände und kombiniere Schildwall-Infanterie mit gezieltem Fernkampf.',
  };
}
