import {
  assignRegimentTemperament,
  COMMANDER_AURA_RADIUS,
  computeArcFriendlyFireRisk,
  computeBallisticAimSolution,
  computeMessengerEta,
  computePushOfPikeForce,
  computeRangedFireDiscipline,
  evaluateFriendlyFireRisk,
  evaluateProbabilisticAutonomy,
  hasAllyDisengageCover,
  MESSENGER_SPEED,
  nextRandom,
  rotateSoldierRanks,
  stepSymmetricalEnemyCommander,
} from './realism';
import {
  buildOffsetWaypoints,
  computeStaminaMultipliers,
  computeTerrainMovementModifiers,
  cycleStance,
  sanitizeNavigablePoint,
  simplifyWaypointPath,
} from './tactics';
import {
  clampToPlayable,
  getForestAt,
  groundHeightAt,
  hasLineOfSight,
  isDeepWaterAt,
  isInDeploymentZone,
} from './terrain';
import { evaluateBattleResult } from './touchGestures';
import type {
  AiPolicy,
  BattleDispatch,
  BattleState,
  BattleSummary,
  CombatEventKind,
  FormationShape,
  Fortification,
  FortificationType,
  HudSnapshot,
  MessengerRider,
  Regiment,
  RegimentHudItem,
  Soldier,
  TacticalStance,
  Team,
  UnitType,
  Waypoint,
} from './types';
import type { DemoScenario } from './tacticalGuide';
import {
  BATTLE_STAGES,
  FORTIFICATION_DEFINITIONS,
  getUnitCounterMultiplier,
  UNIT_DEFINITIONS,
  WEATHER_PROFILES,
} from './units';

export interface FormationSlot {
  right: number;
  forward: number;
}

const RALLY_COOLDOWN_SEC = 14;

/**
 * Generates deterministic local (right, forward) formation offsets for a regiment.
 */
export function computeFormationOffsets(
  count: number,
  shape: FormationShape,
  spacing: number,
): FormationSlot[] {
  const slots: FormationSlot[] = [];
  if (count <= 0) return slots;

  if (shape === 'wedge') {
    let placed = 0;
    let row = 0;
    while (placed < count) {
      const rowCount = Math.min(row * 2 + 1, count - placed);
      for (let i = 0; i < rowCount; i++) {
        const right = (i - (rowCount - 1) / 2) * spacing * 0.95;
        const forward = -row * spacing * 0.95 + spacing * 1.1;
        slots.push({ right, forward });
        placed++;
      }
      row++;
    }
    return slots;
  }

  const tight = shape === 'shieldwall' ? 0.78 : 1.0;
  const cols =
    shape === 'shieldwall'
      ? Math.min(count, Math.max(4, Math.ceil(count / 2)))
      : Math.min(count, Math.max(4, Math.ceil(count / 2) + 1));
  const rows = Math.ceil(count / cols);

  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const rowCols = r === rows - 1 ? count - r * cols : cols;
    const right = (c - (rowCols - 1) / 2) * spacing * tight;
    const forward = ((rows - 1) / 2 - r) * spacing * tight;
    slots.push({ right, forward });
  }
  return slots;
}

export function localToWorldOffset(
  right: number,
  forward: number,
  facing: number,
): { dx: number; dz: number } {
  const sinF = Math.sin(facing);
  const cosF = Math.cos(facing);
  // Forward = (sinF, cosF), Right = (-cosF, sinF)
  return {
    dx: -cosF * right + sinF * forward,
    dz: sinF * right + cosF * forward,
  };
}

/**
 * Computes angle-based flanking multiplier:
 * Frontal attack: 1.0x, Flank (side): 1.35x, Rear attack: 1.75x.
 */
export function computeFlankMultiplier(
  attackerX: number,
  attackerZ: number,
  defenderX: number,
  defenderZ: number,
  defenderFacing: number,
): { multiplier: number; isFlank: boolean; isRear: boolean } {
  const toAttackerX = attackerX - defenderX;
  const toAttackerZ = attackerZ - defenderZ;
  const len = Math.hypot(toAttackerX, toAttackerZ);
  if (len < 0.001) return { multiplier: 1.0, isFlank: false, isRear: false };
  const dirX = toAttackerX / len;
  const dirZ = toAttackerZ / len;
  const defFwdX = Math.sin(defenderFacing);
  const defFwdZ = Math.cos(defenderFacing);
  const dot = dirX * defFwdX + dirZ * defFwdZ; // +1 = in front, 0 = side, -1 = behind
  if (dot < -0.45) return { multiplier: 1.75, isFlank: true, isRear: true };
  if (dot < 0.3) return { multiplier: 1.35, isFlank: true, isRear: false };
  return { multiplier: 1.0, isFlank: false, isRear: false };
}

/**
 * Computes elevation advantage multiplier from terrain height difference.
 */
export function computeElevationMultiplier(
  attackerY: number,
  defenderY: number,
): number {
  const delta = attackerY - defenderY;
  if (delta > 0.65) return 1.22;
  if (delta < -0.65) return 0.85;
  return 1.0;
}

function normalizeAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function lerpAngle(a: number, b: number, t: number): number {
  const diff = normalizeAngle(b - a);
  return a + diff * t;
}

function pushEvent(
  state: BattleState,
  kind: CombatEventKind,
  x: number,
  z: number,
  intensity = 1,
): void {
  if (state.events.length > 64) return;
  state.events.push({
    kind,
    x,
    y: groundHeightAt(x, z),
    z,
    intensity,
  });
}

function pushDispatch(
  state: BattleState,
  team: Team,
  kind: BattleDispatch['kind'],
  text: string,
): void {
  // Deduplicate identical consecutive dispatch text within 4s
  const recent = state.dispatches[0];
  if (
    recent &&
    recent.text === text &&
    state.elapsedCombatTime - recent.time < 4
  ) {
    return;
  }
  state.dispatches.unshift({
    id: state.nextId++,
    time: state.elapsedCombatTime,
    team,
    kind,
    text,
  });
  if (state.dispatches.length > 5) {
    state.dispatches.length = 5;
  }
}

function createRegimentEntity(
  state: BattleState,
  team: Team,
  type: UnitType,
  x: number,
  z: number,
  facing: number,
  formation: FormationShape,
  slotNumber: number,
  aiPolicy: AiPolicy = 'anchor',
  isCommander = false,
): Regiment {
  const def = UNIT_DEFINITIONS[type];
  const regId = state.nextId++;
  const offsets = computeFormationOffsets(def.count, formation, def.spacing);
  const temperament = assignRegimentTemperament(type, () => nextRandom(state));
  const soldiers: Soldier[] = offsets.map((slot, idx) => {
    const off = localToWorldOffset(slot.right, slot.forward, facing);
    const soldierId = state.nextId++;
    const bravery = 0.76 + (((soldierId * 37 + idx * 19) % 49) / 100);
    return {
      id: soldierId,
      regimentId: regId,
      slotIndex: idx,
      x: x + off.dx,
      z: z + off.dz,
      vx: 0,
      vz: 0,
      facing,
      hp: def.maxHp,
      maxHp: def.maxHp,
      alive: true,
      koTimer: 0,
      attackTimer: (idx % 5) * 0.18,
      swingAnim: 0,
      hitFlash: 0,
      walkPhase: idx * 0.7,
      chargeSpeed: 0,
      fatigue: 0,
      bravery,
      mindState: 'formation',
    };
  });

  const inForest = getForestAt(x, z) !== null;
  return {
    id: regId,
    team,
    type,
    isCommander,
    slotNumber: isCommander ? 0 : slotNumber,
    temperament,
    x,
    z,
    targetX: x,
    targetZ: z,
    waypoints: [],
    finalFacing: null,
    waitingForSync: false,
    facing,
    targetFacing: facing,
    formation,
    stance: isCommander ? 'hold' : 'balanced',
    autoAttack: !isCommander,
    altMode: false,
    ammo: def.maxAmmo,
    maxAmmo: def.maxAmmo,
    fireRiskStatus: 'clear',
    targetRegimentId: null,
    aiPolicy: isCommander ? 'commander' : aiPolicy,
    morale: 100,
    fatigue: 0,
    cohesion: 100,
    isRouting: false,
    mindState: 'obeying',
    mindReason: isCommander ? 'Hält das Schlachtbanner' : 'Befehlstreu',
    mindTimer: 0,
    mindEvalTimer: (regId % 5) * 0.12,
    orderDelay: 0,
    recentDamageTaken: 0,
    flankedTimer: 0,
    disengageTimer: 0,
    rotationTimer: 4.5 + (regId % 3),
    pushForceX: 0,
    pushForceZ: 0,
    routingDuration: 0,
    inForest,
    underCommanderAura: isCommander,
    spottedByPlayer: team === 'player' || !state.weather.fogOfWar,
    spottedByEnemy: team === 'enemy' || !state.weather.fogOfWar,
    lastKnownX: null,
    lastKnownZ: null,
    lastSeenTimer: 0,
    soldiers,
    initialCount: def.count,
    aliveCount: def.count,
    hpRatio: 1,
    ghostHpRatio: 1,
    inCombat: false,
    isCharging: false,
    fireEvalTimer: 0,
    fireHolding: false,
    stationaryTime: 3.0,
  };
}

function renumberPlayerSlots(state: BattleState): void {
  let slot = 1;
  for (const reg of state.regiments) {
    if (reg.team === 'player') {
      if (reg.isCommander) {
        reg.slotNumber = 0;
      } else {
        reg.slotNumber = slot++;
      }
    }
  }
}

export function getPlayerRegiments(state: BattleState): Regiment[] {
  return state.regiments.filter((r) => r.team === 'player' && !r.isCommander);
}

export function getAllPlayerRegiments(state: BattleState): Regiment[] {
  return state.regiments.filter((r) => r.team === 'player');
}

export function getCommanderRegiment(
  state: BattleState,
  team: Team,
): Regiment | null {
  return (
    state.regiments.find((r) => r.team === team && r.isCommander) ?? null
  );
}

export function updateFogOfWarVisibility(state: BattleState, dt: number): void {
  const weather = state.weather;
  const playerRegs = state.regiments.filter(
    (r) => r.team === 'player' && r.aliveCount > 0,
  );
  const enemyRegs = state.regiments.filter(
    (r) => r.team === 'enemy' && r.aliveCount > 0,
  );

  for (const e of enemyRegs) {
    if (!weather.fogOfWar) {
      e.spottedByPlayer = true;
      e.lastKnownX = e.x;
      e.lastKnownZ = e.z;
      e.lastSeenTimer = 8;
      continue;
    }
    let seen = false;
    for (const p of playerRegs) {
      if (
        hasLineOfSight(
          p.x,
          p.z,
          e.x,
          e.z,
          weather.visibilityRadius,
          true,
          p.isCommander ? 3.5 : 0,
        )
      ) {
        seen = true;
        break;
      }
    }
    e.spottedByPlayer = seen;
    if (seen) {
      e.lastKnownX = e.x;
      e.lastKnownZ = e.z;
      e.lastSeenTimer = 11.0;
    } else if (e.lastSeenTimer > 0) {
      e.lastSeenTimer = Math.max(0, e.lastSeenTimer - dt);
    }
  }

  for (const p of playerRegs) {
    if (!weather.fogOfWar) {
      p.spottedByEnemy = true;
      p.lastKnownX = p.x;
      p.lastKnownZ = p.z;
      p.lastSeenTimer = 8;
      continue;
    }
    let seen = false;
    for (const e of enemyRegs) {
      if (
        hasLineOfSight(
          e.x,
          e.z,
          p.x,
          p.z,
          weather.visibilityRadius,
          true,
          e.isCommander ? 3.5 : 0,
        )
      ) {
        seen = true;
        break;
      }
    }
    p.spottedByEnemy = seen;
    if (seen) {
      p.lastKnownX = p.x;
      p.lastKnownZ = p.z;
      p.lastSeenTimer = 11.0;
    } else if (p.lastSeenTimer > 0) {
      p.lastSeenTimer = Math.max(0, p.lastSeenTimer - dt);
    }
  }
}

export function createBattleState(stageIndex: number): BattleState {
  const clampedIdx = Math.max(0, Math.min(BATTLE_STAGES.length - 1, stageIndex));
  const stage = BATTLE_STAGES[clampedIdx];

  const state: BattleState = {
    stageIndex: clampedIdx,
    phase: 'build',
    gold: stage.budget,
    maxGold: stage.budget,
    maxRegiments: stage.maxRegiments,
    elapsedCombatTime: 0,
    hitstopTimer: 0,
    trauma: 0,
    rallyCooldown: 0,
    rngState: (clampedIdx + 1) * 0x9e3779b1 + 1337,
    weather: { ...stage.weather },
    nextId: 1,
    selectedRegimentIds: [],
    regiments: [],
    fortifications: [],
    projectiles: [],
    messengers: [],
    enemyBrain: {
      nextThinkTime: 1.4,
      rallyCooldown: 0,
      reserveRegimentIds: [],
      committedReserve: false,
      hornUsedCount: 0,
      lastActionNote: null,
    },
    playerCommanderAlive: true,
    enemyCommanderAlive: true,
    friendlyFireHits: 0,
    events: [],
    dispatches: [],
    flankHits: 0,
    outcome: 'ongoing',
    outcomeDelay: 0,
    demoScenarioId: null,
  };

  // Spawn Enemy Feldherr-Leibgarde (symmetrical free commander)
  const enemyCmd = createRegimentEntity(
    state,
    'enemy',
    'commander',
    0,
    -21.0,
    0,
    'wedge',
    0,
    'commander',
    true,
  );
  state.regiments.push(enemyCmd);

  stage.enemyArmy.forEach((entry, idx) => {
    const reg = createRegimentEntity(
      state,
      'enemy',
      entry.type,
      entry.x,
      entry.z,
      entry.facing,
      entry.formation,
      idx + 1,
      entry.aiPolicy,
    );
    state.regiments.push(reg);
    // Stage III: designate one breacher/swordsman regiment as held tactical reserve
    if (
      stage.weather.enemyCommanderLevel >= 3 &&
      state.enemyBrain.reserveRegimentIds.length === 0 &&
      entry.type === 'swordsman'
    ) {
      state.enemyBrain.reserveRegimentIds.push(reg.id);
    }
  });

  // Spawn Player Feldherr-Leibgarde (free, takes 0 regular regiment slots!)
  const playerCmd = createRegimentEntity(
    state,
    'player',
    'commander',
    0,
    20.0,
    Math.PI,
    'wedge',
    0,
    'commander',
    true,
  );
  state.regiments.push(playerCmd);

  stage.playerStarter.forEach((entry) => {
    placePlayerRegiment(
      state,
      entry.type,
      entry.x,
      entry.z,
      entry.facing,
      entry.formation,
      true,
    );
  });

  updateFogOfWarVisibility(state, 0);
  state.events.length = 0;

  const firstPlayer = getPlayerRegiments(state)[0];
  if (firstPlayer) {
    state.selectedRegimentIds = [firstPlayer.id];
  }

  return state;
}

