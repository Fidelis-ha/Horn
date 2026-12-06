import { BookOpen, ChevronLeft, ChevronRight, Play, X } from 'lucide-react';
import {
  getTutorialBody,
  getTutorialStep,
  TUTORIAL_STEPS,
  type TutorialState,
} from '../game/tutorial';
import type { ControlMode } from '../game/types';
import type { GuideTab } from './TacticalGuideModal';

interface TutorialOverlayProps {
  tutorial: TutorialState;
  controlMode: ControlMode;
  onNext: () => void;
  onPrev: () => void;
  onDismiss: () => void;
  onOpenGuide: (tab: GuideTab) => void;
}

export function TutorialOverlay({
  tutorial,
  controlMode,
  onNext,
  onPrev,
  onDismiss,
  onOpenGuide,
}: TutorialOverlayProps) {
  if (!tutorial.active) return null;

  const step = getTutorialStep(tutorial.stepIndex);
  const body = getTutorialBody(step, controlMode);
  const isFirst = tutorial.stepIndex === 0;
  const isLast = tutorial.stepIndex === TUTORIAL_STEPS.length - 1;

  return (
    <aside
      data-testid="tutorial-card"
      aria-label="Interaktives Tutorial"
      className="fixed top-[64px] sm:top-[76px] left-2.5 right-[54px] sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-full sm:max-w-lg z-25 pointer-events-auto hud-surface px-3 py-2.5 sm:px-4 sm:py-3 max-h-[52dvh] overflow-y-auto no-scrollbar"
    >
      {/* Header Row: Step Badge + Progress Segments + Close */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="w-3.5 h-3.5 text-[#e6c27a] shrink-0" />
          <span className="text-[11px] font-semibold tracking-[0.06em] text-[#e6c27a] whitespace-nowrap">
            Tutorial {tutorial.stepIndex + 1}/{TUTORIAL_STEPS.length}
          </span>
          <div className="flex items-center gap-0.5 sm:gap-1" aria-hidden="true">
            {TUTORIAL_STEPS.map((s) => (
              <span
                key={s.id}
                className={`h-1 w-2.5 sm:w-3 transition-colors ${
                  s.index <= tutorial.stepIndex
                    ? 'bg-[#e6c27a]'
                    : 'bg-[#463b2d]'
                }`}
              />
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Tutorial schließen"
          className="w-7 h-7 flex items-center justify-center text-[#bfb29d] hover:text-white cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Step Title & Adaptive Copy */}
      <h3 className="mt-1 font-display text-sm sm:text-[15px] font-bold text-[#f7eedc] leading-snug">
        {step.title}
      </h3>
      <p className="mt-1 text-xs leading-relaxed text-[#dfd4c0]">{body}</p>

      {/* Compact Inline Pros & Cons Matrix for Formation / Counter / Fort Steps */}
      {step.facts && step.facts.length > 0 && (
        <div className="mt-2 space-y-1">
          {step.facts.map((fact) => (
            <div
              key={fact.label}
              className="bg-[#161310]/95 border border-[#3d3326] px-2 py-1.5 text-[11px] leading-snug"
            >
              <div className="font-bold text-[#f0cf88]">{fact.label}</div>
              <div className="text-[#9ae0ac]">{fact.pro}</div>
              <div className="text-[#f0a29c]">{fact.con}</div>
            </div>
          ))}
        </div>
      )}

      {/* Quick Access to Full Handbook & Live Demo Battles */}
      <div className="mt-2 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onOpenGuide(step.recommendedGuideTab ?? 'formations')}
          className="flex-1 min-h-[32px] px-2 py-1 bg-[#221c15] hover:bg-[#2f261d] border border-[#6b5535] text-[11px] font-semibold text-[#f0cf88] flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
        >
          <BookOpen className="w-3 h-3 shrink-0" />
          <span>Alle Vor- & Nachteile</span>
        </button>
        <button
          type="button"
          onClick={() => onOpenGuide('demos')}
          className="flex-1 min-h-[32px] px-2 py-1 bg-[#1b291f] hover:bg-[#24382a] border border-[#3d6e49] text-[11px] font-semibold text-[#9ae0ac] flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
        >
          <Play className="w-3 h-3 shrink-0" />
          <span>Demoschlachten</span>
        </button>
      </div>

      {/* Navigation Footer */}
      <div className="mt-2 pt-2 border-t border-[#433728]/80 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {!isFirst && (
            <button
              type="button"
              onClick={onPrev}
              className="min-h-[34px] px-2.5 bg-[#1d1915] border border-[#4a3e2e] text-xs font-medium text-[#d6cab5] hover:border-[#8f6e3c] flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Zurück</span>
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            className="min-h-[34px] px-2 text-[11px] font-medium text-[#b3a58f] hover:text-white cursor-pointer whitespace-nowrap"
          >
            Überspringen
          </button>
        </div>

        <button
          type="button"
          onClick={onNext}
          className="min-h-[34px] px-3.5 bg-[#b88636] hover:bg-[#cf9940] text-[#14110d] text-xs font-bold border border-[#f0cf88] flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
        >
          <span>{isLast ? 'Verstanden' : 'Weiter'}</span>
          {!isLast && <ChevronRight className="w-3.5 h-3.5" />}
        </button>
      </div>
    </aside>
  );
}
