import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { battleAudio } from '../game/audio';
import {
  appendWaypointOrder,
  findFortificationAtPoint,
  findRegimentAtPoint,
  getPlayerRegiments,
  issueAttackOrder,
  issueCoordinatedRouteOrder,
  issueMoveOrder,
  issueWaypointPathOrder,
  movePlacedFortification,
  movePlacedRegiment,
  placeFortification,
  placePlayerRegiment,
  removeFortification,
  removePlayerRegiment,
  stepBattleSimulation,
} from '../game/simulation';
import { getMoraleTier } from '../game/tactics';
import {
  groundHeightAt,
  isInDeploymentZone,
  PLAYABLE_HALF_X,
  PLAYABLE_HALF_Z,
} from '../game/terrain';
import {
  computeGroundPanScale,
  computeTwoFingerDelta,
  computeTwoFingerYawDelta,
  resolveMobileTapAction,
  type TouchPoint,
} from '../game/touchGestures';
import type {
  AppScreen,
  BattleState,
  BuildSelection,
  CombatToolMode,
  ControlMode,
  FormationShape,
  SimSpeed,
} from '../game/types';
import { UNIT_DEFINITIONS } from '../game/units';
import {
  createArmyRenderer,
  type DragOrderState,
  type HoverPreviewState,
  type RouteDrawState,
} from './armyRenderer';
import { buildRealisticLandscape } from './landscape';
import { createProceduralTextures } from './textures';

import type { TutorialActionEvent } from '../game/tutorial';

export interface ViewportCallbacks {
  onHudTick: () => void;
  onFeedback: (msg: string) => void;
  onOutcomeReady: (victory: boolean) => void;
  onTutorialAction?: (action: TutorialActionEvent) => void;
  onResetCombatTool?: () => void;
}

export interface CameraActionHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  rotateLeft: () => void;
  rotateRight: () => void;
  resetView: () => void;
}