export function createDemoBattleState(scenario: DemoScenario): BattleState {
  const state: BattleState = {
    stageIndex: 0,
    phase: 'combat',
    gold: 0,
    maxGold: 0,
    maxRegiments: 5,
    elapsedCombatTime: 0,
    hitstopTimer: 0,
    trauma: 0,
    rallyCooldown: 0,
    rngState: 424242,
    weather: { ...WEATHER_PROFILES.clear },
    nextId: 1,
    selectedRegimentIds: [],
    regiments: [],
    fortifications: [],
    projectiles: [],
    messengers: [],
    enemyBrain: {
      nextThinkTime: 1.0,
      rallyCooldown: 0,
      reserveRegimentIds: [],
      committedReserve: true,
      hornUsedCount: 0,
      lastActionNote: null,
    },
    playerCommanderAlive: true,
    enemyCommanderAlive: true,
    friendlyFireHits: 0,
    events: [],
    dispatches: [],
    flankHits: 0,
    outcome: 'ongoing',
    outcomeDelay: 0,
    demoScenarioId: scenario.id,
  };

  scenario.playerArmy.forEach((entry, idx) => {
    const reg = createRegimentEntity(
      state,
      'player',
      entry.type,
      entry.x,
      entry.z,
      entry.facing,
      entry.formation,
      idx + 1,
      entry.aiPolicy,
    );
    state.regiments.push(reg);
  });

  scenario.enemyArmy.forEach((entry, idx) => {
    const reg = createRegimentEntity(
      state,
      'enemy',
      entry.type,
      entry.x,
      entry.z,
      entry.facing,
      entry.formation,
      idx + 1,
      entry.aiPolicy,
    );
    state.regiments.push(reg);
  });

  scenario.fortifications.forEach((fort) => {
    const fDef = FORTIFICATION_DEFINITIONS[fort.type];
    state.fortifications.push({
      id: state.nextId++,
      team: fort.team,
      type: fort.type,
      x: fort.x,
      z: fort.z,
      facing: fort.facing,
      hp: fDef.maxHp,
      maxHp: fDef.maxHp,
      destroyed: false,
    });
  });

  pushEvent(state, 'horn', 0, 0, 1.0);
  return state;
}

export function placePlayerRegiment(
  state: BattleState,
  type: UnitType,
  x: number,
  z: number,
  facing = Math.PI,
  formation: FormationShape = 'line',
  silent = false,
): { ok: boolean; reason?: string; regiment?: Regiment } {
  if (state.phase !== 'build') {
    return { ok: false, reason: 'Nur in der Bauphase möglich' };
  }
  if (type === 'commander') {
    return { ok: false, reason: 'Feldherr-Leibgarde steht bereits bereit' };
  }
  const def = UNIT_DEFINITIONS[type];
  const playerRegs = getPlayerRegiments(state);
  if (playerRegs.length >= state.maxRegiments) {
    return {
      ok: false,
      reason: `Maximal ${state.maxRegiments} Regimenter erlaubt`,
    };
  }
  if (state.gold < def.cost) {
    return { ok: false, reason: 'Nicht genug Gold' };
  }
  if (!isInDeploymentZone(x, z)) {
    return { ok: false, reason: 'Außerhalb der Aufstellungszone' };
  }

  for (const reg of getAllPlayerRegiments(state)) {
    if (Math.hypot(reg.x - x, reg.z - z) < 4.2) {
      return { ok: false, reason: 'Zu nah an einer anderen Einheit' };
    }
  }

  state.gold -= def.cost;
  const reg = createRegimentEntity(
    state,
    'player',
    type,
    x,
    z,
    facing,
    formation,
    playerRegs.length + 1,
  );
  state.regiments.push(reg);
  renumberPlayerSlots(state);
  state.selectedRegimentIds = [reg.id];
  if (!silent) pushEvent(state, 'place', x, z, 0.8);
  return { ok: true, regiment: reg };
}

export function movePlacedRegiment(
  state: BattleState,
  regimentId: number,
  x: number,
  z: number,
  facing?: number,
): boolean {
  if (state.phase !== 'build') return false;
  if (!isInDeploymentZone(x, z)) return false;
  const reg = state.regiments.find(
    (r) => r.id === regimentId && r.team === 'player',
  );
  if (!reg) return false;

  reg.x = x;
  reg.z = z;
  reg.targetX = x;
  reg.targetZ = z;
  reg.waypoints = [];
  if (facing !== undefined) {
    reg.facing = facing;
    reg.targetFacing = facing;
  }
  snapRegimentSoldiersToFormation(reg);
  pushEvent(state, 'place', x, z, 0.5);
  return true;
}

export function snapRegimentSoldiersToFormation(reg: Regiment): void {
  const def = UNIT_DEFINITIONS[reg.type];
  const offsets = computeFormationOffsets(
    reg.soldiers.length,
    reg.formation,
    def.spacing,
  );
  reg.soldiers.forEach((s, idx) => {
    const slot = offsets[idx] ?? { right: 0, forward: 0 };
    const off = localToWorldOffset(slot.right, slot.forward, reg.facing);
    s.x = reg.x + off.dx;
    s.z = reg.z + off.dz;
    s.facing = reg.facing;
  });
}

export function rotatePlacedRegiment(
  state: BattleState,
  regimentId: number,
  deltaRad = Math.PI / 4,
): boolean {
  if (state.phase !== 'build') return false;
  const reg = state.regiments.find(
    (r) => r.id === regimentId && r.team === 'player',
  );
  if (!reg) return false;
  reg.facing = normalizeAngle(reg.facing + deltaRad);
  reg.targetFacing = reg.facing;
  snapRegimentSoldiersToFormation(reg);
  return true;
}

export function removePlayerRegiment(
  state: BattleState,
  regimentId: number,
): boolean {
  if (state.phase !== 'build') return false;
  const idx = state.regiments.findIndex(
    (r) => r.id === regimentId && r.team === 'player' && !r.isCommander,
  );
  if (idx === -1) return false;
  const [removed] = state.regiments.splice(idx, 1);
  state.gold = Math.min(
    state.maxGold,
    state.gold + UNIT_DEFINITIONS[removed.type].cost,
  );
  renumberPlayerSlots(state);
  state.selectedRegimentIds = state.selectedRegimentIds.filter(
    (id) => id !== regimentId,
  );
  return true;
}

export function placeFortification(
  state: BattleState,
  type: FortificationType,
  x: number,
  z: number,
  facing = Math.PI,
  silent = false,
): { ok: boolean; reason?: string; fort?: Fortification } {
  if (state.phase !== 'build') {
    return { ok: false, reason: 'Nur in der Bauphase möglich' };
  }
  const def = FORTIFICATION_DEFINITIONS[type];
  if (state.fortifications.length >= 6) {
    return { ok: false, reason: 'Maximal 6 Befestigungen erlaubt' };
  }
  if (state.gold < def.cost) {
    return { ok: false, reason: 'Nicht genug Gold' };
  }
  if (!isInDeploymentZone(x, z)) {
    return { ok: false, reason: 'Außerhalb der Aufstellungszone' };
  }
  for (const f of state.fortifications) {
    if (Math.hypot(f.x - x, f.z - z) < 3.6) {
      return { ok: false, reason: 'Zu nah an einer Befestigung' };
    }
  }

  state.gold -= def.cost;
  const fort: Fortification = {
    id: state.nextId++,
    team: 'player',
    type,
    x,
    z,
    facing,
    hp: def.maxHp,
    maxHp: def.maxHp,
    destroyed: false,
  };
  state.fortifications.push(fort);
  if (!silent) pushEvent(state, 'place', x, z, 0.9);
  return { ok: true, fort };
}

export function removeFortification(
  state: BattleState,
  fortId: number,
): boolean {
  if (state.phase !== 'build') return false;
  const idx = state.fortifications.findIndex((f) => f.id === fortId);
  if (idx === -1) return false;
  const [removed] = state.fortifications.splice(idx, 1);
  state.gold = Math.min(
    state.maxGold,
    state.gold + FORTIFICATION_DEFINITIONS[removed.type].cost,
  );
  return true;
}

export function movePlacedFortification(
  state: BattleState,
  fortId: number,
  x: number,
  z: number,
): boolean {
  if (state.phase !== 'build') return false;
  const fort = state.fortifications.find(
    (f) => f.id === fortId && f.team === 'player' && !f.destroyed,
  );
  if (!fort || !isInDeploymentZone(x, z)) return false;
  fort.x = x;
  fort.z = z;
  return true;
}

export function clearPlayerArmy(state: BattleState): void {
  if (state.phase !== 'build') return;
  state.regiments = state.regiments.filter(
    (r) => r.team !== 'player' || r.isCommander,
  );
  const cmd = getCommanderRegiment(state, 'player');
  if (cmd) {
    cmd.x = 0;
    cmd.z = 20.0;
    cmd.targetX = 0;
    cmd.targetZ = 20.0;
    cmd.facing = Math.PI;
    cmd.targetFacing = Math.PI;
    snapRegimentSoldiersToFormation(cmd);
  }
  state.fortifications = [];
  state.gold = state.maxGold;
  state.selectedRegimentIds = [];
}

export function applyPresetArmy(state: BattleState): void {
  if (state.phase !== 'build') return;
  clearPlayerArmy(state);
  const stage = BATTLE_STAGES[state.stageIndex];
  for (const entry of stage.playerPreset) {
    placePlayerRegiment(
      state,
      entry.type,
      entry.x,
      entry.z,
      entry.facing,
      entry.formation,
      true,
    );
  }
  for (const fort of stage.presetForts) {
    placeFortification(state, fort.type, fort.x, fort.z, fort.facing, true);
  }
  const first = getPlayerRegiments(state)[0];
  state.selectedRegimentIds = first ? [first.id] : [];
  pushEvent(state, 'place', 0, 12, 1.0);
}

export function setRegimentFormation(
  state: BattleState,
  regimentIds: number[],
  shape: FormationShape,
): void {
  for (const reg of state.regiments) {
    if (reg.team === 'player' && regimentIds.includes(reg.id)) {
      if (reg.formation !== shape) {
        reg.formation = shape;
        // Reforming in combat briefly lowers cohesion until soldiers shuffle into place
        if (state.phase === 'combat') {
          reg.cohesion = Math.max(35, reg.cohesion - 16);
        }
      }
      if (state.phase === 'build') {
        snapRegimentSoldiersToFormation(reg);
      }
    }
  }
}

export function setRegimentStance(
  state: BattleState,
  regimentIds: number[],
  stance: TacticalStance,
): void {
  for (const reg of state.regiments) {
    if (reg.team === 'player' && regimentIds.includes(reg.id)) {
      reg.stance = stance;
      reg.autoAttack = stance !== 'hold';
      if (stance === 'hold' && reg.mindState === 'eager_pursuit') {
        reg.mindState = 'obeying';
        reg.mindReason = 'Hält diszipliniert die Stellung';
        reg.targetRegimentId = null;
      }
    }
  }
}

export function cycleRegimentStance(
  state: BattleState,
  regimentIds: number[],
): TacticalStance | null {
  const first = state.regiments.find(
    (r) => r.team === 'player' && regimentIds.includes(r.id) && r.aliveCount > 0,
  );
  if (!first) return null;
  const next = cycleStance(first.stance);
  setRegimentStance(state, regimentIds, next);
  return next;
}

export function toggleAutoAttack(
  state: BattleState,
  regimentIds: number[],
): void {
  for (const reg of state.regiments) {
    if (reg.team === 'player' && regimentIds.includes(reg.id)) {
      reg.autoAttack = !reg.autoAttack;
      reg.stance = reg.autoAttack ? 'balanced' : 'hold';
    }
  }
}

export function toggleAltMode(
  state: BattleState,
  regimentIds: number[],
): void {
  for (const reg of state.regiments) {
    if (reg.team === 'player' && regimentIds.includes(reg.id)) {
      const def = UNIT_DEFINITIONS[reg.type];
      if (def.canSwitchMode) {
        reg.altMode = !reg.altMode;
      }
    }
  }
}

export function startCombatPhase(state: BattleState): boolean {
  if (state.phase !== 'build') return false;
  const playerRegs = getPlayerRegiments(state);
  if (playerRegs.length === 0) return false;
  state.phase = 'combat';
  state.elapsedCombatTime = 0;
  state.outcome = 'ongoing';
  state.outcomeDelay = 0;
  state.rallyCooldown = 0;
  state.messengers = [];
  state.dispatches = [];
  updateFogOfWarVisibility(state, 0);
  pushEvent(state, 'horn', 0, 0, 1.0);
  pushDispatch(
    state,
    'player',
    'order',
    state.weather.fogOfWar
      ? `${state.weather.label}: Nebel des Krieges aktiv — nutze Karte [K] und Melder!`
      : 'Schlacht eröffnet — Feldherr-Leibgarde [0] hält die Aura, Karte mit [K].',
  );
  return true;
}

function spawnOrderMessenger(
  state: BattleState,
  team: Team,
  targetReg: Regiment,
  kind: MessengerRider['kind'],
): void {
  if (targetReg.isCommander) {
    targetReg.orderDelay = 0.14;
    return;
  }
  const cmd = getCommanderRegiment(state, team);
  const cmdAlive = cmd !== null && cmd.aliveCount > 0 && !cmd.isRouting;
  const fromX = cmdAlive ? cmd.x : 0;
  const fromZ = cmdAlive ? cmd.z : team === 'player' ? 23.5 : -23.5;

  const { eta, needsRider } = computeMessengerEta(
    fromX,
    fromZ,
    targetReg.x,
    targetReg.z,
    cmdAlive,
    targetReg.inCombat,
  );
  targetReg.orderDelay = eta;

  if (!needsRider) return;

  state.messengers = state.messengers.filter(
    (m) => !(m.team === team && m.targetRegimentId === targetReg.id && !m.delivered),
  );

  const riderSpeed = MESSENGER_SPEED * (cmdAlive ? 1.0 : 0.52);
  state.messengers.push({
    id: state.nextId++,
    team,
    fromX,
    fromZ,
    x: fromX,
    z: fromZ,
    targetRegimentId: targetReg.id,
    speed: riderSpeed,
    eta,
    totalEta: eta,
    kind,
    delivered: false,
  });

  if (team === 'player') {
    pushEvent(state, 'messenger', fromX, fromZ, 0.55);
  }
}

export function issueMoveOrder(
  state: BattleState,
  regimentIds: number[],
  worldX: number,
  worldZ: number,
  explicitFacing?: number,
): void {
  if (state.phase !== 'combat' || regimentIds.length === 0) return;
  const clamped = sanitizeNavigablePoint(worldX, worldZ);
  const selected = state.regiments.filter(
    (r) => r.team === 'player' && regimentIds.includes(r.id) && r.aliveCount > 0,
  );
  if (selected.length === 0) return;

  const avgX = selected.reduce((s, r) => s + r.x, 0) / selected.length;
  const avgZ = selected.reduce((s, r) => s + r.z, 0) / selected.length;
  const baseFacing =
    explicitFacing !== undefined
      ? explicitFacing
      : Math.atan2(clamped.x - avgX, clamped.z - avgZ);

  selected.forEach((reg, idx) => {
    if (reg.isRouting) return;
    const spread = (idx - (selected.length - 1) / 2) * 7.2;
    const off = localToWorldOffset(spread, 0, baseFacing);
    const dest = sanitizeNavigablePoint(clamped.x + off.dx, clamped.z + off.dz);
    reg.waypoints = [{ x: dest.x, z: dest.z }];
    reg.targetX = dest.x;
    reg.targetZ = dest.z;
    reg.finalFacing = explicitFacing !== undefined ? explicitFacing : baseFacing;
    reg.targetFacing = Math.atan2(dest.x - reg.x, dest.z - reg.z);
    reg.targetRegimentId = null;
    reg.waitingForSync = false;
    spawnOrderMessenger(state, 'player', reg, 'move');
    if (reg.mindState !== 'routing') {
      reg.mindState = 'obeying';
      reg.mindReason =
        reg.orderDelay > 0.4 ? 'Melder unterwegs…' : 'Marschbefehl erhalten';
      reg.mindTimer = 1.8;
    }
  });

  pushEvent(state, 'order', clamped.x, clamped.z, 0.7);
}

