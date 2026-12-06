import {
  ChevronDown,
  ChevronUp,
  Compass,
  FastForward,
  Flag,
  HelpCircle,
  Map as MapIcon,
  Megaphone,
  Minus,
  Monitor,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Route,
  Smartphone,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  TEMPERAMENT_DESCRIPTIONS,
  TEMPERAMENT_LABELS,
} from '../game/realism';
import {
  computeStaminaMultipliers,
  getMoraleTier,
  MIND_STATE_LABELS,
  STANCE_DESCRIPTIONS,
  STANCE_LABELS,
} from '../game/tactics';
import type {
  BuildSelection,
  CombatToolMode,
  ControlMode,
  FormationShape,
  HudSnapshot,
  SimSpeed,
} from '../game/types';
import {
  FORT_ORDER,
  FORTIFICATION_DEFINITIONS,
  UNIT_DEFINITIONS,
  UNIT_ORDER,
} from '../game/units';
import { MobileCommandDock } from './MobileCommandDock';
import {
  FormationIcon,
  FortIcon,
  TemperamentIcon,
  UnitClassIcon,
  WeatherIcon,
} from './UnitIcons';

interface BattleHudProps {
  hud: HudSnapshot;
  controlMode: ControlMode;
  onToggleControlMode: () => void;
  tutorialOpen: boolean;
  onToggleTutorial: () => void;
  demoMode?: boolean;
  combatTool: CombatToolMode;
  onChangeCombatTool: (tool: CombatToolMode) => void;
  tacticalMapOpen: boolean;
  onToggleTacticalMap: () => void;
  waitForSync: boolean;
  onToggleWaitForSync: () => void;
  onTriggerSyncSignal: () => void;
  onSelectCommander: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRotateLeft: () => void;
  onRotateRight: () => void;
  onResetView: () => void;
  dockCollapsed: boolean;
  onToggleDock: () => void;
  muted: boolean;
  onToggleMute: () => void;
  simSpeed: SimSpeed;
  onSetSimSpeed: (speed: SimSpeed) => void;
  onCycleMobileSpeed: () => void;
  onToggleTacticalPause: () => void;
  onPause: () => void;
  onResetBattle: () => void;
  // Bauphase controls
  buildSelection: BuildSelection;
  onSelectBuildTool: (sel: BuildSelection) => void;
  buildFormation: FormationShape;
  onSelectBuildFormation: (shape: FormationShape) => void;
  onRotatePlacement: () => void;
  onRemoveSelected: () => void;
  onApplyPreset: () => void;
  onClearArmy: () => void;
  onStartCombat: () => void;
  // Kampfphase controls
  onSelectRegiment: (id: number, additive: boolean) => void;
  onSelectAll: () => void;
  onCycleStance: () => void;
  onToggleAltMode: () => void;
  onSetCombatFormation: (shape: FormationShape) => void;
  onTriggerRally: () => void;
  onClearWaypoints: () => void;
  feedbackText: string | null;
}

const FORMATION_LABELS: Record<FormationShape, string> = {
  line: 'Linie',
  wedge: 'Keil',
  shieldwall: 'Schildwall',
};

const SPEED_OPTIONS: Array<{ value: SimSpeed; label: string; title: string }> = [
  { value: 0, label: '0×', title: 'Befehlspause [Leertaste]' },
  { value: 0.5, label: '0,5×', title: 'Zeitlupe (0,5× Tempo)' },
  { value: 1, label: '1×', title: 'Realistisches Gefechtstempo (1×)' },
  { value: 2, label: '2×', title: 'Beschleunigt (2×)' },
];

