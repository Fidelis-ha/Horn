import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Flag,
  Map as MapIcon,
  Pause,
  Play,
  Wind,
  X,
} from 'lucide-react';
import { COMMANDER_AURA_RADIUS } from '../game/realism';
import {
  issueAttackOrder,
  issueCoordinatedRouteOrder,
  issueMoveOrder,
} from '../game/simulation';
import {
  FOREST_ZONES,
  PLAYABLE_HALF_X,
  PLAYABLE_HALF_Z,
  riverCenterX,
  roadCenterX,
} from '../game/terrain';
import type { BattleState, SimSpeed, Waypoint } from '../game/types';
import { UNIT_DEFINITIONS } from '../game/units';

interface TacticalMapOverlayProps {
  battleRef: React.MutableRefObject<BattleState>;
  open: boolean;
  simSpeed: SimSpeed;
  waitForSync: boolean;
  onToggleWaitForSync: () => void;
  onTriggerSyncSignal: () => void;
  onToggleTacticalPause: () => void;
  onSelectRegiment: (id: number, additive: boolean) => void;
  onHudSync: () => void;
  onFeedback: (msg: string) => void;
  onClose: () => void;
}

const MAP_W = 720;
const MAP_H = 560;
const HALF_X = PLAYABLE_HALF_X + 2; // 36
const HALF_Z = PLAYABLE_HALF_Z + 2; // 28

function toMapX(x: number): number {
  return ((x + HALF_X) / (HALF_X * 2)) * MAP_W;
}

function toMapY(z: number): number {
  return ((z + HALF_Z) / (HALF_Z * 2)) * MAP_H;
}

function toWorldX(mx: number): number {
  return (mx / MAP_W) * (HALF_X * 2) - HALF_X;
}

function toWorldZ(my: number): number {
  return (my / MAP_H) * (HALF_Z * 2) - HALF_Z;
}

function scaleRadiusX(worldRadius: number): number {
  return (worldRadius / (HALF_X * 2)) * MAP_W;
}

