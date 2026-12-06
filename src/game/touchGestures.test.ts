import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeGroundPanScale,
  computePinchMetrics,
  computeTwoFingerDelta,
  computeTwoFingerYawDelta,
  detectInitialControlMode,
  evaluateBattleResult,
  resolveMobileTapAction,
} from './touchGestures';

test('computePinchMetrics computes midpoint, distance, and angle accurately', () => {
  const m = computePinchMetrics({ x: 100, y: 200 }, { x: 200, y: 200 });
  assert.equal(m.cx, 150);
  assert.equal(m.cy, 200);
  assert.equal(m.dist, 100);
  assert.equal(m.angle, 0);
});

test('computeTwoFingerDelta and computeTwoFingerYawDelta rotate the map non-inverted (clockwise fingers -> positive yaw)', () => {
  const zoomIn = computeTwoFingerDelta(
    { x: 100, y: 200 },
    { x: 200, y: 200 },
    { x: 50, y: 200 },
    { x: 250, y: 200 },
  );
  assert.equal(zoomIn.panDx, 0);
  assert.equal(zoomIn.panDy, 0);
  assert.equal(zoomIn.zoomRatio, 0.5);
  assert.equal(computeTwoFingerYawDelta(zoomIn.rotateDelta), 0);

  const pan = computeTwoFingerDelta(
    { x: 100, y: 200 },
    { x: 200, y: 200 },
    { x: 130, y: 215 },
    { x: 230, y: 215 },
  );
  assert.equal(pan.panDx, 30);
  assert.equal(pan.panDy, 15);
  assert.equal(pan.zoomRatio, 1);

  // Clockwise finger twist on screen (left finger goes up, right finger goes down)
  const cwTwist = computeTwoFingerDelta(
    { x: 100, y: 200 },
    { x: 200, y: 200 },
    { x: 105, y: 185 },
    { x: 195, y: 215 },
  );
  assert.ok(cwTwist.rotateDelta > 0, 'Clockwise twist produces positive screen angle delta');
  assert.ok(
    computeTwoFingerYawDelta(cwTwist.rotateDelta) > 0,
    'Clockwise twist must increase camera yaw (rotating map clockwise, non-inverted)',
  );

  // Counter-clockwise finger twist -> negative yaw delta
  const ccwTwist = computeTwoFingerDelta(
    { x: 100, y: 200 },
    { x: 200, y: 200 },
    { x: 105, y: 215 },
    { x: 195, y: 185 },
  );
  assert.ok(ccwTwist.rotateDelta < 0);
  assert.ok(computeTwoFingerYawDelta(ccwTwist.rotateDelta) < 0);

  // Tiny jitter below deadzone is suppressed
  assert.equal(computeTwoFingerYawDelta(0.004), 0);
  assert.equal(computeTwoFingerYawDelta(-0.004), 0);
});

test('computeGroundPanScale computes 1:1 perspective-matched ground panning scale', () => {
  const mobile = computeGroundPanScale(54, 58, 844, 0.68);
  assert.ok(mobile.scaleX > 0.05 && mobile.scaleX < 0.09);
  assert.ok(mobile.scaleY > mobile.scaleX);
});