export function BattleHud({
  hud,
  controlMode,
  onToggleControlMode,
  tutorialOpen,
  onToggleTutorial,
  demoMode = false,
  combatTool,
  onChangeCombatTool,
  tacticalMapOpen,
  onToggleTacticalMap,
  waitForSync,
  onToggleWaitForSync,
  onTriggerSyncSignal,
  onSelectCommander,
  onZoomIn,
  onZoomOut,
  onRotateRight,
  onResetView,
  dockCollapsed,
  onToggleDock,
  muted,
  onToggleMute,
  simSpeed,
  onSetSimSpeed,
  onCycleMobileSpeed,
  onToggleTacticalPause,
  onPause,
  onResetBattle,
  buildSelection,
  onSelectBuildTool,
  buildFormation,
  onSelectBuildFormation,
  onRotatePlacement,
  onRemoveSelected,
  onApplyPreset,
  onClearArmy,
  onStartCombat,
  onSelectRegiment,
  onSelectAll,
  onCycleStance,
  onToggleAltMode,
  onSetCombatFormation,
  onTriggerRally,
  onClearWaypoints,
  feedbackText,
}: BattleHudProps) {
  const isBuild = hud.phase === 'build';
  const isMobileMode = controlMode === 'mobile';
  const fogMasked =
    !isBuild &&
    hud.weather.fogOfWar &&
    hud.spottedEnemyCount < hud.totalEnemyRegiments;
  const displayedEnemyNum = fogMasked ? hud.spottedEnemyAlive : hud.enemyAlive;
  const totalAlive = Math.max(
    1,
    hud.playerAlive + (fogMasked && hud.spottedEnemyCount === 0 ? hud.playerAlive : displayedEnemyNum),
  );
  const playerShare = Math.round((hud.playerAlive / totalAlive) * 100);

  const selectedReg =
    (hud.playerCommander?.selected ? hud.playerCommander : null) ??
    hud.playerRegiments.find((r) => r.selected) ??
    null;
  const rallyReady = hud.rallyCooldown <= 0.05;
  const recentDispatches = hud.dispatches.slice(0, 3);
  const combatCards = hud.playerCommander
    ? [hud.playerCommander, ...hud.playerRegiments]
    : hud.playerRegiments;

  // Format elapsed combat time MM:SS
  const mins = Math.floor(hud.elapsedCombatTime / 60);
  const secs = Math.floor(hud.elapsedCombatTime % 60);
  const timeStr = `${mins}:${secs < 10 ? '0' : ''}${secs}`;

  const utilBtnSize = isMobileMode
    ? 'w-[32px] h-[32px] sm:w-10 sm:h-10'
    : 'w-9 h-9';

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-2 sm:p-4 pt-safe pb-safe">
      {/* TOP PERIMETER BAR (Compact corner clusters, unobstructed center) */}
      <div className="flex items-start justify-between gap-1.5 sm:gap-4">
        {/* Top-Left: Phase, Stage, Weather & Live Gold / Strength */}
        <div className="pointer-events-auto hud-surface px-2.5 py-1.5 sm:px-4 sm:py-2.5 min-w-0 flex items-center gap-3 sm:gap-5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2 text-[10px] sm:text-[11px] font-semibold tracking-[0.06em] text-[#d6b370] truncate">
              <span className="shrink-0">
                {demoMode ? 'Demo' : isBuild ? 'Bauphase' : 'Kampf'}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <span className="text-[#c7b89c] hidden sm:inline truncate">
                {hud.stageName}
              </span>
              <span aria-hidden="true" className="hidden md:inline text-[#6e5d45]">
                ·
              </span>
              <span
                className="hidden md:inline-flex items-center gap-1 text-[#b8cde0] font-medium shrink-0"
                title={hud.weather.summary}
                data-testid="weather-status"
              >
                <WeatherIcon weather={hud.weather.type} className="w-3 h-3" />
                <span>{hud.weather.label}</span>
              </span>
              {!isBuild && hud.weather.fogOfWar && (
                <>
                  <span aria-hidden="true" className="hidden lg:inline text-[#6e5d45]">
                    ·
                  </span>
                  <span className="hidden lg:inline text-[#c9bda8] font-mono-num shrink-0">
                    Späher {hud.spottedEnemyCount}/{hud.totalEnemyRegiments}
                  </span>
                </>
              )}
              {!isBuild && (
                <span className="sm:hidden font-mono-num text-[#c7b89c] pl-1">
                  {timeStr}
                </span>
              )}
            </div>

            {isBuild ? (
              <div className="mt-0.5 flex items-baseline gap-2 sm:gap-4">
                <div className="flex items-baseline gap-1 sm:gap-1.5">
                  <span
                    className="font-mono-num text-lg sm:text-2xl font-bold text-[#f4d484] leading-none"
                    data-testid="gold-display"
                  >
                    {hud.gold}
                  </span>
                  <span className="text-[10px] sm:text-[11px] font-semibold text-[#c7b89c]">
                    Gold
                  </span>
                </div>
                <span className="text-[11px] sm:text-xs font-mono-num text-[#d7ccb8] whitespace-nowrap">
                  <span className="hidden sm:inline">Regimenter </span>
                  <span className="sm:hidden">Reg </span>
                  {hud.playerRegimentCount}/{hud.maxRegiments}
                </span>
                <span className="hidden md:inline text-xs font-mono-num text-[#b8ac98] whitespace-nowrap">
                  Befestigungen {hud.fortificationCount}/6
                </span>
              </div>
            ) : (
              <div className="mt-0.5 sm:mt-1 flex items-center gap-1.5 sm:gap-3">
                <div className="flex items-baseline gap-1">
                  <span
                    className="font-mono-num text-base sm:text-xl font-bold text-[#7cb8ff] leading-none"
                    data-testid="player-alive-count"
                  >
                    {hud.playerAlive}
                  </span>
                  <span className="hidden sm:inline text-[11px] text-[#b8ac98]">
                    Eigene
                  </span>
                </div>
                <div
                  className={`w-12 sm:w-36 h-2 overflow-hidden border border-[#5e4d37] shrink-0 ${
                    fogMasked && hud.spottedEnemyCount === 0
                      ? 'bg-[#3c4552]'
                      : 'bg-[#8c2724]'
                  }`}
                  aria-label={
                    fogMasked
                      ? `Gesichtete Feinde: ${hud.spottedEnemyAlive}`
                      : `Truppenverhältnis ${hud.playerAlive} zu ${hud.enemyAlive}`
                  }
                >
                  <div
                    className="h-full bg-[#3875c4] transition-[width] duration-200"
                    style={{ width: `${playerShare}%` }}
                  />
                </div>
                <div className="flex items-baseline gap-1">
                  <span
                    className="font-mono-num text-base sm:text-xl font-bold text-[#f0746c] leading-none"
                    data-testid="enemy-alive-count"
                  >
                    {fogMasked
                      ? hud.spottedEnemyCount === 0
                        ? '?'
                        : `${hud.spottedEnemyAlive}+`
                      : hud.enemyAlive}
                  </span>
                  <span className="hidden sm:inline text-[11px] text-[#b8ac98]">
                    {fogMasked ? 'Gesichtet' : 'Feinde'}
                  </span>
                </div>
                <span className="hidden sm:inline text-xs font-mono-num text-[#c7b89c] pl-1">
                  {timeStr}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Center Status Banner: Befehlspause / Route Mode / Transient Feedback */}
        <div className="hidden sm:flex flex-col items-center gap-1.5 min-w-0">
          {!isBuild && !demoMode && simSpeed === 0 && (
            <div
              data-testid="tactical-pause-banner"
              className="pointer-events-auto hud-surface px-3.5 py-1.5 border-[#e6b95c] flex items-center gap-2.5 text-xs font-semibold text-[#f7da92] whitespace-nowrap"
            >
              <span>Befehlspause · Routen & Befehle frei planbar</span>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleTacticalPause();
                }}
                className="px-2 py-0.5 bg-[#b88636] hover:bg-[#cf9940] text-[#14110d] font-bold text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>Weiter</span>
              </button>
            </div>
          )}

          {!isBuild && !demoMode && combatTool === 'route' && (
            <div
              data-testid="route-mode-banner"
              className="pointer-events-auto hud-surface-subtle px-3.5 py-1.5 border-[#e6b95c] flex items-center gap-2 text-xs font-semibold text-[#ffe8ad] whitespace-nowrap"
            >
              <Route className="w-3.5 h-3.5 text-[#f4c96b]" />
              <span>
                Laufweg zeichnen{waitForSync ? ' (wartet auf Signal [G])' : ''}: Ziehe den exakten Pfad über das Gelände
              </span>
              <button
                type="button"
                tabIndex={-1}
                onClick={onToggleWaitForSync}
                aria-pressed={waitForSync}
                className={`px-1.5 py-0.5 border text-[11px] cursor-pointer ${
                  waitForSync
                    ? 'bg-[#453415] border-[#f2ca70] text-[#fff2c2]'
                    : 'bg-[#211c16] border-[#6e5a3a] text-[#d6cab5]'
                }`}
              >
                Auf Signal [G]: {waitForSync ? 'An' : 'Aus'}
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={() => onChangeCombatTool('command')}
                className="px-1.5 py-0.5 bg-[#2a2218] border border-[#6e5a3a] text-[11px] text-[#e8decb] hover:text-white cursor-pointer"
              >
                Fertig [C]
              </button>
            </div>
          )}

          {feedbackText && (
            <div
              role="status"
              className="hud-surface-subtle px-3.5 py-1.5 text-xs font-semibold text-[#f4d484] tracking-wide whitespace-nowrap max-w-[46vw] truncate"
            >
              {feedbackText}
            </div>
          )}
        </div>

        {/* Mobile Tactical Pause / Feedback Strip */}
        {!isBuild && !demoMode && simSpeed === 0 ? (
          <div
            data-testid="mobile-tactical-pause-banner"
            className="sm:hidden pointer-events-auto fixed top-[60px] left-2 right-[54px] hud-surface px-2.5 py-1 border-[#e6b95c] flex items-center justify-between gap-2 text-[11px] font-semibold text-[#f7da92]"
          >
            <span className="truncate">Befehlspause · Routen planbar</span>
            <button
              type="button"
              tabIndex={-1}
              onClick={onToggleTacticalPause}
              className="px-2 py-0.5 bg-[#b88636] text-[#14110d] font-bold text-[10px] shrink-0 cursor-pointer"
            >
              Weiter
            </button>
          </div>
        ) : (
          feedbackText && (
            <div
              role="status"
              className={`${
                tutorialOpen || demoMode ? 'hidden' : 'block sm:hidden'
              } fixed top-[62px] left-1/2 -translate-x-1/2 hud-surface-subtle px-3 py-1 text-[11px] font-semibold text-[#f4d484] tracking-wide whitespace-nowrap max-w-[80vw] truncate`}
            >
              {feedbackText}
            </div>
          )
        )}

        {/* Top-Right: 4-Stage Pacing Bar (0x/0.5x/1x/2x) + Utility Buttons */}
        <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 shrink-0">
          {!isBuild && !isMobileMode && (
            <div
              className="hud-surface h-9 flex items-stretch divide-x divide-[#433728]"
              role="group"
              aria-label="Gefechtstempo"
            >
              {SPEED_OPTIONS.map((opt) => {
                const active = simSpeed === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    tabIndex={-1}
                    data-testid={`speed-${opt.value}`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSetSimSpeed(opt.value);
                    }}
                    aria-pressed={active}
                    title={opt.title}
                    className={`px-2 text-[11px] font-mono-num font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      active
                        ? opt.value === 0
                          ? 'bg-[#4a3717] text-[#ffe5a3]'
                          : 'bg-[#33291d] text-[#f4d484]'
                        : 'text-[#bfb29d] hover:text-white'
                    }`}
                  >
                    {opt.value === 0 && <Pause className="w-3 h-3" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            tabIndex={-1}
            data-testid="tutorial-toggle"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleTutorial();
            }}
            aria-label={tutorialOpen ? 'Tutorial ausblenden' : 'Tutorial öffnen'}
            aria-pressed={tutorialOpen}
            title="Tutorial & Hilfe"
            className={`${utilBtnSize} hud-surface flex items-center justify-center cursor-pointer transition-colors ${
              tutorialOpen
                ? 'text-[#f4d484] border-[#d6ab5c]'
                : 'text-[#dfd4c0] hover:text-white'
            }`}
          >
            <HelpCircle className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            data-testid="control-mode-toggle"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleControlMode();
            }}
            aria-label={
              isMobileMode
                ? 'Auf Desktop-Steuerung wechseln'
                : 'Auf Mobil-Steuerung wechseln'
            }
            aria-pressed={isMobileMode}
            title={
              isMobileMode
                ? 'Mobil-Steuerung aktiv (Klicken für Desktop)'
                : 'Desktop-Steuerung aktiv (Klicken für Mobil)'
            }
            className={`${utilBtnSize} hud-surface flex items-center justify-center cursor-pointer transition-colors ${
              isMobileMode
                ? 'text-[#f4d484] border-[#d6ab5c]'
                : 'text-[#dfd4c0] hover:text-white'
            }`}
          >
            {isMobileMode ? (
              <Smartphone className="w-4 h-4" />
            ) : (
              <Monitor className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Ton aktivieren' : 'Ton stumm schalten'}
            title="Ton [M]"
            className={`${utilBtnSize} hud-surface flex items-center justify-center text-[#dfd4c0] hover:text-white cursor-pointer transition-colors`}
          >
            {muted ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onResetBattle();
            }}
            aria-label="Zurück zur Bauphase"
            title="Neu aufstellen"
            className={`${utilBtnSize} hud-surface flex items-center justify-center text-[#dfd4c0] hover:text-white cursor-pointer transition-colors`}
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Spiel pausieren"
            title="Pause [Esc]"
            className={`${utilBtnSize} hud-surface flex items-center justify-center text-[#dfd4c0] hover:text-white cursor-pointer transition-colors`}
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* LIVE FELDHERR-MELDUNGEN (Autonomous Soldier Decisions & Morale Feed — top-left under strength bar) */}
      {!isBuild && !demoMode && !tutorialOpen && !tacticalMapOpen && recentDispatches.length > 0 && (
        <aside
          data-testid="dispatch-feed"
          aria-label="Feldherr-Meldungen"
          className="hidden sm:flex fixed left-4 top-[82px] z-15 pointer-events-none flex-col gap-1 max-w-[340px]"
        >
          {recentDispatches.map((d) => {
            const cardTone =
              d.kind === 'morale' || d.kind === 'warning'
                ? 'border-[#7a3a35] bg-[#241615]/92 text-[#f7dcd8]'
                : d.kind === 'initiative'
                  ? 'border-[#78542a] bg-[#241c13]/92 text-[#f5e3c6]'
                  : d.kind === 'rally'
                    ? 'border-[#8a6d33] bg-[#241e13]/92 text-[#faecc8]'
                    : 'border-[#3d5470] bg-[#161c24]/92 text-[#e0eaf5]';
            return (
              <div
                key={d.id}
                className={`border ${cardTone} px-2.5 py-1 text-[11px] leading-snug shadow-sm`}
              >
                {d.text}
              </div>
            );
          })}
        </aside>
      )}

      {/* ONE-HANDED MOBILE RIGHT RAIL: Speed (0x/0.5x/1x/2x) + Camera Zoom/Rotate/Reset */}
      {isMobileMode && (
        <div
          className="fixed right-2 sm:right-4 top-[66px] sm:top-[34%] z-20 pointer-events-auto flex flex-col gap-1.5"
          role="group"
          aria-label="Kamera-Steuerung"
        >
          {!isBuild && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="mobile-speed-btn"
              onClick={onCycleMobileSpeed}
              aria-label={`Gefechtstempo wechseln (aktuell ${simSpeed}x)`}
              title="Tempo 0x / 0,5x / 1x / 2x"
              className={`w-10 h-10 sm:w-11 sm:h-11 hud-surface flex flex-col items-center justify-center text-[10px] font-mono-num font-bold cursor-pointer transition-colors ${
                simSpeed === 0
                  ? 'text-[#ffe5a3] bg-[#3f2f14] border-[#f0c769]'
                  : simSpeed !== 1
                    ? 'text-[#f4d484] border-[#d6ab5c]'
                    : 'text-[#efe4cf]'
              }`}
            >
              {simSpeed === 0 ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <FastForward className="w-3.5 h-3.5" />
              )}
              <span className="leading-none mt-0.5">
                {simSpeed === 0.5 ? '0,5×' : `${simSpeed}×`}
              </span>
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            onClick={onZoomIn}
            aria-label="Heranzoomen"
            title="Heranzoomen"
            className="w-10 h-10 sm:w-11 sm:h-11 hud-surface flex items-center justify-center text-[#efe4cf] active:bg-[#33291d] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={onZoomOut}
            aria-label="Herauszoomen"
            title="Herauszoomen"
            className="w-10 h-10 sm:w-11 sm:h-11 hud-surface flex items-center justify-center text-[#efe4cf] active:bg-[#33291d] cursor-pointer"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={onRotateRight}
            aria-label="Kamera drehen"
            title="Kamera drehen"
            className="w-10 h-10 sm:w-11 sm:h-11 hud-surface flex items-center justify-center text-[#efe4cf] active:bg-[#33291d] cursor-pointer"
          >
            <RotateCw className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={onResetView}
            aria-label="Kamera zurücksetzen"
            title="Kamera zurücksetzen"
            className="w-10 h-10 sm:w-11 sm:h-11 hud-surface flex items-center justify-center text-[#d6b370] active:bg-[#33291d] cursor-pointer"
          >
            <Compass className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* UNIFIED COLLAPSIBLE BOTTOM COMMAND DOCK (hidden during live 3D Demo Battles) */}
      {!demoMode && (
      <div className="flex flex-col items-center">
        {/* Collapse / Expand Drawer Handle */}
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleDock();
          }}
          aria-expanded={!dockCollapsed}
          aria-label={
            dockCollapsed
              ? 'Befehlsleiste einblenden'
              : 'Befehlsleiste ausblenden'
          }
          className="pointer-events-auto hud-surface-subtle border-b-0 px-3 py-1 text-[11px] font-medium text-[#d6cab5] hover:text-white flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Steuerung einblenden</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Steuerung ausblenden</span>
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="pointer-events-auto hud-surface w-full max-w-[1040px] px-2 py-2 sm:px-3.5 sm:py-3">
            {isMobileMode ? (
              <MobileCommandDock
                hud={hud}
                combatTool={combatTool}
                onChangeCombatTool={onChangeCombatTool}
                onToggleTacticalMap={onToggleTacticalMap}
                onTriggerSyncSignal={onTriggerSyncSignal}
                onSelectCommander={onSelectCommander}
                buildSelection={buildSelection}
                onSelectBuildTool={onSelectBuildTool}
                buildFormation={buildFormation}
                onSelectBuildFormation={onSelectBuildFormation}
                onRotatePlacement={onRotatePlacement}
                onRemoveSelected={onRemoveSelected}
                onApplyPreset={onApplyPreset}
                onClearArmy={onClearArmy}
                onStartCombat={onStartCombat}
                onSelectRegiment={onSelectRegiment}
                onSelectAll={onSelectAll}
                onCycleStance={onCycleStance}
                onToggleAltMode={onToggleAltMode}
                onSetCombatFormation={onSetCombatFormation}
                onTriggerRally={onTriggerRally}
              />
            ) : isBuild ? (
              /* DESKTOP BAUPHASE DOCK */
              <div className="flex flex-col gap-2.5">
                <div className="flex items-stretch gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {UNIT_ORDER.map((uType) => {
                    const def = UNIT_DEFINITIONS[uType];
                    const active =
                      buildSelection.kind === 'unit' &&
                      buildSelection.type === uType;
                    const cantAfford =
                      hud.gold < def.cost ||
                      hud.playerRegimentCount >= hud.maxRegiments;
                    return (
                      <button
                        key={uType}
                        type="button"
                        onClick={() =>
                          onSelectBuildTool({ kind: 'unit', type: uType })
                        }
                        aria-pressed={active}
                        title={`${def.name} (${def.cost} Gold) — ${def.counterHint}`}
                        className={`flex-1 min-w-[92px] px-2 py-1.5 text-left border transition-colors cursor-pointer shrink-0 ${
                          active
                            ? 'bg-[#33291d] border-[#e0b25c] text-[#fff6e3]'
                            : cantAfford
                              ? 'bg-[#191613] border-[#3b3328] text-[#7c7264]'
                              : 'bg-[#1f1b16] border-[#4e4131] text-[#dfd4c0] hover:border-[#9e7a42]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <UnitClassIcon
                            type={uType}
                            className={`w-4 h-4 shrink-0 ${active ? 'text-[#f2c977]' : 'text-[#89b5ec]'}`}
                          />
                          <span className="font-mono-num text-[11px] font-semibold text-[#e6c27a]">
                            {def.cost}
                          </span>
                        </div>
                        <div className="mt-1 text-xs font-semibold truncate">
                          {def.shortName}
                        </div>
                        <div className="text-[10px] text-[#b3a691] truncate">
                          {def.count} Mann
                        </div>
                      </button>
                    );
                  })}

                  <div
                    className="w-px bg-[#4a3e2e] mx-0.5 shrink-0"
                    aria-hidden="true"
                  />

                  {FORT_ORDER.map((fType) => {
                    const def = FORTIFICATION_DEFINITIONS[fType];
                    const active =
                      buildSelection.kind === 'fort' &&
                      buildSelection.type === fType;
                    const cantAfford =
                      hud.gold < def.cost || hud.fortificationCount >= 6;
                    return (
                      <button
                        key={fType}
                        type="button"
                        onClick={() =>
                          onSelectBuildTool({ kind: 'fort', type: fType })
                        }
                        aria-pressed={active}
                        title={`${def.name} (${def.cost} Gold) — ${def.role}`}
                        className={`flex-1 min-w-[92px] px-2 py-1.5 text-left border transition-colors cursor-pointer shrink-0 ${
                          active
                            ? 'bg-[#2a271c] border-[#82cf9a] text-[#f5f9f2]'
                            : cantAfford
                              ? 'bg-[#191613] border-[#3b3328] text-[#7c7264]'
                              : 'bg-[#1e1b15] border-[#4a4332] text-[#dfd4c0] hover:border-[#78a885]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <FortIcon
                            type={fType}
                            className={`w-4 h-4 shrink-0 ${active ? 'text-[#88dba2]' : 'text-[#c9a366]'}`}
                          />
                          <span className="font-mono-num text-[11px] font-semibold text-[#e6c27a]">
                            {def.cost}
                          </span>
                        </div>
                        <div className="mt-1 text-xs font-semibold truncate">
                          {def.name}
                        </div>
                        <div className="text-[10px] text-[#b3a691] truncate">
                          Bauwerk
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#433728]/70">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onSelectBuildTool({ kind: 'move' })}
                      aria-pressed={buildSelection.kind === 'move'}
                      className={`px-2.5 py-1.5 text-xs font-medium border cursor-pointer whitespace-nowrap transition-colors ${
                        buildSelection.kind === 'move'
                          ? 'bg-[#33291d] border-[#e0b25c] text-[#fff6e3]'
                          : 'bg-[#1d1915] border-[#4a3e2e] text-[#d6cab5] hover:border-[#8f6e3c]'
                      }`}
                    >
                      Verschieben
                    </button>

                    <div
                      className="flex items-center border border-[#4a3e2e] bg-[#181512]"
                      role="group"
                      aria-label="Formationsform"
                    >
                      {(['line', 'wedge', 'shieldwall'] as FormationShape[]).map(
                        (shape) => (
                          <button
                            key={shape}
                            type="button"
                            onClick={() => onSelectBuildFormation(shape)}
                            aria-pressed={buildFormation === shape}
                            className={`px-2.5 py-1.5 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                              buildFormation === shape
                                ? 'bg-[#362c1e] text-[#f5d388]'
                                : 'text-[#c4b6a0] hover:text-white'
                            }`}
                          >
                            <FormationIcon shape={shape} className="w-3.5 h-3.5" />
                            <span>{FORMATION_LABELS[shape]}</span>
                          </button>
                        ),
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={onRotatePlacement}
                      title="Ausrichtung drehen [R]"
                      className="px-2.5 py-1.5 text-xs font-medium bg-[#1d1915] border border-[#4a3e2e] text-[#d6cab5] hover:border-[#8f6e3c] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>Drehen [R]</span>
                    </button>

                    {selectedReg && (
                      <button
                        type="button"
                        onClick={onRemoveSelected}
                        title="Ausgewähltes Regiment entfernen & erstatten [Entf]"
                        className="px-2.5 py-1.5 text-xs font-medium bg-[#291816] border border-[#783834] text-[#f0a59e] hover:bg-[#381f1c] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Erstatten</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={onApplyPreset}
                      className="px-2.5 py-1.5 text-xs font-medium bg-[#1d1915] border border-[#4a3e2e] text-[#d6cab5] hover:border-[#8f6e3c] cursor-pointer whitespace-nowrap"
                    >
                      Standard-Heer
                    </button>
                    <button
                      type="button"
                      onClick={onClearArmy}
                      className="px-2.5 py-1.5 text-xs font-medium bg-[#1d1915] border border-[#4a3e2e] text-[#b8ac98] hover:text-[#f0a59e] cursor-pointer whitespace-nowrap"
                    >
                      Leeren
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={hud.playerRegimentCount === 0}
                    onClick={onStartCombat}
                    className="px-5 py-2 bg-[#b88636] hover:bg-[#cf9940] disabled:bg-[#3a3329] disabled:text-[#7a7060] text-[#14110d] font-display font-bold text-sm tracking-[0.06em] border border-[#f0cf88] disabled:border-[#4e4538] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap transition-colors"
                  >
                    Schlacht starten
                  </button>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#bfb29d] gap-2">
                  <span className="truncate">
                    {buildSelection.kind === 'unit'
                      ? `${UNIT_DEFINITIONS[buildSelection.type].name}: ${UNIT_DEFINITIONS[buildSelection.type].role} — ${UNIT_DEFINITIONS[buildSelection.type].counterHint}`
                      : buildSelection.kind === 'fort'
                        ? `${FORTIFICATION_DEFINITIONS[buildSelection.type].name}: ${FORTIFICATION_DEFINITIONS[buildSelection.type].role}`
                        : 'Linksklick wählt ein Regiment, ein weiterer Klick verschiebt es in die Aufstellungszone.'}
                  </span>
                  <span className="hidden md:inline whitespace-nowrap shrink-0">
                    Linksklick platzieren · Rechtsklick entfernen
                  </span>
                </div>
              </div>
            ) : (
              /* DESKTOP KAMPFPHASE DOCK */
              <div className="flex flex-col gap-2">
                <div
                  className="grid gap-1.5"
                  style={{
                    gridTemplateColumns: `repeat(${Math.max(1, combatCards.length)}, minmax(0, 1fr))`,
                  }}
                >
                  {combatCards.map((reg) => {
                    const def = UNIT_DEFINITIONS[reg.type];
                    const dead = reg.aliveCount === 0;
                    const moraleTier = getMoraleTier(reg.morale);
                    const stamina = computeStaminaMultipliers(reg.fatigue);
                    const isAutonomous =
                      reg.mindState !== 'obeying' && reg.mindState !== 'rallied';
                    const mindColor =
                      reg.mindState === 'routing'
                        ? 'text-[#ff9c94]'
                        : reg.waitingForSync
                          ? 'text-[#ffe585]'
                          : reg.mindState === 'eager_pursuit'
                            ? 'text-[#f6ae6b]'
                            : reg.mindState === 'bracing' ||
                                reg.mindState === 'skirmish_evade' ||
                                reg.mindState === 'shield_turn' ||
                                reg.mindState === 'flank_rescue'
                              ? 'text-[#87d9e6]'
                              : reg.mindState === 'cautious_hesitate' ||
                                  reg.mindState === 'holding_fire'
                                ? 'text-[#e5c278]'
                                : 'text-[#b8ac98]';
                    const tempColor =
                      reg.temperament === 'hotheaded'
                        ? 'text-[#f29b5e]'
                        : reg.temperament === 'cautious'
                          ? 'text-[#8bc9e8]'
                          : 'text-[#c9b998]';

                    const rightStat =
                      reg.isCommander
                        ? dead
                          ? 'Gefallen'
                          : 'Aura 16m'
                        : reg.maxAmmo > 0
                          ? reg.fireRiskStatus === 'empty'
                            ? 'Leer'
                            : reg.fireRiskStatus === 'blocked'
                              ? 'Blockiert'
                              : `${reg.ammo}/${reg.maxAmmo}`
                          : stamina.label;

                    return (
                      <button
                        key={reg.id}
                        type="button"
                        disabled={dead}
                        data-testid={
                          reg.isCommander
                            ? 'commander-card'
                            : `regiment-card-${reg.slotNumber}`
                        }
                        onClick={(e) =>
                          reg.isCommander
                            ? onSelectCommander()
                            : onSelectRegiment(reg.id, e.shiftKey)
                        }
                        aria-pressed={reg.selected}
                        title={`${def.name} · ${TEMPERAMENT_LABELS[reg.temperament]} (${TEMPERAMENT_DESCRIPTIONS[reg.temperament]}) · Moral ${Math.round(reg.morale)}% · Ausdauer: ${stamina.label} · ${reg.mindReason}`}
                        className={`px-2 py-1.5 text-left border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          reg.isRouting
                            ? 'bg-[#361816] border-[#df645a] text-[#ffe1de]'
                            : reg.selected
                              ? 'bg-[#33291d] border-[#e6b95c] text-[#fff6e3]'
                              : reg.isCommander
                                ? 'bg-[#221d15] border-[#8c6f3b] text-[#f5e7c8] hover:border-[#d6ab5c]'
                                : 'bg-[#1c1814] border-[#4b3f30] text-[#dfd4c0] hover:border-[#8c6e3f]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="font-mono-num text-[11px] font-bold text-[#e6c27a]">
                              [{reg.slotNumber}]
                            </span>
                            <UnitClassIcon
                              type={reg.type}
                              className={`w-3.5 h-3.5 shrink-0 ${
                                reg.isCommander ? 'text-[#f0c96e]' : 'text-[#7cb8ff]'
                              }`}
                            />
                            <span className="text-xs font-semibold truncate">
                              {def.shortName}
                            </span>
                            {!reg.isCommander && (
                              <span
                                className={`shrink-0 ${tempColor}`}
                                title={TEMPERAMENT_LABELS[reg.temperament]}
                              >
                                <TemperamentIcon
                                  temperament={reg.temperament}
                                  className="w-3 h-3"
                                />
                              </span>
                            )}
                          </div>
                          <span className="font-mono-num text-xs font-bold whitespace-nowrap">
                            {reg.aliveCount}/{reg.initialCount}
                          </span>
                        </div>

                        {/* HP Bar */}
                        <div className="mt-1 h-1.5 bg-[#0f0d0b] relative overflow-hidden">
                          <div
                            className="absolute inset-y-0 left-0 bg-[#d48b3b]"
                            style={{
                              width: `${Math.round(reg.ghostHpRatio * 100)}%`,
                            }}
                          />
                          <div
                            className={`absolute inset-y-0 left-0 ${
                              reg.isCommander ? 'bg-[#e6c27a]' : 'bg-[#4b91e8]'
                            }`}
                            style={{
                              width: `${Math.round(reg.hpRatio * 100)}%`,
                            }}
                          />
                        </div>

                        {/* Morale Bar */}
                        <div className="mt-[2px] h-1 bg-[#0f0d0b] overflow-hidden">
                          <div
                            className="h-full transition-[width] duration-150"
                            style={{
                              width: `${Math.max(4, Math.round(reg.morale))}%`,
                              backgroundColor:
                                moraleTier === 'routing'
                                  ? '#ef594f'
                                  : moraleTier === 'shaken'
                                    ? '#eb9d42'
                                    : '#e6c27a',
                            }}
                          />
                        </div>

                        <div className="mt-1 flex items-center justify-between gap-1 text-[10px]">
                          <span className={`truncate font-medium ${mindColor}`}>
                            {reg.waitingForSync
                              ? 'Wartet [G]'
                              : reg.pendingMessenger
                                ? 'Melder…'
                                : isAutonomous
                                  ? MIND_STATE_LABELS[reg.mindState]
                                  : reg.waypointCount > 0
                                    ? `Weg (${reg.waypointCount})`
                                    : STANCE_LABELS[reg.stance]}
                          </span>
                          <span
                            className={`shrink-0 font-mono-num ${
                              reg.fireRiskStatus === 'blocked' ||
                              reg.fireRiskStatus === 'empty'
                                ? 'text-[#f0a26c]'
                                : reg.isCommander && !dead
                                  ? 'text-[#e6c27a]'
                                  : 'text-[#a89c88]'
                            }`}
                          >
                            {rightStat}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-[#433728]/70">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={onSelectAll}
                      className="px-2 py-1.5 text-xs font-medium bg-[#1d1915] border border-[#4a3e2e] text-[#d6cab5] hover:border-[#8f6e3c] cursor-pointer whitespace-nowrap"
                    >
                      Alle [Tab]
                    </button>

                    <button
                      type="button"
                      data-testid="tactical-map-btn"
                      onClick={onToggleTacticalMap}
                      aria-pressed={tacticalMapOpen}
                      title="Taktische Schlachtplan-Karte öffnen [K]"
                      className={`px-2.5 py-1.5 text-xs font-semibold border flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                        tacticalMapOpen
                          ? 'bg-[#403015] border-[#f2ca70] text-[#fff4d4]'
                          : 'bg-[#211c15] border-[#6b5738] text-[#ebd5a2] hover:border-[#c9a152]'
                      }`}
                    >
                      <MapIcon className="w-3.5 h-3.5" />
                      <span>Karte [K]</span>
                    </button>

                    <button
                      type="button"
                      data-testid="route-tool-btn"
                      onClick={() =>
                        onChangeCombatTool(
                          combatTool === 'route' ? 'command' : 'route',
                        )
                      }
                      aria-pressed={combatTool === 'route'}
                      title="Exakten Laufweg frei über das Schlachtfeld zeichnen [C]"
                      className={`px-2.5 py-1.5 text-xs font-semibold border flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                        combatTool === 'route'
                          ? 'bg-[#403015] border-[#f2ca70] text-[#fff4d4]'
                          : 'bg-[#211c15] border-[#6b5738] text-[#ebd5a2] hover:border-[#c9a152]'
                      }`}
                    >
                      <Route className="w-3.5 h-3.5" />
                      <span>Route [C]</span>
                    </button>

                    <button
                      type="button"
                      data-testid="sync-signal-btn"
                      disabled={hud.syncWaitingCount === 0}
                      onClick={onTriggerSyncSignal}
                      title="Gemeinsames Synchron-Signal [G]: Alle wartenden Regimenter marschieren gleichzeitig los"
                      className={`px-2.5 py-1.5 text-xs font-semibold border flex items-center gap-1 cursor-pointer disabled:opacity-45 whitespace-nowrap transition-colors ${
                        hud.syncWaitingCount > 0
                          ? 'bg-[#b88636] hover:bg-[#cf9940] border-[#f5d896] text-[#14110d]'
                          : 'bg-[#1b1714] border-[#473c2e] text-[#9c907e]'
                      }`}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>
                        Signal [G]
                        {hud.syncWaitingCount > 0 ? ` (${hud.syncWaitingCount})` : ''}
                      </span>
                    </button>

                    {selectedReg && selectedReg.waypointCount > 0 && (
                      <button
                        type="button"
                        onClick={onClearWaypoints}
                        title="Vorgegebenen Laufweg abbrechen [X]"
                        className="px-2 py-1.5 text-xs font-medium bg-[#241a18] border border-[#6e3d38] text-[#e8b0aa] hover:text-white cursor-pointer whitespace-nowrap"
                      >
                        Stopp [X]
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid="stance-btn"
                      disabled={!selectedReg}
                      onClick={onCycleStance}
                      title={
                        selectedReg
                          ? `${STANCE_LABELS[selectedReg.stance]}: ${STANCE_DESCRIPTIONS[selectedReg.stance]}`
                          : 'Taktische Haltung [Q]'
                      }
                      className={`px-2 py-1.5 text-xs font-medium border cursor-pointer disabled:opacity-45 whitespace-nowrap transition-colors ${
                        selectedReg?.stance === 'aggressive'
                          ? 'bg-[#382118] border-[#d9774a] text-[#ffe5d6]'
                          : selectedReg?.stance === 'hold'
                            ? 'bg-[#1d2a36] border-[#6ba1d6] text-[#e0f0ff]'
                            : 'bg-[#253624] border-[#78b874] text-[#e8f7e6]'
                      }`}
                    >
                      Haltung [Q]:{' '}
                      {selectedReg ? STANCE_LABELS[selectedReg.stance] : '—'}
                    </button>

                    <button
                      type="button"
                      disabled={!selectedReg}
                      onClick={onToggleAltMode}
                      aria-pressed={selectedReg?.altMode ?? false}
                      className={`px-2 py-1.5 text-xs font-medium border cursor-pointer disabled:opacity-45 whitespace-nowrap transition-colors ${
                        selectedReg?.altMode
                          ? 'bg-[#36281c] border-[#e0a852] text-[#fff1d4]'
                          : 'bg-[#1d1915] border-[#4a3e2e] text-[#d6cab5]'
                      }`}
                    >
                      Modus [E]:{' '}
                      {selectedReg
                        ? selectedReg.altMode
                          ? UNIT_DEFINITIONS[selectedReg.type].altModeLabel
                          : UNIT_DEFINITIONS[selectedReg.type].primaryModeLabel
                        : '—'}
                    </button>

                    <div
                      className="flex items-center border border-[#4a3e2e] bg-[#181512]"
                      role="group"
                      aria-label="Kampfformation"
                    >
                      {(['line', 'wedge', 'shieldwall'] as FormationShape[]).map(
                        (shape) => (
                          <button
                            key={shape}
                            type="button"
                            disabled={!selectedReg}
                            onClick={() => onSetCombatFormation(shape)}
                            aria-pressed={selectedReg?.formation === shape}
                            className={`px-2 py-1.5 text-xs font-medium flex items-center gap-1 cursor-pointer disabled:opacity-45 whitespace-nowrap transition-colors ${
                              selectedReg?.formation === shape
                                ? 'bg-[#362c1e] text-[#f5d388]'
                                : 'text-[#c4b6a0] hover:text-white'
                            }`}
                          >
                            <FormationIcon shape={shape} className="w-3.5 h-3.5" />
                            <span>{FORMATION_LABELS[shape]}</span>
                          </button>
                        ),
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid="rally-btn"
                    disabled={!rallyReady}
                    onClick={onTriggerRally}
                    title="Feldherr-Signalhorn [F]: Stellt Moral her, sammelt Fliehende und ruft Eigenstürmer zurück"
                    className={`px-2.5 py-1.5 text-xs font-semibold border flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors ${
                      rallyReady
                        ? 'bg-[#3d2d14] hover:bg-[#523c1b] border-[#e8bc62] text-[#fff2cf]'
                        : 'bg-[#1b1714] border-[#473c2e] text-[#9c907e]'
                    }`}
                  >
                    <Megaphone className="w-3.5 h-3.5" />
                    <span className="font-mono-num">
                      {rallyReady
                        ? 'Horn [F]'
                        : `Horn (${Math.ceil(hud.rallyCooldown)}s)`}
                    </span>
                  </button>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#bfb29d] gap-2">
                  <span className="truncate">
                    {selectedReg
                      ? `${UNIT_DEFINITIONS[selectedReg.type].name} (${TEMPERAMENT_LABELS[selectedReg.temperament]}): ${selectedReg.mindReason}`
                      : hud.stageBriefing}
                  </span>
                  <span className="hidden lg:inline whitespace-nowrap shrink-0">
                    [0] Feldherr · [K] Karte · [G] Signal · [Leertaste] Pause
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
