import * as THREE from 'three';
import { COMMANDER_AURA_RADIUS } from '../game/realism';
import {
  computeFormationOffsets,
  localToWorldOffset,
} from '../game/simulation';
import {
  DEPLOY_MAX_X,
  DEPLOY_MAX_Z,
  DEPLOY_MIN_X,
  DEPLOY_MIN_Z,
  groundHeightAt,
} from '../game/terrain';
import type {
  BattleState,
  BuildSelection,
  FormationShape,
  Fortification,
  FortificationType,
  Regiment,
  UnitType,
  Waypoint,
} from '../game/types';
import { FORTIFICATION_DEFINITIONS, UNIT_DEFINITIONS } from '../game/units';
import type { ProceduralTextureSet } from './textures';

const MAX_SOLDIERS = 240;
const MAX_HORSES = 64;
const MAX_MESSENGERS = 16;
const MAX_PROJECTILES = 180;
const MAX_PARTICLES = 240;
const MAX_PATH_VERTS = 96;
const MAX_WAYPOINT_BEADS = 120;

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  r: number;
  g: number;
  b: number;
}

export interface HoverPreviewState {
  active: boolean;
  x: number;
  z: number;
  facing: number;
  valid: boolean;
  selection: BuildSelection;
  formation: FormationShape;
}

export interface DragOrderState {
  active: boolean;
  startX: number;
  startZ: number;
  facing: number;
}

export interface RouteDrawState {
  active: boolean;
  points: Waypoint[];
}

export interface ArmyRenderer {
  sync: (
    state: BattleState,
    dt: number,
    elapsed: number,
    hover: HoverPreviewState,
    dragOrder: DragOrderState,
    routeDraw: RouteDrawState,
    isTitle: boolean,
  ) => void;
  dispose: () => void;
}

// Reusable scratch math objects (zero GC in render loop)
const _dummy = new THREE.Object3D();
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _quat = new THREE.Quaternion();
const _col = new THREE.Color();
const _zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

const PLAYER_BASE = new THREE.Color(0x2d5fa3);
const PLAYER_DARK = new THREE.Color(0x1f4173);
const PLAYER_GOLD = new THREE.Color(0xd2a44a);
const ENEMY_BASE = new THREE.Color(0xa6312d);
const ENEMY_DARK = new THREE.Color(0x6e201d);
const ENEMY_IRON = new THREE.Color(0xb8a082);
const WHITE = new THREE.Color(0xffffff);
const FLASH = new THREE.Color(0xfff3d4);

function getTunicColor(team: 'player' | 'enemy', type: UnitType, out: THREE.Color): void {
  if (team === 'player') {
    switch (type) {
      case 'commander':
        out.setHex(0x1b3c78);
        break;
      case 'housecarl':
        out.setHex(0x1d3f75);
        break;
      case 'cavalry':
        out.setHex(0x285696);
        break;
      case 'archer':
        out.setHex(0x3a6452);
        break;
      case 'skirmisher':
        out.setHex(0x3a6b8c);
        break;
      case 'swordsman':
        out.setHex(0x2b579c);
        break;
      default:
        out.copy(PLAYER_BASE);
    }
  } else {
    switch (type) {
      case 'commander':
        out.setHex(0x7d1919);
        break;
      case 'housecarl':
        out.setHex(0x691c1a);
        break;
      case 'cavalry':
        out.setHex(0x942622);
        break;
      case 'archer':
        out.setHex(0x6e3a2a);
        break;
      case 'skirmisher':
        out.setHex(0x8c4227);
        break;
      default:
        out.copy(ENEMY_BASE);
    }
  }
}

