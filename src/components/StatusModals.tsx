import { Lightbulb, Shield, Star, Swords } from 'lucide-react';
import type { AppScreen, BattleSummary } from '../game/types';
import { BATTLE_STAGES } from '../game/units';
import { UnitClassIcon } from './UnitIcons';

interface StatusModalsProps {
  screen: AppScreen;
  stageIndex: number;
  summary: BattleSummary | null;
  onResume: () => void;
  onRestartBuild: () => void;
  onRestartWithPreset: () => void;
  onNextStage: () => void;
  onBackToTitle: () => void;
}

export function StatusModals({
  screen,
  stageIndex,
  summary,
  onResume,
  onRestartBuild,
  onRestartWithPreset,
  onNextStage,
  onBackToTitle,
}: StatusModalsProps) {
  if (screen !== 'paused' && screen !== 'victory' && screen !== 'defeat') {
    return null;
  }

  const hasNextStage = stageIndex + 1 < BATTLE_STAGES.length;
  const isResult = (screen === 'victory' || screen === 'defeat') && summary !== null;
  const survivalPct =
    summary && summary.playerTotal > 0
      ? Math.round((summary.playerAlive / summary.playerTotal) * 100)
      : 0;
  const enemyDefeatedPct =
    summary && summary.enemyTotal > 0
      ? Math.round((summary.enemyDefeated / summary.enemyTotal) * 100)
      : 0;

  return (
    <div
      className={`fixed inset-0 z-30 flex justify-center bg-[#0d0b09]/76 ${
        isResult
          ? 'items-end sm:items-center p-0 sm:p-4'
          : 'items-center p-4'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-heading"
    >
      {screen === 'paused' && (
        <div className="hud-surface w-full max-w-sm px-6 py-5 sm:px-7 sm:py-6 space-y-5">
          <div>
            <div className="text-xs font-semibold tracking-[0.08em] text-[#d6b370]">
              Schlacht angehalten
            </div>
            <h2
              id="modal-heading"
              className="mt-1 font-display text-2xl font-bold text-[#f5ebd6]"
            >
              Pause
            </h2>
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={onResume}
              className="w-full min-h-[46px] py-2.5 bg-[#b88636] hover:bg-[#cf9940] text-[#14110d] font-display font-bold text-sm tracking-[0.06em] border border-[#f0cf88] cursor-pointer transition-colors"
            >
              Fortsetzen
            </button>
            <button
              type="button"
              onClick={onRestartBuild}
              className="w-full min-h-[44px] py-2.5 bg-[#241f19] hover:bg-[#312921] text-[#efe6d5] text-sm font-medium border border-[#5e4d37] cursor-pointer transition-colors"
            >
              Zurück zur Bauphase
            </button>
            <button
              type="button"
              onClick={onBackToTitle}
              className="w-full min-h-[44px] py-2.5 bg-[#181512] hover:bg-[#231e19] text-[#c7b89c] text-sm font-medium border border-[#44392b] cursor-pointer transition-colors"
            >
              Zum Hauptmenü
            </button>
          </div>
        </div>
      )}

      {isResult && summary && (
        <div
          data-testid="battle-result-modal"
          className="hud-surface w-full sm:max-w-lg max-h-[90dvh] flex flex-col border-b-0 sm:border-b"
        >
          {/* Scrollable Result Report Body */}
          <div className="overflow-y-auto no-scrollbar px-5 pt-5 pb-4 sm:px-7 sm:pt-6 space-y-4">
            {/* Header + Star Rating / Outcome Badge */}
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold tracking-[0.08em] text-[#c7b89c]">
                  {summary.stageName}
                </div>
                <h2
                  id="modal-heading"
                  className={`mt-0.5 font-display text-2xl sm:text-3xl font-extrabold tracking-[0.05em] leading-tight ${
                    summary.victory ? 'text-[#f5ebd6]' : 'text-[#f3b0aa]'
                  }`}
                >
                  {summary.ratingLabel}
                </h2>
              </div>

              {summary.victory ? (
                <div
                  className="flex items-center gap-1 pt-1 shrink-0"
                  aria-label={`${summary.stars} von 3 Sternen`}
                >
                  {[1, 2, 3].map((idx) => (
                    <Star
                      key={idx}
                      className={`w-5 h-5 ${
                        idx <= summary.stars
                          ? 'text-[#f0c565] fill-[#f0c565]'
                          : 'text-[#524637]'
                      }`}
                    />
                  ))}
                </div>
              ) : (
                <div className="w-10 h-10 bg-[#2d1816] border border-[#7c3732] flex items-center justify-center shrink-0">
                  <Swords className="w-5 h-5 text-[#e37d75]" />
                </div>
              )}
            </div>

            {/* Visual Force Comparison Bars */}
            <div className="bg-[#161310] border border-[#4a3d2d] p-3 space-y-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#9ec5f5] font-semibold flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5" />
                    <span>Eigene Überlebende</span>
                  </span>
                  <span className="font-mono-num font-bold text-[#f4e8d2]">
                    {summary.playerAlive}/{summary.playerTotal} ({survivalPct}%)
                  </span>
                </div>
                <div className="h-2 bg-[#0c0a09] overflow-hidden">
                  <div
                    className="h-full bg-[#4589df]"
                    style={{ width: `${survivalPct}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#ef9992] font-semibold flex items-center gap-1.5">
                    <Swords className="w-3.5 h-3.5" />
                    <span>Feinde besiegt</span>
                  </span>
                  <span className="font-mono-num font-bold text-[#f4e8d2]">
                    {summary.enemyDefeated}/{summary.enemyTotal} ({enemyDefeatedPct}%)
                  </span>
                </div>
                <div className="h-2 bg-[#0c0a09] overflow-hidden">
                  <div
                    className="h-full bg-[#c94a42]"
                    style={{ width: `${enemyDefeatedPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Compact Key Metrics */}
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-[#161310] border border-[#4a3d2d] px-3 py-2 flex items-center justify-between">
                <span className="text-xs text-[#b8ac98]">Flankentreffer</span>
                <span className="font-mono-num text-base font-bold text-[#e6c27a]">
                  {summary.flankHits}
                </span>
              </div>
              <div className="bg-[#161310] border border-[#4a3d2d] px-3 py-2 flex items-center justify-between">
                <span className="text-xs text-[#b8ac98]">Gefechtsdauer</span>
                <span className="font-mono-num text-base font-bold text-[#f4e8d2]">
                  {summary.durationSec}s
                </span>
              </div>
              <div className="bg-[#161310] border border-[#4a3d2d] px-3 py-2 flex items-center justify-between">
                <span className="text-xs text-[#b8ac98]">Feldherr</span>
                <span
                  className={`text-xs font-bold ${
                    summary.commanderSurvived ? 'text-[#89dba0]' : 'text-[#ef8a82]'
                  }`}
                >
                  {summary.commanderSurvived ? 'Überlebt' : 'Gefallen'}
                </span>
              </div>
              <div className="bg-[#161310] border border-[#4a3d2d] px-3 py-2 flex items-center justify-between">
                <span className="text-xs text-[#b8ac98]">Eigenbeschuss</span>
                <span
                  className={`font-mono-num text-base font-bold ${
                    summary.friendlyFireHits > 0
                      ? 'text-[#f09d62]'
                      : 'text-[#89dba0]'
                  }`}
                >
                  {summary.friendlyFireHits}
                </span>
              </div>
            </div>

            {/* Per-Regiment Survival Breakdown */}
            {summary.regimentResults.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold tracking-[0.06em] text-[#c7b89c]">
                  Deine Regimenter
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {summary.regimentResults.map((reg) => {
                    const pct =
                      reg.initialCount > 0
                        ? Math.round((reg.aliveCount / reg.initialCount) * 100)
                        : 0;
                    const fallen = reg.aliveCount === 0;
                    return (
                      <div
                        key={reg.slotNumber}
                        className={`px-2.5 py-2 border flex items-center justify-between gap-2 ${
                          fallen
                            ? 'bg-[#191412] border-[#42322d] opacity-70'
                            : 'bg-[#1b1713] border-[#4c4030]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <UnitClassIcon
                            type={reg.type}
                            className={`w-4 h-4 shrink-0 ${
                              fallen ? 'text-[#8c7870]' : 'text-[#7cb8ff]'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#efe6d5] truncate">
                              {reg.name}
                            </div>
                            <div className="w-20 h-1 bg-[#0d0b09] mt-1 overflow-hidden">
                              <div
                                className={`h-full ${
                                  fallen ? 'bg-[#7a3834]' : 'bg-[#4b91e8]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                        <span
                          className={`font-mono-num text-xs font-bold shrink-0 ${
                            fallen ? 'text-[#c97973]' : 'text-[#e8decb]'
                          }`}
                        >
                          {fallen ? 'Gefallen' : `${reg.aliveCount}/${reg.initialCount}`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Actionable Tactical Tip */}
            <div className="bg-[#211b13] border border-[#6e5633] px-3.5 py-2.5 flex items-start gap-2.5">
              <Lightbulb className="w-4 h-4 text-[#e6c27a] shrink-0 mt-0.5" />
              <p className="text-xs leading-relaxed text-[#e6dac3]">
                {summary.tacticalTip}
              </p>
            </div>
          </div>

          {/* Sticky Thumb-Zone Action Footer */}
          <div className="border-t border-[#4a3e2e] bg-[#161310] px-5 pt-3 pb-safe sm:px-7 sm:pb-5 flex flex-col gap-2 shrink-0">
            {summary.victory && hasNextStage ? (
              <button
                type="button"
                data-start="true"
                onClick={onNextStage}
                className="w-full min-h-[48px] py-3 bg-[#b88636] hover:bg-[#cf9940] active:bg-[#9e712b] text-[#14110d] font-display font-bold text-sm tracking-[0.06em] border border-[#f0cf88] cursor-pointer transition-colors"
              >
                Nächste Schlacht
              </button>
            ) : (
              <button
                type="button"
                data-start="true"
                onClick={onRestartBuild}
                className="w-full min-h-[48px] py-3 bg-[#b88636] hover:bg-[#cf9940] active:bg-[#9e712b] text-[#14110d] font-display font-bold text-sm tracking-[0.06em] border border-[#f0cf88] cursor-pointer transition-colors"
              >
                {summary.victory ? 'Erneut spielen' : 'Aufstellung anpassen'}
              </button>
            )}

            <div
              className={
                summary.victory && !hasNextStage
                  ? 'flex'
                  : 'grid grid-cols-2 gap-2'
              }
            >
              {summary.victory && hasNextStage && (
                <button
                  type="button"
                  onClick={onRestartBuild}
                  className="min-h-[44px] py-2 bg-[#221d17] hover:bg-[#2e271f] text-[#dfd4c0] text-xs sm:text-sm font-medium border border-[#4f4232] cursor-pointer transition-colors"
                >
                  Neu aufstellen
                </button>
              )}
              {!summary.victory && (
                <button
                  type="button"
                  onClick={onRestartWithPreset}
                  className="min-h-[44px] py-2 bg-[#221d17] hover:bg-[#2e271f] text-[#f0cf88] text-xs sm:text-sm font-medium border border-[#6e5633] cursor-pointer transition-colors"
                >
                  Standard-Heer
                </button>
              )}
              <button
                type="button"
                onClick={onBackToTitle}
                className="w-full min-h-[44px] py-2 bg-[#181512] hover:bg-[#231e19] text-[#c7b89c] text-xs sm:text-sm font-medium border border-[#44392b] cursor-pointer transition-colors"
              >
                Hauptmenü
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