/**
 * Assigns an exact multi-waypoint march path with optional final facing and coordinated Sync-Wait ([G]).
 */
export function issueCoordinatedRouteOrder(
  state: BattleState,
  regimentIds: number[],
  rawPoints: Waypoint[],
  finalFacing?: number,
  waitForSync = false,
  append = false,
): boolean {
  if (state.phase !== 'combat' || regimentIds.length === 0 || rawPoints.length === 0) {
    return false;
  }
  const simplified = simplifyWaypointPath(rawPoints, 2.6, 18);
  if (simplified.length === 0) return false;

  const selected = state.regiments.filter(
    (r) => r.team === 'player' && regimentIds.includes(r.id) && r.aliveCount > 0,
  );
  if (selected.length === 0) return false;

  let anyAccepted = false;
  selected.forEach((reg, idx) => {
    if (reg.isRouting) return;
    anyAccepted = true;
    const spread = (idx - (selected.length - 1) / 2) * 6.8;
    const regPath = buildOffsetWaypoints(simplified, spread);
    if (regPath.length === 0) return;

    if (append && reg.waypoints.length > 0) {
      reg.waypoints = [...reg.waypoints, ...regPath].slice(0, 20);
    } else {
      reg.waypoints = regPath;
    }

    const firstWp = reg.waypoints[0];
    reg.targetX = firstWp.x;
    reg.targetZ = firstWp.z;

    if (finalFacing !== undefined) {
      reg.finalFacing = finalFacing;
    } else if (reg.waypoints.length >= 2) {
      const prev = reg.waypoints[reg.waypoints.length - 2];
      const last = reg.waypoints[reg.waypoints.length - 1];
      reg.finalFacing = Math.atan2(last.x - prev.x, last.z - prev.z);
    } else {
      reg.finalFacing = Math.atan2(firstWp.x - reg.x, firstWp.z - reg.z);
    }
    reg.targetFacing = Math.atan2(firstWp.x - reg.x, firstWp.z - reg.z);
    reg.targetRegimentId = null;
    reg.waitingForSync = waitForSync;
    spawnOrderMessenger(state, 'player', reg, waitForSync ? 'sync' : 'path');
    reg.mindState = waitForSync ? 'waiting_signal' : 'obeying';
    reg.mindReason = waitForSync
      ? 'Wartet auf Angriff-Signal [G]'
      : reg.orderDelay > 0.4
        ? 'Melder unterwegs…'
        : `Folgt Route (${reg.waypoints.length} Punkte)`;
    reg.mindTimer = 2.4;
  });

  if (anyAccepted) {
    const endPt = simplified[simplified.length - 1];
    pushEvent(state, 'order', endPt.x, endPt.z, 0.85);
    if (waitForSync) {
      pushDispatch(
        state,
        'player',
        'order',
        'Route geplant — wartet auf gemeinsames Angriff-Signal [G].',
      );
    }
  }
  return anyAccepted;
}

/**
 * Assigns an exact multi-waypoint march path to the selected player regiments.
 */
export function issueWaypointPathOrder(
  state: BattleState,
  regimentIds: number[],
  rawPoints: Waypoint[],
  append = false,
): boolean {
  return issueCoordinatedRouteOrder(
    state,
    regimentIds,
    rawPoints,
    undefined,
    false,
    append,
  );
}

/**
 * Appends a single exact waypoint pin (e.g. Shift+Rechtsklick) to the selected regiment's path.
 */
export function appendWaypointOrder(
  state: BattleState,
  regimentIds: number[],
  worldX: number,
  worldZ: number,
): boolean {
  return issueWaypointPathOrder(
    state,
    regimentIds,
    [{ x: worldX, z: worldZ }],
    true,
  );
}

export function clearRegimentWaypoints(
  state: BattleState,
  regimentIds: number[],
): void {
  for (const reg of state.regiments) {
    if (reg.team === 'player' && regimentIds.includes(reg.id) && !reg.isRouting) {
      reg.waypoints = [];
      reg.targetX = reg.x;
      reg.targetZ = reg.z;
      reg.finalFacing = null;
      reg.targetRegimentId = null;
      reg.waitingForSync = false;
      if (reg.mindState === 'waiting_signal') {
        reg.mindState = 'obeying';
        reg.mindReason = 'Hält Position';
      }
    }
  }
}

export function toggleSyncWaitOnSelected(
  state: BattleState,
  regimentIds: number[],
): boolean {
  if (state.phase !== 'combat' || regimentIds.length === 0) return false;
  const targets = state.regiments.filter(
    (r) =>
      r.team === 'player' &&
      regimentIds.includes(r.id) &&
      r.aliveCount > 0 &&
      !r.isRouting,
  );
  if (targets.length === 0) return false;
  const nextVal = !targets.every((r) => r.waitingForSync);
  for (const r of targets) {
    r.waitingForSync = nextVal;
    if (nextVal) {
      r.mindState = 'waiting_signal';
      r.mindReason = 'Wartet auf Angriff-Signal [G]';
    } else if (r.mindState === 'waiting_signal') {
      r.mindState = 'obeying';
      r.mindReason = 'Rückt vor';
    }
  }
  return nextVal;
}

/**
 * Synchronized Battle Signal ([G]):
 * Simultaneously releases all player regiments waiting for the coordinated attack horn.
 */
export function triggerSyncSignal(state: BattleState): {
  ok: boolean;
  releasedCount: number;
} {
  if (state.phase !== 'combat') {
    return { ok: false, releasedCount: 0 };
  }
  const waiting = state.regiments.filter(
    (r) =>
      r.team === 'player' &&
      r.aliveCount > 0 &&
      !r.isRouting &&
      r.waitingForSync,
  );
  if (waiting.length === 0) {
    return { ok: false, releasedCount: 0 };
  }

  for (const reg of waiting) {
    reg.waitingForSync = false;
    reg.orderDelay = 0;
    reg.mindState = 'obeying';
    reg.mindReason = 'Angriffs-Signal! Vorstoß!';
    reg.mindTimer = 2.6;
  }

  const cmd = getCommanderRegiment(state, 'player');
  pushEvent(state, 'sync_horn', cmd?.x ?? 0, cmd?.z ?? 15, 1.15);
  pushDispatch(
    state,
    'player',
    'order',
    `Angriffs-Signal [G]! ${waiting.length} Regiment${waiting.length > 1 ? 'er' : ''} schlagen zeitgleich los!`,
  );
  return { ok: true, releasedCount: waiting.length };
}

export function issueAttackOrder(
  state: BattleState,
  regimentIds: number[],
  enemyRegimentId: number,
): void {
  if (state.phase !== 'combat' || regimentIds.length === 0) return;
  const enemy = state.regiments.find(
    (r) => r.id === enemyRegimentId && r.team === 'enemy' && r.aliveCount > 0,
  );
  if (!enemy) return;

  for (const reg of state.regiments) {
    if (
      reg.team === 'player' &&
      regimentIds.includes(reg.id) &&
      reg.aliveCount > 0 &&
      !reg.isRouting
    ) {
      reg.waypoints = [];
      reg.finalFacing = null;
      reg.waitingForSync = false;
      reg.targetRegimentId = enemy.id;
      reg.targetX = enemy.x;
      reg.targetZ = enemy.z;
      reg.targetFacing = Math.atan2(enemy.x - reg.x, enemy.z - reg.z);
      spawnOrderMessenger(state, 'player', reg, 'attack');
      reg.mindState = 'obeying';
      reg.mindReason =
        reg.orderDelay > 0.4
          ? 'Melder unterwegs…'
          : `Angriff auf ${UNIT_DEFINITIONS[enemy.type].shortName}`;
      reg.mindTimer = 1.8;
    }
  }
  pushEvent(state, 'order', enemy.x, enemy.z, 0.9);
}

/**
 * Feldherr Signalhorn (Rally & Recall):
 * Restores morale & cohesion, stops routing regiments, and pulls back reckless autonomous surges.
 */
export function triggerCommanderRally(
  state: BattleState,
  regimentIds: number[],
): { ok: boolean; reason?: string; affectedCount: number } {
  if (state.phase !== 'combat') {
    return { ok: false, reason: 'Nur im Gefecht verfügbar', affectedCount: 0 };
  }
  if (state.rallyCooldown > 0.05) {
    return {
      ok: false,
      reason: `Signalhorn lädt (${Math.ceil(state.rallyCooldown)}s)`,
      affectedCount: 0,
    };
  }

  const targets =
    regimentIds.length > 0
      ? state.regiments.filter(
          (r) =>
            r.team === 'player' &&
            regimentIds.includes(r.id) &&
            r.aliveCount > 0,
        )
      : getAllPlayerRegiments(state).filter((r) => r.aliveCount > 0);

  if (targets.length === 0) {
    return { ok: false, reason: 'Keine aktive Truppe gewählt', affectedCount: 0 };
  }

  const cmdAlive = state.playerCommanderAlive;
  state.rallyCooldown = cmdAlive ? RALLY_COOLDOWN_SEC : RALLY_COOLDOWN_SEC + 5;
  const moraleBoost = cmdAlive ? 26 : 16;

  let ralliedFromRout = 0;
  let recalledSurge = 0;
  for (const reg of targets) {
    const wasRouting = reg.isRouting;
    const wasSurging = reg.mindState === 'eager_pursuit';
    reg.morale = Math.min(100, reg.morale + moraleBoost);
    reg.cohesion = Math.min(100, reg.cohesion + 22);
    reg.fatigue = Math.max(0, reg.fatigue - 12);
    reg.orderDelay = 0;

    if (wasRouting && reg.morale >= 34) {
      reg.isRouting = false;
      reg.routingDuration = 0;
      reg.targetX = reg.x;
      reg.targetZ = reg.z;
      ralliedFromRout++;
    }
    if (wasSurging) {
      reg.targetRegimentId = null;
      recalledSurge++;
    }
    reg.mindState = 'rallied';
    reg.mindReason = 'Durch Feldherr-Horn gesammelt';
    reg.mindTimer = 4.5;
  }

  const anchor = targets[0];
  pushEvent(state, 'rally', anchor.x, anchor.z, 1.1);

  if (ralliedFromRout > 0) {
    pushDispatch(
      state,
      'player',
      'rally',
      `Signalhorn ertönt! ${ralliedFromRout} fliehende Truppe${ralliedFromRout > 1 ? 'n' : ''} sammeln sich wieder.`,
    );
  } else if (recalledSurge > 0) {
    pushDispatch(
      state,
      'player',
      'rally',
      'Signalhorn ruft eigenmächtige Stürmer in die Ordnung zurück!',
    );
  } else {
    pushDispatch(
      state,
      'player',
      'rally',
      'Feldherr-Signalhorn hebt Moral und Geschlossenheit der Truppen!',
    );
  }

  return { ok: true, affectedCount: targets.length };
}

export function findRegimentAtPoint(
  state: BattleState,
  x: number,
  z: number,
  team?: Team,
  radius = 4.5,
): Regiment | null {
  let best: Regiment | null = null;
  let bestDist = radius;
  for (const reg of state.regiments) {
    if (team && reg.team !== team) continue;
    if (reg.aliveCount <= 0) continue;
    const d = Math.hypot(reg.x - x, reg.z - z);
    if (d < bestDist) {
      bestDist = d;
      best = reg;
    }
  }
  return best;
}

export function findFortificationAtPoint(
  state: BattleState,
  x: number,
  z: number,
  radius = 3.5,
): Fortification | null {
  let best: Fortification | null = null;
  let bestDist = radius;
  for (const f of state.fortifications) {
    if (f.destroyed) continue;
    const d = Math.hypot(f.x - x, f.z - z);
    if (d < bestDist) {
      bestDist = d;
      best = f;
    }
  }
  return best;
}

/**
 * Team AI tactical commander with 4 distinct battlefield doctrines.
 */
function updateTeamAi(state: BattleState, team: Team): void {
  const opposingRegs = state.regiments.filter(
    (r) => r.team !== team && r.aliveCount > 0,
  );
  if (opposingRegs.length === 0) return;

  for (const reg of state.regiments) {
    if (reg.team !== team || reg.aliveCount <= 0 || reg.isRouting) continue;
    const def = UNIT_DEFINITIONS[reg.type];

    let bestTarget: Regiment | null = null;
    let bestScore = -Infinity;

    for (const p of opposingRegs) {
      const dist = Math.hypot(p.x - reg.x, p.z - reg.z);
      const pDef = UNIT_DEFINITIONS[p.type];
      let score = -dist;
      if (p.isRouting) score -= 10; // Focus active fighters first

      if (reg.aiPolicy === 'flanker') {
        if (pDef.isRanged) score += 26;
        if (p.type === 'spearman') score -= 18;
      } else if (reg.aiPolicy === 'kiter') {
        if (!pDef.hasShield) score += 12;
        if (dist < def.attackRange) score += 10;
      } else if (reg.aiPolicy === 'breacher') {
        if (p.type === 'spearman' || p.type === 'infantry') score += 9;
      } else {
        if (reg.type === 'spearman' && pDef.isCavalry) score += 24;
      }

      if (score > bestScore) {
        bestScore = score;
        bestTarget = p;
      }
    }

    if (!bestTarget) continue;
    const dx = bestTarget.x - reg.x;
    const dz = bestTarget.z - reg.z;
    const dist = Math.hypot(dx, dz) || 1;
    const angleToTarget = Math.atan2(dx, dz);

    if (reg.aiPolicy === 'kiter' && def.isRanged) {
      let nearestMeleeDist = Infinity;
      let nearestMelee: Regiment | null = null;
      for (const p of opposingRegs) {
        if (!UNIT_DEFINITIONS[p.type].isRanged) {
          const md = Math.hypot(p.x - reg.x, p.z - reg.z);
          if (md < nearestMeleeDist) {
            nearestMeleeDist = md;
            nearestMelee = p;
          }
        }
      }

      const canRetreat = team === 'enemy' ? reg.z > -23 : reg.z < 23;
      if (nearestMelee && nearestMeleeDist < 9.5 && canRetreat) {
        const awayX = reg.x - nearestMelee.x;
        const awayZ = reg.z - nearestMelee.z;
        const awayLen = Math.hypot(awayX, awayZ) || 1;
        const retreat = sanitizeNavigablePoint(
          reg.x + (awayX / awayLen) * 8,
          reg.z + (awayZ / awayLen) * 8,
        );
        reg.targetX = retreat.x;
        reg.targetZ = retreat.z;
        reg.targetFacing = Math.atan2(
          nearestMelee.x - reg.x,
          nearestMelee.z - reg.z,
        );
        reg.targetRegimentId = null;
      } else if (dist > def.attackRange * 0.85) {
        const stopDist = def.attackRange * 0.72;
        const dest = sanitizeNavigablePoint(
          bestTarget.x - (dx / dist) * stopDist,
          bestTarget.z - (dz / dist) * stopDist,
        );
        reg.targetX = dest.x;
        reg.targetZ = dest.z;
        reg.targetFacing = angleToTarget;
        reg.targetRegimentId = bestTarget.id;
      } else {
        reg.targetX = reg.x;
        reg.targetZ = reg.z;
        reg.targetFacing = angleToTarget;
        reg.targetRegimentId = bestTarget.id;
      }
    } else if (reg.aiPolicy === 'flanker') {
      const flankSide = reg.x >= 0 ? 1 : -1;
      const needsSwing =
        team === 'enemy'
          ? reg.z < bestTarget.z - 5
          : reg.z > bestTarget.z + 5;
      if (needsSwing && Math.abs(reg.x - bestTarget.x) < 16 && dist > 14) {
        const targetZWaypoint =
          team === 'enemy'
            ? Math.min(18, bestTarget.z + 2)
            : Math.max(-18, bestTarget.z - 2);
        const waypoint = sanitizeNavigablePoint(flankSide * 22, targetZWaypoint);
        reg.targetX = waypoint.x;
        reg.targetZ = waypoint.z;
        reg.targetFacing = Math.atan2(waypoint.x - reg.x, waypoint.z - reg.z);
        reg.targetRegimentId = null;
      } else {
        reg.targetX = bestTarget.x;
        reg.targetZ = bestTarget.z;
        reg.targetFacing = angleToTarget;
        reg.targetRegimentId = bestTarget.id;
      }
    } else {
      reg.targetX = bestTarget.x;
      reg.targetZ = bestTarget.z;
      reg.targetFacing = angleToTarget;
      reg.targetRegimentId = bestTarget.id;
    }
  }
}

