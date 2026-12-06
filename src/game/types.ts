export type AppScreen = 'title' | 'playing' | 'paused' | 'victory' | 'defeat';

export type BattlePhase = 'build' | 'combat';

export type Team = 'player' | 'enemy';

export type SimSpeed = 0 | 0.5 | 1 | 2;

export type UnitType =
  | 'archer'
  | 'skirmisher'
  | 'infantry'
  | 'housecarl'
  | 'spearman'
  | 'swordsman'
  | 'cavalry'
  | 'commander';

export type FortificationType = 'stakes' | 'barricade';

export type ControlMode = 'desktop' | 'mobile';

export type CombatToolMode = 'command' | 'route' | 'facing';

export type MobileCombatTool = CombatToolMode;

export type BuildSelection =
  | { kind: 'unit'; type: UnitType }
  | { kind: 'fort'; type: FortificationType }
  | { kind: 'move' }
  | { kind: 'erase' };

export type FormationShape = 'line' | 'wedge' | 'shieldwall';

export type TacticalStance = 'hold' | 'balanced' | 'aggressive';

export type RegimentTemperament = 'stoic' | 'hotheaded' | 'cautious';

export type WeatherType = 'clear' | 'windy' | 'rain_fog';

export type FireRiskStatus = 'clear' | 'risky' | 'blocked' | 'empty';

export type RegimentMindState =
  | 'obeying'
  | 'bracing'
  | 'skirmish_evade'
  | 'shield_turn'
  | 'eager_pursuit'
  | 'flank_rescue'
  | 'holding_fire'
  | 'cautious_hesitate'
  | 'waiting_signal'
  | 'routing'
  | 'rallied';

export type SoldierMindState =
  | 'formation'
  | 'duel'
  | 'shield_brace'
  | 'sidestep'
  | 'hesitate'
  | 'flee';

export type AiPolicy = 'anchor' | 'flanker' | 'kiter' | 'breacher' | 'commander';

export interface Waypoint {
  x: number;
  z: number;
}

export interface ForestZone {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
}

export interface WeatherConfig {
  type: WeatherType;
  label: string;
  summary: string;
  windX: number;
  windZ: number;
  windSpeed: number;
  visibilityRadius: number;
  bowRangeMult: number;
  bowCooldownMult: number;
  slopeSlipMult: number;
  fogOfWar: boolean;
  enemyCommanderLevel: 1 | 2 | 3;
}

export interface MessengerRider {
  id: number;
  team: Team;
  fromX: number;
  fromZ: number;
  x: number;
  z: number;
  targetRegimentId: number;
  speed: number;
  eta: number;
  totalEta: number;
  kind: 'move' | 'path' | 'attack' | 'sync' | 'rally';
  delivered: boolean;
}

export interface EnemyCommanderBrain {
  nextThinkTime: number;
  rallyCooldown: number;
  reserveRegimentIds: number[];
  committedReserve: boolean;
  hornUsedCount: number;
  lastActionNote: string | null;
}

export interface BattleDispatch {
  id: number;
  time: number;
  team: Team;
  kind: 'initiative' | 'morale' | 'order' | 'rally' | 'warning';
  text: string;
}

export interface UnitDefinition {
  type: UnitType;
  name: string;
  shortName: string;
  role: string;
  counterHint: string;
  cost: number;
  count: number;
  maxHp: number;
  attack: number;
  armor: number;
  speed: number;
  attackRange: number;
  meleeAttack: number;
  attackCooldown: number;
  isRanged: boolean;
  isCavalry: boolean;
  hasShield: boolean;
  shieldBlockChance: number;
  chargeBonus: number;
  antiCavalryMultiplier: number;
  projectileSpeed: number;
  projectileType: 'arrow' | 'javelin' | null;
  maxAmmo: number; // 0 for pure melee, >0 for arrows/javelins
  spacing: number;
  discipline: number; // 0..1: obedience & morale resilience vs impulsive bloodlust/panic
  staminaDrain: number; // relative fatigue rate (heavy armor tires faster)
  mass: number; // relative Push-of-Pike weight per soldier
  defaultTemperament: RegimentTemperament;
  altModeLabel: string;
  primaryModeLabel: string;
  canSwitchMode: boolean;
  hotkey: string;
}

