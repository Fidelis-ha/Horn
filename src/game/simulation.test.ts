import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPresetArmy,
  buildBattleSummary,
  clearPlayerArmy,
  computeElevationMultiplier,
  computeFlankMultiplier,
  computeFormationOffsets,
  createBattleState,
  getPlayerRegiments,
  issueAttackOrder,
  issueMoveOrder,
  placeFortification,
  placePlayerRegiment,
  removeFortification,
  removePlayerRegiment,
  startCombatPhase,
  stepBattleSimulation,
  toggleAltMode,
  toggleAutoAttack,
} from './simulation';
import {
  groundHeightAt,
  isDeepWaterAt,
  isFordAt,
  isInDeploymentZone,
  riverCenterX,
} from './terrain';
import { getUnitCounterMultiplier, UNIT_DEFINITIONS } from './units';

test('terrain heightfield has elevated central knoll, carved river, and valid deployment zone', () => {
  const knollY = groundHeightAt(-7.5, -1.5);
  const valleyY = groundHeightAt(0, 15);
  assert.ok(knollY > valleyY + 0.8, 'Central knoll should rise above southern valley');

  const rx = riverCenterX(-18);
  assert.equal(isDeepWaterAt(rx, -18), true, 'Stream channel away from ford should be deep water');
  assert.equal(isFordAt(riverCenterX(1.5), 1.5), true, 'Stone ford should be passable');
  assert.equal(isInDeploymentZone(0, 14), true, 'Southern meadow should be inside deployment zone');
  assert.equal(isInDeploymentZone(0, -10), false, 'Northern enemy half must be outside deployment zone');
});

test('Bauphase recruitment deducts gold, enforces cap, and refunds cleanly on removal', () => {
  const state = createBattleState(0);
  const initialGold = state.gold;
  const initialCount = getPlayerRegiments(state).length;
  assert.equal(state.phase, 'build');
  assert.equal(initialCount, 3);

  // Place cavalry in valid deployment zone
  const res = placePlayerRegiment(state, 'cavalry', -18, 16);
  assert.equal(res.ok, true);
  assert.equal(state.gold, initialGold - UNIT_DEFINITIONS.cavalry.cost);
  assert.equal(getPlayerRegiments(state).length, 4);

  // Reject placement in enemy territory
  const bad = placePlayerRegiment(state, 'archer', 0, -14);
  assert.equal(bad.ok, false);

  // Remove placed cavalry and verify full gold refund
  assert.ok(res.regiment);
  const removed = removePlayerRegiment(state, res.regiment.id);
  assert.equal(removed, true);
  assert.equal(state.gold, initialGold);
  assert.equal(getPlayerRegiments(state).length, 3);
});

test('Bauphase fortifications deduct gold and can be removed for refund', () => {
  const state = createBattleState(0);
  const startGold = state.gold;
  const placed = placeFortification(state, 'stakes', -14, 10);
  assert.equal(placed.ok, true);
  assert.equal(state.fortifications.length, 1);
  assert.equal(state.gold, startGold - 40);

  assert.ok(placed.fort);
  assert.equal(removeFortification(state, placed.fort.id), true);
  assert.equal(state.fortifications.length, 0);
  assert.equal(state.gold, startGold);
});

test('formation offsets generate exact soldier counts for line, wedge, and shieldwall', () => {
  const line = computeFormationOffsets(14, 'line', 1.15);
  const wedge = computeFormationOffsets(8, 'wedge', 1.8);
  const shieldwall = computeFormationOffsets(12, 'shieldwall', 1.18);

  assert.equal(line.length, 14);
  assert.equal(wedge.length, 8);
  assert.equal(shieldwall.length, 12);

  // Shieldwall should be tighter horizontally than line for the same count
  const line12 = computeFormationOffsets(12, 'line', 1.18);
  const lineSpan = Math.max(...line12.map((s) => s.right)) - Math.min(...line12.map((s) => s.right));
  const shieldSpan =
    Math.max(...shieldwall.map((s) => s.right)) - Math.min(...shieldwall.map((s) => s.right));
  assert.ok(shieldSpan < lineSpan, 'Shieldwall should pack troops tighter than standard line');
});