function getEffectiveRanged(reg: Regiment): boolean {
  const def = UNIT_DEFINITIONS[reg.type];
  return def.isRanged && !reg.altMode && (reg.maxAmmo === 0 || reg.ammo > 0.01);
}

function getEffectiveAttackRange(state: BattleState, reg: Regiment): number {
  const def = UNIT_DEFINITIONS[reg.type];
  if (def.projectileType === 'arrow') {
    return def.attackRange * state.weather.bowRangeMult;
  }
  return def.attackRange;
}

function stepMessengers(state: BattleState, dt: number): void {
  for (let i = state.messengers.length - 1; i >= 0; i--) {
    const m = state.messengers[i];
    const targetReg = state.regiments.find(
      (r) => r.id === m.targetRegimentId && r.aliveCount > 0,
    );
    if (!targetReg) {
      state.messengers.splice(i, 1);
      continue;
    }

    m.eta = Math.max(0, m.eta - dt);
    const dx = targetReg.x - m.x;
    const dz = targetReg.z - m.z;
    const dist = Math.hypot(dx, dz);

    if (dist <= 1.8 || m.eta <= 0.02) {
      m.x = targetReg.x;
      m.z = targetReg.z;
      m.delivered = true;
      targetReg.orderDelay = 0;
      if (targetReg.mindReason === 'Melder unterwegs…') {
        targetReg.mindReason =
          targetReg.waypoints.length > 0
            ? `Folgt Route (${targetReg.waypoints.length} Punkte)`
            : 'Befehl angekommen';
      }
      state.messengers.splice(i, 1);
      continue;
    }

    const step = Math.min(dist, m.speed * dt);
    m.x += (dx / dist) * step;
    m.z += (dz / dist) * step;
  }
}

function triggerEnemyCommanderRally(state: BattleState): void {
  const enemyCmd = getCommanderRegiment(state, 'enemy');
  const cx = enemyCmd?.x ?? 0;
  const cz = enemyCmd?.z ?? -16;
  const enemies = state.regiments.filter(
    (r) => r.team === 'enemy' && r.aliveCount > 0,
  );
  let rallied = 0;
  for (const reg of enemies) {
    if (Math.hypot(reg.x - cx, reg.z - cz) > 22.0) continue;
    reg.morale = Math.min(100, reg.morale + 15);
    reg.cohesion = Math.min(100, reg.cohesion + 12);
    if (reg.isRouting && reg.morale >= 38) {
      reg.isRouting = false;
      reg.routingDuration = 0;
      rallied++;
    }
    reg.mindState = 'rallied';
    reg.mindTimer = 3.2;
  }
  pushEvent(state, 'rally', cx, cz, 0.85);
  if (rallied > 0 || enemies.some((e) => e.spottedByPlayer)) {
    pushDispatch(
      state,
      'enemy',
      'warning',
      'Das feindliche Signalhorn erklingt — Gegner sammeln ihre Reihen!',
    );
  }
}

function checkFortificationCollision(
  state: BattleState,
  soldierTeam: Team,
  x: number,
  z: number,
): Fortification | null {
  for (const f of state.fortifications) {
    if (f.destroyed || f.team === soldierTeam) continue;
    const fDef = FORTIFICATION_DEFINITIONS[f.type];
    const dx = x - f.x;
    const dz = z - f.z;
    const sinF = Math.sin(f.facing);
    const cosF = Math.cos(f.facing);
    const localRight = -cosF * dx + sinF * dz;
    const localFwd = sinF * dx + cosF * dz;
    if (
      Math.abs(localRight) <= fDef.width * 0.54 &&
      Math.abs(localFwd) <= fDef.depth * 0.72
    ) {
      return f;
    }
  }
  return null;
}

/**
 * Advances the realistic tactical formation battle simulation by dt seconds (clamped <= 0.05s).
 */