export interface FortificationDefinition {
  type: FortificationType;
  name: string;
  role: string;
  cost: number;
  width: number;
  depth: number;
  maxHp: number;
  cavalryDamage: number;
  infantryDamage: number;
  slowFactor: number;
  missileBlock: number;
  hotkey: string;
}

export interface Soldier {
  id: number;
  regimentId: number;
  slotIndex: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  koTimer: number; // 0 when alive, counts up to 0.45s during fall animation
  attackTimer: number;
  swingAnim: number; // 0..1 active weapon strike animation
  hitFlash: number; // 0..1 white hit flash decay
  walkPhase: number;
  chargeSpeed: number;
  fatigue: number; // 0..100
  bravery: number; // 0.7..1.3 individual soldier nerve
  mindState: SoldierMindState;
}

export interface Regiment {
  id: number;
  team: Team;
  type: UnitType;
  isCommander: boolean; // Free Feldherr-Leibgarde (takes 0 regular slots)
  slotNumber: number; // 0 for Feldherr-Leibgarde, 1..5 for player regiments
  temperament: RegimentTemperament;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  waypoints: Waypoint[];
  finalFacing: number | null;
  waitingForSync: boolean;
  facing: number;
  targetFacing: number;
  formation: FormationShape;
  stance: TacticalStance;
  autoAttack: boolean;
  altMode: boolean; // E toggle: melee mode for ranged, brace/charge mode for melee
  ammo: number;
  maxAmmo: number;
  fireRiskStatus: FireRiskStatus;
  targetRegimentId: number | null;
  aiPolicy: AiPolicy;
  morale: number; // 0..100
  fatigue: number; // 0..100 (0 = fresh, 100 = exhausted)
  cohesion: number; // 0..100 (formation order & shield interlocking)
  isRouting: boolean;
  mindState: RegimentMindState;
  mindReason: string;
  mindTimer: number;
  mindEvalTimer: number;
  orderDelay: number; // runner/horn transit delay until new order executes
  recentDamageTaken: number;
  flankedTimer: number;
  disengageTimer: number; // >0 when pulling away from active melee without ally cover
  rotationTimer: number; // periodic rank rotation timer
  pushForceX: number; // Push-of-Pike line momentum
  pushForceZ: number;
  routingDuration: number;
  inForest: boolean;
  underCommanderAura: boolean;
  spottedByPlayer: boolean;
  spottedByEnemy: boolean;
  lastKnownX: number | null;
  lastKnownZ: number | null;
  lastSeenTimer: number;
  soldiers: Soldier[];
  initialCount: number;
  aliveCount: number;
  hpRatio: number;
  ghostHpRatio: number; // delayed trailing ghost bar
  inCombat: boolean;
  isCharging: boolean;
  fireEvalTimer: number;
  fireHolding: boolean;
  stationaryTime: number;
}

export interface Fortification {
  id: number;
  team: Team;
  type: FortificationType;
  x: number;
  z: number;
  facing: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
}

export interface Projectile {
  id: number;
  team: Team;
  sourceRegimentId: number;
  type: 'arrow' | 'javelin';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  sourceElevation: number;
  flightAge: number;
  canFriendlyFire: boolean;
  alive: boolean;
  stuckTimer: number; // sticks in ground briefly before fading
}

export type CombatEventKind =
  | 'horn'
  | 'rally'
  | 'sync_horn'
  | 'messenger'
  | 'commander_fall'
  | 'friendly_fire'
  | 'rout'
  | 'initiative'
  | 'clash'
  | 'charge_impact'
  | 'volley_arrow'
  | 'volley_javelin'
  | 'kill'
  | 'stake_hit'
  | 'place'
  | 'order'
  | 'victory'
  | 'defeat';

export interface CombatEvent {
  kind: CombatEventKind;
  x: number;
  y: number;
  z: number;
  intensity: number;
}