export function createArmyRenderer(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
): ArmyRenderer {
  const disposables: Array<{ dispose: () => void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const root = new THREE.Group();
  scene.add(root);

  // --- 1. Multi-Part Composite Soldier InstancedMeshes ---
  // Part A: Armored Tunic / Surcoat Body
  const torsoGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.34, 0.96, 7));
  torsoGeo.translate(0, 0.72, 0);
  const torsoMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.05,
      envMapIntensity: 0.25,
    }),
  );
  const torsoInst = new THREE.InstancedMesh(torsoGeo, torsoMat, MAX_SOLDIERS);

  // Part B: Legs / Boots Base
  const legsGeo = trackGeo(new THREE.CylinderGeometry(0.21, 0.19, 0.44, 6));
  legsGeo.translate(0, 0.22, 0);
  const legsMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x362b23,
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.18,
    }),
  );
  const legsInst = new THREE.InstancedMesh(legsGeo, legsMat, MAX_SOLDIERS);

  // Part C: Head & Steel Helmet / Hood
  const helmGeo = trackGeo(new THREE.SphereGeometry(0.21, 8, 7));
  helmGeo.scale(0.95, 1.12, 1.0);
  helmGeo.translate(0, 1.42, 0);
  const helmMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.82,
      envMapIntensity: 1.0,
    }),
  );
  const helmInst = new THREE.InstancedMesh(helmGeo, helmMat, MAX_SOLDIERS);

  // Part D: Heraldic Kite Shield (left arm, angled forward)
  const shieldGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.74, 0.08));
  shieldGeo.translate(-0.34, 0.86, 0.22);
  const shieldMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.56,
      metalness: 0.24,
    }),
  );
  const shieldInst = new THREE.InstancedMesh(shieldGeo, shieldMat, MAX_SOLDIERS);

  // Part E1: Long Polearms (Spears, Pikes, Cavalry Lances)
  const spearGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.038, 2.55, 5));
  spearGeo.rotateX(Math.PI * 0.34);
  spearGeo.translate(0.32, 1.15, 0.65);
  const spearMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8f7758,
      roughness: 0.6,
      metalness: 0.38,
    }),
  );
  const spearInst = new THREE.InstancedMesh(spearGeo, spearMat, MAX_SOLDIERS);

  // Part E2: Steel Blades (Swords & Axes)
  const bladeGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.96, 0.14));
  bladeGeo.rotateX(Math.PI * 0.18);
  bladeGeo.translate(0.34, 1.08, 0.38);
  const bladeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd8dde4,
      roughness: 0.22,
      metalness: 0.88,
    }),
  );
  const bladeInst = new THREE.InstancedMesh(bladeGeo, bladeMat, MAX_SOLDIERS);

  // Part E3: Curved Longbow
  const bowGeo = trackGeo(new THREE.TorusGeometry(0.46, 0.035, 5, 10, Math.PI * 1.15));
  bowGeo.rotateY(Math.PI * 0.5);
  bowGeo.rotateZ(-Math.PI * 0.55);
  bowGeo.translate(0.28, 1.1, 0.34);
  const bowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7c542e,
      roughness: 0.78,
      metalness: 0.05,
    }),
  );
  const bowInst = new THREE.InstancedMesh(bowGeo, bowMat, MAX_SOLDIERS);

  // Part F: Cavalry Warhorses (composite body + neck/head)
  const horseBodyGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.72, 1.68));
  horseBodyGeo.translate(0, 0.96, 0);
  const horseHeadGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.76, 0.44));
  horseHeadGeo.rotateX(0.35);
  horseHeadGeo.translate(0, 1.48, 0.84);
  const horseLegsGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.72, 1.38));
  horseLegsGeo.translate(0, 0.36, 0);

  const horseMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.76,
      metalness: 0.06,
    }),
  );
  const horseBodyInst = new THREE.InstancedMesh(horseBodyGeo, horseMat, MAX_HORSES);
  const horseHeadInst = new THREE.InstancedMesh(horseHeadGeo, horseMat, MAX_HORSES);
  const horseLegsInst = new THREE.InstancedMesh(horseLegsGeo, legsMat, MAX_HORSES);

  // Part G: Contact Shadow Discs (grounded beneath every soldier)
  const shadowGeo = trackGeo(new THREE.CircleGeometry(0.58, 12));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  const shadowInst = new THREE.InstancedMesh(shadowGeo, shadowMat, MAX_SOLDIERS);

  const allSoldierInsts = [
    torsoInst,
    legsInst,
    helmInst,
    shieldInst,
    spearInst,
    bladeInst,
    bowInst,
    horseBodyInst,
    horseHeadInst,
    horseLegsInst,
    shadowInst,
  ];
  allSoldierInsts.forEach((inst) => {
    inst.frustumCulled = false;
    inst.castShadow = inst !== shadowInst;
    inst.receiveShadow = inst !== shadowInst;
    root.add(inst);
  });

  // --- 2. Projectiles (Arrows & Javelins InstancedMesh) ---
  const projGeo = trackGeo(new THREE.CylinderGeometry(0.024, 0.032, 1.05, 5));
  projGeo.rotateX(Math.PI / 2); // aligned along +Z for lookAt
  const projMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.55,
      metalness: 0.35,
    }),
  );
  const projInst = new THREE.InstancedMesh(projGeo, projMat, MAX_PROJECTILES);
  projInst.frustumCulled = false;
  root.add(projInst);

  // --- 3. Pooled Particle Ring Buffer (Sparks, Dust, Wood Chips) ---
  const partGeo = trackGeo(new THREE.DodecahedronGeometry(0.16, 0));
  const partMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
    }),
  );
  const partInst = new THREE.InstancedMesh(partGeo, partMat, MAX_PARTICLES);
  partInst.frustumCulled = false;
  root.add(partInst);

  const particles: ParticleSlot[] = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
    maxLife: 0.5,
    scale: 1,
    r: 1,
    g: 1,
    b: 1,
  }));
  let particleCursor = 0;

  function spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    scale: number,
    r: number,
    g: number,
    b: number,
  ): void {
    const p = particles[particleCursor];
    particleCursor = (particleCursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = 0;
    p.maxLife = maxLife;
    p.scale = scale;
    p.r = r;
    p.g = g;
    p.b = b;
  }

  // --- 3b. Visible Mounted Order Messengers (Melder) ---
  const courierHorseGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.56, 1.32));
  courierHorseGeo.translate(0, 0.72, 0);
  const courierRiderGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.24, 0.85, 6));
  courierRiderGeo.translate(0, 1.42, 0);
  const courierPennantGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.42, 0.64));
  courierPennantGeo.translate(0.18, 2.35, -0.25);
  const courierMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.62,
      metalness: 0.12,
    }),
  );
  const courierHorseInst = new THREE.InstancedMesh(
    courierHorseGeo,
    courierMat,
    MAX_MESSENGERS,
  );
  const courierRiderInst = new THREE.InstancedMesh(
    courierRiderGeo,
    courierMat,
    MAX_MESSENGERS,
  );
  const courierPennantInst = new THREE.InstancedMesh(
    courierPennantGeo,
    courierMat,
    MAX_MESSENGERS,
  );
  [courierHorseInst, courierRiderInst, courierPennantInst].forEach((inst) => {
    inst.frustumCulled = false;
    inst.castShadow = true;
    root.add(inst);
  });

  // --- 3c. Feldherr Command Aura Ring (static 16m golden perimeter) ---
  const auraRingGeo = trackGeo(
    new THREE.RingGeometry(
      COMMANDER_AURA_RADIUS - 0.24,
      COMMANDER_AURA_RADIUS,
      56,
    ),
  );
  auraRingGeo.rotateX(-Math.PI / 2);
  const auraRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xe6c272,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const commanderAuraRing = new THREE.Mesh(auraRingGeo, auraRingMat);
  commanderAuraRing.visible = false;
  root.add(commanderAuraRing);

  // --- 4. Regiment War Banners & Selection Rings ---
  const bannerPool = new Map<
    number,
    {
      group: THREE.Group;
      cloth: THREE.Mesh;
      ring: THREE.Mesh;
      orderLine: THREE.Line;
      orderRing: THREE.Mesh;
      endArrow: THREE.Mesh;
      ghostRing: THREE.Mesh;
    }
  >();

  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.055, 3.6, 6));
  poleGeo.translate(0, 1.8, 0);
  const finialGeo = trackGeo(new THREE.SphereGeometry(0.16, 8, 6));
  const poleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c4128, roughness: 0.82 }),
  );
  const goldTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe8c15d,
      roughness: 0.3,
      metalness: 0.8,
    }),
  );
  const clothGeo = trackGeo(new THREE.PlaneGeometry(1.35, 0.78));
  clothGeo.translate(0.68, 0, 0);
  const playerBannerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a61b0,
      roughness: 0.72,
      side: THREE.DoubleSide,
    }),
  );
  const playerCommanderBannerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9a844,
      roughness: 0.56,
      metalness: 0.18,
      side: THREE.DoubleSide,
    }),
  );
  const enemyBannerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb3322c,
      roughness: 0.72,
      side: THREE.DoubleSide,
    }),
  );
  const enemyCommanderBannerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb34a2e,
      roughness: 0.58,
      metalness: 0.16,
      side: THREE.DoubleSide,
    }),
  );
  const selRingGeo = trackGeo(new THREE.RingGeometry(2.6, 2.95, 28));
  selRingGeo.rotateX(-Math.PI / 2);
  const selRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xe6b95c,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const ghostRingGeo = trackGeo(new THREE.RingGeometry(1.85, 2.25, 24));
  ghostRingGeo.rotateX(-Math.PI / 2);
  const ghostRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xd97062,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const orderRingGeo = trackGeo(new THREE.RingGeometry(1.05, 1.38, 20));
  orderRingGeo.rotateX(-Math.PI / 2);
  const endArrowGeo = trackGeo(new THREE.ConeGeometry(0.42, 1.05, 4));
  endArrowGeo.rotateX(Math.PI / 2);
  const orderLineSelectedMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0xf4d075,
      transparent: true,
      opacity: 0.92,
    }),
  );
  const orderLineSyncMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0xffdf70,
      transparent: true,
      opacity: 0.96,
    }),
  );
  const orderLineMutedMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0xc29e53,
      transparent: true,
      opacity: 0.42,
    }),
  );
  const orderLineAutonomyMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0xf07846,
      transparent: true,
      opacity: 0.88,
    }),
  );
  const orderLineEvadeMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0x62c8d8,
      transparent: true,
      opacity: 0.85,
    }),
  );

  // Waypoint marker beads along queued routes & live route stroke
  const beadGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.4, 0.14, 8));
  const beadMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  const waypointBeadInst = new THREE.InstancedMesh(
    beadGeo,
    beadMat,
    MAX_WAYPOINT_BEADS,
  );
  waypointBeadInst.frustumCulled = false;
  root.add(waypointBeadInst);

  // Live freehand route preview polyline
  const routePreviewPositions = new Float32Array(MAX_PATH_VERTS * 3);
  const routePreviewGeo = trackGeo(new THREE.BufferGeometry());
  routePreviewGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(routePreviewPositions, 3),
  );
  routePreviewGeo.setDrawRange(0, 0);
  const routePreviewMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0xffe494,
      transparent: true,
      opacity: 0.96,
    }),
  );
  const routePreviewLine = new THREE.Line(routePreviewGeo, routePreviewMat);
  routePreviewLine.frustumCulled = false;
  routePreviewLine.visible = false;
  root.add(routePreviewLine);

  function fillTerrainPolyline(
    geo: THREE.BufferGeometry,
    points: Waypoint[],
    yOffset = 0.26,
  ): number {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    let count = 0;
    if (points.length < 2) {
      geo.setDrawRange(0, 0);
      return 0;
    }
    for (let i = 0; i < points.length - 1 && count < MAX_PATH_VERTS; i++) {
      const a = points[i];
      const b = points[i + 1];
      const segDist = Math.hypot(b.x - a.x, b.z - a.z);
      const subSteps = Math.max(1, Math.min(6, Math.ceil(segDist / 3.5)));
      const startK = i === 0 ? 0 : 1;
      for (let k = startK; k <= subSteps && count < MAX_PATH_VERTS; k++) {
        const t = k / subSteps;
        const px = a.x + (b.x - a.x) * t;
        const pz = a.z + (b.z - a.z) * t;
        pos.setXYZ(count++, px, groundHeightAt(px, pz) + yOffset, pz);
      }
    }
    pos.needsUpdate = true;
    geo.setDrawRange(0, count);
    return count;
  }

  function ensureRegimentDecor(reg: Regiment) {
    let entry = bannerPool.get(reg.id);
    if (entry) return entry;

    const group = new THREE.Group();
    const pole = new THREE.Mesh(poleGeo, poleMat);
    if (reg.isCommander) {
      pole.scale.set(1.2, 1.35, 1.2);
      const finial = new THREE.Mesh(finialGeo, goldTrimMat);
      finial.position.set(0, 4.95, 0);
      group.add(finial);
    }
    group.add(pole);
    const clothMat = reg.isCommander
      ? reg.team === 'player'
        ? playerCommanderBannerMat
        : enemyCommanderBannerMat
      : reg.team === 'player'
        ? playerBannerMat
        : enemyBannerMat;
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    if (reg.isCommander) {
      cloth.scale.set(1.32, 1.32, 1);
      cloth.position.set(0, 4.25, 0);
    } else {
      cloth.position.set(0, 3.18, 0);
    }
    group.add(cloth);
    root.add(group);

    const ring = new THREE.Mesh(selRingGeo, selRingMat);
    ring.visible = false;
    root.add(ring);

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(MAX_PATH_VERTS * 3), 3),
    );
    lineGeo.setDrawRange(0, 0);
    const orderLine = new THREE.Line(lineGeo, orderLineSelectedMat);
    orderLine.frustumCulled = false;
    orderLine.visible = false;
    root.add(orderLine);

    const orderRing = new THREE.Mesh(orderRingGeo, selRingMat);
    orderRing.visible = false;
    root.add(orderRing);

    const endArrow = new THREE.Mesh(endArrowGeo, selRingMat);
    endArrow.visible = false;
    root.add(endArrow);

    const ghostRing = new THREE.Mesh(ghostRingGeo, ghostRingMat);
    ghostRing.visible = false;
    root.add(ghostRing);

    entry = { group, cloth, ring, orderLine, orderRing, endArrow, ghostRing };
    bannerPool.set(reg.id, entry);
    return entry;
  }

  // --- 5. Bauphase Fortification 3D Groups (Composite Stakes & Barricades) ---
  const fortMeshes = new Map<number, THREE.Group>();
  const fortWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.woodMap,
      bumpMap: textures.woodBumpMap,
      bumpScale: 0.14,
      roughness: 0.85,
      metalness: 0.06,
    }),
  );
  const fortIronMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b3d40,
      roughness: 0.35,
      metalness: 0.8,
    }),
  );
  const stakeGeo = trackGeo(new THREE.ConeGeometry(0.11, 1.95, 6));
  const beamGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.2, 6.0, 7));
  beamGeo.rotateZ(Math.PI / 2);
  const logGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.25, 6.4, 7));
  logGeo.rotateZ(Math.PI / 2);
  const braceGeo = trackGeo(new THREE.BoxGeometry(0.22, 1.45, 0.22));

  function buildFortGroup(fort: Fortification): THREE.Group {
    const g = new THREE.Group();
    if (fort.type === 'stakes') {
      // Heavy horizontal crossbeam + 8 forward-angled sharpened pikes + iron tips
      const beam = new THREE.Mesh(beamGeo, fortWoodMat);
      beam.position.y = 0.48;
      beam.castShadow = true;
      g.add(beam);

      for (let i = 0; i < 8; i++) {
        const ox = -2.6 + (i / 7) * 5.2;
        const spike = new THREE.Mesh(stakeGeo, fortWoodMat);
        spike.position.set(ox, 0.78, 0.35);
        spike.rotation.x = 0.72;
        spike.castShadow = true;
        g.add(spike);

        const backLeg = new THREE.Mesh(stakeGeo, fortWoodMat);
        backLeg.scale.set(0.85, 0.72, 0.85);
        backLeg.position.set(ox, 0.5, -0.35);
        backLeg.rotation.x = -0.68;
        g.add(backLeg);
      }
    } else {
      // Barricade: 3 stacked timber logs + rear diagonal braces + iron bands
      for (let r = 0; r < 3; r++) {
        const log = new THREE.Mesh(logGeo, fortWoodMat);
        log.position.set(0, 0.26 + r * 0.44, 0);
        log.castShadow = true;
        log.receiveShadow = true;
        g.add(log);
      }
      [-2.3, 0, 2.3].forEach((ox) => {
        const brace = new THREE.Mesh(braceGeo, fortWoodMat);
        brace.position.set(ox, 0.68, -0.45);
        brace.rotation.x = 0.45;
        brace.castShadow = true;
        g.add(brace);

        const strap = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.18, 1.38, 0.56)),
          fortIronMat,
        );
        strap.position.set(ox, 0.7, 0);
        g.add(strap);
      });
    }
    return g;
  }

  // --- 6. Bauphase Deployment Zone Terrain-Conforming Border ---
  const deployPts: THREE.Vector3[] = [];
  const stepX = 2.0;
  const stepZ = 2.0;
  for (let x = DEPLOY_MIN_X; x <= DEPLOY_MAX_X; x += stepX) {
    deployPts.push(new THREE.Vector3(x, groundHeightAt(x, DEPLOY_MIN_Z) + 0.14, DEPLOY_MIN_Z));
  }
  for (let z = DEPLOY_MIN_Z; z <= DEPLOY_MAX_Z; z += stepZ) {
    deployPts.push(new THREE.Vector3(DEPLOY_MAX_X, groundHeightAt(DEPLOY_MAX_X, z) + 0.14, z));
  }
  for (let x = DEPLOY_MAX_X; x >= DEPLOY_MIN_X; x -= stepX) {
    deployPts.push(new THREE.Vector3(x, groundHeightAt(x, DEPLOY_MAX_Z) + 0.14, DEPLOY_MAX_Z));
  }
  for (let z = DEPLOY_MAX_Z; z >= DEPLOY_MIN_Z; z -= stepZ) {
    deployPts.push(new THREE.Vector3(DEPLOY_MIN_X, groundHeightAt(DEPLOY_MIN_X, z) + 0.14, z));
  }
  deployPts.push(deployPts[0].clone());

  const deployLineGeo = trackGeo(new THREE.BufferGeometry().setFromPoints(deployPts));
  const deployLineMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0x6dd69c,
      transparent: true,
      opacity: 0.75,
    }),
  );
  const deployBorder = new THREE.Line(deployLineGeo, deployLineMat);
  root.add(deployBorder);

  // --- 7. Hover Placement Preview & Right-Drag Formation Ghost ---
  const ghostDotGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.36, 0.14, 8));
  const ghostValidMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x72e0a5,
      transparent: true,
      opacity: 0.65,
    }),
  );
  const ghostInvalidMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xe05248,
      transparent: true,
      opacity: 0.65,
    }),
  );
  const ghostInst = new THREE.InstancedMesh(ghostDotGeo, ghostValidMat, 24);
  ghostInst.frustumCulled = false;
  root.add(ghostInst);

  // Facing direction chevron arrow for placement / right-drag order / route end
  const arrowGeo = trackGeo(new THREE.ConeGeometry(0.55, 1.4, 4));
  arrowGeo.rotateX(Math.PI / 2);
  const arrowMesh = new THREE.Mesh(arrowGeo, ghostValidMat);
  arrowMesh.visible = false;
  root.add(arrowMesh);

  const _pathScratch: Waypoint[] = [];

  return {
    sync: (state, dt, elapsed, hover, dragOrder, routeDraw, isTitle) => {
      // Spawn particles from combat events
      for (const ev of state.events) {
        if (ev.kind === 'clash') {
          for (let k = 0; k < 4; k++) {
            spawnParticle(
              ev.x,
              ev.y + 1.1,
              ev.z,
              (Math.random() - 0.5) * 4.5,
              1.6 + Math.random() * 2.5,
              (Math.random() - 0.5) * 4.5,
              0.28 + Math.random() * 0.14,
              0.55,
              1.0,
              0.85,
              0.42,
            );
          }
        } else if (ev.kind === 'charge_impact') {
          for (let k = 0; k < 18; k++) {
            const ang = (k / 18) * Math.PI * 2;
            const spd = 2.8 + Math.random() * 4.5;
            spawnParticle(
              ev.x,
              ev.y + 0.65,
              ev.z,
              Math.cos(ang) * spd,
              1.4 + Math.random() * 3.0,
              Math.sin(ang) * spd,
              0.45 + Math.random() * 0.25,
              1.1,
              0.82,
              0.74,
              0.56,
            );
          }
        } else if (ev.kind === 'rally') {
          for (let k = 0; k < 18; k++) {
            const ang = (k / 18) * Math.PI * 2;
            const rad = 1.4 + Math.random() * 2.2;
            spawnParticle(
              ev.x + Math.cos(ang) * rad,
              ev.y + 0.8,
              ev.z + Math.sin(ang) * rad,
              Math.cos(ang) * 1.6,
              3.4 + Math.random() * 2.4,
              Math.sin(ang) * 1.6,
              0.68 + Math.random() * 0.24,
              0.92,
              0.98,
              0.82,
              0.34,
            );
          }
        } else if (ev.kind === 'rout') {
          for (let k = 0; k < 10; k++) {
            spawnParticle(
              ev.x + (Math.random() - 0.5) * 2.4,
              ev.y + 1.0,
              ev.z + (Math.random() - 0.5) * 2.4,
              (Math.random() - 0.5) * 2.6,
              1.8 + Math.random() * 1.4,
              (Math.random() - 0.5) * 2.6,
              0.52,
              0.78,
              0.86,
              0.32,
              0.24,
            );
          }
        } else if (ev.kind === 'stake_hit') {
          for (let k = 0; k < 10; k++) {
            spawnParticle(
              ev.x,
              ev.y + 0.8,
              ev.z,
              (Math.random() - 0.5) * 5,
              2.2 + Math.random() * 2.5,
              (Math.random() - 0.5) * 5,
              0.42,
              0.8,
              0.68,
              0.48,
              0.28,
            );
          }
        } else if (ev.kind === 'sync_horn') {
          for (let k = 0; k < 20; k++) {
            const ang = (k / 20) * Math.PI * 2;
            spawnParticle(
              ev.x + Math.cos(ang) * 1.8,
              ev.y + 1.0,
              ev.z + Math.sin(ang) * 1.8,
              Math.cos(ang) * 3.8,
              2.6 + Math.random() * 1.6,
              Math.sin(ang) * 3.8,
              0.62,
              0.9,
              1.0,
              0.88,
              0.42,
            );
          }
        } else if (ev.kind === 'commander_fall') {
          for (let k = 0; k < 22; k++) {
            const ang = (k / 22) * Math.PI * 2;
            const spd = 2.2 + Math.random() * 3.8;
            spawnParticle(
              ev.x,
              ev.y + 1.2,
              ev.z,
              Math.cos(ang) * spd,
              2.4 + Math.random() * 2.8,
              Math.sin(ang) * spd,
              0.72,
              1.05,
              0.92,
              0.28,
              0.22,
            );
          }
        } else if (ev.kind === 'friendly_fire') {
          for (let k = 0; k < 5; k++) {
            spawnParticle(
              ev.x,
              ev.y + 1.1,
              ev.z,
              (Math.random() - 0.5) * 3.0,
              1.5 + Math.random() * 1.6,
              (Math.random() - 0.5) * 3.0,
              0.38,
              0.62,
              0.95,
              0.55,
              0.2,
            );
          }
        } else if (ev.kind === 'kill') {
          for (let k = 0; k < 8; k++) {
            spawnParticle(
              ev.x,
              ev.y + 0.9,
              ev.z,
              (Math.random() - 0.5) * 3.6,
              1.2 + Math.random() * 2.0,
              (Math.random() - 0.5) * 3.6,
              0.42,
              0.72,
              0.62,
              0.15,
              0.12,
            );
          }
        }
      }

      // Toggle deployment zone border visibility (Bauphase only, hidden on Title screen)
      deployBorder.visible = !isTitle && state.phase === 'build';

      // Wind direction for banner animation
      const windAngle = Math.atan2(state.weather.windX, state.weather.windZ);
      const windMag = state.weather.windSpeed;
      const windFreq = 2.6 + windMag * 0.5;
      const windAmp = 0.16 + Math.min(0.24, windMag * 0.04);

      // Update player Feldherr-Leibgarde Aura Ring
      const playerCmd = state.regiments.find(
        (r) => r.team === 'player' && r.isCommander && r.aliveCount > 0,
      );
      if (!isTitle && playerCmd) {
        commanderAuraRing.visible = true;
        commanderAuraRing.position.set(
          playerCmd.x,
          groundHeightAt(playerCmd.x, playerCmd.z) + 0.12,
          playerCmd.z,
        );
      } else {
        commanderAuraRing.visible = false;
      }

      // Sync soldiers across instanced pools
      let sIdx = 0;
      let hIdx = 0;
      let beadIdx = 0;
      const activeRegIds = new Set<number>();

      for (const reg of state.regiments) {
        const def = UNIT_DEFINITIONS[reg.type];
        activeRegIds.add(reg.id);
        const decor = ensureRegimentDecor(reg);
        const isSelected = !isTitle && state.selectedRegimentIds.includes(reg.id);

        // Fog of War check for enemy regiments
        const hiddenByFog =
          !isTitle &&
          state.weather.fogOfWar &&
          reg.team === 'enemy' &&
          !reg.spottedByPlayer;

        if (hiddenByFog) {
          decor.group.visible = false;
          decor.ring.visible = false;
          decor.orderLine.visible = false;
          decor.orderRing.visible = false;
          decor.endArrow.visible = false;
          if (
            reg.aliveCount > 0 &&
            reg.lastSeenTimer > 0 &&
            reg.lastKnownX !== null &&
            reg.lastKnownZ !== null
          ) {
            decor.ghostRing.visible = true;
            decor.ghostRing.position.set(
              reg.lastKnownX,
              groundHeightAt(reg.lastKnownX, reg.lastKnownZ) + 0.12,
              reg.lastKnownZ,
            );
          } else {
            decor.ghostRing.visible = false;
          }
          continue;
        }
        decor.ghostRing.visible = false;

        // Update regiment war banner & selection ring
        if (reg.aliveCount > 0) {
          const regY = groundHeightAt(reg.x, reg.z);
          decor.group.visible = true;
          decor.group.position.set(reg.x, regY, reg.z);
          decor.cloth.rotation.y =
            windAngle + Math.sin(elapsed * windFreq + reg.id) * windAmp;

          decor.ring.visible = isSelected;
          if (isSelected) {
            decor.ring.position.set(reg.x, regY + 0.08, reg.z);
          }

          // Multi-waypoint & tactical order path for player regiments in combat
          const distToOrder = Math.hypot(reg.targetX - reg.x, reg.targetZ - reg.z);
          const hasWaypoints = reg.waypoints.length > 0;
          const hasAutonomousMove =
            reg.mindState === 'eager_pursuit' ||
            reg.mindState === 'skirmish_evade' ||
            reg.mindState === 'flank_rescue' ||
            reg.mindState === 'routing';
          const showPath =
            !isTitle &&
            state.phase === 'combat' &&
            reg.team === 'player' &&
            (hasWaypoints ||
              reg.waitingForSync ||
              ((isSelected || hasAutonomousMove) && distToOrder > 1.8));

          if (showPath) {
            _pathScratch.length = 0;
            _pathScratch.push({ x: reg.x, z: reg.z });
            if (hasWaypoints) {
              for (const wp of reg.waypoints) {
                _pathScratch.push(wp);
              }
            } else {
              _pathScratch.push({ x: reg.targetX, z: reg.targetZ });
            }

            if (reg.waitingForSync) {
              decor.orderLine.material = orderLineSyncMat;
            } else if (
              reg.mindState === 'eager_pursuit' ||
              reg.mindState === 'routing'
            ) {
              decor.orderLine.material = orderLineAutonomyMat;
            } else if (
              reg.mindState === 'skirmish_evade' ||
              reg.mindState === 'bracing' ||
              reg.mindState === 'flank_rescue'
            ) {
              decor.orderLine.material = orderLineEvadeMat;
            } else {
              decor.orderLine.material = isSelected
                ? orderLineSelectedMat
                : orderLineMutedMat;
            }

            const vCount = fillTerrainPolyline(
              decor.orderLine.geometry,
              _pathScratch,
              isSelected || reg.waitingForSync ? 0.28 : 0.2,
            );
            decor.orderLine.visible = vCount >= 2;

            const endPt = _pathScratch[_pathScratch.length - 1];
            const endY = groundHeightAt(endPt.x, endPt.z);
            decor.orderRing.visible = isSelected || hasWaypoints || reg.waitingForSync;
            decor.orderRing.position.set(endPt.x, endY + 0.11, endPt.z);
            decor.orderRing.scale.setScalar(
              isSelected || reg.waitingForSync ? 1.05 : 0.72,
            );

            // Show end-facing arrow at end of queued route or sync-wait target
            if (
              (isSelected || reg.waitingForSync) &&
              reg.finalFacing !== null &&
              _pathScratch.length >= 2
            ) {
              const fwd = localToWorldOffset(0, 1.55, reg.finalFacing);
              decor.endArrow.visible = true;
              decor.endArrow.position.set(
                endPt.x + fwd.dx,
                groundHeightAt(endPt.x + fwd.dx, endPt.z + fwd.dz) + 0.34,
                endPt.z + fwd.dz,
              );
              decor.endArrow.rotation.set(0, reg.finalFacing, 0);
            } else {
              decor.endArrow.visible = false;
            }

            // Render waypoint beads along queued path
            if (hasWaypoints) {
              const beadColorHex = reg.waitingForSync
                ? 0xffe478
                : reg.mindState === 'eager_pursuit' || reg.mindState === 'routing'
                  ? 0xf07846
                  : isSelected
                    ? 0xf6d87e
                    : 0xb8964e;
              _col.setHex(beadColorHex);
              for (let wi = 0; wi < reg.waypoints.length && beadIdx < MAX_WAYPOINT_BEADS; wi++) {
                const wp = reg.waypoints[wi];
                const isFinal = wi === reg.waypoints.length - 1;
                _dummy.position.set(wp.x, groundHeightAt(wp.x, wp.z) + 0.14, wp.z);
                _dummy.rotation.set(0, 0, 0);
                _dummy.scale.setScalar(
                  isFinal ? (isSelected ? 1.25 : 0.9) : isSelected ? 0.85 : 0.62,
                );
                _dummy.updateMatrix();
                waypointBeadInst.setMatrixAt(beadIdx, _dummy.matrix);
                waypointBeadInst.setColorAt(beadIdx, _col);
                beadIdx++;
              }
            }
          } else {
            decor.orderLine.visible = false;
            decor.orderRing.visible = false;
            decor.endArrow.visible = false;
          }
        } else {
          decor.group.visible = false;
          decor.ring.visible = false;
          decor.orderLine.visible = false;
          decor.orderRing.visible = false;
          decor.endArrow.visible = false;
        }

        const isSpearClass = reg.type === 'spearman' || reg.type === 'skirmisher' || reg.type === 'cavalry';
        const isBowClass = reg.type === 'archer' && !reg.altMode;
        const isBladeClass =
          reg.type === 'swordsman' ||
          reg.type === 'housecarl' ||
          reg.type === 'infantry' ||
          reg.type === 'commander' ||
          (reg.type === 'archer' && reg.altMode);

        for (const s of reg.soldiers) {
          if (sIdx >= MAX_SOLDIERS) break;
          const sy = groundHeightAt(s.x, s.z);
          const isDead = !s.alive;
          const fallT = isDead ? Math.min(1, s.koTimer / 0.45) : 0;
          const bob = !isDead
            ? Math.abs(Math.sin(s.walkPhase)) * (def.isCavalry ? 0.12 : 0.08)
            : 0;
          const riderLift = def.isCavalry ? 0.82 : 0;

          // Dust kicks under galloping cavalry
          if (
            !isDead &&
            def.isCavalry &&
            s.chargeSpeed > 5.0 &&
            Math.random() < dt * 7
          ) {
            spawnParticle(
              s.x,
              sy + 0.15,
              s.z,
              (Math.random() - 0.5) * 1.4,
              0.8 + Math.random() * 0.9,
              (Math.random() - 0.5) * 1.4,
              0.42,
              0.95,
              0.68,
              0.62,
              0.48,
            );
          }

          // Build soldier transform
          _dummy.position.set(
            s.x,
            sy + bob + riderLift * (1 - fallT * 0.85),
            s.z,
          );
          const swingPitch = !isDead ? Math.sin(s.swingAnim * Math.PI) * 0.35 : 0;
          const chargeLean = !isDead && s.chargeSpeed > 4 ? 0.14 : 0;
          _dummy.rotation.set(
            fallT * (Math.PI * 0.47) + swingPitch + chargeLean,
            s.facing,
            fallT * 0.25,
          );
          const bodyScale =
            reg.type === 'commander'
              ? 1.15
              : reg.type === 'housecarl'
                ? 1.12
                : reg.type === 'archer'
                  ? 0.95
                  : 1.0;
          _dummy.scale.set(bodyScale, bodyScale, bodyScale);
          _dummy.updateMatrix();

          torsoInst.setMatrixAt(sIdx, _dummy.matrix);
          legsInst.setMatrixAt(sIdx, def.isCavalry ? _zeroMatrix : _dummy.matrix);
          helmInst.setMatrixAt(sIdx, _dummy.matrix);

          // Shield
          if (def.hasShield && !isDead) {
            shieldInst.setMatrixAt(sIdx, _dummy.matrix);
          } else {
            shieldInst.setMatrixAt(sIdx, _zeroMatrix);
          }

          // Weapon visibility per class
          spearInst.setMatrixAt(sIdx, isSpearClass && !isDead ? _dummy.matrix : _zeroMatrix);
          bladeInst.setMatrixAt(sIdx, isBladeClass && !isDead ? _dummy.matrix : _zeroMatrix);
          bowInst.setMatrixAt(sIdx, isBowClass && !isDead ? _dummy.matrix : _zeroMatrix);

          // Colors + white/gold hit flash
          getTunicColor(reg.team, reg.type, _col);
          if (s.hitFlash > 0.05) {
            _col.lerp(FLASH, s.hitFlash);
          } else if (isDead) {
            _col.multiplyScalar(0.55);
          }
          torsoInst.setColorAt(sIdx, _col);

          // Helmet color (royal gold crown/crest for commander, steel for melee, hood for ranged)
          if (reg.type === 'commander') {
            _col.setHex(reg.team === 'player' ? 0xf2cb5c : 0xdba45a);
          } else if (reg.type === 'archer') {
            _col.setHex(reg.team === 'player' ? 0x3b5848 : 0x5c3426);
          } else if (reg.type === 'housecarl' || reg.type === 'cavalry') {
            _col.setHex(0xd4dae0);
          } else {
            _col.setHex(0xadb5bd);
          }
          if (s.hitFlash > 0.05) _col.lerp(WHITE, s.hitFlash);
          helmInst.setColorAt(sIdx, _col);

          // Shield heraldry color
          if (reg.team === 'player') {
            _col.copy(
              reg.type === 'housecarl' || reg.type === 'commander'
                ? PLAYER_GOLD
                : PLAYER_DARK,
            );
          } else {
            _col.copy(
              reg.type === 'housecarl' || reg.type === 'commander'
                ? ENEMY_IRON
                : ENEMY_DARK,
            );
          }
          if (s.hitFlash > 0.05) _col.lerp(WHITE, s.hitFlash);
          shieldInst.setColorAt(sIdx, _col);

          // Contact shadow grounded flush on terrain
          if (!isDead) {
            _dummy.position.set(s.x, sy + 0.03, s.z);
            _dummy.rotation.set(0, 0, 0);
            _dummy.scale.setScalar(def.isCavalry ? 1.8 : 1.0);
            _dummy.updateMatrix();
            shadowInst.setMatrixAt(sIdx, _dummy.matrix);
          } else {
            shadowInst.setMatrixAt(sIdx, _zeroMatrix);
          }

          // Cavalry horse
          if (def.isCavalry && hIdx < MAX_HORSES) {
            _dummy.position.set(s.x, sy + bob * 0.85, s.z);
            _dummy.rotation.set(fallT * 0.25, s.facing, fallT * (Math.PI * 0.45));
            _dummy.scale.set(1, 1, 1);
            _dummy.updateMatrix();
            horseBodyInst.setMatrixAt(hIdx, _dummy.matrix);
            horseHeadInst.setMatrixAt(hIdx, _dummy.matrix);
            horseLegsInst.setMatrixAt(hIdx, _dummy.matrix);

            // Natural horse coat variation (commander's lead steed is regal white!)
            if (reg.type === 'commander' && s.slotIndex === 0) {
              _col.setHex(0xe8e4dc);
            } else {
              const coat = s.id % 4;
              if (coat === 0) _col.setHex(0x5c3822);
              else if (coat === 1) _col.setHex(0x7a4b2a);
              else if (coat === 2) _col.setHex(0x3a2b24);
              else _col.setHex(0x9a968e);
            }
            if (isDead) _col.multiplyScalar(0.55);
            horseBodyInst.setColorAt(hIdx, _col);
            horseHeadInst.setColorAt(hIdx, _col);
            hIdx++;
          }

          sIdx++;
        }
      }

      // Sync visible mounted Order Messengers (Melder)
      let mIdx = 0;
      const alivePlayerRegs = state.regiments.filter(
        (r) => r.team === 'player' && r.aliveCount > 0,
      );
      for (const msg of state.messengers) {
        if (mIdx >= MAX_MESSENGERS || msg.delivered) continue;
        if (!isTitle && state.weather.fogOfWar && msg.team === 'enemy') {
          const spotted = alivePlayerRegs.some(
            (pr) =>
              Math.hypot(pr.x - msg.x, pr.z - msg.z) <=
              state.weather.visibilityRadius,
          );
          if (!spotted) continue;
        }
        const target = state.regiments.find((r) => r.id === msg.targetRegimentId);
        const heading = target
          ? Math.atan2(target.x - msg.x, target.z - msg.z)
          : Math.atan2(msg.x - msg.fromX, msg.z - msg.fromZ);
        const my = groundHeightAt(msg.x, msg.z);
        const gallopBob = Math.abs(Math.sin(elapsed * 14 + msg.id)) * 0.14;

        _dummy.position.set(msg.x, my + gallopBob, msg.z);
        _dummy.rotation.set(0.08, heading, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        courierHorseInst.setMatrixAt(mIdx, _dummy.matrix);
        courierRiderInst.setMatrixAt(mIdx, _dummy.matrix);
        courierPennantInst.setMatrixAt(mIdx, _dummy.matrix);

        _col.setHex(msg.team === 'player' ? 0x8b6b48 : 0x52392c);
        courierHorseInst.setColorAt(mIdx, _col);
        _col.setHex(msg.team === 'player' ? 0x2a5fa8 : 0x9c2c28);
        courierRiderInst.setColorAt(mIdx, _col);
        _col.setHex(msg.team === 'player' ? 0xf6d56b : 0xf08c72);
        courierPennantInst.setColorAt(mIdx, _col);

        if (dt > 0 && Math.random() < dt * 8) {
          spawnParticle(
            msg.x,
            my + 0.12,
            msg.z,
            (Math.random() - 0.5) * 1.1,
            0.6 + Math.random() * 0.7,
            (Math.random() - 0.5) * 1.1,
            0.35,
            0.65,
            0.72,
            0.65,
            0.52,
          );
        }
        mIdx++;
      }
      for (let i = mIdx; i < MAX_MESSENGERS; i++) {
        courierHorseInst.setMatrixAt(i, _zeroMatrix);
        courierRiderInst.setMatrixAt(i, _zeroMatrix);
        courierPennantInst.setMatrixAt(i, _zeroMatrix);
      }
      [courierHorseInst, courierRiderInst, courierPennantInst].forEach((inst) => {
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      });

      // Clear unused soldier/horse instance slots
      for (let i = sIdx; i < MAX_SOLDIERS; i++) {
        torsoInst.setMatrixAt(i, _zeroMatrix);
        legsInst.setMatrixAt(i, _zeroMatrix);
        helmInst.setMatrixAt(i, _zeroMatrix);
        shieldInst.setMatrixAt(i, _zeroMatrix);
        spearInst.setMatrixAt(i, _zeroMatrix);
        bladeInst.setMatrixAt(i, _zeroMatrix);
        bowInst.setMatrixAt(i, _zeroMatrix);
        shadowInst.setMatrixAt(i, _zeroMatrix);
      }
      for (let i = hIdx; i < MAX_HORSES; i++) {
        horseBodyInst.setMatrixAt(i, _zeroMatrix);
        horseHeadInst.setMatrixAt(i, _zeroMatrix);
        horseLegsInst.setMatrixAt(i, _zeroMatrix);
      }

      allSoldierInsts.forEach((inst) => {
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      });

      // Remove stale banner decors (e.g. after stage reset or refund in Bauphase)
      for (const [id, entry] of bannerPool.entries()) {
        if (!activeRegIds.has(id)) {
          root.remove(entry.group);
          root.remove(entry.ring);
          root.remove(entry.orderLine);
          root.remove(entry.orderRing);
          root.remove(entry.endArrow);
          root.remove(entry.ghostRing);
          entry.orderLine.geometry.dispose();
          bannerPool.delete(id);
        }
      }

      // Sync Fortifications
      const activeFortIds = new Set<number>();
      for (const f of state.fortifications) {
        if (f.destroyed) continue;
        activeFortIds.add(f.id);
        let mesh = fortMeshes.get(f.id);
        if (!mesh) {
          mesh = buildFortGroup(f);
          fortMeshes.set(f.id, mesh);
          root.add(mesh);
        }
        mesh.position.set(f.x, groundHeightAt(f.x, f.z) - 0.04, f.z);
        mesh.rotation.y = f.facing;
      }
      for (const [id, mesh] of fortMeshes.entries()) {
        if (!activeFortIds.has(id)) {
          root.remove(mesh);
          fortMeshes.delete(id);
        }
      }

      // Sync Projectiles (aligned to velocity direction)
      let pIdx = 0;
      for (const proj of state.projectiles) {
        if (pIdx >= MAX_PROJECTILES) break;
        _vecA.set(proj.x, proj.y, proj.z);
        _vecB.set(proj.vx, proj.vy, proj.vz);
        if (_vecB.lengthSq() > 0.01) {
          _vecB.normalize();
          _quat.setFromUnitVectors(_zAxis, _vecB);
        } else {
          _quat.identity();
        }
        _dummy.position.copy(_vecA);
        _dummy.quaternion.copy(_quat);
        const isJavelin = proj.type === 'javelin';
        _dummy.scale.set(
          isJavelin ? 1.5 : 1.0,
          isJavelin ? 1.5 : 1.0,
          isJavelin ? 1.65 : 1.0,
        );
        _dummy.updateMatrix();
        projInst.setMatrixAt(pIdx, _dummy.matrix);
        _col.setHex(
          proj.team === 'player'
            ? isJavelin
              ? 0xd6b87c
              : 0xf4e3b8
            : isJavelin
              ? 0xd97d6c
              : 0xf5c0b0,
        );
        projInst.setColorAt(pIdx, _col);
        pIdx++;
      }
      for (let i = pIdx; i < MAX_PROJECTILES; i++) {
        projInst.setMatrixAt(i, _zeroMatrix);
      }
      projInst.instanceMatrix.needsUpdate = true;
      if (projInst.instanceColor) projInst.instanceColor.needsUpdate = true;

      // Step & Sync Pooled Particles
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const pt = particles[i];
        if (!pt.active) {
          partInst.setMatrixAt(i, _zeroMatrix);
          continue;
        }
        pt.life += dt;
        if (pt.life >= pt.maxLife) {
          pt.active = false;
          partInst.setMatrixAt(i, _zeroMatrix);
          continue;
        }
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.z += pt.vz * dt;
        pt.vy -= 9.5 * dt;
        const t = 1 - pt.life / pt.maxLife;
        _dummy.position.set(pt.x, pt.y, pt.z);
        _dummy.rotation.set(pt.life * 4, pt.life * 3, 0);
        _dummy.scale.setScalar(pt.scale * t);
        _dummy.updateMatrix();
        partInst.setMatrixAt(i, _dummy.matrix);
        _col.setRGB(pt.r, pt.g, pt.b);
        partInst.setColorAt(i, _col);
      }
      partInst.instanceMatrix.needsUpdate = true;
      if (partInst.instanceColor) partInst.instanceColor.needsUpdate = true;

      // Sync live freehand route drawing preview (Route tool)
      if (
        !isTitle &&
        state.phase === 'combat' &&
        routeDraw.active &&
        routeDraw.points.length >= 2
      ) {
        const previewCount = fillTerrainPolyline(
          routePreviewGeo,
          routeDraw.points,
          0.34,
        );
        routePreviewLine.visible = previewCount >= 2;
        _col.setHex(0xffe99a);
        const step = Math.max(1, Math.floor(routeDraw.points.length / 18));
        for (
          let ri = 0;
          ri < routeDraw.points.length && beadIdx < MAX_WAYPOINT_BEADS;
          ri += step
        ) {
          const pt = routeDraw.points[ri];
          _dummy.position.set(pt.x, groundHeightAt(pt.x, pt.z) + 0.18, pt.z);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.setScalar(ri === routeDraw.points.length - 1 ? 1.35 : 0.95);
          _dummy.updateMatrix();
          waypointBeadInst.setMatrixAt(beadIdx, _dummy.matrix);
          waypointBeadInst.setColorAt(beadIdx, _col);
          beadIdx++;
        }
      } else {
        routePreviewLine.visible = false;
      }

      // Flush unused waypoint bead slots
      for (let i = beadIdx; i < MAX_WAYPOINT_BEADS; i++) {
        waypointBeadInst.setMatrixAt(i, _zeroMatrix);
      }
      waypointBeadInst.instanceMatrix.needsUpdate = true;
      if (waypointBeadInst.instanceColor) {
        waypointBeadInst.instanceColor.needsUpdate = true;
      }

      // Sync Bauphase Hover Ghost, Live Route End Chevron, or Combat Right-Click-Drag Formation Ghost
      let gCount = 0;
      arrowMesh.visible = false;

      if (
        !isTitle &&
        state.phase === 'build' &&
        hover.active &&
        (hover.selection.kind === 'unit' || hover.selection.kind === 'fort')
      ) {
        const mat = hover.valid ? ghostValidMat : ghostInvalidMat;
        ghostInst.material = mat;
        arrowMesh.material = mat;

        if (hover.selection.kind === 'unit') {
          const def = UNIT_DEFINITIONS[hover.selection.type];
          const slots = computeFormationOffsets(def.count, hover.formation, def.spacing);
          slots.forEach((slot) => {
            if (gCount >= 24) return;
            const off = localToWorldOffset(slot.right, slot.forward, hover.facing);
            const gx = hover.x + off.dx;
            const gz = hover.z + off.dz;
            _dummy.position.set(gx, groundHeightAt(gx, gz) + 0.16, gz);
            _dummy.rotation.set(0, hover.facing, 0);
            _dummy.scale.setScalar(def.isCavalry ? 1.45 : 1.0);
            _dummy.updateMatrix();
            ghostInst.setMatrixAt(gCount++, _dummy.matrix);
          });
        } else if (hover.selection.kind === 'fort') {
          const fDef = FORTIFICATION_DEFINITIONS[hover.selection.type as FortificationType];
          for (let i = 0; i < 6; i++) {
            const right = ((i / 5) - 0.5) * fDef.width;
            const off = localToWorldOffset(right, 0, hover.facing);
            const gx = hover.x + off.dx;
            const gz = hover.z + off.dz;
            _dummy.position.set(gx, groundHeightAt(gx, gz) + 0.16, gz);
            _dummy.rotation.set(0, hover.facing, 0);
            _dummy.scale.set(1.2, 1.2, 1.2);
            _dummy.updateMatrix();
            ghostInst.setMatrixAt(gCount++, _dummy.matrix);
          }
        }

        const fwdOff = localToWorldOffset(0, 3.2, hover.facing);
        const ax = hover.x + fwdOff.dx;
        const az = hover.z + fwdOff.dz;
        arrowMesh.position.set(ax, groundHeightAt(ax, az) + 0.3, az);
        arrowMesh.rotation.set(0, hover.facing, 0);
        arrowMesh.visible = true;
      } else if (
        !isTitle &&
        state.phase === 'combat' &&
        routeDraw.active &&
        routeDraw.points.length >= 2
      ) {
        const prev = routeDraw.points[routeDraw.points.length - 2];
        const end = routeDraw.points[routeDraw.points.length - 1];
        const endFacing = Math.atan2(end.x - prev.x, end.z - prev.z);
        arrowMesh.material = ghostValidMat;
        arrowMesh.position.set(end.x, groundHeightAt(end.x, end.z) + 0.42, end.z);
        arrowMesh.rotation.set(0, endFacing, 0);
        arrowMesh.visible = true;
      } else if (state.phase === 'combat' && dragOrder.active) {
        ghostInst.material = ghostValidMat;
        arrowMesh.material = ghostValidMat;
        const selected = state.regiments.filter(
          (r) =>
            r.team === 'player' &&
            state.selectedRegimentIds.includes(r.id) &&
            r.aliveCount > 0,
        );
        selected.forEach((reg, idx) => {
          const spread = (idx - (selected.length - 1) / 2) * 7.2;
          const off = localToWorldOffset(spread, 0, dragOrder.facing);
          const cx = dragOrder.startX + off.dx;
          const cz = dragOrder.startZ + off.dz;
          for (let k = -2; k <= 2; k++) {
            if (gCount >= 24) break;
            const sub = localToWorldOffset(k * 1.15, 0, dragOrder.facing);
            const gx = cx + sub.dx;
            const gz = cz + sub.dz;
            _dummy.position.set(gx, groundHeightAt(gx, gz) + 0.18, gz);
            _dummy.rotation.set(0, dragOrder.facing, 0);
            _dummy.scale.setScalar(1.0);
            _dummy.updateMatrix();
            ghostInst.setMatrixAt(gCount++, _dummy.matrix);
          }
        });
        const fwdOff = localToWorldOffset(0, 3.0, dragOrder.facing);
        const ax = dragOrder.startX + fwdOff.dx;
        const az = dragOrder.startZ + fwdOff.dz;
        arrowMesh.position.set(ax, groundHeightAt(ax, az) + 0.35, az);
        arrowMesh.rotation.set(0, dragOrder.facing, 0);
        arrowMesh.visible = true;
      }

      for (let i = gCount; i < 24; i++) {
        ghostInst.setMatrixAt(i, _zeroMatrix);
      }
      ghostInst.instanceMatrix.needsUpdate = true;

      // Clear per-tick events after rendering & audio have processed them
      // (Note: BattleViewport consumes audio before clearing)
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
      bannerPool.forEach((entry) => entry.orderLine.geometry.dispose());
      bannerPool.clear();
      fortMeshes.clear();
      scene.remove(root);
    },
  };
}
