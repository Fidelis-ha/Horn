import {
  Eraser,
  Flag,
  Map as MapIcon,
  Megaphone,
  Move,
  RotateCw,
  Route,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  getMoraleTier,
  MIND_STATE_LABELS,
  STANCE_LABELS,
} from '../game/tactics';
import type {
  BuildSelection,
  CombatToolMode,
  FormationShape,
  FortificationType,
  HudSnapshot,
} from '../game/types';
import {
  FORT_ORDER,
  FORTIFICATION_DEFINITIONS,
  UNIT_DEFINITIONS,
  UNIT_ORDER,
} from '../game/units';
import { FormationIcon, FortIcon, UnitClassIcon } from './UnitIcons';

interface MobileCommandDockProps {
  hud: HudSnapshot;
  combatTool: CombatToolMode;
  onChangeCombatTool: (tool: CombatToolMode) => void;
  onToggleTacticalMap: () => void;
  onTriggerSyncSignal: () => void;
  onSelectCommander: () => void;
  buildSelection: BuildSelection;
  onSelectBuildTool: (sel: BuildSelection) => void;
  buildFormation: FormationShape;
  onSelectBuildFormation: (shape: FormationShape) => void;
  onRotatePlacement: () => void;
  onRemoveSelected: () => void;
  onApplyPreset: () => void;
  onClearArmy: () => void;
  onStartCombat: () => void;
  onSelectRegiment: (id: number, additive: boolean) => void;
  onSelectAll: () => void;
  onCycleStance: () => void;
  onToggleAltMode: () => void;
  onSetCombatFormation: (shape: FormationShape) => void;
  onTriggerRally: () => void;
}

const FORMATION_LABELS: Record<FormationShape, string> = {
  line: 'Linie',
  wedge: 'Keil',
  shieldwall: 'Schildwall',
};

const FORT_SHORT_LABELS: Record<FortificationType, string> = {
  stakes: 'Pfähle',
  barricade: 'Barrikade',
};

const FORMATION_CYCLE: FormationShape[] = ['line', 'wedge', 'shieldwall'];

function nextFormation(current: FormationShape): FormationShape {
  return FORMATION_CYCLE[
    (FORMATION_CYCLE.indexOf(current) + 1) % FORMATION_CYCLE.length
  ];
}