export function stepBattleSimulation(state: BattleState, rawDt: number): void {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);

  // Decay visual trauma and hit flashes even during hitstop
  state.trauma = Math.max(0, state.trauma - dt * 1.9);
  for (const reg of state.regiments) {
    reg.ghostHpRatio = Math.max(reg.hpRatio, reg.ghostHpRatio - dt * 0.24);
    for (const s of reg.soldiers) {
      if (s.hitFlash > 0) s.hitFlash = Math.max(0, s.hitFlash - dt * 8.5);
      if (s.swingAnim > 0) s.swingAnim = Math.max(0, s.swingAnim - dt * 3.2);
      if (!s.alive && s.koTimer < 0.45) {
        s.koTimer = Math.min(0.45, s.koTimer + dt);
      }
    }
  }

  if (state.phase !== 'combat') return;

  if (state.hitstopTimer > 0) {
    state.hitstopTimer = Math.max(0, state.hitstopTimer - dt);
    return;
  }

  if (state.outcome !== 'ongoing') {
    state.outcomeDelay += dt;
    return;
  }

  state.elapsedCombatTime += dt;
  state.rallyCooldown = Math.max(0, state.rallyCooldown - dt);

  // Update Fog of War visibility symmetrically & step mounted messengers
  updateFogOfWarVisibility(state, dt);
  stepMessengers(state, dt);

  // Update AI orders: symmetrical, fallible enemy Feldherr in real battles; demo AI in guide demos
  if (state.demoScenarioId !== null) {
    updateTeamAi(state, 'enemy');
    updateTeamAi(state, 'player');
  } else {
    stepSymmetricalEnemyCommander(
      state,
      dt,
      (reg, kind, destX, destZ, facing, targetRegId) => {
        reg.waypoints = [];
        reg.finalFacing = null;
        reg.targetX = destX;
        reg.targetZ = destZ;
        reg.targetFacing = facing;
        reg.targetRegimentId = targetRegId;
        spawnOrderMessenger(state, 'enemy', reg, kind);
      },
      () => triggerEnemyCommanderRally(state),
    );
  }

  // Gather alive soldier spatial lists per team
  const aliveByTeam: Record<Team, Array<{ soldier: Soldier; reg: Regiment }>> = {
    player: [],
    enemy: [],
  };
  const regsByTeam: Record<Team, Regiment[]> = {
    player: [],
    enemy: [],
  };

  for (const reg of state.regiments) {
    regsByTeam[reg.team].push(reg);
    for (const s of reg.soldiers) {
      if (s.alive) {
        aliveByTeam[reg.team].push({ soldier: s, reg });
      }
    }
  }

  // 1. Update regiment psychology, morale, stamina, autonomous decisions, paths & movement
  for (const reg of state.regiments) {
    const aliveSoldiers = reg.soldiers.filter((s) => s.alive);
    reg.aliveCount = aliveSoldiers.length;
    if (reg.aliveCount === 0) {
      reg.hpRatio = 0;
      reg.inCombat = false;
      reg.isCharging = false;
      reg.isRouting = false;
      continue;
    }

    const def = UNIT_DEFINITIONS[reg.type];
    const effectiveRanged = getEffectiveRanged(reg);
    let totalHp = 0;
    let cx = 0;
    let cz = 0;
    for (const s of aliveSoldiers) {
      totalHp += s.hp;
      cx += s.x;
      cz += s.z;
    }
    cx /= aliveSoldiers.length;
    cz /= aliveSoldiers.length;
    reg.hpRatio = totalHp / (reg.initialCount * def.maxHp);

    // Decay timers & track woodland cover
    reg.orderDelay = Math.max(0, reg.orderDelay - dt);
    reg.flankedTimer = Math.max(0, reg.flankedTimer - dt);
    reg.disengageTimer = Math.max(0, reg.disengageTimer - dt);
    reg.mindTimer = Math.max(0, reg.mindTimer - dt);
    reg.recentDamageTaken = Math.max(0, reg.recentDamageTaken - dt * 18);
    reg.inForest = getForestAt(cx, cz) !== null;

    const alliesRegs = regsByTeam[reg.team];
    const enemyRegs = regsByTeam[reg.team === 'player' ? 'enemy' : 'player'];
    const teamCmd = getCommanderRegiment(state, reg.team);
    reg.underCommanderAura =
      teamCmd !== null &&
      teamCmd.aliveCount > 0 &&
      !teamCmd.isRouting &&
      Math.hypot(teamCmd.x - cx, teamCmd.z - cz) <= COMMANDER_AURA_RADIUS;

    // --- MORALE PSYCHOLOGY ---
    let moraleDelta = 0;

    if (reg.underCommanderAura) {
      moraleDelta += 2.3;
    }

    // Ally flank security vs routing contagion
    let nearbySteadyAllies = 0;
    let nearbyRoutingAllies = 0;
    for (const a of alliesRegs) {
      if (a.id === reg.id || a.aliveCount <= 0) continue;
      const d = Math.hypot(a.x - cx, a.z - cz);
      if (d < 13.5) {
        if (a.isRouting) nearbyRoutingAllies++;
        else nearbySteadyAllies++;
      }
    }
    moraleDelta += nearbySteadyAllies * 1.1;
    moraleDelta -= nearbyRoutingAllies * 3.8;

    // Local outnumbering pressure
    let nearbyEnemies = 0;
    for (const e of enemyRegs) {
      if (e.aliveCount <= 0 || e.isRouting) continue;
      if (Math.hypot(e.x - cx, e.z - cz) < 11.5) nearbyEnemies++;
    }
    if (nearbyEnemies > nearbySteadyAllies + 1) {
      moraleDelta -= (nearbyEnemies - nearbySteadyAllies - 1) * 2.1;
    }

    // Shieldwall + prepared fortification cover + high ground steadiness vs exhaustion + flank
    const nearOwnFort = state.fortifications.some(
      (f) => !f.destroyed && f.team === reg.team && Math.hypot(f.x - cx, f.z - cz) < 4.6,
    );
    if (reg.formation === 'shieldwall' && !reg.flankedTimer) moraleDelta += 1.6;
    if (nearOwnFort && !reg.flankedTimer) moraleDelta += 1.1;
    if (groundHeightAt(cx, cz) > 1.35) moraleDelta += 0.8;
    const staminaMods = computeStaminaMultipliers(reg.fatigue);
    if (reg.fatigue > 68) moraleDelta -= 1.6 * (1 - def.discipline * 0.4);
    if (reg.flankedTimer > 0) moraleDelta -= 4.2;
    if (reg.disengageTimer > 0) moraleDelta -= 2.8;

    // Natural calm recovery when out of combat and not flanked
    if (!reg.inCombat && reg.flankedTimer <= 0) {
      moraleDelta += reg.isRouting ? 2.4 : 2.8;
    }

    // Lone commander whose entire regular army has been destroyed or routed withdraws instead of kiting endlessly
    if (reg.isCommander) {
      const steadyRegularAllies = alliesRegs.some(
        (a) => !a.isCommander && a.aliveCount > 0 && !a.isRouting,
      );
      const steadyRegularEnemies = enemyRegs.some(
        (e) => !e.isCommander && e.aliveCount > 0 && !e.isRouting,
      );
      if (!steadyRegularAllies && steadyRegularEnemies) {
        moraleDelta -= 18.0;
      }
    }

    const survivalRatio = reg.aliveCount / Math.max(1, reg.initialCount);
    const maxMoraleCap = Math.min(100, 42 + survivalRatio * 68);
    reg.morale = Math.max(0, Math.min(maxMoraleCap, reg.morale + moraleDelta * dt));

    // Trigger routing or natural rally
    if (!reg.isRouting && reg.morale < 26) {
      reg.isRouting = true;
      reg.waypoints = [];
      reg.waitingForSync = false;
      reg.targetRegimentId = null;
      reg.mindState = 'routing';
      reg.mindReason = 'Moral gebrochen — Flucht!';
      pushEvent(state, 'rout', cx, cz, 1.0);
      if (reg.team === 'player') {
        pushDispatch(
          state,
          'player',
          'morale',
          `${def.name} [${reg.slotNumber}] brechen und fliehen! Nutze das Signalhorn [F] zum Sammeln.`,
        );
      } else if (reg.spottedByPlayer) {
        pushDispatch(
          state,
          'enemy',
          'morale',
          `Feindliche ${def.name} geraten in Panik und fliehen!`,
        );
      }
    } else if (reg.isRouting) {
      reg.routingDuration += dt;
      if (reg.morale >= 44 && !reg.inCombat) {
        reg.isRouting = false;
        reg.routingDuration = 0;
        reg.mindState = 'obeying';
        reg.mindReason = 'Wieder gefasst';
        if (reg.team === 'player') {
          pushDispatch(
            state,
            'player',
            'rally',
            `${def.name} [${reg.slotNumber}] haben sich wieder gesammelt.`,
          );
        }
      }
    }

    // --- AUTONOMOUS SOLDIER MIND ("Eigener Kopf" — symmetric & probabilistic!) ---
    let autonomySpeedScale = 1.0;
    reg.mindEvalTimer -= dt;
    if (reg.mindEvalTimer <= 0) {
      reg.mindEvalTimer = 0.58;
      if (state.demoScenarioId === null) {
        const evalRes = evaluateProbabilisticAutonomy(
          reg,
          alliesRegs,
          enemyRegs,
          effectiveRanged,
          state.fortifications,
          () => nextRandom(state),
        );
        const prevMind = reg.mindState;
        reg.mindState = evalRes.mindState;
        reg.mindReason = evalRes.reason;

        if (evalRes.mindState !== 'waiting_signal' && reg.waitingForSync) {
          reg.waitingForSync = false;
        }
        if (evalRes.overrideFormation && reg.formation !== evalRes.overrideFormation) {
          reg.formation = evalRes.overrideFormation;
        }
        if (evalRes.overrideTargetRegimentId !== undefined) {
          reg.targetRegimentId = evalRes.overrideTargetRegimentId;
          if (evalRes.overrideTargetRegimentId !== null) {
            reg.waypoints = [];
          }
        }
        if (evalRes.overrideTargetPos) {
          reg.targetX = evalRes.overrideTargetPos.x;
          reg.targetZ = evalRes.overrideTargetPos.z;
          if (evalRes.mindState === 'skirmish_evade') {
            reg.waypoints = [];
          }
        }
        if (evalRes.overrideFacing !== undefined) {
          reg.targetFacing = evalRes.overrideFacing;
        }
        if (
          reg.team === 'player' &&
          evalRes.dispatchText &&
          prevMind !== evalRes.mindState
        ) {
          pushDispatch(
            state,
            'player',
            evalRes.mindState === 'routing' ? 'morale' : 'initiative',
            evalRes.dispatchText,
          );
          if (
            evalRes.mindState === 'eager_pursuit' ||
            evalRes.mindState === 'bracing' ||
            evalRes.mindState === 'flank_rescue'
          ) {
            pushEvent(state, 'initiative', cx, cz, 0.8);
          }
        }
      } else if (reg.isRouting) {
        const retreatZ = reg.team === 'player' ? 24.5 : -24.5;
        const dest = sanitizeNavigablePoint(reg.x, retreatZ);
        reg.targetX = dest.x;
        reg.targetZ = dest.z;
        reg.targetFacing = Math.atan2(dest.x - reg.x, dest.z - reg.z);
        reg.mindState = 'routing';
        reg.mindReason = 'Flucht!';
      } else {
        reg.mindState = 'obeying';
      }
    }

    if (reg.waitingForSync || reg.mindState === 'waiting_signal') autonomySpeedScale = 0;
    else if (reg.mindState === 'bracing') autonomySpeedScale = 0.35;
    else if (reg.mindState === 'cautious_hesitate') autonomySpeedScale = 0.65;
    else if (reg.mindState === 'shield_turn') autonomySpeedScale = 0.72;
    else if (reg.mindState === 'flank_rescue') autonomySpeedScale = 1.04;
    else if (reg.mindState === 'eager_pursuit') autonomySpeedScale = 1.08;
    else if (reg.mindState === 'routing') autonomySpeedScale = 1.12;

    // --- WAYPOINT QUEUE PROGRESSION ---
    if (
      !reg.isRouting &&
      !reg.waitingForSync &&
      reg.waypoints.length > 0 &&
      reg.targetRegimentId === null
    ) {
      const currentWp = reg.waypoints[0];
      const distWp = Math.hypot(currentWp.x - reg.x, currentWp.z - reg.z);
      if (distWp < 2.1) {
        reg.waypoints.shift();
        if (reg.waypoints.length > 0) {
          const nextWp = reg.waypoints[0];
          reg.targetX = nextWp.x;
          reg.targetZ = nextWp.z;
          reg.targetFacing = Math.atan2(nextWp.x - reg.x, nextWp.z - reg.z);
        } else {
          if (reg.finalFacing !== null) {
            reg.targetFacing = reg.finalFacing;
            reg.finalFacing = null;
          }
          if (reg.mindState === 'obeying') {
            reg.mindReason = 'Zielposition erreicht';
          }
        }
      } else {
        reg.targetX = currentWp.x;
        reg.targetZ = currentWp.z;
        if (reg.mindState === 'obeying' || reg.mindState === 'rallied') {
          reg.targetFacing = Math.atan2(currentWp.x - reg.x, currentWp.z - reg.z);
        }
      }
    }

    // Track explicit target regiment if alive and spotted
    let targetReg: Regiment | null = null;
    if (!reg.isRouting && reg.targetRegimentId !== null) {
      targetReg =
        state.regiments.find(
          (r) =>
            r.id === reg.targetRegimentId &&
            r.aliveCount > 0 &&
            (reg.team === 'player' ? r.spottedByPlayer : r.spottedByEnemy),
        ) ?? null;
      if (!targetReg) {
        reg.targetRegimentId = null;
        if (reg.mindState === 'eager_pursuit' || reg.mindState === 'flank_rescue') {
          reg.mindState = 'obeying';
          reg.mindReason = 'Ziel verloren';
        }
      }
    }

    const effAttackRange = getEffectiveAttackRange(state, reg);

    // Auto-engagement scan (respects Fog of War, Sync-Wait, defensive line discipline, drawn routes & stance!)
    if (
      reg.team === 'player' &&
      !reg.isRouting &&
      !reg.waitingForSync &&
      (reg.autoAttack || (effectiveRanged && reg.stance === 'hold')) &&
      (effectiveRanged || reg.stance !== 'hold') &&
      !targetReg &&
      reg.mindState !== 'skirmish_evade' &&
      reg.mindState !== 'bracing'
    ) {
      const onCustomRoute = reg.waypoints.length > 0;
      const isShieldwallHold = reg.formation === 'shieldwall' && reg.stance === 'balanced' && !onCustomRoute;
      // Only pursue across the valley automatically when enemy frontline melee is effectively broken (<= 3 survivors) or aggressive stance
      const enemyFrontlineMeleeAlive = enemyRegs.reduce(
        (sum, e) =>
          sum +
          (!e.isCommander && !UNIT_DEFINITIONS[e.type].isRanged && !e.isRouting
            ? e.aliveCount
            : 0),
        0,
      );
      const enemyHasFrontlineMelee = enemyFrontlineMeleeAlive > 3;
      const scanRange = effectiveRanged
        ? effAttackRange
        : onCustomRoute
          ? reg.stance === 'aggressive'
            ? 7.5
            : 5.0
          : reg.stance === 'aggressive'
            ? 24.0
            : !enemyHasFrontlineMelee
              ? 65.0
              : isShieldwallHold
                ? 12.0
                : 9.8;

      let nearest: Regiment | null = null;
      let bestDist = scanRange;
      let bestClear: Regiment | null = null;
      let bestClearScore = Infinity;
      for (const other of enemyRegs) {
        if (other.aliveCount <= 0 || !other.spottedByPlayer) continue;
        const d = Math.hypot(other.x - cx, other.z - cz);
        if (d < bestDist) {
          bestDist = d;
          nearest = other;
        }
        if (effectiveRanged && d <= scanRange && d > 1.65) {
          const arcRisk = computeArcFriendlyFireRisk(reg, other, alliesRegs, state.weather);
          if (arcRisk < 0.42) {
            const disc = computeRangedFireDiscipline(reg, other, d, effAttackRange);
            // Close threats (<= 8.5m) always outrank distant targets; otherwise prefer exposed/unshielded/high-value targets!
            const score = d <= 8.5 ? d - 12 : d + disc.priorityPenalty + (disc.holdToConserve ? 18 : 0);
            if (score < bestClearScore) {
              bestClearScore = score;
              bestClear = other;
            }
          }
        }
      }
      const chosen = effectiveRanged && bestClear ? bestClear : nearest;
      if (chosen) {
        if (isShieldwallHold && enemyHasFrontlineMelee) {
          // Shieldwall holds its exact prepared defensive line & turns shields toward the oncoming attacker!
          reg.targetFacing = Math.atan2(chosen.x - cx, chosen.z - cz);
          if (bestDist <= 4.2) {
            targetReg = chosen;
          }
        } else {
          targetReg = chosen;
          if (!effectiveRanged && !onCustomRoute) {
            reg.targetX = chosen.x;
            reg.targetZ = chosen.z;
            reg.targetFacing = Math.atan2(chosen.x - cx, chosen.z - cz);
          } else if (effectiveRanged && !onCustomRoute) {
            reg.targetFacing = Math.atan2(chosen.x - cx, chosen.z - cz);
          }
        }
      }
    }

    // Risk-aware Friendly Fire & Ammo-Conservation evaluation on human ~0.45s cadence (not 20Hz RNG spam!)
    reg.fireEvalTimer = Math.max(0, reg.fireEvalTimer - dt);
    let allowRangedVolley = effectiveRanged && !reg.waitingForSync && !reg.fireHolding;
    let rangedDisciplineMult = 1.0;
    if (effectiveRanged) {
      // Only treat targetReg as fireCandidate if it is actually within effective shooting range!
      let fireCandidate =
        targetReg && Math.hypot(targetReg.x - cx, targetReg.z - cz) <= effAttackRange
          ? targetReg
          : null;
      if (!fireCandidate) {
        // Prefer closest clear high-value spotted target in range (including point-blank > 1.65m!)
        let closestDist = effAttackRange;
        let bestClearScore = Infinity;
        let closestClear: Regiment | null = null;
        for (const other of enemyRegs) {
          if (other.aliveCount <= 0) continue;
          const d = Math.hypot(other.x - cx, other.z - cz);
          const visible =
            d <= 6.5 || (reg.team === 'player' ? other.spottedByPlayer : other.spottedByEnemy);
          if (!visible || d > effAttackRange || d <= 1.65) continue;
          const arcRisk = computeArcFriendlyFireRisk(reg, other, alliesRegs, state.weather);
          if (arcRisk < 0.42) {
            const disc = computeRangedFireDiscipline(reg, other, d, effAttackRange);
            const score = d <= 8.5 ? d - 12 : d + disc.priorityPenalty + (disc.holdToConserve ? 18 : 0);
            if (score < bestClearScore) {
              bestClearScore = score;
              closestClear = other;
            }
          }
          if (d < closestDist) {
            closestDist = d;
            fireCandidate = other;
          }
        }
        if (closestClear) {
          fireCandidate = closestClear;
        }
      }
      if (fireCandidate) {
        // Always aim at the verified in-range candidate; do not stall on an out-of-range explicit target!
        if (!targetReg || Math.hypot(targetReg.x - cx, targetReg.z - cz) > effAttackRange) {
          targetReg = fireCandidate;
          if (reg.waypoints.length === 0) {
            reg.targetFacing = Math.atan2(fireCandidate.x - cx, fireCandidate.z - cz);
          }
        }
        const candDist = Math.hypot(fireCandidate.x - cx, fireCandidate.z - cz);
        const discipline = computeRangedFireDiscipline(reg, fireCandidate, candDist, effAttackRange);
        rangedDisciplineMult = discipline.cooldownMult;
        // Immediate check if our chosen candidate is completely clear while we were previously holding fire
        if (
          reg.fireHolding &&
          !discipline.holdToConserve &&
          computeArcFriendlyFireRisk(reg, fireCandidate, alliesRegs, state.weather) < 0.24
        ) {
          reg.fireEvalTimer = 0;
        }
        if (reg.fireEvalTimer <= 0) {
          reg.fireEvalTimer = 0.45;
          if (discipline.holdToConserve) {
            reg.fireHolding = true;
            reg.fireRiskStatus = 'clear';
            if (reg.mindState === 'obeying' || reg.mindState === 'holding_fire') {
              reg.mindState = 'holding_fire';
              reg.mindReason = discipline.reason ?? 'Spart Munition für besseres Ziel';
            }
          } else {
            const ff = evaluateFriendlyFireRisk(
              reg,
              fireCandidate,
              alliesRegs,
              enemyRegs,
              state.weather,
              effAttackRange,
              () => nextRandom(state),
            );
            reg.fireRiskStatus = ff.status;
            reg.fireHolding = ff.decision === 'hold_fire' || ff.decision === 'reposition';
            if (ff.decision === 'switch_target' && ff.alternativeTargetId !== undefined) {
              const alt = enemyRegs.find(
                (e) => e.id === ff.alternativeTargetId && e.aliveCount > 0,
              );
              if (alt) {
                targetReg = alt;
                reg.fireHolding = false;
                reg.targetFacing = Math.atan2(alt.x - cx, alt.z - cz);
              }
            } else if (ff.decision === 'hold_fire') {
              if (reg.mindState === 'obeying' || reg.mindState === 'holding_fire') {
                reg.mindState = 'holding_fire';
                reg.mindReason = 'Feuer gestoppt — eigene Truppen im Schussfeld';
              }
            } else if (ff.decision === 'reposition' && ff.repositionPos) {
              reg.targetX = ff.repositionPos.x;
              reg.targetZ = ff.repositionPos.z;
              reg.mindState = 'holding_fire';
              reg.mindReason = 'Weicht seitlich aus für freies Schussfeld';
            } else if (reg.mindState === 'holding_fire') {
              reg.mindState = 'obeying';
              reg.mindReason = 'Schussfeld frei';
            }
          }
        }
        allowRangedVolley = !reg.waitingForSync && !reg.fireHolding;
      } else {
        reg.fireHolding = false;
        reg.fireRiskStatus = reg.maxAmmo > 0 && reg.ammo <= 0 ? 'empty' : 'clear';
      }
    } else if (def.isRanged && reg.maxAmmo > 0 && reg.ammo <= 0) {
      reg.fireHolding = false;
      reg.fireRiskStatus = 'empty';
    }

    // Follow moving attack target (shieldwall holding its line stays planted instead of chasing!)
    const shieldwallStayPlanted =
      reg.formation === 'shieldwall' &&
      reg.stance !== 'aggressive' &&
      reg.targetRegimentId === null &&
      reg.waypoints.length === 0;
    if (
      targetReg &&
      !effectiveRanged &&
      !shieldwallStayPlanted &&
      reg.waypoints.length === 0 &&
      !reg.waitingForSync
    ) {
      reg.targetX = targetReg.x;
      reg.targetZ = targetReg.z;
      reg.targetFacing = Math.atan2(targetReg.x - cx, targetReg.z - cz);
    } else if (targetReg && !effectiveRanged && shieldwallStayPlanted) {
      reg.targetFacing = Math.atan2(targetReg.x - cx, targetReg.z - cz);
    } else if (targetReg && effectiveRanged && !reg.waitingForSync) {
      const distToTgt = Math.hypot(targetReg.x - cx, targetReg.z - cz);
      if (reg.waypoints.length === 0) {
        reg.targetFacing = Math.atan2(targetReg.x - cx, targetReg.z - cz);
      }
      if (
        distToTgt > effAttackRange * 0.92 &&
        reg.targetRegimentId !== null &&
        reg.waypoints.length === 0
      ) {
        const dx = targetReg.x - cx;
        const dz = targetReg.z - cz;
        const desired = sanitizeNavigablePoint(
          targetReg.x - (dx / distToTgt) * effAttackRange * 0.8,
          targetReg.z - (dz / distToTgt) * effAttackRange * 0.8,
        );
        reg.targetX = desired.x;
        reg.targetZ = desired.z;
      }
    }

    // Detect uncovered disengagement from active melee!
    if (reg.inCombat && !reg.isRouting) {
      const toDestXCheck = reg.targetX - reg.x;
      const toDestZCheck = reg.targetZ - reg.z;
      const destDistCheck = Math.hypot(toDestXCheck, toDestZCheck);
      if (destDistCheck > 4.8) {
        const fwdX = Math.sin(reg.facing);
        const fwdZ = Math.cos(reg.facing);
        const dot = (toDestXCheck * fwdX + toDestZCheck * fwdZ) / destDistCheck;
        if (dot < -0.3 && !hasAllyDisengageCover(reg, alliesRegs, enemyRegs)) {
          reg.disengageTimer = Math.max(reg.disengageTimer, 2.2);
        }
      }
    }

    // --- MOVEMENT SPEED, SLOPE, FOREST, PUSH OF PIKE, STAMINA & COHESION ---
    const formationSpeedMod =
      reg.formation === 'shieldwall'
        ? 0.68
        : reg.formation === 'wedge'
          ? 1.12
          : 1.0;
    const altSpeedMod = !def.isRanged && reg.altMode ? 1.12 : 1.0;
    const orderRamp = reg.orderDelay > 0 ? 0.28 : 1.0;

    const toDestX = reg.targetX - reg.x;
    const toDestZ = reg.targetZ - reg.z;
    const toDestDist = Math.hypot(toDestX, toDestZ);

    const terrainMods = computeTerrainMovementModifiers(
      reg.x,
      reg.z,
      reg.targetX,
      reg.targetZ,
      state.weather,
      def.isCavalry,
    );

    const regSpeed =
      def.speed *
      formationSpeedMod *
      altSpeedMod *
      staminaMods.speedMult *
      terrainMods.speedMult *
      autonomySpeedScale *
      orderRamp;

    let isMoving = false;
    if (!reg.waitingForSync && toDestDist > 0.35 && regSpeed > 0.05) {
      const moveDirX = toDestX / toDestDist;
      const moveDirZ = toDestZ / toDestDist;

      // Symmetrical Melee Zone-of-Control & Braced Spear-Wall Interception:
      // Formed melee lines cannot be ghost-walked through, and frontal braced spears halt charging cavalry!
      let blockedByFrontline = false;
      if (!reg.isRouting && !def.isRanged) {
        for (const opp of enemyRegs) {
          if (opp.aliveCount < 4 || opp.isRouting || opp.cohesion < 25) continue;
          const oppDef = UNIT_DEFINITIONS[opp.type];
          if (oppDef.isRanged) continue;
          const ox = opp.x - reg.x;
          const oz = opp.z - reg.z;
          const oDist = Math.hypot(ox, oz);

          // Braced frontal spear wall intercepts charging cavalry trying to ride past/through them!
          if (
            def.isCavalry &&
            opp.type === 'spearman' &&
            opp.cohesion >= 38 &&
            (opp.formation === 'shieldwall' || opp.mindState === 'bracing' || !opp.altMode) &&
            oDist > 0.1 &&
            oDist < 4.4
          ) {
            const cavApproach = computeFlankMultiplier(reg.x, reg.z, opp.x, opp.z, opp.facing);
            const towardOpp = (ox * moveDirX + oz * moveDirZ) / oDist;
            if (!cavApproach.isFlank && towardOpp > 0.2) {
              blockedByFrontline = true;
              reg.targetFacing = Math.atan2(ox, oz);
              let impaledAny = false;
              for (const cs of reg.soldiers) {
                if (cs.alive && cs.chargeSpeed > 2.4) {
                  const reflectDmg = 24 * oppDef.antiCavalryMultiplier;
                  cs.hp -= reflectDmg;
                  cs.chargeSpeed = 0;
                  cs.hitFlash = 1;
                  impaledAny = true;
                  if (cs.hp <= 0) {
                    cs.alive = false;
                    cs.koTimer = 0.01;
                  }
                }
              }
              if (impaledAny) {
                reg.morale = Math.max(0, reg.morale - 6.5);
                reg.cohesion = Math.max(15, reg.cohesion - 8);
                pushEvent(state, 'clash', reg.x, reg.z, 1.0);
              }
              break;
            }
          }

          const blockRadius = opp.formation === 'shieldwall' ? 2.5 : 1.9;
          if (oDist > 0.1 && oDist < blockRadius) {
            const towardOpp = (ox * moveDirX + oz * moveDirZ) / oDist;
            // Trying to push straight through a formed melee blocker -> pinned in front-rank contact!
            if (towardOpp > 0.32) {
              blockedByFrontline = true;
              reg.targetFacing = Math.atan2(ox, oz);
              break;
            }
          }
        }
      }

      const combatMoveDamp = blockedByFrontline
        ? 0.0
        : reg.inCombat && !reg.isRouting && reg.disengageTimer <= 0
          ? 0.28
          : 1.0;

      if (combatMoveDamp > 0.01) {
        isMoving = true;
        const step = Math.min(toDestDist, regSpeed * combatMoveDamp * dt);
        const nextPos = clampToPlayable(
          reg.x + moveDirX * step,
          reg.z + moveDirZ * step,
        );
        if (!isDeepWaterAt(nextPos.x, nextPos.z)) {
          reg.x = nextPos.x;
          reg.z = nextPos.z;
        }
      }
    } else if (!reg.waitingForSync) {
      reg.x += (cx - reg.x) * Math.min(1, dt * 1.2);
      reg.z += (cz - reg.z) * Math.min(1, dt * 1.2);
    }

    // Push of Pike: heavier/fresher/uphill melee formations physically push back lighter lines!
    const push = computePushOfPikeForce(reg, enemyRegs);
    reg.pushForceX = push.fx;
    reg.pushForceZ = push.fz;
    if (Math.hypot(push.fx, push.fz) > 0.04) {
      const pushed = clampToPlayable(
        reg.x + push.fx * dt * 0.85,
        reg.z + push.fz * dt * 0.85,
      );
      if (!isDeepWaterAt(pushed.x, pushed.z)) {
        reg.x = pushed.x;
        reg.z = pushed.z;
      }
    }

    const turnRate =
      (reg.formation === 'shieldwall' ? 2.4 : 3.8) * staminaMods.speedMult;
    const angleDiff = Math.abs(normalizeAngle(reg.targetFacing - reg.facing));
    reg.facing = lerpAngle(reg.facing, reg.targetFacing, Math.min(1, dt * turnRate));

    // Periodic Rank Rotation during sustained melee
    if (reg.inCombat && !def.isRanged && !def.isCavalry) {
      reg.rotationTimer -= dt;
      if (reg.rotationTimer <= 0) {
        reg.rotationTimer = 5.2;
        rotateSoldierRanks(reg, () => nextRandom(state));
      }
    }

    // Track genuine entrenched/braced stance:
    // Marching across the battlefield or being flanked breaks bracing; holding ground in frontal melee preserves it!
    const isActivelyMarching = isMoving && !reg.inCombat && toDestDist > 1.8;
    if (reg.isRouting || reg.formation === 'wedge' || reg.flankedTimer > 0) {
      reg.stationaryTime = Math.max(0, reg.stationaryTime - dt * 3.8);
    } else if (isActivelyMarching) {
      reg.stationaryTime = Math.max(0, reg.stationaryTime - dt * 2.4);
    } else if (!isMoving) {
      reg.stationaryTime = Math.min(6.0, reg.stationaryTime + dt);
    }

    // Update Fatigue (0..100): Attacking across the valley tires troops faster than defending in place!
    let fatigueDelta = -3.8;
    const holdingGround = !isMoving && !reg.isRouting && reg.flankedTimer <= 0;
    if (reg.inCombat) {
      fatigueDelta = (holdingGround ? 2.15 : 3.55) * def.staminaDrain;
    } else if (isMoving) {
      const sprintFactor = reg.formation === 'wedge' || reg.isRouting ? 1.45 : 1.0;
      fatigueDelta = 2.55 * def.staminaDrain * terrainMods.fatigueRateMult * sprintFactor;
    }
    reg.fatigue = Math.max(0, Math.min(100, reg.fatigue + fatigueDelta * dt));

    // Update Cohesion (0..100)
    let cohesionDelta = 5.5;
    if (reg.isRouting) cohesionDelta = -22;
    else if (reg.flankedTimer > 0) cohesionDelta = -9.5;
    else if (angleDiff > 0.85) cohesionDelta = -6;
    else if (terrainMods.inFord) cohesionDelta = -5;
    else if (reg.formation === 'shieldwall' && !isMoving) cohesionDelta = 10.5;
    if (reg.underCommanderAura) cohesionDelta += 2.2;
    reg.cohesion = Math.max(15, Math.min(100, reg.cohesion + cohesionDelta * dt));

    // --- INDIVIDUAL SOLDIER KINEMATICS & MICRO-DECISIONS ---
    const orderedForSlots = [...aliveSoldiers].sort((a, b) => {
      const aWounded = a.hp / a.maxHp < 0.38 ? 1 : 0;
      const bWounded = b.hp / b.maxHp < 0.38 ? 1 : 0;
      if (aWounded !== bWounded) return aWounded - bWounded;
      return a.slotIndex - b.slotIndex;
    });

    const offsets = computeFormationOffsets(
      orderedForSlots.length,
      reg.formation,
      def.spacing,
    );
    const enemies = aliveByTeam[reg.team === 'player' ? 'enemy' : 'player'];
    const allies = aliveByTeam[reg.team];

    let anyInCombat = false;
    let chargingCount = 0;

    orderedForSlots.forEach((s, idx) => {
      s.fatigue = reg.fatigue;
      const slot = offsets[idx] ?? { right: 0, forward: 0 };
      const disorder = (100 - reg.cohesion) * 0.008;
      const jitterR = Math.sin(s.id * 1.7 + state.elapsedCombatTime * 0.6) * disorder;
      const jitterF = Math.cos(s.id * 2.3) * disorder;

      const slotWorld = localToWorldOffset(
        slot.right + jitterR,
        slot.forward + jitterF,
        reg.facing,
      );
      let goalX = reg.x + slotWorld.dx;
      let goalZ = reg.z + slotWorld.dz;

      // Find closest visible enemy soldier (point-blank <= 5m always sensed!)
      let nearestEnemy: { soldier: Soldier; reg: Regiment } | null = null;
      let nearestDist = Infinity;
      for (const e of enemies) {
        const d = Math.hypot(e.soldier.x - s.x, e.soldier.z - s.z);
        const visible =
          d <= 5.2 ||
          (reg.team === 'player' ? e.reg.spottedByPlayer : e.reg.spottedByEnemy);
        if (!visible) continue;
        if (d < nearestDist) {
          nearestDist = d;
          nearestEnemy = e;
        }
      }

      // Individual soldier micro-mind decision
      const soldierNerve = reg.morale * s.bravery;
      if (reg.isRouting || soldierNerve < 22) {
        s.mindState = 'flee';
      } else if (s.hp / s.maxHp < 0.32 && nearestDist < 2.8 && !def.isCavalry) {
        s.mindState = 'sidestep';
      } else if (reg.mindState === 'bracing') {
        s.mindState = 'shield_brace';
      } else if (soldierNerve < 44 && nearestDist < 5.5) {
        s.mindState = 'hesitate';
      } else {
        s.mindState = 'formation';
      }

      const meleeEngageRange = effectiveRanged
        ? 2.2
        : reg.stance === 'hold'
          ? 2.6
          : 3.9;
      if (
        s.mindState !== 'flee' &&
        !reg.waitingForSync &&
        nearestEnemy &&
        nearestDist < meleeEngageRange &&
        (reg.autoAttack || reg.targetRegimentId !== null || nearestDist < 2.2)
      ) {
        if (s.mindState === 'sidestep' && nearestDist < 2.1) {
          const awayX = s.x - nearestEnemy.soldier.x;
          const awayZ = s.z - nearestEnemy.soldier.z;
          const aLen = Math.hypot(awayX, awayZ) || 1;
          goalX = s.x + (awayX / aLen) * 1.4;
          goalZ = s.z + (awayZ / aLen) * 1.4;
        } else {
          s.mindState = 'duel';
          goalX = nearestEnemy.soldier.x;
          goalZ = nearestEnemy.soldier.z;
        }
        anyInCombat = true;
      }

      // Cavalry riders instinctively veer slightly around nearby wooden stakes if not at full blind gallop
      let avoidX = 0;
      let avoidZ = 0;
      if (def.isCavalry && s.chargeSpeed < def.speed * 0.95) {
        for (const f of state.fortifications) {
          if (f.destroyed || f.team === reg.team || f.type !== 'stakes') continue;
          const fdx = s.x - f.x;
          const fdz = s.z - f.z;
          const fDist = Math.hypot(fdx, fdz);
          if (fDist < 4.5 && fDist > 0.1) {
            const pushVal = (4.5 - fDist) / 4.5;
            avoidX += (fdx / fDist) * pushVal * 2.2;
            avoidZ += (fdz / fDist) * pushVal * 2.2;
          }
        }
      }

      const gdx = goalX - s.x;
      const gdz = goalZ - s.z;
      const gDist = Math.hypot(gdx, gdz);

      // Soft separation from nearby allies
      let sepX = 0;
      let sepZ = 0;
      const minSep = def.isCavalry ? 1.38 : 0.8;
      for (const a of allies) {
        if (a.soldier.id === s.id) continue;
        const sdx = s.x - a.soldier.x;
        const sdz = s.z - a.soldier.z;
        const dSq = sdx * sdx + sdz * sdz;
        if (dSq > 0.0001 && dSq < minSep * minSep) {
          const d = Math.sqrt(dSq);
          const pushVal = (minSep - d) / minSep;
          sepX += (sdx / d) * pushVal * 2.2;
          sepZ += (sdz / d) * pushVal * 2.2;
        }
      }

      let speedMult = s.mindState === 'hesitate' ? 0.72 : 1.0;
      const fortHit = checkFortificationCollision(state, reg.team, s.x, s.z);
      if (fortHit) {
        const fDef = FORTIFICATION_DEFINITIONS[fortHit.type];
        speedMult *= fDef.slowFactor;
        if (s.chargeSpeed > 2.6 && fortHit.type === 'stakes') {
          const stakeDmg = def.isCavalry ? fDef.cavalryDamage : fDef.infantryDamage;
          s.hp -= stakeDmg;
          s.hitFlash = 1;
          s.chargeSpeed = 0;
          fortHit.hp -= 22;
          reg.morale = Math.max(0, reg.morale - (def.isCavalry ? 5 : 2));
          pushEvent(state, 'stake_hit', s.x, s.z, 1.0);
          if (s.hp <= 0) {
            s.alive = false;
            s.koTimer = 0.01;
          }
          if (fortHit.hp <= 0) fortHit.destroyed = true;
        } else {
          fortHit.hp -= 10 * dt;
          if (fortHit.hp <= 0) fortHit.destroyed = true;
        }
      }

      if (!s.alive) return;

      const maxMoveSpeed = Math.max(1.2, regSpeed * 1.15) * speedMult;
      let desiredVx = 0;
      let desiredVz = 0;
      if (gDist > 0.18) {
        const moveSpd = Math.min(maxMoveSpeed, gDist * 4.0);
        desiredVx = (gdx / gDist) * moveSpd;
        desiredVz = (gdz / gDist) * moveSpd;
      }
      desiredVx += sepX + avoidX;
      desiredVz += sepZ + avoidZ;

      const accel = Math.min(1, dt * 6.5);
      s.vx += (desiredVx - s.vx) * accel;
      s.vz += (desiredVz - s.vz) * accel;

      const nextX = s.x + s.vx * dt;
      const nextZ = s.z + s.vz * dt;
      const clampedPos = clampToPlayable(nextX, nextZ);
      if (!isDeepWaterAt(clampedPos.x, clampedPos.z)) {
        s.x = clampedPos.x;
        s.z = clampedPos.z;
      }

      const curSpeed = Math.hypot(s.vx, s.vz);
      s.walkPhase += curSpeed * dt * (def.isCavalry ? 1.65 : 2.55);

      if (curSpeed > def.speed * 0.65 && !fortHit && !reg.isRouting) {
        s.chargeSpeed = Math.min(
          def.speed * 1.25 * terrainMods.chargeMult,
          s.chargeSpeed + dt * 4.2,
        );
        if (def.isCavalry && s.chargeSpeed > 3.8) chargingCount++;
      } else {
        s.chargeSpeed = Math.max(0, s.chargeSpeed - dt * 5.2);
      }

      if (
        !reg.isRouting &&
        nearestEnemy &&
        nearestDist < (effectiveRanged ? effAttackRange : 4.0)
      ) {
        const faceAng = Math.atan2(
          nearestEnemy.soldier.x - s.x,
          nearestEnemy.soldier.z - s.z,
        );
        s.facing = lerpAngle(s.facing, faceAng, Math.min(1, dt * 8.5));
      } else if (curSpeed > 0.45) {
        s.facing = lerpAngle(
          s.facing,
          Math.atan2(s.vx, s.vz),
          Math.min(1, dt * 7),
        );
      } else {
        s.facing = lerpAngle(s.facing, reg.facing, Math.min(1, dt * 5.5));
      }

      if (reg.isRouting) return;

      s.attackTimer -= dt;
      if (s.attackTimer > 0 || !nearestEnemy) return;

      const meleeReach = def.isRanged ? 1.65 : def.attackRange;
      if (nearestDist <= meleeReach) {
        // MELEE STRIKE
        anyInCombat = true;
        s.attackTimer =
          def.attackCooldown *
          staminaMods.cooldownMult *
          (0.9 + ((s.id * 17) % 10) * 0.02);
        s.swingAnim = 1.0;

        const targetSoldier = nearestEnemy.soldier;
        const targetRegRef = nearestEnemy.reg;
        const targetDef = UNIT_DEFINITIONS[targetRegRef.type];

        const counterMult = getUnitCounterMultiplier(reg.type, targetRegRef.type);
        const flank = computeFlankMultiplier(
          s.x,
          s.z,
          targetSoldier.x,
          targetSoldier.z,
          targetSoldier.facing,
        );
        const elevMult = computeElevationMultiplier(
          groundHeightAt(s.x, s.z),
          groundHeightAt(targetSoldier.x, targetSoldier.z),
        );

        const defenderBraced =
          targetRegRef.stationaryTime >= 1.2 &&
          targetRegRef.cohesion >= 38 &&
          targetRegRef.formation !== 'wedge' &&
          !targetRegRef.isRouting &&
          !flank.isFlank;
        const defenderBehindFort =
          !flank.isFlank &&
          state.fortifications.some(
            (f) =>
              !f.destroyed &&
              f.team === targetRegRef.team &&
              Math.hypot(f.x - targetSoldier.x, f.z - targetSoldier.z) < 4.6,
          );

        // Frontal melee parry / shield deflection (stronger for genuinely braced stationary defenders!)
        if (!flank.isFlank && targetDef.hasShield && !targetRegRef.isRouting) {
          const cohesionBonus = (targetRegRef.cohesion / 100) * 0.14;
          const bracedParryBonus = defenderBraced ? 0.16 : 0;
          const parryChance = Math.min(
            0.60,
            targetDef.shieldBlockChance * 0.36 + cohesionBonus + bracedParryBonus,
          );
          if (nextRandom(state) < parryChance && s.chargeSpeed < 3.0) {
            if (defenderBraced) {
              // Bouncing off a braced shieldwall wears down the attacker faster than the defender
              reg.fatigue = Math.min(100, reg.fatigue + 0.65);
            }
            pushEvent(state, 'clash', targetSoldier.x, targetSoldier.z, 0.45);
            return;
          }
        }

        let baseDmg = def.meleeAttack * staminaMods.attackMult;
        let chargeApplied = 0;

        if (s.chargeSpeed > 2.8 && def.chargeBonus > 0) {
          const isSpearBraced =
            targetRegRef.type === 'spearman' &&
            !flank.isFlank &&
            targetRegRef.cohesion >= 40 &&
            (targetRegRef.formation === 'shieldwall' ||
              targetRegRef.mindState === 'bracing' ||
              !targetRegRef.altMode);

          if (isSpearBraced && def.isCavalry) {
            const reflectDmg = 28 * targetDef.antiCavalryMultiplier;
            s.hp -= reflectDmg;
            s.hitFlash = 1;
            reg.morale = Math.max(0, reg.morale - 6);
            if (s.hp <= 0) {
              s.alive = false;
              s.koTimer = 0.01;
            }
            pushEvent(state, 'clash', s.x, s.z, 1.0);
          } else {
            const shieldwallChargeBlunt =
              !flank.isFlank && defenderBraced && targetRegRef.formation === 'shieldwall'
                ? 0.4
                : 1.0;
            chargeApplied =
              def.chargeBonus *
              (reg.formation === 'wedge' ? 1.3 : 1.0) *
              staminaMods.chargeMult *
              terrainMods.chargeMult *
              shieldwallChargeBlunt;
            if (def.isCavalry && chargeApplied > 18) {
              state.hitstopTimer = Math.max(state.hitstopTimer, 0.032);
              state.trauma = Math.min(1, state.trauma + 0.24);
              targetRegRef.morale = Math.max(0, targetRegRef.morale - 5.5);
              targetRegRef.cohesion = Math.max(20, targetRegRef.cohesion - 6);
              pushEvent(
                state,
                'charge_impact',
                targetSoldier.x,
                targetSoldier.z,
                1.2,
              );
            }
          }
          s.chargeSpeed = 0;
        }

        // Check true regiment-level flanking so single-soldier shuffling in a frontal 1v1 does not panic a braced shieldwall!
        const regFlank = computeFlankMultiplier(
          reg.x,
          reg.z,
          targetRegRef.x,
          targetRegRef.z,
          targetRegRef.facing,
        );
        if (regFlank.isFlank) {
          targetRegRef.flankedTimer = Math.max(targetRegRef.flankedTimer, 2.4);
          targetRegRef.cohesion = Math.max(15, targetRegRef.cohesion - 1.1);
          if (reg.team === 'player') {
            state.flankHits++;
          }
        }

        // Prepared-defender frontal mitigation: attacking a braced line or fortification is harder than holding it!
        const shieldMitigation = !flank.isFlank
          ? targetRegRef.formation === 'shieldwall'
            ? defenderBraced
              ? 0.5
              : 0.65
            : defenderBraced
              ? 0.76
              : 1.0
          : 1.0;
        const fortCoverMitigation = defenderBehindFort ? 0.78 : 1.0;
        const fordVuln = computeTerrainMovementModifiers(
          targetSoldier.x,
          targetSoldier.z,
          targetSoldier.x,
          targetSoldier.z,
        ).inFord
          ? 1.18
          : 1.0;
        // Uncovered disengagement exposes backs to brutal pursuit strikes!
        const disengageVuln = targetRegRef.disengageTimer > 0 ? 1.45 : 1.0;

        const rawDamage =
          (baseDmg + chargeApplied) *
          counterMult *
          flank.multiplier *
          elevMult *
          shieldMitigation *
          fortCoverMitigation *
          fordVuln *
          disengageVuln;
        const armorReduced = Math.max(4, rawDamage - targetDef.armor * 0.8);

        targetSoldier.hp -= armorReduced;
        targetSoldier.hitFlash = 1.0;
        targetRegRef.recentDamageTaken += armorReduced * 0.25;

        if (chargeApplied > 10) {
          const kdx = targetSoldier.x - s.x;
          const kdz = targetSoldier.z - s.z;
          const kLen = Math.hypot(kdx, kdz) || 1;
          targetSoldier.vx += (kdx / kLen) * 5.0;
          targetSoldier.vz += (kdz / kLen) * 5.0;
        }

        if (targetSoldier.hp <= 0) {
          targetSoldier.alive = false;
          targetSoldier.koTimer = 0.01;
          const bracedMoraleFactor = defenderBraced && !flank.isFlank ? 0.72 : 1.0;
          const moraleHit =
            (flank.isRear ? 9.5 : flank.isFlank ? 6.8 : 3.6) *
            bracedMoraleFactor *
            (targetRegRef.disengageTimer > 0 ? 1.35 : 1.0) *
            (1 + computeStaminaMultipliers(targetRegRef.fatigue).moraleResistPenalty);
          targetRegRef.morale = Math.max(0, targetRegRef.morale - moraleHit);
          reg.morale = Math.min(100, reg.morale + 1.2);
          pushEvent(state, 'kill', targetSoldier.x, targetSoldier.z, 0.8);
        } else {
          pushEvent(state, 'clash', targetSoldier.x, targetSoldier.z, 0.6);
        }
      } else if (
        allowRangedVolley &&
        def.projectileType &&
        nearestDist <= effAttackRange &&
        nearestDist > meleeReach &&
        (reg.autoAttack || reg.targetRegimentId !== null || reg.stance === 'hold')
      ) {
        // RANGED VOLLEY (Arrow or Javelin) with limited ammo & wet-bowstay weather modifiers!
        // Point-blank unengaged threat (<= 4.6m) takes immediate self-defense priority over distant targets!
        const pointBlankThreat = nearestDist <= 4.6 && !nearestEnemy.reg.inCombat;
        let rangedTarget = nearestEnemy.soldier;
        if (targetReg && !pointBlankThreat) {
          const tgtAlive = targetReg.soldiers.filter((ts) => ts.alive);
          if (tgtAlive.length > 0) {
            const candidate = tgtAlive[s.id % tgtAlive.length];
            const td = Math.hypot(candidate.x - s.x, candidate.z - s.z);
            if (td <= effAttackRange && td > meleeReach) {
              rangedTarget = candidate;
            }
          }
        }

        // Individual shooter line-of-fire awareness ("handeln nicht dumm"):
        // At point-blank self-defense (<= 4.6m unengaged) only block if an ally is literally directly between shooter and target;
        // otherwise avoid shooting comrades locked in close melee on the target or in a flat javelin lane!
        {
          let allyInLine = false;
          const sdx = rangedTarget.x - s.x;
          const sdz = rangedTarget.z - s.z;
          const sDist = Math.hypot(sdx, sdz) || 1;
          for (const al of allies) {
            if (!al.soldier.alive || al.reg.id === reg.id) continue;
            const ax = al.soldier.x - s.x;
            const az = al.soldier.z - s.z;
            const along = (ax * sdx + az * sdz) / sDist;
            if (pointBlankThreat && sDist <= 4.6) {
              if (along > 0.6 && along < sDist - 0.5) {
                const perp = Math.abs((ax * -sdz + az * sdx) / sDist);
                if (perp < 0.95) {
                  allyInLine = true;
                  break;
                }
              }
              continue;
            }
            // Allied comrade locked directly on the exact target soldier
            const dTgt = Math.hypot(al.soldier.x - rangedTarget.x, al.soldier.z - rangedTarget.z);
            if (dTgt < 1.6 && along > 1.0) {
              allyInLine = true;
              break;
            }
            // Flat javelin throw directly through an allied soldier standing right in front
            if (def.projectileType === 'javelin') {
              if (along > 1.2 && along < sDist - 0.5) {
                const perp = Math.abs((ax * -sdz + az * sdx) / sDist);
                if (perp < 1.2) {
                  allyInLine = true;
                  break;
                }
              }
            }
          }
          const avoidProb =
            reg.stance === 'aggressive'
              ? 0.52
              : reg.temperament === 'hotheaded'
                ? 0.76
                : 0.92;
          if (allyInLine && nextRandom(state) < avoidProb) {
            s.attackTimer = 0.35;
            return;
          }
        }

        const weatherCooldown =
          def.projectileType === 'arrow' ? state.weather.bowCooldownMult : 1.0;
        const shotDisciplineMult = pointBlankThreat ? 0.92 : rangedDisciplineMult;
        s.attackTimer =
          def.attackCooldown *
          staminaMods.cooldownMult *
          weatherCooldown *
          shotDisciplineMult *
          (0.88 + ((s.id * 13) % 10) * 0.024);
        s.swingAnim = 0.8;

        // Consume quiver ammo (1 full volley = all alive shooters firing once)
        if (reg.maxAmmo > 0) {
          reg.ammo = Math.max(0, reg.ammo - 1 / Math.max(1, aliveSoldiers.length));
          if (reg.ammo <= 0.01) {
            reg.ammo = 0;
            reg.altMode = true;
            reg.fireRiskStatus = 'empty';
            if (reg.team === 'player') {
              pushDispatch(
                state,
                'player',
                'warning',
                `${def.name} [${reg.slotNumber}] haben alle ${def.projectileType === 'arrow' ? 'Pfeile' : 'Wurfspeere'} verschossen — ziehen Nahkampfwaffen!`,
              );
            }
          }
        }

        const startY = groundHeightAt(s.x, s.z) + 1.45;
        const aimSolution = computeBallisticAimSolution({
          shooterX: s.x,
          shooterZ: s.z,
          targetX: rangedTarget.x,
          targetZ: rangedTarget.z,
          targetVx: rangedTarget.vx,
          targetVz: rangedTarget.vz,
          projectileType: def.projectileType,
          projectileSpeed: def.projectileSpeed,
          shooterMorale: reg.morale,
          shooterFatigue: reg.fatigue,
          shooterSpeed: curSpeed,
          shooterTemperament: reg.temperament,
          underCommanderAura: reg.underCommanderAura,
          weather: state.weather,
          rng: () => nextRandom(state),
        });

        state.projectiles.push({
          id: state.nextId++,
          team: reg.team,
          sourceRegimentId: reg.id,
          type: def.projectileType,
          x: s.x,
          y: startY,
          z: s.z,
          vx: aimSolution.vx,
          vy: aimSolution.vy,
          vz: aimSolution.vz,
          damage: def.attack,
          sourceElevation: startY,
          flightAge: 0,
          canFriendlyFire: true,
          alive: true,
          stuckTimer: 0,
        });

        pushEvent(
          state,
          def.projectileType === 'arrow' ? 'volley_arrow' : 'volley_javelin',
          s.x,
          s.z,
          0.45,
        );
      }
    });

    reg.inCombat = anyInCombat;
    reg.isCharging =
      !reg.isRouting && chargingCount >= Math.max(2, aliveSoldiers.length * 0.4);
  }

  // Check for Feldherr Fall Shock (symmetrical for BOTH player and enemy!)
  const pCmd = getCommanderRegiment(state, 'player');
  if (state.playerCommanderAlive && pCmd && pCmd.soldiers.every((s) => !s.alive)) {
    state.playerCommanderAlive = false;
    state.trauma = Math.min(1, state.trauma + 0.4);
    pushEvent(state, 'commander_fall', pCmd.x, pCmd.z, 1.3);
    for (const r of state.regiments) {
      if (r.team === 'player' && r.aliveCount > 0) {
        r.morale = Math.max(0, r.morale - 22);
      }
    }
    pushDispatch(
      state,
      'player',
      'morale',
      'Dein Feldherr ist gefallen! Moral bricht ein — Melder brauchen nun doppelt so lang!',
    );
  }

  const eCmd = getCommanderRegiment(state, 'enemy');
  if (state.enemyCommanderAlive && eCmd && eCmd.soldiers.every((s) => !s.alive)) {
    state.enemyCommanderAlive = false;
    state.trauma = Math.min(1, state.trauma + 0.3);
    pushEvent(state, 'commander_fall', eCmd.x, eCmd.z, 1.2);
    for (const r of state.regiments) {
      if (r.team === 'enemy' && r.aliveCount > 0) {
        r.morale = Math.max(0, r.morale - 22);
      }
    }
    pushDispatch(
      state,
      'enemy',
      'morale',
      'Der feindliche Feldherr ist gefallen! Panik ergreift das gegnerische Heer!',
    );
  }

  // 2. Step projectiles (with wind drift, woodland canopy cover & realistic Friendly Fire!)
  const gravity = 16.5;
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i];
    if (!p.alive) {
      p.stuckTimer += dt;
      if (p.stuckTimer > 1.8) {
        state.projectiles.splice(i, 1);
      }
      continue;
    }

    p.flightAge += dt;
    const windInfluence = p.type === 'arrow' ? 0.45 : 0.14;
    p.vx += state.weather.windX * windInfluence * dt;
    p.vz += state.weather.windZ * windInfluence * dt;

    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.vy -= gravity * dt;

    const fort = checkFortificationCollision(state, p.team, p.x, p.z);
    if (fort && p.y <= groundHeightAt(p.x, p.z) + 1.85) {
      const fDef = FORTIFICATION_DEFINITIONS[fort.type];
      if (nextRandom(state) < fDef.missileBlock) {
        p.alive = false;
        p.stuckTimer = 0.01;
        fort.hp -= p.damage * 0.35;
        if (fort.hp <= 0) fort.destroyed = true;
        continue;
      }
    }

    // Woodland canopy intercepts ~42% of descending arrows entering a forest zone!
    const groundY = groundHeightAt(p.x, p.z);
    if (
      p.type === 'arrow' &&
      p.vy < 0 &&
      p.y <= groundY + 3.2 &&
      p.y >= groundY + 1.6 &&
      getForestAt(p.x, p.z) !== null
    ) {
      if (nextRandom(state) < 0.42 * dt * 16) {
        p.alive = false;
        p.stuckTimer = 0.01;
        continue;
      }
    }

    const enemyTargets = aliveByTeam[p.team === 'player' ? 'enemy' : 'player'];
    const friendTargets = aliveByTeam[p.team];
    let hitSoldier: { soldier: Soldier; reg: Regiment } | null = null;
    let isFriendlyHit = false;

    for (const t of enemyTargets) {
      if (!t.soldier.alive) continue;
      const sy = groundHeightAt(t.soldier.x, t.soldier.z);
      if (p.y < sy || p.y > sy + 2.05) continue;
      const dSq =
        (p.x - t.soldier.x) * (p.x - t.soldier.x) +
        (p.z - t.soldier.z) * (p.z - t.soldier.z);
      if (dSq < 0.72 * 0.72) {
        hitSoldier = t;
        break;
      }
    }

    // Realistic Friendly Fire collision: descending or flat shots into a melee tangle can hit allies
    // (excludes rising overhead volleys just clearing friendly ranks on launch!)
    if (!hitSoldier && p.canFriendlyFire && p.flightAge > 0.22 && (p.vy <= 1.2 || p.type === 'javelin')) {
      for (const t of friendTargets) {
        if (!t.soldier.alive || t.reg.id === p.sourceRegimentId) continue;
        const sy = groundHeightAt(t.soldier.x, t.soldier.z);
        if (p.y < sy || p.y > sy + 1.85) continue;
        const dSq =
          (p.x - t.soldier.x) * (p.x - t.soldier.x) +
          (p.z - t.soldier.z) * (p.z - t.soldier.z);
        if (dSq < 0.58 * 0.58) {
          hitSoldier = t;
          isFriendlyHit = true;
          break;
        }
      }
    }

    if (hitSoldier) {
      const tDef = UNIT_DEFINITIONS[hitSoldier.reg.type];
      const flank = computeFlankMultiplier(
        p.x - p.vx,
        p.z - p.vz,
        hitSoldier.soldier.x,
        hitSoldier.soldier.z,
        hitSoldier.soldier.facing,
      );

      const bracedShieldMissileBonus =
        hitSoldier.reg.formation === 'shieldwall' &&
        hitSoldier.reg.stationaryTime >= 1.2 &&
        hitSoldier.reg.cohesion >= 38
          ? 0.1
          : 0;
      const javelinShieldPen = p.type === 'javelin' ? 0.16 : 0;
      const shieldChance = flank.isFlank
        ? isFriendlyHit
          ? 0.2
          : 0
        : Math.max(
            0,
            Math.min(
              0.86,
              tDef.shieldBlockChance +
                (hitSoldier.reg.formation === 'shieldwall' ? 0.25 : 0) +
                bracedShieldMissileBonus -
                javelinShieldPen,
            ),
          );

      if (nextRandom(state) < shieldChance) {
        pushEvent(state, 'clash', hitSoldier.soldier.x, hitSoldier.soldier.z, 0.35);
      } else {
        const elevMult = computeElevationMultiplier(
          p.sourceElevation,
          groundHeightAt(hitSoldier.soldier.x, hitSoldier.soldier.z) + 1.0,
        );
        const counterMult = getUnitCounterMultiplier(
          p.type === 'arrow' ? 'archer' : 'skirmisher',
          hitSoldier.reg.type,
        );
        const armorFactor = p.type === 'javelin' ? 0.3 : 0.65;
        const ffScale = isFriendlyHit ? 0.68 : 1.0;
        const dmg = Math.max(
          4,
          (p.damage * counterMult * elevMult * flank.multiplier -
            tDef.armor * armorFactor) *
            ffScale,
        );
        hitSoldier.soldier.hp -= dmg;
        hitSoldier.soldier.hitFlash = 1.0;

        if (isFriendlyHit) {
          if (p.team === 'player') {
            state.friendlyFireHits++;
            pushDispatch(
              state,
              'player',
              'warning',
              `Eigenbeschuss! Eigene Pfeile treffen ${tDef.name} [${hitSoldier.reg.slotNumber}] — Position der Schützen prüfen!`,
            );
          }
          hitSoldier.reg.morale = Math.max(0, hitSoldier.reg.morale - 1.1);
          pushEvent(
            state,
            'friendly_fire',
            hitSoldier.soldier.x,
            hitSoldier.soldier.z,
            0.7,
          );
        } else if (flank.isFlank) {
          hitSoldier.reg.flankedTimer = Math.max(hitSoldier.reg.flankedTimer, 2.0);
        }

        if (hitSoldier.soldier.hp <= 0) {
          hitSoldier.soldier.alive = false;
          hitSoldier.soldier.koTimer = 0.01;
          hitSoldier.reg.morale = Math.max(
            0,
            hitSoldier.reg.morale - (flank.isFlank ? 4.8 : 2.6),
          );
          pushEvent(state, 'kill', hitSoldier.soldier.x, hitSoldier.soldier.z, 0.7);
        }
      }
      state.projectiles.splice(i, 1);
      continue;
    }

    if (p.y <= groundY) {
      p.y = groundY;
      p.alive = false;
      p.stuckTimer = 0.01;
    }
  }

  // 3. Evaluate Symmetrical Army Collapse & Victory / Defeat
  const playerRegsAlive = state.regiments.filter(
    (r) => r.team === 'player' && r.aliveCount > 0,
  );
  const enemyRegsAlive = state.regiments.filter(
    (r) => r.team === 'enemy' && r.aliveCount > 0,
  );

  // Symmetrical Army Collapse: if an army's regular troops are virtually wiped out (<= 3 non-routing regulars)
  // while the opponent still fields a coherent force (>= 12 and >= 4x stronger), hopeless remnants break and flee cleanly!
  const pSteadyRegular = playerRegsAlive.reduce(
    (sum, r) => sum + (!r.isCommander && !r.isRouting ? r.aliveCount : 0),
    0,
  );
  const eSteadyRegular = enemyRegsAlive.reduce(
    (sum, r) => sum + (!r.isCommander && !r.isRouting ? r.aliveCount : 0),
    0,
  );
  if (eSteadyRegular <= 3 && pSteadyRegular >= Math.max(12, eSteadyRegular * 4)) {
    for (const r of enemyRegsAlive) {
      r.morale = Math.max(0, r.morale - 22 * dt);
      if (r.morale <= 18) r.isRouting = true;
    }
  } else if (pSteadyRegular <= 3 && eSteadyRegular >= Math.max(12, pSteadyRegular * 4)) {
    for (const r of playerRegsAlive) {
      r.morale = Math.max(0, r.morale - 22 * dt);
      if (r.morale <= 18) r.isRouting = true;
    }
  }

  const allEnemiesBroken =
    enemyRegsAlive.length === 0 ||
    enemyRegsAlive.every((r) => r.isRouting && r.routingDuration > 3.2);
  const allPlayersBroken =
    playerRegsAlive.length === 0 ||
    playerRegsAlive.every((r) => r.isRouting && r.routingDuration > 4.0);

  if (allEnemiesBroken) {
    state.outcome = 'victory';
    pushEvent(state, 'victory', 0, 0, 1.0);
  } else if (allPlayersBroken) {
    state.outcome = 'defeat';
    pushEvent(state, 'defeat', 0, 0, 1.0);
  }
}

