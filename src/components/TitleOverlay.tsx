import { BookOpen, Monitor, Play, Smartphone } from 'lucide-react';
import type { ControlMode } from '../game/types';
import { BATTLE_STAGES } from '../game/units';
import type { GuideTab } from './TacticalGuideModal';
import { HeraldicCrest } from './UnitIcons';

interface TitleOverlayProps {
  selectedStage: number;
  highestUnlockedStage: number;
  controlMode: ControlMode;
  onChangeControlMode: (mode: ControlMode) => void;
  onSelectStage: (stageIdx: number) => void;
  onStart: () => void;
  onStartTutorial: () => void;
  onOpenGuide: (tab: GuideTab) => void;
}

export function TitleOverlay({
  selectedStage,
  highestUnlockedStage,
  controlMode,
  onChangeControlMode,
  onSelectStage,
  onStart,
  onStartTutorial,
  onOpenGuide,
}: TitleOverlayProps) {
  const isMobileMode = controlMode === 'mobile';

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between pt-safe pb-safe">
      {/* Subtle left-side scrim for crisp typography over sunlit 3D landscape (no backdrop-blur) */}
      <div
        className="absolute inset-y-0 left-0 w-full max-w-[560px] pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(16,14,11,0.90) 0%, rgba(16,14,11,0.72) 64%, rgba(16,14,11,0) 100%)',
        }}
        aria-hidden="true"
      />

      {/* Asymmetric Left-Third Hero Lockup (adapts cleanly to mobile portrait) */}
      <main className="relative z-10 flex-1 flex items-center px-5 sm:px-8 md:px-14 overflow-y-auto no-scrollbar">
        <div className="pointer-events-auto max-w-md w-full space-y-4 sm:space-y-6 py-4">
          <div className="flex items-center gap-3.5 sm:gap-4">
            <HeraldicCrest className="w-12 h-12 sm:w-16 sm:h-16 shrink-0" />
            <div>
              <h1 className="font-display text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-[0.12em] text-[#f5ebd6] hud-text-shadow leading-none">
                HEERZUG
              </h1>
              <p className="mt-1.5 text-xs sm:text-sm font-medium tracking-[0.06em] text-[#d6b370] hud-text-shadow">
                3D Formationsschlacht
              </p>
            </div>
          </div>

          <p className="text-sm sm:text-[15px] leading-relaxed text-[#e6dcc9] max-w-sm hud-text-shadow">
            Stelle in der Bauphase deine Regimenter und Feldbefestigungen im Tal auf — führe sie anschließend in Echtzeit durch Flankenstürme und Schildwälle zum Sieg.
          </p>

          {/* 3-Stage Campaign Selector (unreached stages locked) */}
          <div className="space-y-2">
            <div className="text-xs font-semibold tracking-[0.08em] text-[#c7b89c]">
              Schlachtfeld wählen
            </div>
            <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Schlachtfeld">
              {BATTLE_STAGES.map((stage, idx) => {
                const locked = idx > highestUnlockedStage;
                const active = selectedStage === idx;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    disabled={locked}
                    onClick={() => onSelectStage(idx)}
                    aria-pressed={active}
                    className={`w-full min-h-[48px] text-left px-4 py-2 flex flex-col gap-0.5 transition-colors cursor-pointer disabled:cursor-not-allowed ${
                      active
                        ? 'bg-[#2a231a]/95 border border-[#d6ab5c] text-[#f7eedc]'
                        : locked
                          ? 'bg-[#171411]/75 border border-[#4a4134]/40 text-[#7d7364]'
                          : 'bg-[#1b1713]/88 border border-[#6e5a3a]/45 text-[#d9ceba] hover:border-[#b88f48]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm whitespace-nowrap">
                        {stage.name}
                      </span>
                      <span className="text-xs font-mono-num text-[#c7b89c] whitespace-nowrap">
                        {locked ? 'Gesperrt' : `${stage.budget} Gold`}
                      </span>
                    </div>
                    <span className="text-[11px] text-[#b3a48a] truncate">
                      {stage.weather.label} · {stage.briefing}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Control Mode Selector: Optional Desktop or Mobile / Touch */}
          <div className="space-y-1.5">
            <div className="text-xs font-semibold tracking-[0.08em] text-[#c7b89c]">
              Steuerung
            </div>
            <div
              className="grid grid-cols-2 border border-[#6e5a3a]/55 bg-[#171411]/90"
              role="group"
              aria-label="Steuerungsmodus"
            >
              <button
                type="button"
                onClick={() => onChangeControlMode('desktop')}
                aria-pressed={controlMode === 'desktop'}
                className={`min-h-[44px] px-3 py-2 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  controlMode === 'desktop'
                    ? 'bg-[#33291d] text-[#f5d388] border-r border-[#d6ab5c]'
                    : 'text-[#c7b89c] hover:text-white border-r border-[#4a3e2e]'
                }`}
              >
                <Monitor className="w-4 h-4 shrink-0" />
                <span>Desktop</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeControlMode('mobile')}
                aria-pressed={controlMode === 'mobile'}
                className={`min-h-[44px] px-3 py-2 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                  controlMode === 'mobile'
                    ? 'bg-[#33291d] text-[#f5d388]'
                    : 'text-[#c7b89c] hover:text-white'
                }`}
              >
                <Smartphone className="w-4 h-4 shrink-0" />
                <span>Mobil / Touch</span>
              </button>
            </div>
          </div>

          {/* Primary Start CTA + Tutorial & Demo Battles Row */}
          <div className="pt-1 flex flex-col gap-2">
            <button
              type="button"
              data-start="true"
              onClick={onStart}
              className="w-full min-h-[48px] px-6 py-3.5 bg-[#b88636] hover:bg-[#cc9740] active:bg-[#9f722c] text-[#14110d] font-display font-bold text-base tracking-[0.08em] border border-[#f0cf88] shadow-lg transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#f5d896]"
            >
              Schlacht vorbereiten
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onStartTutorial}
                className="min-h-[44px] px-3 py-2 bg-[#1d1813]/92 hover:bg-[#2a231a] text-[#e8d5ae] font-semibold text-xs sm:text-sm border border-[#7d643d] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="w-4 h-4 text-[#e6c27a] shrink-0" />
                <span>Tutorial</span>
              </button>
              <button
                type="button"
                data-testid="open-demos-title"
                onClick={() => onOpenGuide('demos')}
                className="min-h-[44px] px-3 py-2 bg-[#17241b]/92 hover:bg-[#203326] text-[#b4efc3] font-semibold text-xs sm:text-sm border border-[#447551] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 text-[#89dba0] shrink-0" />
                <span>Demos & Taktik</span>
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Single Flat Control Hint Line in Bottom Safe Margin */}
      <footer className="relative z-10 px-5 sm:px-8 md:px-14 pb-4 sm:pb-5">
        <p className="text-[11px] sm:text-xs text-[#d6cab5] tracking-wide hud-text-shadow whitespace-nowrap overflow-hidden text-ellipsis">
          {isMobileMode
            ? 'Tippen: Auswahl & Befehl · Wischen: Kamera · 2 Finger: Zoom'
            : 'WASD Kamera · [0] Feldherr · [C] Route · [K] Karte · [G] Signal · [Leertaste] Befehlspause · [Q] Haltung · [E] Modus'}
        </p>
      </footer>
    </div>
  );
}
