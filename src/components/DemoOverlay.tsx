import {
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  FastForward,
  RotateCcw,
  Swords,
  XCircle,
} from 'lucide-react';
import { getDemoScenario, type DemoScenario } from '../game/tacticalGuide';
import type { SimSpeed } from '../game/types';

interface DemoOverlayProps {
  scenario: DemoScenario;
  outcome: 'ongoing' | 'victory' | 'defeat';
  simSpeed: SimSpeed;
  onToggleSpeed: () => void;
  onSwitchPair: () => void;
  onReplay: () => void;
  onOpenAllDemos: () => void;
  onExitToPlay: () => void;
}

export function DemoOverlay({
  scenario,
  outcome,
  simSpeed,
  onToggleSpeed,
  onSwitchPair,
  onReplay,
  onOpenAllDemos,
  onExitToPlay,
}: DemoOverlayProps) {
  const isGood = scenario.kind === 'best_practice';
  const pair = getDemoScenario(scenario.pairId);
  const finished = outcome !== 'ongoing';

  return (
    <div
      data-testid="demo-overlay"
      className="fixed inset-0 z-25 pointer-events-none flex flex-col justify-between"
    >
      {/* Top Commentary Card (leaves right-edge camera rail unobstructed on mobile) */}
      <aside
        className={`pointer-events-auto fixed top-[64px] sm:top-[76px] left-2.5 right-[54px] sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-full sm:max-w-xl hud-surface px-3.5 py-2.5 sm:px-4 sm:py-3 border-l-4 ${
          isGood ? 'border-l-[#4ea864]' : 'border-l-[#d15249]'
        }`}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] sm:text-[11px] font-bold tracking-[0.05em] border shrink-0 ${
                isGood
                  ? 'bg-[#1c3624] border-[#4d8f5d] text-[#96e8ac]'
                  : 'bg-[#3b1918] border-[#9e433e] text-[#f7a59e]'
              }`}
            >
              {isGood ? (
                <CheckCircle2 className="w-3 h-3" />
              ) : (
                <XCircle className="w-3 h-3" />
              )}
              <span>{scenario.badgeLabel.toUpperCase()}</span>
            </span>
            <h2 className="font-display text-sm sm:text-base font-bold text-[#f7eedc] truncate">
              {scenario.title}
            </h2>
          </div>

          {finished && (
            <span
              data-testid="demo-outcome-badge"
              className={`text-[10px] sm:text-[11px] font-bold px-2 py-0.5 border shrink-0 ${
                outcome === 'victory'
                  ? 'bg-[#1b3622] border-[#4d8f5d] text-[#96e8ac]'
                  : 'bg-[#3b1918] border-[#9e433e] text-[#f7a59e]'
              }`}
            >
              {outcome === 'victory' ? 'Blau siegt' : 'Blau verliert'}
            </span>
          )}
        </div>

        <p className="mt-1.5 text-xs leading-relaxed text-[#e6dac3]">
          {finished ? (
            <>
              <strong className="text-[#f0cf88]">Fazit:</strong>{' '}
              {scenario.takeaway}
            </>
          ) : (
            scenario.watchFor
          )}
        </p>
      </aside>

      {/* Bottom Compact Demo Controls (unobstructed 3D battlefield!) */}
      <div className="pointer-events-auto fixed bottom-2 sm:bottom-4 left-2 right-2 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-full sm:max-w-2xl pb-safe">
        <div className="hud-surface p-2 sm:p-2.5 flex flex-col gap-1.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={onSwitchPair}
              className={`min-h-[42px] px-2.5 py-1.5 text-xs font-semibold border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                pair.kind === 'best_practice'
                  ? 'bg-[#1c3322] hover:bg-[#24422c] border-[#4d8f5d] text-[#a5f0b8]'
                  : 'bg-[#361b19] hover:bg-[#4a2422] border-[#9e433e] text-[#f7b2ac]'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {pair.kind === 'best_practice'
                  ? 'Best Practice'
                  : 'So nicht!'}
              </span>
            </button>

            <button
              type="button"
              onClick={onReplay}
              className="min-h-[42px] px-2.5 py-1.5 bg-[#201b16] hover:bg-[#2c251d] border border-[#524432] text-xs font-semibold text-[#e8decb] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Neu starten</span>
            </button>

            <button
              type="button"
              onClick={onOpenAllDemos}
              className="min-h-[42px] px-2.5 py-1.5 bg-[#201b16] hover:bg-[#2c251d] border border-[#524432] text-xs font-semibold text-[#e6c27a] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Handbuch</span>
            </button>

            <button
              type="button"
              onClick={onExitToPlay}
              className="min-h-[42px] px-2.5 py-1.5 bg-[#b88636] hover:bg-[#cf9940] border border-[#f0cf88] text-xs font-display font-bold text-[#14110d] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Swords className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Selbst spielen</span>
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-[#bfb29d] px-1">
            <span>Demo läuft automatisch · Kamera frei dreh- & zoombar</span>
            <button
              type="button"
              onClick={onToggleSpeed}
              className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#1b1713] border border-[#4f4232] text-[#f0cf88] font-mono-num font-bold cursor-pointer"
            >
              <FastForward className="w-3 h-3" />
              <span>{simSpeed}x</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