function toRegimentHudItem(
  state: BattleState,
  reg: Regiment,
  alive: number,
): RegimentHudItem {
  const pendingMessenger = state.messengers.some(
    (m) => m.team === 'player' && m.targetRegimentId === reg.id && !m.delivered,
  );
  return {
    id: reg.id,
    slotNumber: reg.slotNumber,
    isCommander: reg.isCommander,
    type: reg.type,
    name: UNIT_DEFINITIONS[reg.type].name,
    temperament: reg.temperament,
    aliveCount: alive,
    initialCount: reg.initialCount,
    hpRatio: reg.hpRatio,
    ghostHpRatio: reg.ghostHpRatio,
    morale: Math.round(reg.morale),
    fatigue: Math.round(reg.fatigue),
    cohesion: Math.round(reg.cohesion),
    ammo: Math.ceil(reg.ammo),
    maxAmmo: reg.maxAmmo,
    fireRiskStatus: reg.fireRiskStatus,
    waitingForSync: reg.waitingForSync,
    isRouting: reg.isRouting,
    stance: reg.stance,
    mindState: reg.mindState,
    mindReason: reg.mindReason,
    waypointCount: reg.waypoints.length,
    orderDelay: reg.orderDelay,
    pendingMessenger,
    inForest: reg.inForest,
    underCommanderAura: reg.underCommanderAura,
    autoAttack: reg.autoAttack,
    altMode: reg.altMode,
    formation: reg.formation,
    inCombat: reg.inCombat,
    isCharging: reg.isCharging,
    selected: state.selectedRegimentIds.includes(reg.id),
  };
}

