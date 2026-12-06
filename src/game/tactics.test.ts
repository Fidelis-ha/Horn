import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendWaypointOrder,
  clearRegimentWaypoints,
  createBattleState,
  cycleRegimentStance,
  getPlayerRegiments,
  issueWaypointPathOrder,
  startCombatPhase,
  stepBattleSimulation,
  triggerCommanderRally,
} from './simulation';
import {
  buildOffsetWaypoints,
  computeStaminaMultipliers,
  computeTerrainMovementModifiers,
  cycleStance,
  evaluateRegimentAutonomy,
  getMoraleTier,
  sanitizeNavigablePoint,
  simplifyWaypointPath,
} from './tactics';
import { isDeepWaterAt, riverCenterX } from './terrain';

test('simplifyWaypointPath removes deep water, enforces spacing, and keeps final target', () => {
  const rx = riverCenterX(-16);
  const raw = [
    { x: -12, z: 12 },
    { x: -11.5, z: 11.7 }, // too close, should drop
    { x: rx, z: -16 }, // deep water, should nudge onto dry bank
    { x: -4, z: -2 },
    { x: 2.5, z: -8.5 },
  ];
  const path = simplifyWaypointPath(raw, 2.8, 12);
  assert.ok(path.length >= 3 && path.length <= 4);
  for (const pt of path) {
    assert.equal(
      isDeepWaterAt(pt.x, pt.z),
      false,
      'Sanitized waypoints must never land in deep water',
    );
  }
  const end = path[path.length - 1];
  assert.ok(Math.hypot(end.x - 2.5, end.z - -8.5) < 0.05);
});

test('buildOffsetWaypoints generates parallel offset curves for multi-regiment marches', () => {
  const base = [
    { x: -8, z: 14 },
    { x: -8, z: 4 },
    { x: -2, z: -4 },
  ];
  const leftLane = buildOffsetWaypoints(base, -5.0);
  const rightLane = buildOffsetWaypoints(base, 5.0);
  assert.equal(leftLane.length, base.length);
  assert.equal(rightLane.length, base.length);
  // First segment marches North (facing PI): right vector is (+1, 0), so lanes separate along X
  assert.ok(
    Math.hypot(leftLane[0].x - rightLane[0].x, leftLane[0].z - rightLane[0].z) > 6,
    'Parallel lanes should be laterally separated',
  );
});

test('computeTerrainMovementModifiers penalizes uphill climb and rewards downhill charge', () => {
  // Central knoll peaks around (-7.5, -1.5), southern meadow is lower around (-7.5, 10)
  const uphill = computeTerrainMovementModifiers(-7.5, 8, -7.5, -1.5);
  const downhill = computeTerrainMovementModifiers(-7.5, -1.5, -7.5, 8);
  assert.ok(uphill.slope > 0.05, 'Climbing onto knoll should have positive slope');
  assert.ok(uphill.speedMult < 1.0, 'Uphill should slow movement');
  assert.ok(uphill.fatigueRateMult > 1.0, 'Uphill should increase fatigue rate');
  assert.ok(downhill.slope < -0.05, 'Descending knoll should have negative slope');
  assert.ok(downhill.chargeMult > uphill.chargeMult, 'Downhill charge should exceed uphill charge');

  // Shallow ford around z = 1.5
  const fordX = riverCenterX(1.5);
  const fordMod = computeTerrainMovementModifiers(fordX, 1.5, fordX + 2, 1.5);
  assert.equal(fordMod.inFord, true);
  assert.ok(fordMod.speedMult < 0.75, 'Wading through ford should noticeably slow march');
});

test('computeStaminaMultipliers degrades speed and combat cadence as fatigue rises', () => {
  const fresh = computeStaminaMultipliers(10);
  const tired = computeStaminaMultipliers(68);
  const exhausted = computeStaminaMultipliers(92);

  assert.equal(fresh.label, 'Frisch');
  assert.equal(tired.label, 'Müde');
  assert.equal(exhausted.label, 'Erschöpft');
  assert.ok(exhausted.speedMult < tired.speedMult && tired.speedMult < fresh.speedMult);
  assert.ok(exhausted.cooldownMult > fresh.cooldownMult);
  assert.ok(exhausted.chargeMult < fresh.chargeMult);
  assert.equal(getMoraleTier(80), 'steady');
  assert.equal(getMoraleTier(40), 'shaken');
  assert.equal(getMoraleTier(20), 'routing');
});