export interface StageConfig {
  id: number;
  name: string;
  subtitle: string;
  briefing: string;
  weather: WeatherConfig;
  budget: number;
  maxRegiments: number;
  playerStarter: Array<{
    type: UnitType;
    x: number;
    z: number;
    facing: number;
    formation: FormationShape;
  }>;
  playerPreset: Array<{
    type: UnitType;
    x: number;
    z: number;
    facing: number;
    formation: FormationShape;
  }>;
  presetForts: Array<{
    type: FortificationType;
    x: number;
    z: number;
    facing: number;
  }>;
  enemyArmy: Array<{
    type: UnitType;
    x: number;
    z: number;
    facing: number;
    formation: FormationShape;
    aiPolicy: AiPolicy;
  }>;
}

export interface RegimentResultItem {
  slotNumber: number;
  type: UnitType;
  name: string;
  aliveCount: number;
  initialCount: number;
}

export interface BattleSummary {
  victory: boolean;
  stageName: string;
  durationSec: number;
  playerAlive: number;
  playerTotal: number;
  enemyDefeated: number;
  enemyTotal: number;
  flankHits: number;
  friendlyFireHits: number;
  commanderSurvived: boolean;
  stars: 0 | 1 | 2 | 3;
  ratingLabel: string;
  tacticalTip: string;
  regimentResults: RegimentResultItem[];
}

export interface BattleState {
  stageIndex: number;
  phase: BattlePhase;
  gold: number;
  maxGold: number;
  maxRegiments: number;
  elapsedCombatTime: number;
  hitstopTimer: number;
  trauma: number;
  rallyCooldown: number;
  rngState: number;
  weather: WeatherConfig;
  nextId: number;
  selectedRegimentIds: number[];
  regiments: Regiment[];
  fortifications: Fortification[];
  projectiles: Projectile[];
  messengers: MessengerRider[];
  enemyBrain: EnemyCommanderBrain;
  playerCommanderAlive: boolean;
  enemyCommanderAlive: boolean;
  friendlyFireHits: number;
  events: CombatEvent[];
  dispatches: BattleDispatch[];
  flankHits: number;
  outcome: 'ongoing' | 'victory' | 'defeat';
  outcomeDelay: number;
  demoScenarioId: string | null;
}

export interface RegimentHudItem {
  id: number;
  slotNumber: number;
  isCommander: boolean;
  type: UnitType;
  name: string;
  temperament: RegimentTemperament;
  aliveCount: number;
  initialCount: number;
  hpRatio: number;
  ghostHpRatio: number;
  morale: number;
  fatigue: number;
  cohesion: number;
  ammo: number;
  maxAmmo: number;
  fireRiskStatus: FireRiskStatus;
  waitingForSync: boolean;
  isRouting: boolean;
  stance: TacticalStance;
  mindState: RegimentMindState;
  mindReason: string;
  waypointCount: number;
  orderDelay: number;
  pendingMessenger: boolean;
  inForest: boolean;
  underCommanderAura: boolean;
  autoAttack: boolean;
  altMode: boolean;
  formation: FormationShape;
  inCombat: boolean;
  isCharging: boolean;
  selected: boolean;
}

export interface HudSnapshot {
  phase: BattlePhase;
  stageIndex: number;
  stageName: string;
  stageSubtitle: string;
  stageBriefing: string;
  weather: WeatherConfig;
  gold: number;
  maxGold: number;
  playerRegimentCount: number;
  maxRegiments: number;
  fortificationCount: number;
  playerAlive: number;
  playerTotal: number;
  enemyAlive: number;
  enemyTotal: number;
  spottedEnemyAlive: number;
  spottedEnemyCount: number;
  totalEnemyRegiments: number;
  elapsedCombatTime: number;
  rallyCooldown: number;
  activeMessengerCount: number;
  syncWaitingCount: number;
  playerCommander: RegimentHudItem | null;
  playerCommanderAlive: boolean;
  enemyCommanderAlive: boolean;
  dispatches: BattleDispatch[];
  playerRegiments: RegimentHudItem[];
  selectedRegimentIds: number[];
  outcome: 'ongoing' | 'victory' | 'defeat';
}