interface BattleViewportProps {
  battleRef: React.MutableRefObject<BattleState>;
  screen: AppScreen;
  controlMode: ControlMode;
  combatTool: CombatToolMode;
  waitForSync?: boolean;
  buildSelection: BuildSelection;
  buildFormation: FormationShape;
  buildFacing: number;
  simSpeed: SimSpeed;
  cameraHandleRef: React.MutableRefObject<CameraActionHandle | null>;
  callbacks: ViewportCallbacks;
}

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function BattleViewport({
  battleRef,
  screen,
  controlMode,
  combatTool,
  waitForSync = false,
  buildSelection,
  buildFormation,
  buildFacing,
  simSpeed,
  cameraHandleRef,
  callbacks,
}: BattleViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const bannerLayerRef = useRef<HTMLDivElement | null>(null);
  const dragSvgRef = useRef<SVGSVGElement | null>(null);
  const dragLineRef = useRef<SVGLineElement | null>(null);
  const dragRingRef = useRef<SVGCircleElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  // Store changing React props in refs so WebGLRenderer mounts exactly once
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const controlModeRef = useRef(controlMode);
  controlModeRef.current = controlMode;
  const combatToolRef = useRef(combatTool);
  combatToolRef.current = combatTool;
  const waitForSyncRef = useRef(waitForSync);
  waitForSyncRef.current = waitForSync;
  const buildSelectionRef = useRef(buildSelection);
  buildSelectionRef.current = buildSelection;
  const buildFormationRef = useRef(buildFormation);
  buildFormationRef.current = buildFormation;
  const buildFacingRef = useRef(buildFacing);
  buildFacingRef.current = buildFacing;
  const simSpeedRef = useRef(simSpeed);
  simSpeedRef.current = simSpeed;
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const initialAspect = width / Math.max(1, height);
    const isPortraitInitial = initialAspect < 0.85;

    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.setAttribute('data-testid', 'battle-canvas');
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      isPortraitInitial ? 58 : 46,
      initialAspect,
      0.5,
      420,
    );

    const textures = createProceduralTextures(renderer);
    const landscape = buildRealisticLandscape(
      scene,
      renderer,
      textures,
      isSoftwareGl,
    );
    const armyRenderer = createArmyRenderer(scene, textures);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    function getDefaultDistance(): number {
      const rect = renderer.domElement.getBoundingClientRect();
      const aspect = rect.width / Math.max(1, rect.height);
      return aspect < 0.85 ? 54 : 42;
    }

    function getDefaultPitch(): number {
      const rect = renderer.domElement.getBoundingClientRect();
      const aspect = rect.width / Math.max(1, rect.height);
      return aspect < 0.85 ? 0.68 : 0.56;
    }

    // RTS Camera Rig (angled highland valley vista, adapts smoothly to portrait & landscape)
    const camRig = {
      targetX: 0,
      targetZ: 1.5,
      desiredTargetX: 0,
      desiredTargetZ: 1.5,
      yaw: 0,
      desiredYaw: 0,
      distance: isPortraitInitial ? 54 : 42,
      desiredDistance: isPortraitInitial ? 54 : 42,
      pitch: isPortraitInitial ? 0.68 : 0.56,
      desiredPitch: isPortraitInitial ? 0.68 : 0.56,
    };

    // Expose imperative camera zoom/rotate actions for one-handed mobile controls
    cameraHandleRef.current = {
      zoomIn: () => {
        camRig.desiredDistance = THREE.MathUtils.clamp(
          camRig.desiredDistance - 7,
          15,
          64,
        );
        camRig.desiredPitch = THREE.MathUtils.mapLinear(
          camRig.desiredDistance,
          15,
          64,
          0.46,
          0.95,
        );
      },
      zoomOut: () => {
        camRig.desiredDistance = THREE.MathUtils.clamp(
          camRig.desiredDistance + 7,
          15,
          64,
        );
        camRig.desiredPitch = THREE.MathUtils.mapLinear(
          camRig.desiredDistance,
          15,
          64,
          0.46,
          0.95,
        );
      },
      rotateLeft: () => {
        camRig.desiredYaw -= Math.PI / 6;
      },
      rotateRight: () => {
        camRig.desiredYaw += Math.PI / 6;
      },
      resetView: () => {
        camRig.desiredTargetX = 0;
        camRig.desiredTargetZ = 1.5;
        camRig.desiredYaw = 0;
        camRig.desiredDistance = getDefaultDistance();
        camRig.desiredPitch = getDefaultPitch();
      },
    };

    // Start in cinematic title camera angle
    camera.position.set(22, 19, 34);
    camera.lookAt(-2, 2.5, -6);

    let prevScreen: AppScreen = screenRef.current;
    const keysPressed = new Set<string>();
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const projVec = new THREE.Vector3();

    const hoverState: HoverPreviewState = {
      active: false,
      x: 0,
      z: 14,
      facing: Math.PI,
      valid: false,
      selection: buildSelectionRef.current,
      formation: buildFormationRef.current,
    };

    const dragOrder: DragOrderState = {
      active: false,
      startX: 0,
      startZ: 0,
      facing: Math.PI,
    };

    const routeDraw: RouteDrawState = {
      active: false,
      points: [],
    };
    let desktopRouteActive = false;
    let desktopRouteAppend = false;

    // Active touch pointer map for 2-finger pinch / pan / twist
    const activePointers = new Map<number, TouchPoint>();
    let twoFingerActive = false;

    let panDragActive = false;
    let panLastX = 0;
    let panLastY = 0;
    let rightDownPos: {
      x: number;
      z: number;
      clientX: number;
      clientY: number;
      shiftKey: boolean;
    } | null = null;
    let mobilePrimaryDown: {
      pointerId: number;
      x: number;
      z: number;
      clientX: number;
      clientY: number;
      downTime: number;
      dragMode:
        | 'pending'
        | 'pan'
        | 'facing'
        | 'draw_route'
        | 'move_regiment'
        | 'move_fort'
        | 'unit_order';
      dragRegimentId: number | null;
      dragFortId: number | null;
      moved: boolean;
    } | null = null;
    let lastHoverRaycast = 0;

    function updateDragLineVisual(
      visible: boolean,
      x1 = 0,
      y1 = 0,
      x2 = 0,
      y2 = 0,
      isAttack = false,
    ): void {
      const svg = dragSvgRef.current;
      const line = dragLineRef.current;
      const ring = dragRingRef.current;
      if (!svg || !line || !ring) return;
      if (!visible) {
        svg.style.opacity = '0';
        return;
      }
      const color = isAttack ? '#f06a60' : '#f2c977';
      svg.style.opacity = '1';
      line.setAttribute('x1', String(Math.round(x1)));
      line.setAttribute('y1', String(Math.round(y1)));
      line.setAttribute('x2', String(Math.round(x2)));
      line.setAttribute('y2', String(Math.round(y2)));
      line.setAttribute('stroke', color);
      line.setAttribute('stroke-dasharray', isAttack ? 'none' : '8 6');
      ring.setAttribute('cx', String(Math.round(x2)));
      ring.setAttribute('cy', String(Math.round(y2)));
      ring.setAttribute('stroke', color);
      ring.setAttribute('r', isAttack ? '20' : '13');
    }

    function spawnTapPing(
      clientX: number,
      clientY: number,
      kind: 'gold' | 'move' | 'attack' | 'error',
    ): void {
      const layer = bannerLayerRef.current;
      if (!layer) return;
      const ring = document.createElement('div');
      ring.className = 'tap-ping';
      ring.style.left = `${Math.round(clientX)}px`;
      ring.style.top = `${Math.round(clientY)}px`;
      ring.style.borderColor =
        kind === 'attack'
          ? '#f06a60'
          : kind === 'move'
            ? '#6cb6ff'
            : kind === 'error'
              ? '#d46a63'
              : '#f0cc7a';
      layer.appendChild(ring);
      window.setTimeout(() => ring.remove(), 400);
    }

    function applyScreenPan(dx: number, dy: number): void {
      const rect = renderer.domElement.getBoundingClientRect();
      const { scaleX, scaleY } = computeGroundPanScale(
        camRig.distance,
        camera.fov,
        rect.height || window.innerHeight,
        camRig.pitch,
      );
      const wx = dx * scaleX;
      const wy = dy * scaleY;
      const cosY = Math.cos(camRig.yaw);
      const sinY = Math.sin(camRig.yaw);
      camRig.desiredTargetX = THREE.MathUtils.clamp(
        camRig.desiredTargetX - (wx * cosY + wy * sinY),
        -PLAYABLE_HALF_X,
        PLAYABLE_HALF_X,
      );
      camRig.desiredTargetZ = THREE.MathUtils.clamp(
        camRig.desiredTargetZ - (-wx * sinY + wy * cosY),
        -PLAYABLE_HALF_Z,
        PLAYABLE_HALF_Z + 4,
      );
    }

    function raycastTerrain(
      clientX: number,
      clientY: number,
    ): THREE.Vector3 | null {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObject(landscape.terrainMesh, false);
      return hits.length > 0 ? hits[0].point : null;
    }

    function findVisibleEnemyAt(
      state: BattleState,
      x: number,
      z: number,
      radius: number,
    ) {
      const hit = findRegimentAtPoint(state, x, z, 'enemy', radius);
      if (!hit) return null;
      if (state.weather.fogOfWar && !hit.spottedByPlayer) return null;
      return hit;
    }

    function isMobileInteraction(e: PointerEvent): boolean {
      return controlModeRef.current === 'mobile' || e.pointerType === 'touch';
    }

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onPointerMove = (e: PointerEvent) => {
      if (screenRef.current !== 'playing') return;

      // Multi-touch 2-finger pinch zoom + pan + twist
      if (e.pointerType === 'touch' && activePointers.has(e.pointerId)) {
        const prevMap = new Map(activePointers);
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (activePointers.size >= 2) {
          const ids = Array.from(activePointers.keys()).slice(0, 2);
          const prevP1 = prevMap.get(ids[0]);
          const prevP2 = prevMap.get(ids[1]);
          const nextP1 = activePointers.get(ids[0]);
          const nextP2 = activePointers.get(ids[1]);
          if (prevP1 && prevP2 && nextP1 && nextP2) {
            const delta = computeTwoFingerDelta(prevP1, prevP2, nextP1, nextP2);
            applyScreenPan(delta.panDx, delta.panDy);
            camRig.desiredDistance = THREE.MathUtils.clamp(
              camRig.desiredDistance * delta.zoomRatio,
              15,
              64,
            );
            camRig.desiredPitch = THREE.MathUtils.mapLinear(
              camRig.desiredDistance,
              15,
              64,
              0.46,
              0.95,
            );
            const yawDelta = computeTwoFingerYawDelta(delta.rotateDelta);
            if (yawDelta !== 0) {
              // Positive yawDelta = clockwise finger twist -> rotates 3D map clockwise 1:1 (non-inverted)
              camRig.desiredYaw += yawDelta;
            }
          }
          return;
        }
      }

      // Desktop middle/alt pan
      if (panDragActive) {
        const dx = e.clientX - panLastX;
        const dy = e.clientY - panLastY;
        panLastX = e.clientX;
        panLastY = e.clientY;
        if (e.shiftKey || e.altKey) {
          camRig.desiredYaw -= dx * 0.006;
          camRig.desiredPitch = THREE.MathUtils.clamp(
            camRig.desiredPitch + dy * 0.004,
            0.38,
            1.18,
          );
        } else {
          applyScreenPan(dx, dy);
        }
        return;
      }

      // Mobile single-pointer drag:
      // - Bauphase: drag ANY own regiment or fortification directly (no mode switch!), drag empty ground to pan
      // - Kampfphase: drag FROM any own regiment to draw live march/attack order, drag empty ground to pan
      if (
        mobilePrimaryDown &&
        mobilePrimaryDown.pointerId === e.pointerId &&
        !twoFingerActive
      ) {
        const distPx = Math.hypot(
          e.clientX - mobilePrimaryDown.clientX,
          e.clientY - mobilePrimaryDown.clientY,
        );
        const dx = e.clientX - panLastX;
        const dy = e.clientY - panLastY;
        panLastX = e.clientX;
        panLastY = e.clientY;

        if (mobilePrimaryDown.dragMode === 'pending' && distPx > 11) {
          mobilePrimaryDown.moved = true;
          const state = battleRef.current;

          if (state.demoScenarioId !== null) {
            mobilePrimaryDown.dragMode = 'pan';
          } else if (
            state.phase === 'build' &&
            mobilePrimaryDown.dragRegimentId !== null
          ) {
            mobilePrimaryDown.dragMode = 'move_regiment';
          } else if (
            state.phase === 'build' &&
            mobilePrimaryDown.dragFortId !== null
          ) {
            mobilePrimaryDown.dragMode = 'move_fort';
          } else if (
            state.phase === 'combat' &&
            combatToolRef.current === 'route'
          ) {
            if (state.selectedRegimentIds.length === 0) {
              state.selectedRegimentIds = getPlayerRegiments(state)
                .filter((r) => r.aliveCount > 0)
                .map((r) => r.id);
              callbacksRef.current.onHudTick();
            }
            mobilePrimaryDown.dragMode = 'draw_route';
            routeDraw.active = true;
            routeDraw.points = [{ x: mobilePrimaryDown.x, z: mobilePrimaryDown.z }];
          } else if (
            state.phase === 'combat' &&
            mobilePrimaryDown.dragRegimentId !== null &&
            combatToolRef.current !== 'facing'
          ) {
            // Direct drag-from-regiment command!
            if (
              !state.selectedRegimentIds.includes(
                mobilePrimaryDown.dragRegimentId,
              )
            ) {
              state.selectedRegimentIds = [mobilePrimaryDown.dragRegimentId];
              callbacksRef.current.onHudTick();
            }
            mobilePrimaryDown.dragMode = 'unit_order';
          } else if (
            state.phase === 'combat' &&
            combatToolRef.current === 'facing'
          ) {
            if (state.selectedRegimentIds.length === 0) {
              state.selectedRegimentIds = getPlayerRegiments(state)
                .filter((r) => r.aliveCount > 0)
                .map((r) => r.id);
              callbacksRef.current.onHudTick();
            }
            mobilePrimaryDown.dragMode = 'facing';
          } else {
            mobilePrimaryDown.dragMode = 'pan';
          }
        }

        if (mobilePrimaryDown.dragMode === 'pan') {
          applyScreenPan(dx, dy);
          return;
        }

        if (mobilePrimaryDown.dragMode === 'draw_route') {
          const hit = raycastTerrain(e.clientX, e.clientY);
          if (hit) {
            const lastPt = routeDraw.points[routeDraw.points.length - 1];
            if (
              !lastPt ||
              Math.hypot(hit.x - lastPt.x, hit.z - lastPt.z) >= 1.5
            ) {
              routeDraw.points.push({ x: hit.x, z: hit.z });
            }
          }
          return;
        }

        if (
          mobilePrimaryDown.dragMode === 'move_regiment' &&
          mobilePrimaryDown.dragRegimentId !== null
        ) {
          const hit = raycastTerrain(e.clientX, e.clientY);
          if (hit) {
            movePlacedRegiment(
              battleRef.current,
              mobilePrimaryDown.dragRegimentId,
              hit.x,
              hit.z,
            );
          }
          return;
        }

        if (
          mobilePrimaryDown.dragMode === 'move_fort' &&
          mobilePrimaryDown.dragFortId !== null
        ) {
          const hit = raycastTerrain(e.clientX, e.clientY);
          if (hit) {
            movePlacedFortification(
              battleRef.current,
              mobilePrimaryDown.dragFortId,
              hit.x,
              hit.z,
            );
          }
          return;
        }

        if (mobilePrimaryDown.dragMode === 'unit_order') {
          const hit = raycastTerrain(e.clientX, e.clientY);
          const enemyHover = hit
            ? findVisibleEnemyAt(battleRef.current, hit.x, hit.z, 5.8)
            : null;
          updateDragLineVisual(
            true,
            mobilePrimaryDown.clientX,
            mobilePrimaryDown.clientY,
            e.clientX,
            e.clientY,
            Boolean(enemyHover),
          );
          if (hit && !enemyHover) {
            dragOrder.active = true;
            dragOrder.startX = hit.x;
            dragOrder.startZ = hit.z;
            dragOrder.facing = Math.atan2(
              hit.x - mobilePrimaryDown.x,
              hit.z - mobilePrimaryDown.z,
            );
          } else {
            dragOrder.active = false;
          }
          return;
        }

        if (mobilePrimaryDown.dragMode === 'facing') {
          const hit = raycastTerrain(e.clientX, e.clientY);
          if (hit) {
            dragOrder.active = true;
            dragOrder.startX = mobilePrimaryDown.x;
            dragOrder.startZ = mobilePrimaryDown.z;
            dragOrder.facing = Math.atan2(
              hit.x - mobilePrimaryDown.x,
              hit.z - mobilePrimaryDown.z,
            );
          }
        }
        return;
      }

      // Desktop live freehand route drawing
      if (desktopRouteActive) {
        const hit = raycastTerrain(e.clientX, e.clientY);
        if (hit) {
          const lastPt = routeDraw.points[routeDraw.points.length - 1];
          if (
            !lastPt ||
            Math.hypot(hit.x - lastPt.x, hit.z - lastPt.z) >= 1.5
          ) {
            routeDraw.points.push({ x: hit.x, z: hit.z });
          }
        }
        return;
      }

      // Desktop hover ghost & right-drag formation facing
      const now = performance.now();
      if (now - lastHoverRaycast < 32 && !rightDownPos) return;
      lastHoverRaycast = now;

      const hit = raycastTerrain(e.clientX, e.clientY);
      if (!hit) {
        hoverState.active = false;
        return;
      }

      const state = battleRef.current;
      if (state.phase === 'build' && !isMobileInteraction(e)) {
        hoverState.active = true;
        hoverState.x = hit.x;
        hoverState.z = hit.z;
        hoverState.facing = buildFacingRef.current;
        hoverState.selection = buildSelectionRef.current;
        hoverState.formation = buildFormationRef.current;
        hoverState.valid = isInDeploymentZone(hit.x, hit.z);
      } else {
        hoverState.active = false;
        if (rightDownPos && !rightDownPos.shiftKey) {
          const distPx = Math.hypot(
            e.clientX - rightDownPos.clientX,
            e.clientY - rightDownPos.clientY,
          );
          if (distPx > 14) {
            dragOrder.active = true;
            dragOrder.startX = rightDownPos.x;
            dragOrder.startZ = rightDownPos.z;
            dragOrder.facing = Math.atan2(
              hit.x - rightDownPos.x,
              hit.z - rightDownPos.z,
            );
          }
        }
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (screenRef.current !== 'playing') return;
      battleAudio.unlock();

      if (e.pointerType === 'touch') {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activePointers.size >= 2) {
          // Cancel single-finger command/placement when 2nd finger lands
          twoFingerActive = true;
          mobilePrimaryDown = null;
          dragOrder.active = false;
          routeDraw.active = false;
          routeDraw.points.length = 0;
          updateDragLineVisual(false);
          return;
        }
      }

      // Middle click or Alt+Left drags camera on desktop
      if (e.button === 1 || (e.button === 0 && e.altKey)) {
        panDragActive = true;
        panLastX = e.clientX;
        panLastY = e.clientY;
        return;
      }

      const hit = raycastTerrain(e.clientX, e.clientY);
      if (!hit) return;

      const state = battleRef.current;

      // MOBILE / TOUCH SINGLE-POINTER INTERACTION (direct unit/fort drag + drag-to-command!)
      if (isMobileInteraction(e) && e.button === 0) {
        let dragRegId: number | null = null;
        let dragFortId: number | null = null;
        if (state.demoScenarioId === null) {
          if (
            state.phase === 'build' &&
            buildSelectionRef.current.kind !== 'erase'
          ) {
            const touchedReg = findRegimentAtPoint(state, hit.x, hit.z, 'player', 5.4);
            if (touchedReg) {
              dragRegId = touchedReg.id;
              state.selectedRegimentIds = [touchedReg.id];
              callbacksRef.current.onHudTick();
            } else {
              const touchedFort = findFortificationAtPoint(state, hit.x, hit.z, 4.4);
              if (touchedFort) {
                dragFortId = touchedFort.id;
              }
            }
          } else if (state.phase === 'combat') {
            const touchedReg = findRegimentAtPoint(state, hit.x, hit.z, 'player', 5.6);
            if (touchedReg) {
              dragRegId = touchedReg.id;
            }
          }
        }

        mobilePrimaryDown = {
          pointerId: e.pointerId,
          x: hit.x,
          z: hit.z,
          clientX: e.clientX,
          clientY: e.clientY,
          downTime: performance.now(),
          dragMode: 'pending',
          dragRegimentId: dragRegId,
          dragFortId,
          moved: false,
        };
        panLastX = e.clientX;
        panLastY = e.clientY;
        return;
      }

      // DESKTOP INTERACTION (faithful Formation Battle left/right click)
      if (state.phase === 'build') {
        if (e.button === 0) {
          const sel = buildSelectionRef.current;
          if (sel.kind === 'unit') {
            const res = placePlayerRegiment(
              state,
              sel.type,
              hit.x,
              hit.z,
              buildFacingRef.current,
              buildFormationRef.current,
            );
            if (!res.ok && res.reason) {
              callbacksRef.current.onFeedback(res.reason);
            } else {
              callbacksRef.current.onTutorialAction?.('place_entity');
              callbacksRef.current.onHudTick();
            }
          } else if (sel.kind === 'fort') {
            const res = placeFortification(
              state,
              sel.type,
              hit.x,
              hit.z,
              buildFacingRef.current,
            );
            if (!res.ok && res.reason) {
              callbacksRef.current.onFeedback(res.reason);
            } else {
              callbacksRef.current.onTutorialAction?.('place_entity');
              callbacksRef.current.onHudTick();
            }
          } else if (sel.kind === 'erase') {
            const clickedReg = findRegimentAtPoint(state, hit.x, hit.z, 'player', 4.8);
            if (clickedReg) {
              removePlayerRegiment(state, clickedReg.id);
              callbacksRef.current.onFeedback('Regiment erstattet');
              callbacksRef.current.onHudTick();
              return;
            }
            const clickedFort = findFortificationAtPoint(state, hit.x, hit.z, 3.8);
            if (clickedFort) {
              removeFortification(state, clickedFort.id);
              callbacksRef.current.onFeedback('Befestigung erstattet');
              callbacksRef.current.onHudTick();
            }
          } else {
            const clickedReg = findRegimentAtPoint(state, hit.x, hit.z, 'player', 4.8);
            if (clickedReg) {
              state.selectedRegimentIds = [clickedReg.id];
              callbacksRef.current.onHudTick();
            } else if (state.selectedRegimentIds.length > 0) {
              const moved = movePlacedRegiment(
                state,
                state.selectedRegimentIds[0],
                hit.x,
                hit.z,
                buildFacingRef.current,
              );
              if (!moved) {
                callbacksRef.current.onFeedback('Außerhalb der Aufstellungszone');
              } else {
                callbacksRef.current.onHudTick();
              }
            }
          }
        } else if (e.button === 2) {
          const clickedReg = findRegimentAtPoint(state, hit.x, hit.z, 'player', 4.6);
          if (clickedReg) {
            removePlayerRegiment(state, clickedReg.id);
            callbacksRef.current.onFeedback('Regiment erstattet');
            callbacksRef.current.onHudTick();
            return;
          }
          const clickedFort = findFortificationAtPoint(state, hit.x, hit.z, 3.8);
          if (clickedFort) {
            removeFortification(state, clickedFort.id);
            callbacksRef.current.onFeedback('Befestigung erstattet');
            callbacksRef.current.onHudTick();
            return;
          }
          if (state.selectedRegimentIds.length > 0) {
            const moved = movePlacedRegiment(
              state,
              state.selectedRegimentIds[0],
              hit.x,
              hit.z,
            );
            if (moved) callbacksRef.current.onHudTick();
          }
        }
        return;
      }

      // Desktop Kampfphase controls
      if (
        combatToolRef.current === 'route' &&
        state.demoScenarioId === null &&
        (e.button === 0 || e.button === 2)
      ) {
        if (state.selectedRegimentIds.length === 0) {
          state.selectedRegimentIds = getPlayerRegiments(state)
            .filter((r) => r.aliveCount > 0)
            .map((r) => r.id);
        }
        if (state.selectedRegimentIds.length > 0) {
          desktopRouteActive = true;
          desktopRouteAppend = e.shiftKey;
          routeDraw.active = true;
          routeDraw.points = [{ x: hit.x, z: hit.z }];
          callbacksRef.current.onHudTick();
        }
        return;
      }

      if (e.button === 0) {
        const clickedPlayer = findRegimentAtPoint(state, hit.x, hit.z, 'player', 5.0);
        if (clickedPlayer) {
          if (e.shiftKey) {
            if (state.selectedRegimentIds.includes(clickedPlayer.id)) {
              state.selectedRegimentIds = state.selectedRegimentIds.filter(
                (id) => id !== clickedPlayer.id,
              );
            } else {
              state.selectedRegimentIds = [
                ...state.selectedRegimentIds,
                clickedPlayer.id,
              ];
            }
          } else {
            state.selectedRegimentIds = [clickedPlayer.id];
          }
          callbacksRef.current.onHudTick();
        }
      } else if (e.button === 2) {
        rightDownPos = {
          x: hit.x,
          z: hit.z,
          clientX: e.clientX,
          clientY: e.clientY,
          shiftKey: e.shiftKey,
        };
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        activePointers.delete(e.pointerId);
        if (activePointers.size === 0) {
          twoFingerActive = false;
        }
      }

      if (panDragActive && (e.button === 1 || e.button === 0)) {
        panDragActive = false;
      }

      // Commit desktop freehand route drawing
      if (desktopRouteActive) {
        const state = battleRef.current;
        const pts = routeDraw.points.slice();
        const append = desktopRouteAppend;
        desktopRouteActive = false;
        desktopRouteAppend = false;
        routeDraw.active = false;
        routeDraw.points.length = 0;

        if (
          state.phase === 'combat' &&
          state.demoScenarioId === null &&
          state.selectedRegimentIds.length > 0 &&
          pts.length > 0
        ) {
          let ok = false;
          if (!append && pts.length >= 2) {
            const prev = pts[pts.length - 2];
            const last = pts[pts.length - 1];
            const endFacing = Math.atan2(last.x - prev.x, last.z - prev.z);
            ok = issueCoordinatedRouteOrder(
              state,
              state.selectedRegimentIds,
              pts,
              endFacing,
              waitForSyncRef.current,
            );
          } else {
            ok = issueWaypointPathOrder(
              state,
              state.selectedRegimentIds,
              pts,
              append,
            );
          }
          if (ok) {
            spawnTapPing(e.clientX, e.clientY, 'move');
            callbacksRef.current.onFeedback(
              append
                ? 'Wegpunkt angehängt'
                : waitForSyncRef.current
                  ? 'Laufweg gesetzt · Wartet auf Signal [G]'
                  : 'Laufweg vorgegeben',
            );
            callbacksRef.current.onResetCombatTool?.();
            callbacksRef.current.onTutorialAction?.('issue_order');
            callbacksRef.current.onHudTick();
          }
        }
        return;
      }

      // Resolve Mobile / Touch single tap or direct-drag release
      if (mobilePrimaryDown && mobilePrimaryDown.pointerId === e.pointerId) {
        const down = mobilePrimaryDown;
        mobilePrimaryDown = null;
        updateDragLineVisual(false);

        if (!twoFingerActive) {
          const state = battleRef.current;

          if (down.dragMode === 'draw_route' && state.phase === 'combat') {
            const pts = routeDraw.points.slice();
            routeDraw.active = false;
            routeDraw.points.length = 0;
            if (state.selectedRegimentIds.length > 0 && pts.length > 0) {
              let ok = false;
              if (pts.length >= 2) {
                const prev = pts[pts.length - 2];
                const last = pts[pts.length - 1];
                const endFacing = Math.atan2(last.x - prev.x, last.z - prev.z);
                ok = issueCoordinatedRouteOrder(
                  state,
                  state.selectedRegimentIds,
                  pts,
                  endFacing,
                  waitForSyncRef.current,
                );
              } else {
                ok = issueWaypointPathOrder(
                  state,
                  state.selectedRegimentIds,
                  pts,
                  false,
                );
              }
              if (ok) {
                spawnTapPing(e.clientX, e.clientY, 'move');
                callbacksRef.current.onFeedback(
                  waitForSyncRef.current
                    ? 'Laufweg gesetzt · Wartet auf Signal [G]'
                    : 'Laufweg vorgegeben',
                );
                callbacksRef.current.onResetCombatTool?.();
                callbacksRef.current.onTutorialAction?.('issue_order');
                callbacksRef.current.onHudTick();
              }
            }
            return;
          }

          if (down.dragMode === 'unit_order' && state.phase === 'combat') {
            dragOrder.active = false;
            const dropHit = raycastTerrain(e.clientX, e.clientY);
            if (dropHit && state.selectedRegimentIds.length > 0) {
              const dropEnemy = findVisibleEnemyAt(
                state,
                dropHit.x,
                dropHit.z,
                5.8,
              );
              if (dropEnemy) {
                issueAttackOrder(state, state.selectedRegimentIds, dropEnemy.id);
                spawnTapPing(e.clientX, e.clientY, 'attack');
              } else {
                const marchFacing = Math.atan2(
                  dropHit.x - down.x,
                  dropHit.z - down.z,
                );
                issueMoveOrder(
                  state,
                  state.selectedRegimentIds,
                  dropHit.x,
                  dropHit.z,
                  marchFacing,
                );
                spawnTapPing(e.clientX, e.clientY, 'move');
              }
              callbacksRef.current.onTutorialAction?.('issue_order');
              callbacksRef.current.onHudTick();
            }
            return;
          }

          if (dragOrder.active && state.phase === 'combat') {
            issueMoveOrder(
              state,
              state.selectedRegimentIds,
              dragOrder.startX,
              dragOrder.startZ,
              dragOrder.facing,
            );
            spawnTapPing(down.clientX, down.clientY, 'move');
            dragOrder.active = false;
            // One-shot Richten automatically returns to normal pan/command mode!
            callbacksRef.current.onResetCombatTool?.();
            callbacksRef.current.onTutorialAction?.('issue_order');
            callbacksRef.current.onHudTick();
            return;
          }

          if (
            down.dragMode === 'move_regiment' ||
            down.dragMode === 'move_fort'
          ) {
            callbacksRef.current.onTutorialAction?.('rotate_or_move');
            callbacksRef.current.onHudTick();
            return;
          }

          if (!down.moved && state.demoScenarioId === null) {
            if (state.phase === 'combat' && combatToolRef.current === 'route') {
              if (state.selectedRegimentIds.length === 0) {
                state.selectedRegimentIds = getPlayerRegiments(state)
                  .filter((r) => r.aliveCount > 0)
                  .map((r) => r.id);
              }
              if (state.selectedRegimentIds.length > 0) {
                appendWaypointOrder(
                  state,
                  state.selectedRegimentIds,
                  down.x,
                  down.z,
                );
                spawnTapPing(down.clientX, down.clientY, 'move');
                callbacksRef.current.onFeedback('Wegpunkt gesetzt');
                callbacksRef.current.onTutorialAction?.('issue_order');
                callbacksRef.current.onHudTick();
              }
              return;
            }

            const hitPlayer = findRegimentAtPoint(state, down.x, down.z, 'player', 5.6);
            const hitEnemy = findVisibleEnemyAt(state, down.x, down.z, 5.6);
            const hitFort = findFortificationAtPoint(state, down.x, down.z, 4.4);

            const action = resolveMobileTapAction({
              phase: state.phase,
              buildSelection: buildSelectionRef.current,
              combatTool: combatToolRef.current,
              hitPlayerRegiment: Boolean(hitPlayer),
              hitEnemyRegiment: Boolean(hitEnemy),
              hitFortification: Boolean(hitFort),
              hasSelectedRegiments: state.selectedRegimentIds.length > 0,
            });

            switch (action) {
              case 'place_unit': {
                if (buildSelectionRef.current.kind === 'unit') {
                  const res = placePlayerRegiment(
                    state,
                    buildSelectionRef.current.type,
                    down.x,
                    down.z,
                    buildFacingRef.current,
                    buildFormationRef.current,
                  );
                  if (!res.ok && res.reason) {
                    spawnTapPing(down.clientX, down.clientY, 'error');
                    callbacksRef.current.onFeedback(res.reason);
                  } else {
                    spawnTapPing(down.clientX, down.clientY, 'gold');
                    callbacksRef.current.onTutorialAction?.('place_entity');
                    callbacksRef.current.onHudTick();
                  }
                }
                break;
              }
              case 'place_fort': {
                if (buildSelectionRef.current.kind === 'fort') {
                  const res = placeFortification(
                    state,
                    buildSelectionRef.current.type,
                    down.x,
                    down.z,
                    buildFacingRef.current,
                  );
                  if (!res.ok && res.reason) {
                    spawnTapPing(down.clientX, down.clientY, 'error');
                    callbacksRef.current.onFeedback(res.reason);
                  } else {
                    spawnTapPing(down.clientX, down.clientY, 'gold');
                    callbacksRef.current.onTutorialAction?.('place_entity');
                    callbacksRef.current.onHudTick();
                  }
                }
                break;
              }
              case 'select_regiment': {
                if (hitPlayer) {
                  state.selectedRegimentIds = [hitPlayer.id];
                  spawnTapPing(down.clientX, down.clientY, 'gold');
                  callbacksRef.current.onHudTick();
                }
                break;
              }
              case 'move_regiment': {
                if (state.selectedRegimentIds.length > 0) {
                  const moved = movePlacedRegiment(
                    state,
                    state.selectedRegimentIds[0],
                    down.x,
                    down.z,
                    buildFacingRef.current,
                  );
                  if (!moved) {
                    spawnTapPing(down.clientX, down.clientY, 'error');
                    callbacksRef.current.onFeedback('Außerhalb der Aufstellungszone');
                  } else {
                    spawnTapPing(down.clientX, down.clientY, 'gold');
                    callbacksRef.current.onTutorialAction?.('rotate_or_move');
                    callbacksRef.current.onHudTick();
                  }
                }
                break;
              }
              case 'erase_regiment': {
                if (hitPlayer && removePlayerRegiment(state, hitPlayer.id)) {
                  spawnTapPing(down.clientX, down.clientY, 'error');
                  callbacksRef.current.onFeedback('Regiment erstattet');
                  callbacksRef.current.onHudTick();
                }
                break;
              }
              case 'erase_fort': {
                if (hitFort && removeFortification(state, hitFort.id)) {
                  spawnTapPing(down.clientX, down.clientY, 'error');
                  callbacksRef.current.onFeedback('Befestigung erstattet');
                  callbacksRef.current.onHudTick();
                }
                break;
              }
              case 'order_attack': {
                if (hitEnemy) {
                  // Auto-select all living regiments if none were selected so a tap never feels ignored
                  if (state.selectedRegimentIds.length === 0) {
                    state.selectedRegimentIds = getPlayerRegiments(state)
                      .filter((r) => r.aliveCount > 0)
                      .map((r) => r.id);
                  }
                  if (state.selectedRegimentIds.length > 0) {
                    issueAttackOrder(state, state.selectedRegimentIds, hitEnemy.id);
                    spawnTapPing(down.clientX, down.clientY, 'attack');
                    callbacksRef.current.onTutorialAction?.('issue_order');
                    callbacksRef.current.onHudTick();
                  }
                }
                break;
              }
              case 'order_move': {
                if (state.selectedRegimentIds.length === 0) {
                  state.selectedRegimentIds = getPlayerRegiments(state)
                    .filter((r) => r.aliveCount > 0)
                    .map((r) => r.id);
                }
                if (state.selectedRegimentIds.length > 0) {
                  issueMoveOrder(
                    state,
                    state.selectedRegimentIds,
                    down.x,
                    down.z,
                  );
                  spawnTapPing(down.clientX, down.clientY, 'move');
                  callbacksRef.current.onTutorialAction?.('issue_order');
                  callbacksRef.current.onHudTick();
                }
                break;
              }
              default:
                break;
            }
          }
        }
        dragOrder.active = false;
        return;
      }

      // Desktop right-click release
      if (e.button === 2 && rightDownPos) {
        const state = battleRef.current;
        if (
          state.phase === 'combat' &&
          state.demoScenarioId === null &&
          state.selectedRegimentIds.length > 0
        ) {
          if (rightDownPos.shiftKey) {
            const ok = appendWaypointOrder(
              state,
              state.selectedRegimentIds,
              rightDownPos.x,
              rightDownPos.z,
            );
            if (ok) {
              spawnTapPing(rightDownPos.clientX, rightDownPos.clientY, 'move');
              callbacksRef.current.onFeedback('Wegpunkt angehängt');
            }
          } else if (dragOrder.active) {
            issueMoveOrder(
              state,
              state.selectedRegimentIds,
              dragOrder.startX,
              dragOrder.startZ,
              dragOrder.facing,
            );
          } else {
            const clickedEnemy = findVisibleEnemyAt(
              state,
              rightDownPos.x,
              rightDownPos.z,
              5.2,
            );
            if (clickedEnemy) {
              issueAttackOrder(state, state.selectedRegimentIds, clickedEnemy.id);
            } else {
              issueMoveOrder(
                state,
                state.selectedRegimentIds,
                rightDownPos.x,
                rightDownPos.z,
              );
            }
          }
          callbacksRef.current.onTutorialAction?.('issue_order');
          callbacksRef.current.onHudTick();
        }
        rightDownPos = null;
        dragOrder.active = false;
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (screenRef.current !== 'playing') return;
      e.preventDefault();
      camRig.desiredDistance = THREE.MathUtils.clamp(
        camRig.desiredDistance + e.deltaY * 0.028,
        15,
        64,
      );
      camRig.desiredPitch = THREE.MathUtils.mapLinear(
        camRig.desiredDistance,
        15,
        64,
        0.46,
        0.95,
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      keysPressed.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysPressed.delete(e.code);
    };
    const clearInputs = () => {
      keysPressed.clear();
      activePointers.clear();
      twoFingerActive = false;
      panDragActive = false;
      rightDownPos = null;
      mobilePrimaryDown = null;
      desktopRouteActive = false;
      desktopRouteAppend = false;
      routeDraw.active = false;
      routeDraw.points.length = 0;
      dragOrder.active = false;
      updateDragLineVisual(false);
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };

    const domEl = renderer.domElement;
    domEl.addEventListener('contextmenu', onContextMenu);
    domEl.addEventListener('pointermove', onPointerMove);
    domEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    domEl.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearInputs);
    document.addEventListener('visibilitychange', clearInputs);
    domEl.addEventListener('webglcontextlost', onContextLost);
    domEl.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, Math.floor(entry.contentRect.width));
        const h = Math.max(1, Math.floor(entry.contentRect.height));
        const aspect = w / h;
        camera.aspect = aspect;
        camera.fov = aspect < 0.85 ? 58 : 46;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
    });
    resizeObserver.observe(container);

    // Lightweight world-space regiment banner DOM pool (zero React 60Hz re-renders)
    const bannerEls = new Map<number, HTMLDivElement>();
    function syncWorldBanners(
      state: BattleState,
      currentScreen: AppScreen,
    ): void {
      const layer = bannerLayerRef.current;
      if (!layer) return;
      if (currentScreen !== 'playing') {
        layer.style.visibility = 'hidden';
        return;
      }
      layer.style.visibility = 'visible';

      const rect = renderer.domElement.getBoundingClientRect();
      const activeIds = new Set<number>();

      for (const reg of state.regiments) {
        if (reg.aliveCount <= 0) continue;

        const hiddenEnemy =
          state.weather.fogOfWar &&
          reg.team === 'enemy' &&
          !reg.spottedByPlayer;
        const showGhost =
          hiddenEnemy &&
          reg.lastSeenTimer > 0 &&
          reg.lastKnownX !== null &&
          reg.lastKnownZ !== null;

        if (hiddenEnemy && !showGhost) continue;
        activeIds.add(reg.id);

        let el = bannerEls.get(reg.id);
        if (!el) {
          el = document.createElement('div');
          el.className =
            'absolute top-0 left-0 pointer-events-none will-change-transform flex flex-col items-center';
          el.innerHTML =
            '<div class="badge-chip flex items-center gap-1 px-1.5 py-0.5 text-[10px] sm:text-[11px] font-semibold tracking-tight leading-none whitespace-nowrap"></div>' +
            '<div class="w-11 sm:w-12 h-1 bg-black/75 mt-0.5 overflow-hidden"><div class="hp-fill h-full"></div></div>' +
            '<div class="w-11 sm:w-12 h-[2px] bg-black/75 mt-[1px] overflow-hidden"><div class="morale-fill h-full"></div></div>';
          layer.appendChild(el);
          bannerEls.set(reg.id, el);
        }

        const anchorX = showGhost ? (reg.lastKnownX as number) : reg.x;
        const anchorZ = showGhost ? (reg.lastKnownZ as number) : reg.z;
        const gy = groundHeightAt(anchorX, anchorZ);
        const bannerHeight = showGhost ? 2.8 : reg.isCommander ? 5.25 : 4.35;
        projVec.set(anchorX, gy + bannerHeight, anchorZ);
        projVec.project(camera);

        if (projVec.z < -1 || projVec.z > 1) {
          el.style.display = 'none';
          continue;
        }

        const sx = ((projVec.x + 1) * 0.5) * rect.width;
        const sy = ((-projVec.y + 1) * 0.5) * rect.height;
        if (
          sx < -40 ||
          sx > rect.width + 40 ||
          sy < -30 ||
          sy > rect.height + 30
        ) {
          el.style.display = 'none';
          continue;
        }

        el.style.display = 'flex';
        el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -100%)`;

        const chip = el.children[0] as HTMLDivElement;
        const hpWrap = el.children[1] as HTMLDivElement | undefined;
        const moraleWrap = el.children[2] as HTMLDivElement | undefined;

        if (showGhost) {
          chip.style.backgroundColor = 'rgba(58, 28, 26, 0.78)';
          chip.style.border = '1px dashed rgba(236, 152, 138, 0.65)';
          chip.style.color = '#f0cfc6';
          chip.textContent = '? · Vermutet';
          if (hpWrap) hpWrap.style.display = 'none';
          if (moraleWrap) moraleWrap.style.display = 'none';
          continue;
        }

        if (hpWrap) hpWrap.style.display = 'block';

        const isSel = state.selectedRegimentIds.includes(reg.id);
        const def = UNIT_DEFINITIONS[reg.type];
        const moraleTier = getMoraleTier(reg.morale);
        const bg = reg.isRouting
          ? 'rgba(130, 42, 34, 0.94)'
          : reg.team === 'player'
            ? isSel
              ? 'rgba(184, 138, 68, 0.95)'
              : reg.isCommander
                ? 'rgba(34, 52, 86, 0.94)'
                : 'rgba(30, 62, 112, 0.9)'
            : reg.isCommander
              ? 'rgba(124, 34, 24, 0.94)'
              : 'rgba(136, 36, 32, 0.9)';
        const border = isSel
          ? '1px solid #fff0c7'
          : reg.isCommander
            ? '1px solid #e6c27a'
            : reg.isRouting
              ? '1px solid #ff9a8a'
              : reg.team === 'player'
                ? '1px solid rgba(150, 195, 255, 0.5)'
                : '1px solid rgba(255, 160, 150, 0.45)';
        chip.style.backgroundColor = bg;
        chip.style.border = border;
        chip.style.color = isSel && !reg.isRouting ? '#14110e' : '#f4eee2';

        let statusTag = '';
        if (state.phase === 'combat') {
          if (reg.isRouting) statusTag = ' · Flieht!';
          else if (reg.waitingForSync) statusTag = ' · Wartet [G]';
          else if (reg.team === 'player' && reg.orderDelay > 0.35) statusTag = ' · Melder';
          else if (reg.mindState === 'eager_pursuit') statusTag = ' · Sturm!';
          else if (reg.mindState === 'flank_rescue') statusTag = ' · Hilfe!';
          else if (reg.mindState === 'holding_fire' || reg.fireRiskStatus === 'blocked')
            statusTag = ' · Blockiert';
          else if (reg.fireRiskStatus === 'empty') statusTag = ' · Leer';
          else if (reg.mindState === 'bracing') statusTag = ' · Abwehr';
          else if (reg.mindState === 'skirmish_evade') statusTag = ' · Ausw.';
          else if (reg.mindState === 'shield_turn') statusTag = ' · Flanke';
          else if (reg.mindState === 'cautious_hesitate') statusTag = ' · Zögert';
          else if (reg.inForest) statusTag = ' · Wald';
          else if (reg.team === 'player' && reg.waypoints.length >= 2) {
            statusTag = ` · ${reg.waypoints.length}P`;
          }
        }
        const prefix = reg.team === 'player'
          ? reg.isCommander
            ? '★ 0 · '
            : `${reg.slotNumber} · `
          : reg.isCommander
            ? '★ '
            : '';
        chip.textContent = `${prefix}${def.shortName} ${reg.aliveCount}${statusTag}`;

        const hpFill = hpWrap?.firstElementChild as HTMLDivElement | null;
        if (hpFill) {
          hpFill.style.width = `${Math.max(4, Math.round(reg.hpRatio * 100))}%`;
          hpFill.style.backgroundColor =
            reg.team === 'player'
              ? reg.isCommander
                ? '#e6c27a'
                : '#70b5ff'
              : '#ef6458';
        }
        const moraleFill = moraleWrap?.firstElementChild as HTMLDivElement | null;
        if (moraleWrap && moraleFill) {
          moraleWrap.style.display = state.phase === 'combat' ? 'block' : 'none';
          moraleFill.style.width = `${Math.max(4, Math.round(reg.morale))}%`;
          moraleFill.style.backgroundColor =
            moraleTier === 'routing'
              ? '#ef594f'
              : moraleTier === 'shaken'
                ? '#eb9d42'
                : '#e6c27a';
        }
      }

      for (const [id, el] of bannerEls.entries()) {
        if (!activeIds.has(id)) {
          el.remove();
          bannerEls.delete(id);
        }
      }
    }

    // Main loop (GPU = rAF, Software WebGL = afterDraw() paced loop)
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsed = 0;
    let hudSyncAccum = 0;
    let outcomeFired = false;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;

      const now = performance.now();
      const rawDt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      elapsed += rawDt;

      const curScreen = screenRef.current;
      const state = battleRef.current;

      if (state.outcome === 'ongoing') {
        outcomeFired = false;
      }

      if (prevScreen === 'title' && curScreen === 'playing') {
        camRig.desiredTargetX = 0;
        camRig.desiredTargetZ = 1.5;
        camRig.desiredYaw = 0;
        camRig.desiredDistance = getDefaultDistance();
        camRig.desiredPitch = getDefaultPitch();
        clearInputs();
      }
      prevScreen = curScreen;

      const speed = simSpeedRef.current;

      if (curScreen === 'playing') {
        if (state.phase === 'combat' && speed === 0) {
          // Befehlspause: battle physics frozen, camera & tactical orders remain 100% live!
          state.trauma = Math.max(0, state.trauma - rawDt * 1.9);
        } else if (speed === 0.5) {
          stepBattleSimulation(state, rawDt * 0.5);
        } else if (speed === 2) {
          stepBattleSimulation(state, rawDt);
          stepBattleSimulation(state, rawDt);
        } else {
          stepBattleSimulation(state, rawDt);
        }

        if (state.events.length > 0) {
          battleAudio.playEvents(state.events);
        }

        if (
          state.outcome !== 'ongoing' &&
          state.outcomeDelay >= 0.65 &&
          !outcomeFired
        ) {
          outcomeFired = true;
          callbacksRef.current.onOutcomeReady(state.outcome === 'victory');
        }

        const panSpeed = (22 + camRig.distance * 0.45) * rawDt;
        const cosY = Math.cos(camRig.yaw);
        const sinY = Math.sin(camRig.yaw);
        let moveRight = 0;
        let moveForward = 0;
        if (keysPressed.has('KeyW') || keysPressed.has('ArrowUp'))
          moveForward += 1;
        if (keysPressed.has('KeyS') || keysPressed.has('ArrowDown'))
          moveForward -= 1;
        if (keysPressed.has('KeyD') || keysPressed.has('ArrowRight'))
          moveRight += 1;
        if (keysPressed.has('KeyA') || keysPressed.has('ArrowLeft'))
          moveRight -= 1;

        if (moveRight !== 0 || moveForward !== 0) {
          const len = Math.hypot(moveRight, moveForward);
          const nr = moveRight / len;
          const nf = moveForward / len;
          camRig.desiredTargetX = THREE.MathUtils.clamp(
            camRig.desiredTargetX + (nr * cosY - nf * sinY) * panSpeed,
            -PLAYABLE_HALF_X,
            PLAYABLE_HALF_X,
          );
          camRig.desiredTargetZ = THREE.MathUtils.clamp(
            camRig.desiredTargetZ + (-nr * sinY - nf * cosY) * panSpeed,
            -PLAYABLE_HALF_Z,
            PLAYABLE_HALF_Z + 4,
          );
        }

        const damp = 1 - Math.exp(-8.5 * rawDt);
        camRig.targetX += (camRig.desiredTargetX - camRig.targetX) * damp;
        camRig.targetZ += (camRig.desiredTargetZ - camRig.targetZ) * damp;
        camRig.yaw += (camRig.desiredYaw - camRig.yaw) * damp;
        camRig.distance += (camRig.desiredDistance - camRig.distance) * damp;
        camRig.pitch += (camRig.desiredPitch - camRig.pitch) * damp;

        const targetY = groundHeightAt(camRig.targetX, camRig.targetZ);
        const horizDist = Math.cos(camRig.pitch) * camRig.distance;
        const camX = camRig.targetX + Math.sin(camRig.yaw) * horizDist;
        const camZ = camRig.targetZ + Math.cos(camRig.yaw) * horizDist;
        const minCamY = groundHeightAt(camX, camZ) + 4.5;
        const camY = Math.max(
          minCamY,
          targetY + Math.sin(camRig.pitch) * camRig.distance,
        );

        const shakeMag = state.trauma * state.trauma * 0.45;
        const shakeX = shakeMag > 0.001 ? Math.sin(elapsed * 57) * shakeMag : 0;
        const shakeY = shakeMag > 0.001 ? Math.cos(elapsed * 63) * shakeMag : 0;

        camera.position.set(camX + shakeX, camY + shakeY, camZ);
        camera.lookAt(camRig.targetX, targetY + 0.8, camRig.targetZ);

        hudSyncAccum += rawDt;
        if (hudSyncAccum >= 0.16) {
          hudSyncAccum = 0;
          renderer.domElement.dataset.camYaw = camRig.desiredYaw.toFixed(3);
          callbacksRef.current.onHudTick();
        }
      } else if (curScreen === 'title') {
        const tourAngle = 0.25 + Math.sin(elapsed * 0.12) * 0.42;
        const radius = camera.aspect < 0.85 ? 46 : 38;
        const tx = Math.sin(tourAngle) * radius;
        const tz = 6 + Math.cos(tourAngle) * (radius * 0.72);
        const ty = 15.5 + Math.sin(elapsed * 0.22) * 1.8;
        camera.position.set(tx, ty, tz);
        camera.lookAt(camera.aspect < 0.85 ? -1 : -6, 3.2, -12);
      }

      const visualDt =
        curScreen === 'playing' && state.phase === 'combat' && speed === 0
          ? 0
          : rawDt;
      landscape.update(elapsed, state.weather);
      armyRenderer.sync(
        state,
        visualDt,
        elapsed,
        hoverState,
        dragOrder,
        routeDraw,
        curScreen === 'title',
      );
      state.events.length = 0;

      renderer.render(scene, camera);
      syncWorldBanners(state, curScreen);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cameraHandleRef.current = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      domEl.removeEventListener('contextmenu', onContextMenu);
      domEl.removeEventListener('pointermove', onPointerMove);
      domEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      domEl.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearInputs);
      document.removeEventListener('visibilitychange', clearInputs);
      domEl.removeEventListener('webglcontextlost', onContextLost);
      domEl.removeEventListener('webglcontextrestored', onContextRestored);
      bannerEls.forEach((el) => el.remove());
      bannerEls.clear();
      armyRenderer.dispose();
      landscape.dispose();
      textures.dispose();
      renderer.dispose();
      if (domEl.parentElement === container) {
        container.removeChild(domEl);
      }
    };
  }, [battleRef, cameraHandleRef]);

  return (
    <>
      <div
        ref={mountRef}
        className={`fixed inset-0 w-full h-full z-0 touch-none select-none ${
          combatTool === 'route' ? 'cursor-crosshair' : ''
        }`}
        aria-label="3D Schlachtfeld"
      />
      <div
        ref={bannerLayerRef}
        className="fixed inset-0 pointer-events-none z-10 overflow-hidden"
        aria-hidden="true"
      />
      <svg
        ref={dragSvgRef}
        className="fixed inset-0 w-full h-full pointer-events-none z-15 transition-opacity duration-75"
        style={{ opacity: 0 }}
        aria-hidden="true"
      >
        <line
          ref={dragLineRef}
          x1="0"
          y1="0"
          x2="0"
          y2="0"
          stroke="#f2c977"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <circle
          ref={dragRingRef}
          cx="0"
          cy="0"
          r="14"
          fill="none"
          stroke="#f2c977"
          strokeWidth="3"
        />
      </svg>
      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141210]/95 text-[#efe6d5]">
          <div className="hud-surface px-8 py-6 text-center max-w-md">
            <h2 className="font-display text-xl font-bold text-[#e6c27a] mb-2">
              3D-Ansicht wird wiederhergestellt
            </h2>
            <p className="text-sm text-[#c9bda8]">
              Der WebGL-Kontext wurde unterbrochen und wird neu initialisiert.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