export function MobileCommandDock({
  hud,
  combatTool,
  onChangeCombatTool,
  onToggleTacticalMap,
  onTriggerSyncSignal,
  onSelectCommander,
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
}: MobileCommandDockProps) {
  const isBuild = hud.phase === 'build';
  const selectedReg =
    (hud.playerCommander?.selected ? hud.playerCommander : null) ??
    hud.playerRegiments.find((r) => r.selected) ??
    null;
  const aliveRegs = hud.playerRegiments.filter((r) => r.aliveCount > 0);
  const allSelected =
    aliveRegs.length > 0 && aliveRegs.every((r) => r.selected);

  if (isBuild) {
    const activeFormation = selectedReg ? selectedReg.formation : buildFormation;
    const infoLine =
      buildSelection.kind === 'unit'
        ? `${UNIT_DEFINITIONS[buildSelection.type].name} (${UNIT_DEFINITIONS[buildSelection.type].cost}g) · Tippen: Bauen · Einheit ziehen: Verschieben`
        : buildSelection.kind === 'fort'
          ? `${FORTIFICATION_DEFINITIONS[buildSelection.type].name} (${FORTIFICATION_DEFINITIONS[buildSelection.type].cost}g) · Tippen: Bauen · Ziehen: Verschieben`
          : buildSelection.kind === 'erase'
            ? 'Entfernen: Tippe auf eigene Truppe oder Bauwerk zum Erstatten.'
            : 'Ziehen: Regiment oder Bauwerk direkt verschieben.';

    return (
      <div className="flex flex-col gap-1.5" data-testid="mobile-command-dock">
        {/* Contextual 1-Line Bar: Direct 1-tap Rotate / Refund for selected regiment, else build hint */}
        {selectedReg && buildSelection.kind !== 'erase' ? (
          <div className="flex items-center justify-between gap-1.5 bg-[#231d15] border border-[#5e4c33] px-2 py-1">
            <div className="text-[10px] font-semibold text-[#f4d484] truncate min-w-0">
              {selectedReg.slotNumber}·{UNIT_DEFINITIONS[selectedReg.type].shortName}{' '}
              <span className="text-[#c7b89c] font-normal">
                ({FORMATION_LABELS[selectedReg.formation]}) · Ziehen zum Verschieben
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onRotatePlacement}
                aria-label="Ausgewähltes Regiment drehen"
                className="h-6 px-1.5 bg-[#1b1713] border border-[#6e5a3a] text-[10px] font-semibold text-[#f0cf88] cursor-pointer"
              >
                ↻
              </button>
              <button
                type="button"
                onClick={onRemoveSelected}
                aria-label="Ausgewähltes Regiment erstatten"
                className="h-6 px-1.5 bg-[#331a18] border border-[#8f423d] text-[10px] font-semibold text-[#f7b2ac] cursor-pointer"
              >
                Erstatten
              </button>
            </div>
          </div>
        ) : (
          <div className="text-[10px] leading-tight text-[#d6c9b2] truncate px-0.5">
            {infoLine}
          </div>
        )}

        {/* 2x5 Tactile Grid: ALL 7 Units + 2 Fortifications + Entfernen simultaneously visible (zero scroll!) */}
        <div className="grid grid-cols-5 gap-1">
          {UNIT_ORDER.map((uType) => {
            const def = UNIT_DEFINITIONS[uType];
            const active =
              buildSelection.kind === 'unit' && buildSelection.type === uType;
            const cantAfford =
              hud.gold < def.cost ||
              hud.playerRegimentCount >= hud.maxRegiments;
            return (
              <button
                key={uType}
                type="button"
                onClick={() => onSelectBuildTool({ kind: 'unit', type: uType })}
                aria-pressed={active}
                aria-label={`${def.name} (${def.cost} Gold)`}
                className={`min-h-[46px] px-1 py-1 text-left border transition-colors cursor-pointer flex flex-col justify-between ${
                  active
                    ? 'bg-[#362b1c] border-[#e6b95c] text-[#fff6e3]'
                    : cantAfford
                      ? 'bg-[#181512] border-[#362f26] text-[#756c5f]'
                      : 'bg-[#1f1b16] border-[#4e4131] text-[#dfd4c0] active:bg-[#2d251b]'
                }`}
              >
                <div className="flex items-center justify-between gap-0.5 w-full">
                  <UnitClassIcon
                    type={uType}
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? 'text-[#f2c977]' : 'text-[#89b5ec]'
                    }`}
                  />
                  <span className="font-mono-num text-[10px] font-bold text-[#e6c27a]">
                    {def.cost}
                  </span>
                </div>
                <span className="text-[10px] font-semibold leading-none truncate w-full">
                  {def.shortName}
                </span>
              </button>
            );
          })}

          {FORT_ORDER.map((fType) => {
            const def = FORTIFICATION_DEFINITIONS[fType];
            const active =
              buildSelection.kind === 'fort' && buildSelection.type === fType;
            const cantAfford =
              hud.gold < def.cost || hud.fortificationCount >= 6;
            return (
              <button
                key={fType}
                type="button"
                onClick={() => onSelectBuildTool({ kind: 'fort', type: fType })}
                aria-pressed={active}
                aria-label={`${def.name} (${def.cost} Gold)`}
                className={`min-h-[46px] px-1 py-1 text-left border transition-colors cursor-pointer flex flex-col justify-between ${
                  active
                    ? 'bg-[#262b1f] border-[#82cf9a] text-[#f5f9f2]'
                    : cantAfford
                      ? 'bg-[#181512] border-[#362f26] text-[#756c5f]'
                      : 'bg-[#1e1b15] border-[#4a4332] text-[#dfd4c0] active:bg-[#2a271c]'
                }`}
              >
                <div className="flex items-center justify-between gap-0.5 w-full">
                  <FortIcon
                    type={fType}
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active ? 'text-[#88dba2]' : 'text-[#c9a366]'
                    }`}
                  />
                  <span className="font-mono-num text-[10px] font-bold text-[#e6c27a]">
                    {def.cost}
                  </span>
                </div>
                <span className="text-[10px] font-semibold leading-none truncate w-full">
                  {FORT_SHORT_LABELS[fType]}
                </span>
              </button>
            );
          })}

          {/* Slot 10: Direct Erase / Refund Tool */}
          <button
            type="button"
            onClick={() => onSelectBuildTool({ kind: 'erase' })}
            aria-pressed={buildSelection.kind === 'erase'}
            aria-label="Einheit oder Bauwerk entfernen"
            className={`min-h-[46px] px-1 py-1 text-left border transition-colors cursor-pointer flex flex-col justify-between ${
              buildSelection.kind === 'erase'
                ? 'bg-[#3b1e1b] border-[#e0726a] text-[#ffe1de]'
                : 'bg-[#221716] border-[#5c3632] text-[#e0a6a0] active:bg-[#331c1a]'
            }`}
          >
            <Eraser className="w-3.5 h-3.5 shrink-0" />
            <span className="text-[10px] font-semibold leading-none truncate w-full">
              Entfernen
            </span>
          </button>
        </div>

        {/* 5-Button Quick Tools Row (all visible at once, zero scroll!) */}
        <div className="grid grid-cols-5 gap-1 pt-0.5">
          <button
            type="button"
            onClick={() => onSelectBuildTool({ kind: 'move' })}
            aria-pressed={buildSelection.kind === 'move'}
            aria-label="Regimenter verschieben"
            className={`min-h-[40px] px-1 text-[10px] font-semibold border flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
              buildSelection.kind === 'move'
                ? 'bg-[#362b1c] border-[#e6b95c] text-[#fff6e3]'
                : 'bg-[#1d1915] border-[#4a3e2e] text-[#d6cab5]'
            }`}
          >
            <Move className="w-3.5 h-3.5" />
            <span className="leading-none">Ziehen</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onSelectBuildFormation(nextFormation(activeFormation))
            }
            aria-label="Formationsform wechseln"
            className="min-h-[40px] px-1 text-[10px] font-semibold bg-[#241e17] border border-[#6e5a3a] text-[#f5d388] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors"
          >
            <FormationIcon shape={activeFormation} className="w-3.5 h-3.5" />
            <span className="leading-none truncate max-w-full">
              {FORMATION_LABELS[activeFormation]}
            </span>
          </button>

          <button
            type="button"
            onClick={onRotatePlacement}
            aria-label="Ausrichtung drehen"
            className="min-h-[40px] px-1 text-[10px] font-semibold bg-[#1d1915] border border-[#4a3e2e] text-[#d6cab5] active:bg-[#2c241b] flex flex-col items-center justify-center gap-0.5 cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span className="leading-none">Drehen</span>
          </button>

          <button
            type="button"
            onClick={onApplyPreset}
            aria-label="Standard-Heer aufstellen"
            className="min-h-[40px] px-1 text-[10px] font-semibold bg-[#221d15] border border-[#635136] text-[#e6cf9b] active:bg-[#33291d] flex flex-col items-center justify-center gap-0.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="leading-none">Auto-Heer</span>
          </button>

          <button
            type="button"
            onClick={onClearArmy}
            aria-label="Aufstellung leeren"
            className="min-h-[40px] px-1 text-[10px] font-semibold bg-[#1d1915] border border-[#4a3e2e] text-[#bfb29d] active:text-[#f0a59e] flex flex-col items-center justify-center gap-0.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="leading-none">Leeren</span>
          </button>
        </div>

        {/* Full-Width Primary CTA */}
        <button
          type="button"
          disabled={hud.playerRegimentCount === 0}
          onClick={onStartCombat}
          className="w-full min-h-[44px] py-2 bg-[#b88636] hover:bg-[#cf9940] active:bg-[#9e712b] disabled:bg-[#3a3329] disabled:text-[#7a7060] text-[#14110d] font-display font-bold text-sm tracking-[0.06em] border border-[#f0cf88] disabled:border-[#4e4538] cursor-pointer disabled:cursor-not-allowed whitespace-nowrap transition-colors"
        >
          Schlacht starten ({hud.playerRegimentCount}/{hud.maxRegiments})
        </button>
      </div>
    );
  }

  /* MOBILE KAMPFPHASE DOCK: Feldherr [0] + All Regiments + 6 Thumb Commands visible simultaneously (zero scrolling!) */
  const mobileCards = hud.playerCommander
    ? [hud.playerCommander, ...hud.playerRegiments]
    : hud.playerRegiments;
  const regCount = Math.max(1, mobileCards.length);
  const rallyReady = hud.rallyCooldown <= 0.05;

  return (
    <div className="flex flex-col gap-1.5" data-testid="mobile-command-dock">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="text-[10px] leading-tight text-[#d6c9b2] truncate">
          {combatTool === 'route'
            ? 'Route aktiv: Über das Feld ziehen oder Wegpunkte tippen'
            : combatTool === 'facing'
              ? 'Richten aktiv: Auf dem Feld ziehen, um Front festzulegen'
              : 'Karte: Schlachtplan · Route: Laufweg · Von Einheit ziehen: Befehl'}
        </span>
        {selectedReg && (
          <button
            type="button"
            onClick={() => onSetCombatFormation(nextFormation(selectedReg.formation))}
            aria-label="Formation wechseln"
            className="shrink-0 px-1.5 py-0.5 bg-[#241e17] border border-[#6e5a3a] text-[10px] font-semibold text-[#f5d388] flex items-center gap-1 cursor-pointer"
          >
            <FormationIcon shape={selectedReg.formation} className="w-3 h-3" />
            <span>{FORMATION_LABELS[selectedReg.formation]}</span>
          </button>
        )}
      </div>
      {/* Row 1: Feldherr [0] + All Active Regiments simultaneously visible */}
      <div
        className="grid gap-1"
        style={{
          gridTemplateColumns: `repeat(${regCount}, minmax(0, 1fr))`,
        }}
      >
        {mobileCards.map((reg) => {
          const def = UNIT_DEFINITIONS[reg.type];
          const dead = reg.aliveCount === 0;
          const moraleTier = getMoraleTier(reg.morale);
          const autonomous = reg.mindState !== 'obeying' && reg.mindState !== 'rallied';
          return (
            <button
              key={reg.id}
              type="button"
              disabled={dead}
              onClick={() =>
                reg.isCommander
                  ? onSelectCommander()
                  : onSelectRegiment(reg.id, false)
              }
              aria-pressed={reg.selected}
              aria-label={`Regiment ${reg.slotNumber} ${def.name}, ${reg.aliveCount} von ${reg.initialCount}`}
              className={`min-h-[58px] px-1 py-1 text-left border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex flex-col justify-between ${
                reg.isRouting
                  ? 'bg-[#381816] border-[#e06a5f] text-[#ffe1de]'
                  : reg.selected
                    ? 'bg-[#362b1c] border-[#e6b95c] text-[#fff6e3]'
                    : reg.isCommander
                      ? 'bg-[#231e15] border-[#8c6f3b] text-[#f5e7c8]'
                      : 'bg-[#1c1814] border-[#4b3f30] text-[#dfd4c0] active:bg-[#2a231b]'
              }`}
            >
              <div className="flex items-center justify-between gap-0.5 w-full">
                <div className="flex items-center gap-0.5 min-w-0">
                  <span className="font-mono-num text-[10px] font-bold text-[#e6c27a]">
                    {reg.slotNumber}
                  </span>
                  <UnitClassIcon
                    type={reg.type}
                    className={`w-3 h-3 shrink-0 ${
                      reg.isCommander ? 'text-[#f0c96e]' : 'text-[#7cb8ff]'
                    }`}
                  />
                </div>
                <span className="font-mono-num text-[11px] font-bold leading-none">
                  {reg.aliveCount}
                </span>
              </div>

              <div className="text-[10px] font-semibold truncate w-full leading-tight flex items-center justify-between gap-0.5">
                <span className="truncate">
                  {reg.waitingForSync
                    ? 'Signal [G]'
                    : reg.pendingMessenger
                      ? 'Melder…'
                      : autonomous
                        ? MIND_STATE_LABELS[reg.mindState]
                        : reg.waypointCount > 0
                          ? `${def.shortName} · ${reg.waypointCount}P`
                          : def.shortName}
                </span>
                {reg.maxAmmo > 0 && (
                  <span
                    className={`font-mono-num text-[9px] shrink-0 ${
                      reg.ammo <= 0
                        ? 'text-[#f0746c]'
                        : reg.fireRiskStatus === 'blocked'
                          ? 'text-[#f2c86b]'
                          : 'text-[#b7c8db]'
                    }`}
                  >
                    {reg.ammo <= 0 ? 'Leer' : reg.ammo}
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-[2px] w-full">
                <div className="h-1.5 bg-[#0f0d0b] relative overflow-hidden w-full">
                  <div
                    className="absolute inset-y-0 left-0 bg-[#d48b3b]"
                    style={{ width: `${Math.round(reg.ghostHpRatio * 100)}%` }}
                  />
                  <div
                    className={`absolute inset-y-0 left-0 ${
                      reg.isCommander ? 'bg-[#e6c27a]' : 'bg-[#4b91e8]'
                    }`}
                    style={{ width: `${Math.round(reg.hpRatio * 100)}%` }}
                  />
                </div>
                <div className="h-[3px] bg-[#0f0d0b] overflow-hidden w-full">
                  <div
                    className="h-full"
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
              </div>
            </button>
          );
        })}
      </div>

      {/* Row 2: All 6 Feldherr Commands immediately visible in 1 thumb row */}
      <div className="grid grid-cols-6 gap-1 pt-0.5 border-t border-[#433728]/70">
        <button
          type="button"
          onClick={onSelectAll}
          aria-pressed={allSelected}
          aria-label="Alle Regimenter auswählen"
          className={`min-h-[44px] px-0.5 text-[10px] font-semibold border flex flex-col items-center justify-center cursor-pointer transition-colors ${
            allSelected
              ? 'bg-[#362b1c] border-[#e6b95c] text-[#fff6e3]'
              : 'bg-[#1d1915] border-[#4a3e2e] text-[#dfd4c0]'
          }`}
        >
          <span>Alle</span>
          <span className="text-[9px] font-mono-num font-normal opacity-80">
            {hud.selectedRegimentIds.length}/{aliveRegs.length}
          </span>
        </button>

        {hud.syncWaitingCount > 0 ? (
          <button
            type="button"
            data-testid="mobile-sync-btn"
            onClick={onTriggerSyncSignal}
            aria-label="Angriff-Signal für wartende Regimenter geben"
            className="min-h-[44px] px-0.5 text-[10px] font-bold bg-[#b88636] border border-[#f5d896] text-[#14110d] flex flex-col items-center justify-center gap-0.5 cursor-pointer"
          >
            <Flag className="w-3.5 h-3.5" />
            <span className="text-[9px] leading-none">
              Signal ({hud.syncWaitingCount})
            </span>
          </button>
        ) : (
          <button
            type="button"
            data-testid="mobile-map-btn"
            onClick={onToggleTacticalMap}
            aria-label="Taktische Schlachtplan-Karte öffnen"
            className="min-h-[44px] px-0.5 text-[10px] font-semibold bg-[#1d1915] border border-[#6b5738] text-[#e6cf9b] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors"
          >
            <MapIcon className="w-3.5 h-3.5" />
            <span className="text-[9px] font-normal leading-none">Karte</span>
          </button>
        )}

        <button
          type="button"
          data-testid="mobile-route-btn"
          onClick={() =>
            onChangeCombatTool(combatTool === 'route' ? 'command' : 'route')
          }
          aria-pressed={combatTool === 'route'}
          aria-label="Exakten Laufweg zeichnen"
          className={`min-h-[44px] px-0.5 text-[10px] font-semibold border flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
            combatTool === 'route'
              ? 'bg-[#3d2e14] border-[#f0c769] text-[#fff4d4]'
              : 'bg-[#1d1915] border-[#4a3e2e] text-[#e6cf9b]'
          }`}
        >
          <Route className="w-3.5 h-3.5" />
          <span className="text-[9px] font-normal leading-none">Route</span>
        </button>

        <button
          type="button"
          disabled={!selectedReg}
          onClick={onCycleStance}
          aria-label="Taktische Haltung wechseln"
          className={`min-h-[44px] px-0.5 text-[10px] font-semibold border flex flex-col items-center justify-center cursor-pointer disabled:opacity-45 transition-colors ${
            selectedReg?.stance === 'aggressive'
              ? 'bg-[#3a2219] border-[#d9774a] text-[#ffe5d6]'
              : selectedReg?.stance === 'hold'
                ? 'bg-[#1f2c38] border-[#6ba1d6] text-[#e0f0ff]'
                : 'bg-[#263625] border-[#78b874] text-[#e8f7e6]'
          }`}
        >
          <span>Halt.</span>
          <span className="text-[9px] font-normal opacity-90 truncate max-w-full">
            {selectedReg ? STANCE_LABELS[selectedReg.stance] : '—'}
          </span>
        </button>

        <button
          type="button"
          disabled={!selectedReg}
          onClick={onToggleAltMode}
          aria-pressed={selectedReg?.altMode ?? false}
          aria-label="Kampfmodus wechseln"
          className={`min-h-[44px] px-0.5 text-[10px] font-semibold border flex flex-col items-center justify-center cursor-pointer disabled:opacity-45 transition-colors ${
            selectedReg?.altMode
              ? 'bg-[#36281c] border-[#e0a852] text-[#fff1d4]'
              : 'bg-[#1d1915] border-[#4a3e2e] text-[#c7baa4]'
          }`}
        >
          <span>Modus</span>
          <span className="text-[9px] font-normal opacity-85 truncate max-w-full px-0.5">
            {selectedReg
              ? selectedReg.altMode
                ? UNIT_DEFINITIONS[selectedReg.type].altModeLabel
                : UNIT_DEFINITIONS[selectedReg.type].primaryModeLabel
              : '—'}
          </span>
        </button>

        <button
          type="button"
          disabled={!rallyReady}
          onClick={onTriggerRally}
          aria-label="Signalhorn blasen — Truppen sammeln"
          className={`min-h-[44px] px-0.5 text-[10px] font-semibold border flex flex-col items-center justify-center gap-0.5 cursor-pointer disabled:opacity-50 transition-colors ${
            rallyReady
              ? 'bg-[#3b2c14] border-[#e6b95c] text-[#fff2cf]'
              : 'bg-[#1b1714] border-[#473c2e] text-[#9e927f]'
          }`}
        >
          <Megaphone className="w-3.5 h-3.5" />
          <span className="text-[9px] font-mono-num font-normal leading-none">
            {rallyReady ? 'Horn' : `${Math.ceil(hud.rallyCooldown)}s`}
          </span>
        </button>
      </div>
    </div>
  );
}
