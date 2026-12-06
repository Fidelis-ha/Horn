import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assignRegimentTemperament,
  COMMANDER_AURA_RADIUS,
  computeArcFriendlyFireRisk,
  computeBallisticAimSolution,
  computeMessengerEta,
  computePushOfPikeForce,
  computeRangedFireDiscipline,
  createSeededRng,
  evaluateFriendlyFireRisk,
  HORN_DIRECT_RADIUS,
  nextRandom,
  rotateSoldierRanks,
} from './realism';
import {
  applyPresetArmy,
  createBattleState,
  getCommanderRegiment,
  getPlayerRegiments,
  issueCoordinatedRouteOrder,
  issueMoveOrder,
  removePlayerRegiment,
  startCombatPhase,
  stepBattleSimulation,
  triggerSyncSignal,
} from './simulation';
import { FOREST_ZONES, getForestAt, hasLineOfSight } from './terrain';
import { WEATHER_PROFILES } from './units';

describe('Realism Engine & Probability Core', () => {
  it('Mulberry32 PRNG is deterministic for a fixed seed and varies across seeds', () => {
    const a1 = createSeededRng(104729);
    const a2 = createSeededRng(104729);
    const b1 = createSeededRng(991133);

    const seqA1 = [a1(), a1(), a1(), a1(), a1()];
    const seqA2 = [a2(), a2(), a2(), a2(), a2()];
    const seqB1 = [b1(), b1(), b1(), b1(), b1()];

    assert.deepEqual(seqA1, seqA2);
    assert.notDeepEqual(seqA1, seqB1);
    for (const v of seqA1) {
      assert.ok(v >= 0 && v < 1);
    }

    const holder = { rngState: 424242 };
    const r1 = nextRandom(holder);
    const r2 = nextRandom(holder);
    assert.notEqual(r1, r2);
  });

  it('assigns varied temperaments probabilistically across seeds', () => {
    const counts = { stoic: 0, hotheaded: 0, cautious: 0 };
    const rng = createSeededRng(123456);
    for (let i = 0; i < 60; i++) {
      const t = assignRegimentTemperament('cavalry', rng);
      counts[t]++;
    }
    assert.ok(counts.hotheaded > 0, 'cavalry should often be hotheaded');
    assert.ok(counts.stoic > 0 || counts.cautious > 0, 'cavalry should occasionally vary temperament');
  });

  it('free Feldherr-Leibgarde takes 0 regular slots, cannot be removed, and causes morale shock on death', () => {
    const state = createBattleState(0);
    const regularRegs = getPlayerRegiments(state);
    const playerCmd = getCommanderRegiment(state, 'player');
    const enemyCmd = getCommanderRegiment(state, 'enemy');

    assert.equal(regularRegs.length, 3, 'Stage I starter has 3 regular regiments');
    assert.ok(playerCmd, 'Player has free Feldherr-Leibgarde');
    assert.ok(enemyCmd, 'Enemy has symmetrical Feldherr-Leibgarde');
    assert.equal(playerCmd.slotNumber, 0);
    assert.equal(playerCmd.isCommander, true);

    // Cannot delete commander in Bauphase
    const deleted = removePlayerRegiment(state, playerCmd.id);
    assert.equal(deleted, false);

    // Start combat and kill player Feldherr-Leibgarde
    assert.equal(startCombatPhase(state), true);
    const firstReg = regularRegs[0];
    const moraleBefore = firstReg.morale;

    for (const s of playerCmd.soldiers) {
      s.alive = false;
      s.hp = 0;
    }
    stepBattleSimulation(state, 0.05);

    assert.equal(state.playerCommanderAlive, false);
    assert.ok(
      firstReg.morale <= moraleBefore - 18,
      `Expected >=18 morale shock on commander fall, got ${moraleBefore} -> ${firstReg.morale}`,
    );
    assert.ok(
      state.events.some((e) => e.kind === 'commander_fall'),
      'Expected commander_fall event',
    );
  });

  it('spawns visible mounted messengers for distant orders and doubles delay when commander has fallen', () => {
    const state = createBattleState(0);
    assert.equal(startCombatPhase(state), true);
    const cmd = getCommanderRegiment(state, 'player')!;
    const reg = getPlayerRegiments(state)[0];

    // Move regiment far outside horn direct radius (>11m)
    reg.x = cmd.x + 22;
    reg.z = cmd.z - 12;

    const etaAlive = computeMessengerEta(
      cmd.x,
      cmd.z,
      reg.x,
      reg.z,
      true,
      false,
    );
    const etaDead = computeMessengerEta(
      cmd.x,
      cmd.z,
      reg.x,
      reg.z,
      false,
      false,
    );
    assert.ok(etaAlive.needsRider);
    assert.ok(
      etaDead.eta > etaAlive.eta * 1.6,
      'Dead commander should significantly slow down order delivery',
    );

    // Within horn direct radius: brisk direct reaction, no messenger needed
    const nearEta = computeMessengerEta(
      0,
      0,
      HORN_DIRECT_RADIUS - 2,
      0,
      true,
      false,
    );
    assert.equal(nearEta.needsRider, false);

    // Issue order in simulation and verify visible messenger spawns and delivers
    issueMoveOrder(state, [reg.id], reg.x, reg.z - 6);
    assert.ok(state.messengers.length >= 1, 'Expected mounted messenger rider to spawn');
    assert.ok(reg.orderDelay > 0.35, 'Regiment should wait for messenger transit');

    // Step simulation until messenger arrives
    for (let i = 0; i < 60; i++) {
      stepBattleSimulation(state, 0.05);
    }
    assert.equal(
      state.messengers.filter((m) => m.targetRegimentId === reg.id && !m.delivered)
        .length,
      0,
      'Messenger should deliver order and clear from active list',
    );
  });

  it('risk-aware Friendly Fire clears overhead shots from high ground and warns/blocks flat shots through allies', () => {
    const state = createBattleState(0);
    assert.equal(startCombatPhase(state), true);
    const archers = state.regiments.find(
      (r) => r.team === 'player' && r.type === 'archer',
    )!;
    const allyMelee = state.regiments.find(
      (r) => r.team === 'player' && !r.isCommander && r.type !== 'archer',
    )!;
    const enemy = state.regiments.find(
      (r) => r.team === 'enemy' && !r.isCommander,
    )!;

    const allies = state.regiments.filter((r) => r.team === 'player');
    const enemies = state.regiments.filter((r) => r.team === 'enemy');

    // Flat shot directly through dense friendly regiment right in front of enemy
    archers.x = 6;
    archers.z = 16;
    allyMelee.x = 6;
    allyMelee.z = 7;
    enemy.x = 6;
    enemy.z = 4.5;

    const flatRisk = computeArcFriendlyFireRisk(
      archers,
      enemy,
      allies,
      state.weather,
    );
    assert.ok(
      flatRisk > 0.35,
      `Expected high friendly fire risk on flat shot through allies, got ${flatRisk}`,
    );

    // High ground shot from the central tactical ridge (-7.5, -1.5) over a downhill ally onto distant enemy
    archers.x = -7.5;
    archers.z = -1.5;
    allyMelee.x = 2.0;
    allyMelee.z = -1.5;
    enemy.x = 12.0;
    enemy.z = -1.5;

    const highGroundRisk = computeArcFriendlyFireRisk(
      archers,
      enemy,
      allies,
      state.weather,
    );
    assert.ok(
      highGroundRisk < flatRisk,
      `Expected lower friendly fire risk from high ground (${highGroundRisk} vs ${flatRisk})`,
    );

    // Restore flat blocked geometry & verify cautious/hold archers refuse reckless flat shots
    archers.x = 6;
    archers.z = 16;
    allyMelee.x = 6;
    allyMelee.z = 7;
    enemy.x = 6;
    enemy.z = 4.5;
    archers.stance = 'hold';
    archers.temperament = 'cautious';
    const decision = evaluateFriendlyFireRisk(
      archers,
      enemy,
      allies,
      enemies,
      state.weather,
      26,
      createSeededRng(77),
    );
    assert.notEqual(
      decision.decision,
      'fire',
      'Disciplined cautious archers on hold should not blindly shoot into allies',
    );
  });

  it('tracks limited quiver ammo and automatically switches ranged units to melee when empty', () => {
    const state = createBattleState(0);
    assert.equal(startCombatPhase(state), true);
    const archers = state.regiments.find(
      (r) => r.team === 'player' && r.type === 'archer',
    )!;
    const enemy = state.regiments.find(
      (r) => r.team === 'enemy' && !r.isCommander,
    )!;

    assert.equal(archers.maxAmmo, 18);
    assert.equal(archers.ammo, 18);

    // Put archers in clean range with only 1 volley left
    archers.ammo = 1;
    archers.x = -12;
    archers.z = 12;
    enemy.x = -12;
    enemy.z = -2;
    for (const s of archers.soldiers) {
      s.x = archers.x;
      s.z = archers.z;
      s.attackTimer = 0;
    }
    for (const s of enemy.soldiers) {
      s.x = enemy.x;
      s.z = enemy.z;
    }
    archers.targetRegimentId = enemy.id;
    archers.orderDelay = 0;

    for (let i = 0; i < 20; i++) {
      stepBattleSimulation(state, 0.05);
    }

    assert.equal(archers.ammo, 0);
    assert.equal(archers.altMode, true, 'Empty archers should switch to melee');
    assert.equal(archers.fireRiskStatus, 'empty');
  });

  it('Push of Pike drives lighter exhausted formations backward and rank rotation swaps wounded front-rankers', () => {
    const state = createBattleState(0);
    const heavy = state.regiments.find(
      (r) => r.team === 'player' && !r.isCommander && r.type !== 'archer',
    )!;
    const light = state.regiments.find(
      (r) => r.team === 'enemy' && !r.isCommander,
    )!;

    heavy.formation = 'shieldwall';
    heavy.fatigue = 10;
    light.formation = 'line';
    light.fatigue = 85;
    heavy.x = 0;
    heavy.z = 4;
    light.x = 0;
    light.z = 1;

    // Force exerted ON the lighter exhausted regiment by the heavy fresh shieldwall
    const pushOnLight = computePushOfPikeForce(light, [heavy]);
    assert.ok(
      pushOnLight.fz < 0,
      `Heavy fresh shieldwall should push lighter enemy northward (-Z), got ${pushOnLight.fz}`,
    );

    // Rank rotation: front slot 0 heavily wounded, rear slot fresh
    const front = heavy.soldiers[0];
    const rear = heavy.soldiers[heavy.soldiers.length - 1];
    front.hp = front.maxHp * 0.25;
    rear.hp = rear.maxHp;
    const origFrontSlot = front.slotIndex;
    const origRearSlot = rear.slotIndex;

    const rotated = rotateSoldierRanks(heavy, () => 0.1);
    assert.equal(rotated, true);
    assert.equal(front.slotIndex, origRearSlot);
    assert.equal(rear.slotIndex, origFrontSlot);
  });

  it('enforces Forest Cover & Fog of War line of sight symmetrically and applies Stage III rain penalties', () => {
    const westWoods = FOREST_ZONES[0];
    assert.ok(getForestAt(westWoods.x, westWoods.z) !== null);

    const clearWeather = WEATHER_PROFILES.clear;
    const windyWeather = WEATHER_PROFILES.windy;
    const rainWeather = WEATHER_PROFILES.rain_fog;

    assert.equal(clearWeather.fogOfWar, false);
    assert.equal(windyWeather.fogOfWar, true);
    assert.equal(rainWeather.fogOfWar, true);
    assert.ok(rainWeather.bowRangeMult < 0.9, 'Rain wet bowstrings shorten bow range');
    assert.ok(rainWeather.bowCooldownMult > 1.15, 'Rain slows reload');

    // Target hidden inside forest beyond 12.5m is unseen in Fog of War
    const visibleFar = hasLineOfSight(
      westWoods.x + 18,
      westWoods.z,
      westWoods.x,
      westWoods.z,
      windyWeather.visibilityRadius,
      true,
    );
    assert.equal(visibleFar, false, 'Troops in woods beyond 12.5m should stay concealed');

    // Target inside forest within close 8m scout range is spotted
    const visibleClose = hasLineOfSight(
      westWoods.x + 8,
      westWoods.z,
      westWoods.x,
      westWoods.z,
      windyWeather.visibilityRadius,
      true,
    );
    assert.equal(visibleClose, true, 'Troops in woods within 12.5m should be spotted');
  });

  it('coordinated sync-wait routes hold regiments until triggerSyncSignal [G] releases them simultaneously', () => {
    const state = createBattleState(0);
    assert.equal(startCombatPhase(state), true);
    const regs = getPlayerRegiments(state).slice(0, 2);

    const ok = issueCoordinatedRouteOrder(
      state,
      regs.map((r) => r.id),
      [
        { x: -6, z: 6 },
        { x: -4, z: -2 },
      ],
      Math.PI,
      true,
    );
    assert.equal(ok, true);
    assert.equal(regs[0].waitingForSync, true);
    assert.equal(regs[1].waitingForSync, true);
    assert.equal(regs[0].mindState, 'waiting_signal');

    // Step simulation while waiting — regiments should remain near start
    const startZ0 = regs[0].z;
    for (let i = 0; i < 20; i++) {
      stepBattleSimulation(state, 0.05);
    }
    assert.ok(
      Math.abs(regs[0].z - startZ0) < 0.8,
      'Waiting regiment should hold position before signal [G]',
    );

    // Fire Synchronized Signal [G]
    const syncRes = triggerSyncSignal(state);
    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.releasedCount, 2);
    assert.equal(regs[0].waitingForSync, false);
    assert.equal(regs[1].waitingForSync, false);
    assert.ok(state.events.some((e) => e.kind === 'sync_horn'));
  });

  it('symmetrical Enemy Commander obeys Fog of War and dispatches orders via messengers', () => {
    const state = createBattleState(1); // Stage II: windy + Fog of War
    assert.equal(state.weather.fogOfWar, true);
    assert.equal(startCombatPhase(state), true);

    // Conceal all player troops deep inside Südgehölz (25m+ away from northern enemies)
    const woods = FOREST_ZONES[2];
    for (const r of state.regiments) {
      if (r.team === 'player') {
        r.x = woods.x;
        r.z = woods.z;
        for (const s of r.soldiers) {
          s.x = woods.x;
          s.z = woods.z;
        }
      }
    }

    // Force enemy think tick
    state.enemyBrain.nextThinkTime = 0;
    stepBattleSimulation(state, 0.05);

    // Enemy should NOT have spotted player regiments hiding 25m+ away in the forest
    const playerSpottedByEnemy = state.regiments.some(
      (r) => r.team === 'player' && r.spottedByEnemy,
    );
    assert.equal(
      playerSpottedByEnemy,
      false,
      'Symmetrical Fog of War must hide forested player troops from the Enemy Commander too',
    );
    assert.ok(COMMANDER_AURA_RADIUS === 16);
  });

  it('prepared defensive Standard-Heer reliably defeats frontal AI assaults in Stage I and Stage II', () => {
    for (const stage of [0, 1]) {
      let wins = 0;
      const seeds = [1, 2, 3, 5, 6];
      for (const seed of seeds) {
        const state = createBattleState(stage);
        state.rngState = (seed * 2654435761) >>> 0;
        applyPresetArmy(state);
        assert.equal(startCombatPhase(state), true);
        let t = 0;
        while (state.outcome === 'ongoing' && t < 120) {
          stepBattleSimulation(state, 0.05);
          t += 0.05;
        }
        if (state.outcome === 'victory') wins++;
      }
      assert.ok(
        wins >= 4,
        `Stage ${stage + 1} defending Standard-Heer should win at least 4/5 seeds against frontal AI assault, won ${wins}/5`,
      );
    }
  });

  it('archers reliably fire at obvious close clear targets even with nearby allies or another blocked melee target', () => {
    const state = createBattleState(0);
    assert.equal(startCombatPhase(state), true);

    const archers = state.regiments.find(
      (r) => r.team === 'player' && r.type === 'archer',
    )!;
    const allyMelee = state.regiments.find(
      (r) => r.team === 'player' && !r.isCommander && r.type !== 'archer',
    )!;
    const enemies = state.regiments.filter(
      (r) => r.team === 'enemy' && !r.isCommander,
    );
    const enemyBlocked = enemies[0];
    const enemyClearClose = enemies[1];

    // Move all other regiments far away
    for (const r of state.regiments) {
      if (
        r.id !== archers.id &&
        r.id !== allyMelee.id &&
        r.id !== enemyBlocked.id &&
        r.id !== enemyClearClose.id
      ) {
        r.x = 24;
        r.z = r.team === 'player' ? 24 : -24;
        for (const s of r.soldiers) {
          s.x = r.x;
          s.z = r.z;
        }
      }
    }

    // Place archers at (0, 14), ally locked in melee with enemyBlocked at (0, 7),
    // and an obvious completely clear close enemy at (5.0, 10.5) (~6m away, open lane!)
    const placeReg = (reg: typeof archers, x: number, z: number) => {
      reg.x = x;
      reg.z = z;
      reg.targetX = x;
      reg.targetZ = z;
      for (const s of reg.soldiers) {
        s.x = x;
        s.z = z;
        s.attackTimer = 0;
      }
    };
    placeReg(archers, 0, 14);
    archers.stance = 'hold';
    placeReg(allyMelee, 0, 7.5);
    allyMelee.inCombat = true;
    placeReg(enemyBlocked, 0, 6.2);
    enemyBlocked.inCombat = true;
    placeReg(enemyClearClose, 5.0, 10.5);

    const riskToClear = computeArcFriendlyFireRisk(
      archers,
      enemyClearClose,
      [archers, allyMelee],
      state.weather,
    );
    assert.ok(
      riskToClear < 0.24,
      `Clear close enemy at (5, 10.5) must have low friendly-fire risk, got ${riskToClear}`,
    );

    const startAmmo = archers.ammo;
    for (let i = 0; i < 30; i++) {
      stepBattleSimulation(state, 0.05);
    }
    assert.ok(
      archers.ammo < startAmmo,
      `Archers on hold stance must fire immediately at obvious clear close enemy (ammo stayed ${archers.ammo}/${startAmmo}, fireHolding=${archers.fireHolding}, status=${archers.fireRiskStatus})`,
    );
    assert.equal(archers.fireHolding, false);
  });

  it('leads moving cavalry & infantry realistically with distance-scaled centered bell scatter (no hollow ring)', () => {
    const state = createBattleState(0);
    const rng = createSeededRng(2026);

    // 1. Moving cavalry target crossing left-to-right at 5.5 m/s at 18m range
    const leadSol = computeBallisticAimSolution({
      shooterX: 0,
      shooterZ: 14,
      targetX: 0,
      targetZ: -4,
      targetVx: 5.5,
      targetVz: 0,
      projectileType: 'arrow',
      projectileSpeed: 22,
      shooterMorale: 95,
      shooterFatigue: 10,
      shooterSpeed: 0,
      shooterTemperament: 'stoic',
      underCommanderAura: true,
      weather: state.weather,
      rng,
    });
    assert.ok(
      leadSol.leadX > 4.0 && leadSol.leadX < 9.0,
      `Archer must lead crossing cavalry significantly in +X, got leadX=${leadSol.leadX}`,
    );

    // 2. Stationary target: close range (5m) must be much tighter than long range (24m),
    // and shots must cluster around center (not a hollow ring!)
    let closeCenterHits = 0;
    let closeErrSum = 0;
    let farErrSum = 0;
    const samples = 60;
    for (let i = 0; i < samples; i++) {
      const closeShot = computeBallisticAimSolution({
        shooterX: 0,
        shooterZ: 10,
        targetX: 0,
        targetZ: 5,
        targetVx: 0,
        targetVz: 0,
        projectileType: 'arrow',
        projectileSpeed: 22,
        shooterMorale: 95,
        shooterFatigue: 5,
        shooterSpeed: 0,
        shooterTemperament: 'stoic',
        underCommanderAura: false,
        weather: state.weather,
        rng,
      });
      const errClose = Math.hypot(closeShot.aimX - 0, closeShot.aimZ - 5);
      closeErrSum += errClose;
      if (errClose < 0.35) closeCenterHits++;

      const farShot = computeBallisticAimSolution({
        shooterX: 0,
        shooterZ: 14,
        targetX: 0,
        targetZ: -10,
        targetVx: 0,
        targetVz: 0,
        projectileType: 'arrow',
        projectileSpeed: 22,
        shooterMorale: 95,
        shooterFatigue: 5,
        shooterSpeed: 0,
        shooterTemperament: 'stoic',
        underCommanderAura: false,
        weather: state.weather,
        rng,
      });
      farErrSum += Math.hypot(farShot.aimX - 0, farShot.aimZ + 10);
    }
    assert.ok(
      closeCenterHits >= 30,
      `Centered bell scatter at 5m should land >=50% shots within 0.35m of bullseye, got ${closeCenterHits}/${samples}`,
    );
    assert.ok(
      closeErrSum / samples < (farErrSum / samples) * 0.55,
      `Close-range scatter (${(closeErrSum / samples).toFixed(2)}m) must be much tighter than long-range (${(farErrSum / samples).toFixed(2)}m)`,
    );

    // 3. Javelin lead aiming on moving target
    const javSol = computeBallisticAimSolution({
      shooterX: 0,
      shooterZ: 12,
      targetX: 0,
      targetZ: 2,
      targetVx: 3.5,
      targetVz: 0,
      projectileType: 'javelin',
      projectileSpeed: 19.5,
      shooterMorale: 90,
      shooterFatigue: 10,
      shooterSpeed: 0,
      shooterTemperament: 'cautious',
      underCommanderAura: false,
      weather: state.weather,
      rng,
    });
    assert.ok(
      javSol.leadX > 1.2 && javSol.leadX < 3.0,
      `Skirmisher javelin must lead moving infantry, got leadX=${javSol.leadX}`,
    );
  });

  it('conserves arrows against frontal shieldwalls & extreme range and saves skirmisher javelins for armor/close targets', () => {
    const state = createBattleState(0);
    applyPresetArmy(state);
    assert.equal(startCombatPhase(state), true);

    const archers = state.regiments.find(
      (r) => r.team === 'player' && r.type === 'archer',
    )!;
    const skirmishers = state.regiments.find(
      (r) => r.team === 'player' && r.type === 'skirmisher',
    )!;
    const enemyFront = state.regiments.find(
      (r) => r.team === 'enemy' && !r.isCommander && r.type === 'spearman',
    )!;
    const enemyArcher = state.regiments.find(
      (r) => r.team === 'enemy' && r.type === 'archer',
    )!;

    // Position archer south of enemy frontal shieldwall facing south (facing = 0)
    archers.x = 0;
    archers.z = 16;
    enemyFront.x = 0;
    enemyFront.z = 0;
    enemyFront.facing = 0;
    enemyFront.formation = 'shieldwall';

    // Full ammo vs frontal shieldwall -> deliberate slower cadence
    const fullShieldDisc = computeRangedFireDiscipline(archers, enemyFront, 16, 25.5);
    assert.equal(fullShieldDisc.holdToConserve, false);
    assert.ok(fullShieldDisc.cooldownMult >= 1.5);

    // Low ammo (<= 38%) vs frontal shieldwall -> holds last arrows!
    archers.ammo = 5;
    const lowShieldDisc = computeRangedFireDiscipline(archers, enemyFront, 16, 25.5);
    assert.equal(lowShieldDisc.holdToConserve, true);

    // Same low ammo from behind (flank shot, enemy facing North = Math.PI) -> fires fast!
    enemyFront.facing = Math.PI;
    const flankDisc = computeRangedFireDiscipline(archers, enemyFront, 16, 25.5);
    assert.equal(flankDisc.holdToConserve, false);
    assert.ok(flankDisc.cooldownMult <= 1.0);

    // Skirmishers save scarce javelins against distant enemy archers at extreme range
    skirmishers.x = 0;
    skirmishers.z = 14;
    skirmishers.ammo = 5;
    enemyArcher.x = 0;
    enemyArcher.z = 0;
    const javFarDisc = computeRangedFireDiscipline(skirmishers, enemyArcher, 14, 15);
    assert.equal(javFarDisc.holdToConserve, true);
  });
});