export function TacticalMapOverlay({
  battleRef,
  open,
  simSpeed,
  waitForSync,
  onToggleWaitForSync,
  onTriggerSyncSignal,
  onToggleTacticalPause,
  onSelectRegiment,
  onHudSync,
  onFeedback,
  onClose,
}: TacticalMapOverlayProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [, setTick] = useState(0);
  const [drawPts, setDrawPts] = useState<Waypoint[]>([]);
  const drawingRef = useRef(false);
  const drawPtsRef = useRef<Waypoint[]>([]);
  const downWorldRef = useRef<Waypoint | null>(null);

  // Refresh map smoothly at ~12Hz while open
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => {
      setTick((t) => (t + 1) % 10000);
    }, 85);
    return () => window.clearInterval(id);
  }, [open]);

  // Precompute static terrain SVG paths (river & cart road)
  const { riverPath, roadPath } = useMemo(() => {
    const rPts: string[] = [];
    const rdPts: string[] = [];
    for (let z = -HALF_Z; z <= HALF_Z; z += 2) {
      const rx = riverCenterX(z);
      rPts.push(`${rPts.length === 0 ? 'M' : 'L'} ${toMapX(rx).toFixed(1)} ${toMapY(z).toFixed(1)}`);
      const rdx = roadCenterX(z);
      rdPts.push(`${rdPts.length === 0 ? 'M' : 'L'} ${toMapX(rdx).toFixed(1)} ${toMapY(z).toFixed(1)}`);
    }
    return { riverPath: rPts.join(' '), roadPath: rdPts.join(' ') };
  }, []);

  if (!open) return null;

  const state = battleRef.current;
  const playerRegs = state.regiments.filter(
    (r) => r.team === 'player' && r.aliveCount > 0,
  );
  const enemyRegs = state.regiments.filter(
    (r) => r.team === 'enemy' && r.aliveCount > 0,
  );
  const playerCommander = playerRegs.find((r) => r.isCommander) ?? null;
  const waitingCount = playerRegs.filter((r) => r.waitingForSync).length;
  const visibleMessengers = state.messengers.filter((m) => {
    if (m.delivered) return false;
    if (m.team === 'player') return true;
    if (!state.weather.fogOfWar) return true;
    return playerRegs.some(
      (pr) => Math.hypot(pr.x - m.x, pr.z - m.z) <= state.weather.visibilityRadius,
    );
  });

  function clientToWorld(clientX: number, clientY: number): Waypoint | null {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const mx = ((clientX - rect.left) / rect.width) * MAP_W;
    const my = ((clientY - rect.top) / rect.height) * MAP_H;
    const wx = Math.max(-PLAYABLE_HALF_X, Math.min(PLAYABLE_HALF_X, toWorldX(mx)));
    const wz = Math.max(-PLAYABLE_HALF_Z, Math.min(PLAYABLE_HALF_Z, toWorldZ(my)));
    return { x: wx, z: wz };
  }

  function handlePointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 && e.button !== 2) return;
    const pt = clientToWorld(e.clientX, e.clientY);
    if (!pt) return;

    // Left-click directly on a player regiment selects it (without starting a route immediately)
    if (e.button === 0) {
      const hitPlayer = playerRegs.find(
        (r) => Math.hypot(r.x - pt.x, r.z - pt.z) < 2.9,
      );
      if (hitPlayer) {
        onSelectRegiment(hitPlayer.id, e.shiftKey);
        setTick((t) => t + 1);
        return;
      }

      // Click on a spotted enemy orders attack if regiments are selected
      const hitEnemy = enemyRegs.find(
        (r) =>
          (!state.weather.fogOfWar || r.spottedByPlayer) &&
          Math.hypot(r.x - pt.x, r.z - pt.z) < 3.1,
      );
      if (hitEnemy && state.selectedRegimentIds.length > 0) {
        issueAttackOrder(state, state.selectedRegimentIds, hitEnemy.id);
        onFeedback(`Angriffsbefehl auf ${UNIT_DEFINITIONS[hitEnemy.type].shortName}`);
        onHudSync();
        setTick((t) => t + 1);
        return;
      }
    }

    // Ensure at least one regiment is selected before drawing a route
    if (state.selectedRegimentIds.length === 0 && playerRegs.length > 0) {
      state.selectedRegimentIds = playerRegs
        .filter((r) => !r.isCommander)
        .map((r) => r.id);
      if (state.selectedRegimentIds.length === 0) {
        state.selectedRegimentIds = [playerRegs[0].id];
      }
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    downWorldRef.current = pt;
    drawPtsRef.current = [pt];
    setDrawPts([pt]);
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!drawingRef.current) return;
    const pt = clientToWorld(e.clientX, e.clientY);
    if (!pt) return;
    const last = drawPtsRef.current[drawPtsRef.current.length - 1];
    if (!last || Math.hypot(pt.x - last.x, pt.z - last.z) >= 1.6) {
      drawPtsRef.current = [...drawPtsRef.current, pt];
      setDrawPts(drawPtsRef.current);
    }
  }

  function handlePointerUp(e: React.PointerEvent<SVGSVGElement>) {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture already released
    }

    const pts = drawPtsRef.current;
    const start = downWorldRef.current;
    drawPtsRef.current = [];
    downWorldRef.current = null;
    setDrawPts([]);

    if (state.selectedRegimentIds.length === 0 || pts.length === 0) return;

    if (pts.length >= 2) {
      const prev = pts[pts.length - 2];
      const end = pts[pts.length - 1];
      const endFacing = Math.atan2(end.x - prev.x, end.z - prev.z);
      const ok = issueCoordinatedRouteOrder(
        state,
        state.selectedRegimentIds,
        pts,
        endFacing,
        waitForSync,
      );
      if (ok) {
        onFeedback(
          waitForSync
            ? 'Schlachtplan-Route gesetzt · Wartet auf Signal [G]'
            : 'Schlachtplan-Route vorgegeben',
        );
        onHudSync();
        setTick((t) => t + 1);
      }
    } else if (start) {
      issueMoveOrder(state, state.selectedRegimentIds, start.x, start.z);
      onFeedback('Marschziel auf Karte gesetzt');
      onHudSync();
      setTick((t) => t + 1);
    }
  }

  const windDeg = Math.round(
    (Math.atan2(state.weather.windX, state.weather.windZ) * 180) / Math.PI,
  );

  return (
    <div
      data-testid="tactical-map-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Taktische Schlachtplan-Karte"
      className="fixed inset-0 z-35 bg-[#12100d]/92 flex flex-col items-center justify-center p-2.5 sm:p-5"
    >
      <div className="hud-surface w-full max-w-[920px] flex flex-col overflow-hidden border-[#7a633d]">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#1a1612] border-b border-[#4e402e]">
          <div className="flex items-center gap-2.5 min-w-0">
            <MapIcon className="w-4 h-4 text-[#e6c27a] shrink-0" />
            <h2 className="font-display text-sm sm:text-base font-bold tracking-[0.06em] text-[#f5ebd6] whitespace-nowrap">
              Schlachtplan-Karte
            </h2>
            <span className="hidden sm:inline text-xs text-[#b8ac98] truncate">
              · {state.weather.label} ·{' '}
              {state.weather.fogOfWar
                ? `Sichtweite ${Math.round(state.weather.visibilityRadius)}m`
                : 'Volle Übersicht'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="map-pause-btn"
              onClick={onToggleTacticalPause}
              className={`px-2.5 py-1 text-xs font-semibold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                simSpeed === 0
                  ? 'bg-[#4a3717] border-[#f0c769] text-[#ffe5a3]'
                  : 'bg-[#211c16] border-[#594933] text-[#dfd4c0] hover:text-white'
              }`}
            >
              {simSpeed === 0 ? (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Weiter [Leertaste]</span>
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause [Leertaste]</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="map-close-btn"
              onClick={onClose}
              aria-label="Taktikkarte schließen"
              className="px-2.5 py-1 text-xs font-semibold bg-[#241e18] hover:bg-[#332a20] border border-[#6e593a] text-[#efe5d3] flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Schließen [K]</span>
            </button>
          </div>
        </div>

        {/* Interactive Parchment-Slate SVG Map Canvas */}
        <div className="relative bg-[#1b1914] flex items-center justify-center p-2 sm:p-3">
          <svg
            ref={svgRef}
            data-testid="tactical-map-svg"
            viewBox={`0 0 ${MAP_W} ${MAP_H}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onContextMenu={(e) => e.preventDefault()}
            className="w-full max-h-[64vh] aspect-[720/560] border border-[#5a4a33] bg-[#2a271f] touch-none select-none cursor-crosshair"
          >
            <defs>
              <radialGradient id="knollGrad" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#4c4732" stopOpacity="0.65" />
                <stop offset="60%" stopColor="#3c3a28" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#2a271f" stopOpacity="0" />
              </radialGradient>
              <mask id="fogMask">
                <rect x="0" y="0" width={MAP_W} height={MAP_H} fill="white" />
                {playerRegs.map((r) => (
                  <circle
                    key={`vis-${r.id}`}
                    cx={toMapX(r.x)}
                    cy={toMapY(r.z)}
                    r={scaleRadiusX(state.weather.visibilityRadius)}
                    fill="black"
                  />
                ))}
              </mask>
            </defs>

            {/* Subtle cartographic grid lines */}
            {[1, 2, 3, 4, 5].map((i) => (
              <line
                key={`gx-${i}`}
                x1={(MAP_W / 6) * i}
                y1={0}
                x2={(MAP_W / 6) * i}
                y2={MAP_H}
                stroke="#4a4232"
                strokeOpacity="0.28"
                strokeWidth="1"
              />
            ))}
            {[1, 2, 3].map((i) => (
              <line
                key={`gz-${i}`}
                x1={0}
                y1={(MAP_H / 4) * i}
                x2={MAP_W}
                y2={(MAP_H / 4) * i}
                stroke="#4a4232"
                strokeOpacity="0.28"
                strokeWidth="1"
              />
            ))}

            {/* Central Tactical Hilltop Contours */}
            <ellipse
              cx={toMapX(-3)}
              cy={toMapY(0)}
              rx={scaleRadiusX(13.5)}
              ry={scaleRadiusX(9.2)}
              fill="url(#knollGrad)"
              stroke="#6b6142"
              strokeOpacity="0.45"
              strokeDasharray="4 4"
            />
            <ellipse
              cx={toMapX(-3)}
              cy={toMapY(0)}
              rx={scaleRadiusX(7.5)}
              ry={scaleRadiusX(5.2)}
              fill="none"
              stroke="#82754f"
              strokeOpacity="0.55"
              strokeWidth="1.2"
            />
            <text
              x={toMapX(-3)}
              y={toMapY(0) + 3}
              textAnchor="middle"
              fill="#b8aa83"
              fontSize="10"
              fontWeight="600"
              opacity="0.78"
            >
              Anhöhe
            </text>

            {/* Cart Road */}
            <path
              d={roadPath}
              fill="none"
              stroke="#7c6848"
              strokeWidth="11"
              strokeOpacity="0.45"
              strokeLinecap="round"
            />

            {/* Winding Highland Stream */}
            <path
              d={riverPath}
              fill="none"
              stroke="#3a6b7d"
              strokeWidth="22"
              strokeOpacity="0.72"
              strokeLinecap="round"
            />
            {/* Stone Ford & Timber Bridge markers */}
            <rect
              x={toMapX(riverCenterX(1.5)) - 14}
              y={toMapY(1.5) - 10}
              width="28"
              height="20"
              fill="#6e6450"
              fillOpacity="0.75"
              stroke="#b5a480"
              strokeWidth="1"
            />
            <text
              x={toMapX(riverCenterX(1.5))}
              y={toMapY(1.5) + 3}
              textAnchor="middle"
              fill="#efe5cf"
              fontSize="9"
              fontWeight="700"
            >
              Furt
            </text>
            <rect
              x={toMapX(riverCenterX(-13)) - 16}
              y={toMapY(-13) - 6}
              width="32"
              height="12"
              fill="#7a5634"
              stroke="#d4b179"
              strokeWidth="1.2"
            />
            <text
              x={toMapX(riverCenterX(-13))}
              y={toMapY(-13) - 10}
              textAnchor="middle"
              fill="#e3cfa4"
              fontSize="9"
              fontWeight="600"
            >
              Brücke
            </text>

            {/* Tactical Cover Forest Zones */}
            {FOREST_ZONES.map((fz) => (
              <g key={fz.id}>
                <circle
                  cx={toMapX(fz.x)}
                  cy={toMapY(fz.z)}
                  r={scaleRadiusX(fz.radius)}
                  fill="#294222"
                  fillOpacity="0.62"
                  stroke="#5b8449"
                  strokeWidth="1.4"
                  strokeDasharray="5 3"
                />
                <text
                  x={toMapX(fz.x)}
                  y={toMapY(fz.z) + 3}
                  textAnchor="middle"
                  fill="#b5d69f"
                  fontSize="10"
                  fontWeight="600"
                >
                  {fz.name}
                </text>
              </g>
            ))}

            {/* Fog of War Dimming Shroud (Stages II & III) */}
            {state.weather.fogOfWar && (
              <rect
                x="0"
                y="0"
                width={MAP_W}
                height={MAP_H}
                fill="#0d1116"
                fillOpacity="0.54"
                mask="url(#fogMask)"
                pointerEvents="none"
              />
            )}

            {/* Player Feldherr Command Aura Circle (16m) */}
            {playerCommander && (
              <circle
                cx={toMapX(playerCommander.x)}
                cy={toMapY(playerCommander.z)}
                r={scaleRadiusX(COMMANDER_AURA_RADIUS)}
                fill="none"
                stroke="#e6c27a"
                strokeOpacity="0.48"
                strokeWidth="1.4"
                strokeDasharray="6 4"
                pointerEvents="none"
              />
            )}

            {/* Range Rings for Selected Ranged Regiments */}
            {playerRegs
              .filter(
                (r) =>
                  state.selectedRegimentIds.includes(r.id) &&
                  UNIT_DEFINITIONS[r.type].isRanged &&
                  !r.altMode &&
                  r.ammo > 0,
              )
              .map((r) => {
                const effRange =
                  UNIT_DEFINITIONS[r.type].attackRange *
                  (r.type === 'archer' ? state.weather.bowRangeMult : 1);
                return (
                  <circle
                    key={`rng-${r.id}`}
                    cx={toMapX(r.x)}
                    cy={toMapY(r.z)}
                    r={scaleRadiusX(effRange)}
                    fill="none"
                    stroke="#8ec7ff"
                    strokeOpacity="0.35"
                    strokeWidth="1.2"
                    strokeDasharray="3 4"
                    pointerEvents="none"
                  />
                );
              })}

            {/* Queued Routes & Sync-Wait Indicators */}
            {playerRegs.map((reg) => {
              const pts =
                reg.waypoints.length > 0
                  ? [{ x: reg.x, z: reg.z }, ...reg.waypoints]
                  : Math.hypot(reg.targetX - reg.x, reg.targetZ - reg.z) > 2.2
                    ? [
                        { x: reg.x, z: reg.z },
                        { x: reg.targetX, z: reg.targetZ },
                      ]
                    : [];
              if (pts.length < 2) return null;
              const isSel = state.selectedRegimentIds.includes(reg.id);
              const d = pts
                .map(
                  (p, i) =>
                    `${i === 0 ? 'M' : 'L'} ${toMapX(p.x).toFixed(1)} ${toMapY(p.z).toFixed(1)}`,
                )
                .join(' ');
              const end = pts[pts.length - 1];
              const stroke = reg.waitingForSync
                ? '#ffdf70'
                : isSel
                  ? '#f5d27b'
                  : '#b59352';
              return (
                <g key={`rt-${reg.id}`} pointerEvents="none">
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={isSel || reg.waitingForSync ? '2.4' : '1.4'}
                    strokeDasharray={reg.waitingForSync ? '6 4' : 'none'}
                    strokeOpacity={isSel || reg.waitingForSync ? '0.95' : '0.55'}
                  />
                  <circle
                    cx={toMapX(end.x)}
                    cy={toMapY(end.z)}
                    r={isSel || reg.waitingForSync ? '4.5' : '3'}
                    fill={stroke}
                  />
                  {reg.waitingForSync && (
                    <text
                      x={toMapX(end.x) + 7}
                      y={toMapY(end.z) + 3}
                      fill="#ffe588"
                      fontSize="10"
                      fontWeight="700"
                    >
                      [G]
                    </text>
                  )}
                </g>
              );
            })}

            {/* Active Freehand Route Stroke being Drawn */}
            {drawPts.length >= 2 && (
              <path
                d={drawPts
                  .map(
                    (p, i) =>
                      `${i === 0 ? 'M' : 'L'} ${toMapX(p.x).toFixed(1)} ${toMapY(p.z).toFixed(1)}`,
                  )
                  .join(' ')}
                fill="none"
                stroke="#fff0a6"
                strokeWidth="3"
                strokeLinecap="round"
                pointerEvents="none"
              />
            )}

            {/* Visible Mounted Messengers (Melder) */}
            {visibleMessengers.map((m) => {
              const target = state.regiments.find(
                (r) => r.id === m.targetRegimentId,
              );
              return (
                <g key={`msg-${m.id}`} pointerEvents="none">
                  {target && (
                    <line
                      x1={toMapX(m.x)}
                      y1={toMapY(m.z)}
                      x2={toMapX(target.x)}
                      y2={toMapY(target.z)}
                      stroke={m.team === 'player' ? '#f6d56b' : '#eb8273'}
                      strokeWidth="1.2"
                      strokeDasharray="3 3"
                      strokeOpacity="0.7"
                    />
                  )}
                  <polygon
                    points={`${toMapX(m.x)},${toMapY(m.z) - 5} ${toMapX(m.x) + 5},${toMapY(m.z)} ${toMapX(m.x)},${toMapY(m.z) + 5} ${toMapX(m.x) - 5},${toMapY(m.z)}`}
                    fill={m.team === 'player' ? '#ffe078' : '#eb7265'}
                    stroke="#14110d"
                    strokeWidth="1"
                  />
                </g>
              );
            })}

            {/* Enemy Regiments (Spotted or Last-Known Fog Ghost) */}
            {enemyRegs.map((reg) => {
              const hidden = state.weather.fogOfWar && !reg.spottedByPlayer;
              if (hidden) {
                if (
                  reg.lastSeenTimer <= 0 ||
                  reg.lastKnownX === null ||
                  reg.lastKnownZ === null
                ) {
                  return null;
                }
                return (
                  <g key={`eg-${reg.id}`} pointerEvents="none">
                    <circle
                      cx={toMapX(reg.lastKnownX)}
                      cy={toMapY(reg.lastKnownZ)}
                      r="11"
                      fill="#42211e"
                      fillOpacity="0.65"
                      stroke="#de8a7e"
                      strokeWidth="1.2"
                      strokeDasharray="3 2"
                    />
                    <text
                      x={toMapX(reg.lastKnownX)}
                      y={toMapY(reg.lastKnownZ) + 4}
                      textAnchor="middle"
                      fill="#f5cfc7"
                      fontSize="12"
                      fontWeight="700"
                    >
                      ?
                    </text>
                  </g>
                );
              }
              const mx = toMapX(reg.x);
              const my = toMapY(reg.z);
              const def = UNIT_DEFINITIONS[reg.type];
              return (
                <g key={`er-${reg.id}`}>
                  <rect
                    x={mx - 14}
                    y={my - 9}
                    width="28"
                    height="18"
                    fill={reg.isCommander ? '#8f2c1f' : '#a6332e'}
                    stroke={reg.isCommander ? '#f0c975' : '#f2aca4'}
                    strokeWidth={reg.isCommander ? '2' : '1.3'}
                  />
                  <text
                    x={mx}
                    y={my + 3.5}
                    textAnchor="middle"
                    fill="#fff2ed"
                    fontSize="9.5"
                    fontWeight="700"
                  >
                    {reg.isCommander ? '★' : def.shortName.slice(0, 3)}
                  </text>
                </g>
              );
            })}

            {/* Player Regiments (including Feldherr-Leibgarde [0]) */}
            {playerRegs.map((reg) => {
              const mx = toMapX(reg.x);
              const my = toMapY(reg.z);
              const isSel = state.selectedRegimentIds.includes(reg.id);
              const def = UNIT_DEFINITIONS[reg.type];
              return (
                <g key={`pr-${reg.id}`} className="cursor-pointer">
                  {isSel && (
                    <circle
                      cx={mx}
                      cy={my}
                      r="18"
                      fill="none"
                      stroke="#f6d578"
                      strokeWidth="1.8"
                    />
                  )}
                  <rect
                    x={mx - 15}
                    y={my - 10}
                    width="30"
                    height="20"
                    fill={
                      reg.isRouting
                        ? '#7d2824'
                        : reg.isCommander
                          ? '#26447a'
                          : '#2b5ca3'
                    }
                    stroke={
                      isSel
                        ? '#fff0c2'
                        : reg.isCommander
                          ? '#f0c975'
                          : '#9ac6ff'
                    }
                    strokeWidth={isSel || reg.isCommander ? '2' : '1.3'}
                  />
                  <text
                    x={mx}
                    y={my + 3.5}
                    textAnchor="middle"
                    fill="#f7f2e8"
                    fontSize="9.5"
                    fontWeight="700"
                  >
                    {reg.isCommander
                      ? '★0'
                      : `${reg.slotNumber}·${def.shortName.slice(0, 2)}`}
                  </text>
                </g>
              );
            })}

            {/* Map Corner Wind & Orientation Indicator */}
            <g transform={`translate(${MAP_W - 64}, 38)`} pointerEvents="none">
              <circle
                cx="0"
                cy="0"
                r="22"
                fill="#171410"
                fillOpacity="0.86"
                stroke="#6b5636"
                strokeWidth="1.2"
              />
              <text
                x="0"
                y="-11"
                textAnchor="middle"
                fill="#c7b89c"
                fontSize="8.5"
                fontWeight="700"
              >
                N
              </text>
              <g transform={`rotate(${windDeg})`}>
                <line
                  x1="0"
                  y1="9"
                  x2="0"
                  y2="-7"
                  stroke="#9ad4f5"
                  strokeWidth="2"
                />
                <polygon points="0,-10 -4,-4 4,-4" fill="#9ad4f5" />
              </g>
              <text
                x="0"
                y="33"
                textAnchor="middle"
                fill="#d6cab5"
                fontSize="9"
                fontWeight="600"
              >
                Wind
              </text>
            </g>
          </svg>
        </div>

        {/* Footer Controls: Regiment Quick-Select + Sync-Wait Toggle + Signal [G] */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#1a1612] border-t border-[#4e402e]">
          <div className="flex items-center gap-1.5 flex-wrap">
            {playerRegs.map((reg) => {
              const isSel = state.selectedRegimentIds.includes(reg.id);
              return (
                <button
                  key={`sel-${reg.id}`}
                  type="button"
                  onClick={(e) => {
                    onSelectRegiment(reg.id, e.shiftKey);
                    setTick((t) => t + 1);
                  }}
                  className={`px-2 py-1 text-[11px] font-semibold border cursor-pointer transition-colors ${
                    isSel
                      ? 'bg-[#3b2e1b] border-[#e6b95c] text-[#fff3d4]'
                      : 'bg-[#201c17] border-[#4d402f] text-[#d6cab5] hover:border-[#8f6e3c]'
                  }`}
                >
                  {reg.isCommander
                    ? '★ [0] Feldherr'
                    : `[${reg.slotNumber}] ${UNIT_DEFINITIONS[reg.type].shortName}`}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="map-wait-sync-toggle"
              onClick={onToggleWaitForSync}
              aria-pressed={waitForSync}
              className={`px-2.5 py-1 text-xs font-semibold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                waitForSync
                  ? 'bg-[#423216] border-[#f2ca70] text-[#fff0c2]'
                  : 'bg-[#201c17] border-[#574834] text-[#d6cab5] hover:border-[#9e7c44]'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Auf Signal [G] warten: {waitForSync ? 'An' : 'Aus'}</span>
            </button>

            <button
              type="button"
              data-testid="map-sync-signal-btn"
              disabled={waitingCount === 0}
              onClick={() => {
                onTriggerSyncSignal();
                setTick((t) => t + 1);
              }}
              className={`px-3 py-1 text-xs font-bold border flex items-center gap-1.5 cursor-pointer disabled:opacity-45 transition-colors ${
                waitingCount > 0
                  ? 'bg-[#b88636] hover:bg-[#cf9940] border-[#f5d896] text-[#14110d]'
                  : 'bg-[#201c17] border-[#4d402f] text-[#9e927f]'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              <span>Angriff-Signal [G]{waitingCount > 0 ? ` (${waitingCount})` : ''}</span>
            </button>
          </div>
        </div>

        <div className="px-3.5 py-1.5 bg-[#15120f] border-t border-[#3b3124] flex items-center justify-between text-[11px] text-[#b8ac98] gap-2">
          <span className="truncate">
            Regiment anklicken · Über die Karte ziehen für exakten Laufweg mit End-Ausrichtung · Feind anklicken für Angriff
          </span>
          <span className="hidden md:flex items-center gap-1 shrink-0 text-[#c9bda8]">
            <Wind className="w-3.5 h-3.5 text-[#9ad4f5]" />
            <span>{state.weather.summary}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