export function buildHudSnapshot(state: BattleState): HudSnapshot {
  const stage = BATTLE_STAGES[state.stageIndex];
  let playerAlive = 0;
  let playerTotal = 0;
  let enemyAlive = 0;
  let enemyTotal = 0;
  let spottedEnemyAlive = 0;
  let spottedEnemyCount = 0;
  let totalEnemyRegiments = 0;
  let syncWaitingCount = 0;
  const playerRegiments: RegimentHudItem[] = [];
  let playerCommander: RegimentHudItem | null = null;

  for (const reg of state.regiments) {
    const alive = reg.soldiers.filter((s) => s.alive).length;
    reg.aliveCount = alive;
    if (reg.team === 'player') {
      playerAlive += alive;
      playerTotal += reg.initialCount;
      if (reg.waitingForSync && alive > 0 && !reg.isRouting) {
        syncWaitingCount++;
      }
      const hudItem = toRegimentHudItem(state, reg, alive);
      if (reg.isCommander) {
        playerCommander = hudItem;
      } else {
        playerRegiments.push(hudItem);
      }
    } else {
      enemyAlive += alive;
      enemyTotal += reg.initialCount;
      if (alive > 0) {
        totalEnemyRegiments++;
        if (reg.spottedByPlayer) {
          spottedEnemyCount++;
          spottedEnemyAlive += alive;
        }
      }
    }
  }

  return {
    phase: state.phase,
    stageIndex: state.stageIndex,
    stageName: stage.name,
    stageSubtitle: stage.subtitle,
    stageBriefing: stage.briefing,
    weather: state.weather,
    gold: state.gold,
    maxGold: state.maxGold,
    playerRegimentCount: playerRegiments.length,
    maxRegiments: state.maxRegiments,
    fortificationCount: state.fortifications.filter((f) => !f.destroyed).length,
    playerAlive,
    playerTotal,
    enemyAlive,
    enemyTotal,
    spottedEnemyAlive,
    spottedEnemyCount,
    totalEnemyRegiments,
    elapsedCombatTime: state.elapsedCombatTime,
    rallyCooldown: state.rallyCooldown,
    activeMessengerCount: state.messengers.filter((m) => m.team === 'player' && !m.delivered).length,
    syncWaitingCount,
    playerCommander,
    playerCommanderAlive: state.playerCommanderAlive,
    enemyCommanderAlive: state.enemyCommanderAlive,
    dispatches: state.dispatches.slice(0, 3),
    playerRegiments,
    selectedRegimentIds: [...state.selectedRegimentIds],
    outcome: state.outcome,
  };
}