test('evaluateRegimentAutonomy models independent soldier instincts ("eigener Kopf")', () => {
  const state = createBattleState(0);
  startCombatPhase(state);
  const playerRegs = getPlayerRegiments(state);
  const enemyRegs = state.regiments.filter((r) => r.team === 'enemy');

  // 1. Spearmen automatically brace in shieldwall against nearby charging cavalry
  const spearman = playerRegs.find((r) => r.type === 'spearman')!;
  const enemyCav = enemyRegs[0];
  enemyCav.type = 'cavalry';
  enemyCav.x = spearman.x + 2;
  enemyCav.z = spearman.z - 8;
  enemyCav.isCharging = true;
  spearman.inCombat = false;

  const braceRes = evaluateRegimentAutonomy(spearman, playerRegs, [enemyCav], false);
  assert.equal(braceRes.mindState, 'bracing');
  assert.equal(braceRes.overrideFormation, 'shieldwall');

  // 2. Archers instinctively evade close hostile melee unless stance === 'hold'
  const archer = playerRegs.find((r) => r.type === 'archer')!;
  const closeMelee = enemyRegs[1] ?? enemyRegs[0];
  closeMelee.type = 'swordsman';
  closeMelee.x = archer.x;
  closeMelee.z = archer.z - 5;
  archer.stance = 'balanced';

  const evadeRes = evaluateRegimentAutonomy(archer, playerRegs, [closeMelee], true);
  assert.equal(evadeRes.mindState, 'skirmish_evade');
  assert.ok(evadeRes.overrideTargetPos && evadeRes.overrideTargetPos.z > archer.z);

  archer.stance = 'hold';
  const holdRes = evaluateRegimentAutonomy(archer, playerRegs, [closeMelee], true);
  assert.notEqual(holdRes.mindState, 'skirmish_evade');

  // 3. Aggressive low-discipline warriors surge on their own toward exposed enemy archers
  const hotblood = playerRegs.find((r) => r.type === 'swordsman') ?? playerRegs[0];
  hotblood.type = 'swordsman';
  hotblood.stance = 'aggressive';
  hotblood.morale = 88;
  hotblood.fatigue = 10;
  hotblood.inCombat = false;
  hotblood.targetRegimentId = null;
  const exposedArcher = enemyRegs[0];
  exposedArcher.type = 'archer';
  exposedArcher.x = hotblood.x + 1;
  exposedArcher.z = hotblood.z - 8;
  exposedArcher.isCharging = false;

  const surgeRes = evaluateRegimentAutonomy(hotblood, playerRegs, [exposedArcher], false);
  assert.equal(surgeRes.mindState, 'eager_pursuit');
  assert.equal(surgeRes.overrideTargetRegimentId, exposedArcher.id);

  // 4. Broken morale overrides all orders into routing
  hotblood.morale = 18;
  const routRes = evaluateRegimentAutonomy(hotblood, playerRegs, [exposedArcher], false);
  assert.equal(routRes.mindState, 'routing');
});

test('multi-waypoint march paths, stance cycling, and Feldherr Signalhorn rally work end-to-end', () => {
  const state = createBattleState(0);
  startCombatPhase(state);
  const pRegs = getPlayerRegiments(state);
  const reg = pRegs[0];

  // Stance cycling
  assert.equal(cycleStance('hold'), 'balanced');
  const nextStance = cycleRegimentStance(state, [reg.id]);
  assert.equal(nextStance, 'aggressive');
  assert.equal(reg.stance, 'aggressive');

  // Issue curved 3-waypoint flanking route
  const ok = issueWaypointPathOrder(
    state,
    [reg.id],
    [
      { x: reg.x - 5, z: reg.z - 2 },
      { x: reg.x - 10, z: reg.z - 6 },
      { x: reg.x - 6, z: reg.z - 12 },
    ],
    false,
  );
  assert.equal(ok, true);
  assert.equal(reg.waypoints.length, 3);

  // Append a 4th waypoint pin
  const appended = appendWaypointOrder(state, [reg.id], reg.x, reg.z - 15);
  assert.equal(appended, true);
  assert.equal(reg.waypoints.length, 4);

  // Advance simulation so regiment consumes at least the first waypoint along its exact route
  const startWpCount = reg.waypoints.length;
  for (let i = 0; i < 120; i++) {
    stepBattleSimulation(state, 0.05);
    state.events.length = 0;
  }
  assert.ok(
    reg.waypoints.length < startWpCount,
    'Regiment should sequentially traverse and pop reached waypoints',
  );

  // Clear waypoints halts regiment
  clearRegimentWaypoints(state, [reg.id]);
  assert.equal(reg.waypoints.length, 0);

  // Triggering Feldherr Signalhorn rallies routing troops and enforces cooldown
  reg.isRouting = true;
  reg.morale = 22;
  reg.mindState = 'routing';
  const rally = triggerCommanderRally(state, [reg.id]);
  assert.equal(rally.ok, true);
  assert.equal(reg.isRouting, false, 'Signalhorn should rally routing regiment back into formation');
  assert.ok(reg.morale >= 40);
  assert.ok(state.rallyCooldown > 10);

  // Second immediate call blocked by cooldown
  const rallyBlocked = triggerCommanderRally(state, [reg.id]);
  assert.equal(rallyBlocked.ok, false);

  // sanitizeNavigablePoint sanity
  const safePt = sanitizeNavigablePoint(riverCenterX(-18), -18);
  assert.equal(isDeepWaterAt(safePt.x, safePt.z), false);
});