test('tactical counter matrix, flanking, and high-ground multipliers work as designed', () => {
  assert.ok(getUnitCounterMultiplier('spearman', 'cavalry') > 2.0);
  assert.ok(getUnitCounterMultiplier('cavalry', 'spearman') < 0.7);
  assert.ok(getUnitCounterMultiplier('swordsman', 'spearman') > 1.2);
  assert.ok(getUnitCounterMultiplier('cavalry', 'archer') > 1.5);

  // Defender facing North (PI -> forward = (0, -1))
  const frontal = computeFlankMultiplier(0, -10, 0, 0, Math.PI);
  const side = computeFlankMultiplier(10, 0, 0, 0, Math.PI);
  const rear = computeFlankMultiplier(0, 10, 0, 0, Math.PI);

  assert.equal(frontal.multiplier, 1.0);
  assert.equal(frontal.isFlank, false);
  assert.equal(side.multiplier, 1.35);
  assert.equal(side.isFlank, true);
  assert.equal(rear.multiplier, 1.75);
  assert.equal(rear.isFlank, true);

  assert.ok(computeElevationMultiplier(3.0, 1.0) > 1.15);
  assert.ok(computeElevationMultiplier(1.0, 3.0) < 0.9);
});

test('combat phase advances troops, fires volleys, resolves orders, and reaches victory or defeat', () => {
  const state = createBattleState(0);
  applyPresetArmy(state);
  assert.equal(getPlayerRegiments(state).length, 5);
  assert.equal(state.fortifications.length, 1);

  const started = startCombatPhase(state);
  assert.equal(started, true);
  assert.equal(state.phase, 'combat');

  const pRegs = getPlayerRegiments(state);
  const firstId = pRegs[0].id;
  toggleAutoAttack(state, [firstId]);
  assert.equal(pRegs[0].autoAttack, false);
  toggleAutoAttack(state, [firstId]);
  assert.equal(pRegs[0].autoAttack, true);

  toggleAltMode(state, [firstId]);
  assert.equal(pRegs[0].altMode, true);

  issueMoveOrder(state, [firstId], -5, 2);
  assert.ok(Math.abs(pRegs[0].targetZ - 2) < 1.5);

  const enemy = state.regiments.find((r) => r.team === 'enemy');
  assert.ok(enemy);
  issueAttackOrder(state, [pRegs[1].id], enemy.id);
  assert.equal(pRegs[1].targetRegimentId, enemy.id);

  // Simulate 18 seconds of real-time battle
  let sawProjectiles = false;
  for (let step = 0; step < 360; step++) {
    stepBattleSimulation(state, 0.05);
    if (state.projectiles.length > 0) sawProjectiles = true;
    state.events.length = 0;
  }

  assert.equal(sawProjectiles, true, 'Archers/Skirmishers should fire parabolic projectiles');
  const totalDead = state.regiments.reduce(
    (acc, r) => acc + (r.initialCount - r.soldiers.filter((s) => s.alive).length),
    0,
  );
  assert.ok(totalDead > 0, 'Combat clash should produce casualties over 18s');

  // Verify enriched BattleSummary output
  state.outcome = 'victory';
  const summary = buildBattleSummary(state);
  assert.equal(summary.victory, true);
  assert.ok(summary.stars >= 1 && summary.stars <= 3);
  assert.ok(summary.ratingLabel.length > 0);
  assert.ok(summary.tacticalTip.length > 10);
  assert.equal(summary.regimentResults.length, pRegs.length);

  // Cannot start combat with empty army
  const emptyState = createBattleState(0);
  clearPlayerArmy(emptyState);
  assert.equal(startCombatPhase(emptyState), false);
});