export function buildBattleSummary(state: BattleState): BattleSummary {
  const snap = buildHudSnapshot(state);
  const victory = state.outcome === 'victory';
  const enemyDefeated = snap.enemyTotal - snap.enemyAlive;
  const hadSpearsOrStakes =
    state.regiments.some((r) => r.team === 'player' && r.type === 'spearman') ||
    state.fortifications.some((f) => f.team === 'player' && f.type === 'stakes');
  const enemyHadCavalry = state.regiments.some(
    (r) => r.team === 'enemy' && r.type === 'cavalry',
  );
  const evaluation = evaluateBattleResult({
    victory,
    playerAlive: snap.playerAlive,
    playerTotal: snap.playerTotal,
    enemyDefeated,
    enemyTotal: snap.enemyTotal,
    flankHits: state.flankHits,
    hadSpearsOrStakes,
    enemyHadCavalry,
    hasNextStage: state.stageIndex + 1 < BATTLE_STAGES.length,
  });

  return {
    victory,
    stageName: snap.stageName,
    durationSec: Math.round(state.elapsedCombatTime),
    playerAlive: snap.playerAlive,
    playerTotal: snap.playerTotal,
    enemyDefeated,
    enemyTotal: snap.enemyTotal,
    flankHits: state.flankHits,
    friendlyFireHits: state.friendlyFireHits,
    commanderSurvived: state.playerCommanderAlive,
    stars: evaluation.stars,
    ratingLabel: evaluation.ratingLabel,
    tacticalTip: evaluation.tacticalTip,
    regimentResults: snap.playerRegiments.map((reg) => ({
      slotNumber: reg.slotNumber,
      type: reg.type,
      name: UNIT_DEFINITIONS[reg.type].shortName,
      aliveCount: reg.aliveCount,
      initialCount: reg.initialCount,
    })),
  };
}