test('resolveMobileTapAction maps Bauphase and Kampfphase taps without mode switching friction', () => {
  // Tapping empty ground while a unit is selected places the unit
  assert.equal(
    resolveMobileTapAction({
      phase: 'build',
      buildSelection: { kind: 'unit', type: 'cavalry' },
      combatTool: 'command',
      hitPlayerRegiment: false,
      hitEnemyRegiment: false,
      hitFortification: false,
      hasSelectedRegiments: true,
    }),
    'place_unit',
  );

  // Tapping an EXISTING own regiment in Bauphase selects it directly even when a unit card is active
  assert.equal(
    resolveMobileTapAction({
      phase: 'build',
      buildSelection: { kind: 'unit', type: 'cavalry' },
      combatTool: 'command',
      hitPlayerRegiment: true,
      hitEnemyRegiment: false,
      hitFortification: false,
      hasSelectedRegiments: false,
    }),
    'select_regiment',
  );

  // Erase mode still erases regiments and fortifications directly
  assert.equal(
    resolveMobileTapAction({
      phase: 'build',
      buildSelection: { kind: 'erase' },
      combatTool: 'command',
      hitPlayerRegiment: true,
      hitEnemyRegiment: false,
      hitFortification: false,
      hasSelectedRegiments: false,
    }),
    'erase_regiment',
  );
  assert.equal(
    resolveMobileTapAction({
      phase: 'build',
      buildSelection: { kind: 'erase' },
      combatTool: 'command',
      hitPlayerRegiment: false,
      hitEnemyRegiment: false,
      hitFortification: true,
      hasSelectedRegiments: false,
    }),
    'erase_fort',
  );

  // Kampfphase tap enemy -> attack, tap ground -> move (even if none selected yet — auto-selects all!), tap ally -> select
  assert.equal(
    resolveMobileTapAction({
      phase: 'combat',
      buildSelection: { kind: 'move' },
      combatTool: 'command',
      hitPlayerRegiment: false,
      hitEnemyRegiment: true,
      hitFortification: false,
      hasSelectedRegiments: false,
    }),
    'order_attack',
  );
  assert.equal(
    resolveMobileTapAction({
      phase: 'combat',
      buildSelection: { kind: 'move' },
      combatTool: 'command',
      hitPlayerRegiment: false,
      hitEnemyRegiment: false,
      hitFortification: false,
      hasSelectedRegiments: false,
    }),
    'order_move',
  );
  assert.equal(
    resolveMobileTapAction({
      phase: 'combat',
      buildSelection: { kind: 'move' },
      combatTool: 'facing',
      hitPlayerRegiment: true,
      hitEnemyRegiment: false,
      hitFortification: false,
      hasSelectedRegiments: true,
    }),
    'select_regiment',
  );
});

test('detectInitialControlMode auto-detects mobile vs desktop cleanly', () => {
  assert.equal(detectInitialControlMode(390, true), 'mobile');
  assert.equal(detectInitialControlMode(390, false), 'mobile');
  assert.equal(detectInitialControlMode(1440, true), 'mobile');
  assert.equal(detectInitialControlMode(1440, false), 'desktop');
});

test('evaluateBattleResult scores victory tiers and produces actionable tips', () => {
  const dominant = evaluateBattleResult({
    victory: true,
    playerAlive: 48,
    playerTotal: 60,
    enemyDefeated: 60,
    enemyTotal: 60,
    flankHits: 8,
    hadSpearsOrStakes: true,
    enemyHadCavalry: true,
    hasNextStage: true,
  });
  assert.equal(dominant.stars, 3);
  assert.equal(dominant.ratingLabel, 'Überragender Sieg');

  const closeWin = evaluateBattleResult({
    victory: true,
    playerAlive: 12,
    playerTotal: 60,
    enemyDefeated: 60,
    enemyTotal: 60,
    flankHits: 2,
    hadSpearsOrStakes: true,
    enemyHadCavalry: false,
    hasNextStage: false,
  });
  assert.equal(closeWin.stars, 1);
  assert.equal(closeWin.ratingLabel, 'Knapper Sieg');

  const cavLoss = evaluateBattleResult({
    victory: false,
    playerAlive: 0,
    playerTotal: 50,
    enemyDefeated: 38,
    enemyTotal: 50,
    flankHits: 4,
    hadSpearsOrStakes: false,
    enemyHadCavalry: true,
    hasNextStage: true,
  });
  assert.equal(cavLoss.stars, 0);
  assert.equal(cavLoss.ratingLabel, 'Knappe Niederlage');
  assert.ok(cavLoss.tacticalTip.includes('Speerträger'));
});
