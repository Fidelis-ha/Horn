import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Play,
  Shield,
  Swords,
  X,
  XCircle,
} from 'lucide-react';
import {
  DEMO_SCENARIOS,
  FORMATION_GUIDE,
  FORT_GUIDE,
  UNIT_GUIDE,
  type DemoScenarioId,
} from '../game/tacticalGuide';
import type { FormationShape } from '../game/types';
import { FORTIFICATION_DEFINITIONS, UNIT_DEFINITIONS } from '../game/units';
import { FormationIcon, FortIcon, UnitClassIcon } from './UnitIcons';

export type GuideTab = 'formations' | 'units' | 'demos';

interface TacticalGuideModalProps {
  open: boolean;
  activeTab: GuideTab;
  onChangeTab: (tab: GuideTab) => void;
  onStartDemo: (id: DemoScenarioId) => void;
  onStartLiveTutorial: () => void;
  onClose: () => void;
}

const FORMATION_NAMES: Record<FormationShape, string> = {
  line: 'Linie',
  wedge: 'Keil',
  shieldwall: 'Schildwall',
};

export function TacticalGuideModal({
  open,
  activeTab,
  onChangeTab,
  onStartDemo,
  onStartLiveTutorial,
  onClose,
}: TacticalGuideModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-[#0b0907]/82 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tactical-guide-title"
      data-testid="tactical-guide-modal"
    >
      <div className="hud-surface w-full sm:max-w-3xl max-h-[92dvh] flex flex-col border-b-0 sm:border-b">
        {/* Header */}
        <div className="px-4 pt-3.5 pb-2.5 sm:px-6 sm:pt-5 sm:pb-3 border-b border-[#4a3e2e] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <BookOpen className="w-5 h-5 text-[#e6c27a] shrink-0" />
            <div className="min-w-0">
              <h2
                id="tactical-guide-title"
                className="font-display text-lg sm:text-xl font-bold text-[#f7eedc] leading-tight truncate"
              >
                Taktik-Handbuch & Demos
              </h2>
              <p className="text-[11px] sm:text-xs text-[#bfb29d] truncate">
                Vor- & Nachteile aller Formationen, Einheiten und Live-Demoschlachten
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Handbuch schließen"
            className="w-9 h-9 bg-[#1b1713] border border-[#4f4232] hover:border-[#b88f48] text-[#dfd4c0] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3 Primary Tabs (Zero horizontal overflow on 390px) */}
        <div
          role="tablist"
          aria-label="Handbuch-Bereiche"
          className="grid grid-cols-3 border-b border-[#4a3e2e] bg-[#161310] shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'formations'}
            onClick={() => onChangeTab('formations')}
            className={`min-h-[44px] px-2 py-2 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer border-r border-[#3b3226] ${
              activeTab === 'formations'
                ? 'bg-[#2b2218] text-[#f5d388] border-b-2 border-b-[#e6c27a]'
                : 'text-[#bfb29d] hover:text-white'
            }`}
          >
            <Shield className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Formationen</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'units'}
            onClick={() => onChangeTab('units')}
            className={`min-h-[44px] px-2 py-2 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer border-r border-[#3b3226] ${
              activeTab === 'units'
                ? 'bg-[#2b2218] text-[#f5d388] border-b-2 border-b-[#e6c27a]'
                : 'text-[#bfb29d] hover:text-white'
            }`}
          >
            <Swords className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Einheiten</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'demos'}
            onClick={() => onChangeTab('demos')}
            className={`min-h-[44px] px-2 py-2 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'demos'
                ? 'bg-[#2b2218] text-[#f5d388] border-b-2 border-b-[#e6c27a]'
                : 'text-[#bfb29d] hover:text-white'
            }`}
          >
            <Play className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Demos</span>
          </button>
        </div>

        {/* Scrollable Tab Content */}
        <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-3.5 sm:px-6 sm:py-4 space-y-3">
          {/* TAB 1: FORMATIONS PROS & CONS */}
          {activeTab === 'formations' && (
            <div className="space-y-3" data-testid="guide-tab-formations">
              <div className="bg-[#1b1713] border border-[#4c4030] px-3 py-2 text-xs text-[#dfd4c0]">
                <span className="font-semibold text-[#e6c27a]">Merksatz:</span>{' '}
                Jede Formation lässt sich sowohl in der Bauphase als auch mitten in der Schlacht wechseln. Flankenangriffe bringen{' '}
                <span className="font-semibold text-[#f4d484]">+35 %</span>, Rückenangriffe{' '}
                <span className="font-semibold text-[#f4d484]">+75 %</span> Extraschaden!
              </div>

              {FORMATION_GUIDE.map((entry) => (
                <article
                  key={entry.shape}
                  className="bg-[#181410] border border-[#4c4030] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 bg-[#272017] border border-[#735c39] flex items-center justify-center shrink-0">
                        <FormationIcon
                          shape={entry.shape}
                          className="w-5 h-5 text-[#f0cf88]"
                        />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-display text-base font-bold text-[#f7eedc] leading-tight">
                          {entry.name}
                        </h3>
                        <p className="text-[11px] text-[#bfb29d]">
                          {entry.tagline}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Quick Stat Strip */}
                  <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                    <div className="bg-[#12100d] border border-[#3a3125] px-2 py-1">
                      <div className="text-[10px] text-[#9f937f]">Tempo</div>
                      <div className="font-semibold text-[#efe6d5] font-mono-num">
                        {entry.speedStat}
                      </div>
                    </div>
                    <div className="bg-[#12100d] border border-[#3a3125] px-2 py-1">
                      <div className="text-[10px] text-[#9f937f]">Schutz</div>
                      <div className="font-semibold text-[#efe6d5]">
                        {entry.defenseStat}
                      </div>
                    </div>
                    <div className="bg-[#12100d] border border-[#3a3125] px-2 py-1">
                      <div className="text-[10px] text-[#9f937f]">Ansturm</div>
                      <div className="font-semibold text-[#efe6d5]">
                        {entry.chargeStat}
                      </div>
                    </div>
                  </div>

                  {/* Pros & Cons Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="bg-[#142017]/80 border border-[#2f573a] p-2.5 space-y-1">
                      <div className="text-[11px] font-bold text-[#89dba0] flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Vorteile</span>
                      </div>
                      <ul className="space-y-1 text-xs text-[#dcead9] leading-snug">
                        {entry.pros.map((p) => (
                          <li key={p}>• {p}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="bg-[#241414]/80 border border-[#69322f] p-2.5 space-y-1">
                      <div className="text-[11px] font-bold text-[#f0968f] flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>Nachteile</span>
                      </div>
                      <ul className="space-y-1 text-xs text-[#edd8d5] leading-snug">
                        {entry.cons.map((c) => (
                          <li key={c}>• {c}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="text-[11px] text-[#d6c7ad] pt-0.5">
                    <span className="font-semibold text-[#e6c27a]">Optimal für:</span>{' '}
                    {entry.bestFor}
                  </div>
                </article>
              ))}
            </div>
          )}

          {/* TAB 2: ALL 7 UNITS + 2 FORTIFICATIONS PROS & CONS */}
          {activeTab === 'units' && (
            <div className="space-y-3" data-testid="guide-tab-units">
              <div className="grid grid-cols-1 gap-2.5">
                {UNIT_GUIDE.map((entry) => {
                  const def = UNIT_DEFINITIONS[entry.type];
                  return (
                    <article
                      key={entry.type}
                      className="bg-[#181410] border border-[#4c4030] p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 bg-[#221d17] border border-[#5f4e37] flex items-center justify-center shrink-0">
                            <UnitClassIcon
                              type={entry.type}
                              className="w-5 h-5 text-[#7cb8ff]"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-display text-sm sm:text-base font-bold text-[#f7eedc] leading-tight">
                                {entry.name}
                              </h3>
                              <span className="text-[11px] font-mono-num text-[#f0cf88]">
                                {def.cost} Gold · {def.count} Mann
                              </span>
                            </div>
                            <p className="text-[11px] text-[#bfb29d]">
                              {entry.tagline}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 bg-[#231d15] border border-[#5b4931] px-2 py-1 flex items-center gap-1 text-[10px] text-[#e6c27a]">
                          <FormationIcon
                            shape={entry.recommendedFormation}
                            className="w-3 h-3"
                          />
                          <span>{FORMATION_NAMES[entry.recommendedFormation]}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="bg-[#142017]/75 border border-[#2f573a] px-2.5 py-2 space-y-1">
                          <div className="text-[10px] font-bold text-[#89dba0] uppercase tracking-wider">
                            Vorteile
                          </div>
                          <ul className="space-y-1 text-[11px] sm:text-xs text-[#dcead9] leading-snug">
                            {entry.pros.map((p) => (
                              <li key={p}>+ {p}</li>
                            ))}
                          </ul>
                        </div>

                        <div className="bg-[#241414]/75 border border-[#69322f] px-2.5 py-2 space-y-1">
                          <div className="text-[10px] font-bold text-[#f0968f] uppercase tracking-wider">
                            Nachteile
                          </div>
                          <ul className="space-y-1 text-[11px] sm:text-xs text-[#edd8d5] leading-snug">
                            {entry.cons.map((c) => (
                              <li key={c}>− {c}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-0.5 border-t border-[#342c22]">
                        <span className="text-[#9ee0ae]">
                          <strong>Stark gegen:</strong> {entry.strongAgainst}
                        </span>
                        <span className="text-[#f0a29c]">
                          <strong>Schwach gegen:</strong> {entry.weakAgainst}
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Fortifications Section */}
              <div className="pt-2 space-y-2">
                <h3 className="font-display text-sm font-bold tracking-[0.06em] text-[#e6c27a]">
                  Feldbefestigungen (zählen nicht zum 5-Regimenter-Limit)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {FORT_GUIDE.map((fort) => {
                    const fDef = FORTIFICATION_DEFINITIONS[fort.type];
                    return (
                      <article
                        key={fort.type}
                        className="bg-[#181410] border border-[#4c4030] p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <FortIcon
                              type={fort.type}
                              className="w-5 h-5 text-[#e6c27a]"
                            />
                            <span className="font-display text-sm font-bold text-[#f7eedc]">
                              {fort.name}
                            </span>
                          </div>
                          <span className="text-xs font-mono-num text-[#f0cf88]">
                            {fDef.cost} Gold
                          </span>
                        </div>
                        <ul className="space-y-1 text-[11px] text-[#dcead9]">
                          {fort.pros.map((p) => (
                            <li key={p}>+ {p}</li>
                          ))}
                        </ul>
                        <ul className="space-y-1 text-[11px] text-[#edd8d5]">
                          {fort.cons.map((c) => (
                            <li key={c}>− {c}</li>
                          ))}
                        </ul>
                        <div className="text-[11px] text-[#c7b89c] pt-1 border-t border-[#342c22]">
                          <strong className="text-[#e6c27a]">Einsatz:</strong>{' '}
                          {fort.bestUse}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: LIVE 3D DEMO BATTLES (BEST PRACTICE & SO NICHT!) */}
          {activeTab === 'demos' && (
            <div className="space-y-3" data-testid="guide-tab-demos">
              <div className="bg-[#1b1713] border border-[#4c4030] px-3 py-2 text-xs text-[#dfd4c0]">
                Schau dir echte Live-3D-Schlachten direkt auf dem Spielfeld an — vergleiche{' '}
                <span className="font-semibold text-[#89dba0]">Best Practice</span> mit{' '}
                <span className="font-semibold text-[#f0968f]">So nicht!</span> und drehe dabei frei die Kamera.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {DEMO_SCENARIOS.map((demo) => {
                  const isGood = demo.kind === 'best_practice';
                  return (
                    <article
                      key={demo.id}
                      data-testid={`demo-card-${demo.id}`}
                      className={`p-3.5 border flex flex-col justify-between gap-3 ${
                        isGood
                          ? 'bg-[#131d16]/90 border-[#386b45]'
                          : 'bg-[#211313]/90 border-[#7d3632]'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold tracking-[0.04em] border ${
                              isGood
                                ? 'bg-[#1c3624] border-[#4d8f5d] text-[#96e8ac]'
                                : 'bg-[#3b1918] border-[#9e433e] text-[#f7a59e]'
                            }`}
                          >
                            {isGood ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5" />
                            )}
                            <span>{demo.badgeLabel}</span>
                          </span>
                          <span className="text-[10px] font-mono-num text-[#c7b89c]">
                            Live-3D-Demo
                          </span>
                        </div>

                        <div>
                          <h3 className="font-display text-base font-bold text-[#f7eedc] leading-snug">
                            {demo.title}
                          </h3>
                          <p className="mt-1 text-xs text-[#dfd4c0] leading-relaxed">
                            {demo.summary}
                          </p>
                        </div>

                        <ul className="space-y-1 text-[11px] text-[#d6cab5] pt-1 border-t border-white/10">
                          {demo.highlights.map((item) => (
                            <li key={item}>• {item}</li>
                          ))}
                        </ul>
                      </div>

                      <button
                        type="button"
                        onClick={() => onStartDemo(demo.id)}
                        className={`w-full min-h-[42px] px-3 py-2 font-display font-bold text-xs sm:text-sm tracking-[0.05em] flex items-center justify-center gap-2 border cursor-pointer transition-colors ${
                          isGood
                            ? 'bg-[#b88636] hover:bg-[#cf9940] text-[#14110d] border-[#f0cf88]'
                            : 'bg-[#3c1e1c] hover:bg-[#522724] text-[#f7deda] border-[#a84d46]'
                        }`}
                      >
                        <Play className="w-4 h-4 shrink-0" />
                        <span>Demoschlacht starten</span>
                      </button>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-[#4a3e2e] bg-[#161310] px-4 py-2.5 pb-safe sm:px-6 sm:py-3 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onStartLiveTutorial}
            className="min-h-[40px] px-3 bg-[#231d16] hover:bg-[#30271d] border border-[#6e5633] text-xs font-semibold text-[#f0cf88] flex items-center gap-1.5 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>Live-Tutorial starten</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 bg-[#1c1814] hover:bg-[#29231c] border border-[#4f4232] text-xs font-semibold text-[#efe6d5] cursor-pointer"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
}
