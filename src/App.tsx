import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BattleHud } from './components/BattleHud';
import { DemoOverlay } from './components/DemoOverlay';
import { StatusModals } from './components/StatusModals';
import {
  TacticalGuideModal,
  type GuideTab,
} from './components/TacticalGuideModal';
import { TacticalMapOverlay } from './components/TacticalMapOverlay';
import { TitleOverlay } from './components/TitleOverlay';
import { TutorialOverlay } from './components/TutorialOverlay';
import { battleAudio } from './game/audio';
import {
  applyPresetArmy,
  buildBattleSummary,
  buildHudSnapshot,
  clearPlayerArmy,
  clearRegimentWaypoints,
  createBattleState,
  createDemoBattleState,
  cycleRegimentStance,
  getCommanderRegiment,
  getPlayerRegiments,
  removePlayerRegiment,
  rotatePlacedRegiment,
  setRegimentFormation,
  startCombatPhase,
  toggleAltMode,
  triggerCommanderRally,
  triggerSyncSignal,
} from './game/simulation';
import { STANCE_LABELS } from './game/tactics';
import {
  getDemoScenario,
  type DemoScenarioId,
} from './game/tacticalGuide';
import { detectInitialControlMode } from './game/touchGestures';
import {
  advanceTutorialStep,
  applyTutorialAction,
  COMBAT_TUTORIAL_START_INDEX,
  createTutorialState,
  dismissTutorial,
  previousTutorialStep,
  type TutorialActionEvent,
  type TutorialState,
} from './game/tutorial';
import type {
  AppScreen,
  BattleState,
  BattleSummary,
  BuildSelection,
  CombatToolMode,
  ControlMode,
  FormationShape,
  HudSnapshot,
  SimSpeed,
} from './game/types';
import { BATTLE_STAGES, FORT_ORDER, UNIT_ORDER } from './game/units';
import {
  BattleViewport,
  type CameraActionHandle,
} from './three/BattleViewport';

const TUTORIAL_STORAGE_KEY = 'heerzug_tutorial_done_v1';

function readTutorialCompleted(): boolean {
  try {
    return window.localStorage.getItem(TUTORIAL_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveTutorialCompleted(): void {
  try {
    window.localStorage.setItem(TUTORIAL_STORAGE_KEY, '1');
  } catch {
    // Ignore restricted storage environments
  }
}

function getInitialAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('autostart') === '1';
}

function getInitialStage(): number {
  if (typeof window === 'undefined') return 0;
  const raw = new URLSearchParams(window.location.search).get('stage');
  if (raw === null) return 0;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(BATTLE_STAGES.length - 1, Math.floor(parsed)));
}

function getInitialControlMode(): ControlMode {
  if (typeof window === 'undefined') return 'desktop';
  const isCoarse =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false;
  return detectInitialControlMode(window.innerWidth, isCoarse);
}

export default function App() {
  const initialAutostart = useMemo(() => getInitialAutostart(), []);
  const initialStage = useMemo(() => getInitialStage(), []);
  const battleRef = useRef<BattleState>(createBattleState(initialStage));
  const cameraHandleRef = useRef<CameraActionHandle | null>(null);

  const [screen, setScreen] = useState<AppScreen>(
    initialAutostart ? 'playing' : 'title',
  );
  const [controlMode, setControlMode] = useState<ControlMode>(
    getInitialControlMode,
  );
  const [combatTool, setCombatTool] = useState<CombatToolMode>('command');
  const [tacticalMapOpen, setTacticalMapOpen] = useState(false);
  const [waitForSync, setWaitForSync] = useState(false);
  const [tutorial, setTutorial] = useState<TutorialState>(() =>
    createTutorialState(false, readTutorialCompleted()),
  );
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideTab, setGuideTab] = useState<GuideTab>('formations');
  const [activeDemoId, setActiveDemoId] = useState<DemoScenarioId | null>(null);
  const [selectedStage, setSelectedStage] = useState(initialStage);
  const [highestUnlockedStage, setHighestUnlockedStage] = useState(initialStage);
  const [hud, setHud] = useState<HudSnapshot>(() =>
    buildHudSnapshot(battleRef.current),
  );
  const [summary, setSummary] = useState<BattleSummary | null>(null);

  const [buildSelection, setBuildSelection] = useState<BuildSelection>({
    kind: 'unit',
    type: 'cavalry',
  });
  const [buildFormation, setBuildFormation] = useState<FormationShape>('line');
  const [buildFacing, setBuildFacing] = useState<number>(Math.PI);

  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [muted, setMuted] = useState(false);
  const [simSpeed, setSimSpeed] = useState<SimSpeed>(1);
  const lastActiveSpeedRef = useRef<0.5 | 1 | 2>(1);
  const [feedbackText, setFeedbackText] = useState<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const syncHud = useCallback(() => {
    setHud(buildHudSnapshot(battleRef.current));
  }, []);

  const showFeedback = useCallback((msg: string) => {
    setFeedbackText(msg);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedbackText(null);
    }, 2400);
  }, []);

  const notifyTutorialAction = useCallback((action: TutorialActionEvent) => {
    setTutorial((prev) => {
      const next = applyTutorialAction(prev, action);
      if (next.completed && !prev.completed) {
        saveTutorialCompleted();
      }
      return next;
    });
  }, []);

  // Mirror game state, phase, speed & tool mode to document.body.dataset
  useEffect(() => {
    const bodyState =
      screen === 'victory' || screen === 'defeat' ? 'gameover' : screen;
    document.body.dataset.state = bodyState;
    document.body.dataset.phase = hud.phase;
    document.body.dataset.controlMode = controlMode;
    document.body.dataset.simSpeed = String(simSpeed);
    document.body.dataset.combatTool = combatTool;
  }, [screen, hud.phase, controlMode, simSpeed, combatTool]);

  const handleChangeControlMode = useCallback(
    (nextMode: ControlMode, announce = false) => {
      setControlMode(nextMode);
      if (nextMode === 'desktop') {
        setBuildSelection((prev) =>
          prev.kind === 'erase' ? { kind: 'move' } : prev,
        );
      }
      if (announce) {
        showFeedback(
          nextMode === 'mobile'
            ? 'Mobil-Steuerung aktiviert'
            : 'Desktop-Steuerung aktiviert',
        );
      }
    },
    [showFeedback],
  );

  const handleToggleControlMode = useCallback(() => {
    const nextMode: ControlMode =
      controlMode === 'mobile' ? 'desktop' : 'mobile';
    handleChangeControlMode(nextMode, true);
  }, [controlMode, handleChangeControlMode]);

  const loadStage = useCallback(
    (stageIdx: number, goPlaying: boolean) => {
      const clamped = Math.max(0, Math.min(BATTLE_STAGES.length - 1, stageIdx));
      setSelectedStage(clamped);
      setActiveDemoId(null);
      battleRef.current = createBattleState(clamped);
      setSummary(null);
      setSimSpeed(1);
      lastActiveSpeedRef.current = 1;
      setBuildFacing(Math.PI);
      setCombatTool('command');
      setTacticalMapOpen(false);
      setWaitForSync(false);
      syncHud();
      if (goPlaying) {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        battleAudio.unlock();
        setScreen('playing');
      }
    },
    [syncHud],
  );

  const handleOpenGuide = useCallback((tab: GuideTab) => {
    setGuideTab(tab);
    setGuideOpen(true);
  }, []);

  const handleStartDemo = useCallback(
    (demoId: DemoScenarioId) => {
      const scenario = getDemoScenario(demoId);
      setGuideOpen(false);
      setTutorial((prev) => ({ ...prev, active: false }));
      setActiveDemoId(demoId);
      battleRef.current = createDemoBattleState(scenario);
      setSummary(null);
      setSimSpeed(1);
      lastActiveSpeedRef.current = 1;
      setCombatTool('command');
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      battleAudio.unlock();
      cameraHandleRef.current?.resetView();
      setScreen('playing');
      syncHud();
    },
    [syncHud],
  );

  const handleStartFromTitle = useCallback(() => {
    loadStage(selectedStage, true);
    setTutorial((prev) =>
      !prev.completed ? { active: true, stepIndex: 0, completed: false } : prev,
    );
  }, [loadStage, selectedStage]);

  const handleStartTutorial = useCallback(() => {
    setGuideOpen(false);
    loadStage(0, true);
    setDockCollapsed(false);
    setTutorial({ active: true, stepIndex: 0, completed: false });
  }, [loadStage]);

  const handleToggleTutorial = useCallback(() => {
    if (activeDemoId !== null) {
      setGuideTab('demos');
      setGuideOpen((open) => !open);
      return;
    }
    setTutorial((prev) => {
      if (prev.active) {
        saveTutorialCompleted();
        return dismissTutorial(prev);
      }
      const startStep =
        battleRef.current.phase === 'combat' ? COMBAT_TUTORIAL_START_INDEX : 0;
      return { active: true, stepIndex: startStep, completed: prev.completed };
    });
  }, [activeDemoId]);

  const handleTutorialNext = useCallback(() => {
    setTutorial((prev) => {
      const next = advanceTutorialStep(prev);
      if (next.completed) saveTutorialCompleted();
      return next;
    });
  }, []);

  const handleTutorialPrev = useCallback(() => {
    setTutorial((prev) => previousTutorialStep(prev));
  }, []);

  const handleTutorialDismiss = useCallback(() => {
    saveTutorialCompleted();
    setTutorial((prev) => dismissTutorial(prev));
  }, []);

  const handleSelectStage = useCallback(
    (idx: number) => {
      if (idx > highestUnlockedStage) return;
      loadStage(idx, false);
    },
    [highestUnlockedStage, loadStage],
  );

  const handleStartCombat = useCallback(() => {
    battleAudio.unlock();
    const ok = startCombatPhase(battleRef.current);
    if (!ok) {
      showFeedback('Platziere zuerst mindestens ein Regiment');
      return;
    }
    setCombatTool('command');
    setSimSpeed(1);
    lastActiveSpeedRef.current = 1;
    notifyTutorialAction('start_combat');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    showFeedback(
      controlMode === 'mobile'
        ? 'Route: Laufweg zeichnen · 0x: Befehlspause'
        : 'Schlacht beginnt — [Leertaste] Befehlspause · [C] Route zeichnen',
    );
    syncHud();
  }, [controlMode, notifyTutorialAction, showFeedback, syncHud]);

  const handleOutcomeReady = useCallback(
    (victory: boolean) => {
      if (battleRef.current.demoScenarioId !== null) {
        // Live Demo battles display their takeaway inline in DemoOverlay without interrupting the 3D view
        syncHud();
        return;
      }
      const snap = buildBattleSummary(battleRef.current);
      setSummary(snap);
      setTutorial((prev) => (prev.active ? dismissTutorial(prev) : prev));
      if (victory) {
        setHighestUnlockedStage((prev) =>
          Math.min(BATTLE_STAGES.length - 1, Math.max(prev, selectedStage + 1)),
        );
      }
      setScreen(victory ? 'victory' : 'defeat');
      syncHud();
    },
    [selectedStage, syncHud],
  );

  const handleRotatePlacement = useCallback(() => {
    const state = battleRef.current;
    if (state.phase !== 'build') return;
    setBuildFacing((prev) => prev + Math.PI / 4);
    if (state.selectedRegimentIds.length > 0) {
      rotatePlacedRegiment(state, state.selectedRegimentIds[0], Math.PI / 4);
      syncHud();
    }
    notifyTutorialAction('rotate_or_move');
  }, [notifyTutorialAction, syncHud]);

  const handleRemoveSelected = useCallback(() => {
    const state = battleRef.current;
    if (state.phase !== 'build' || state.selectedRegimentIds.length === 0) return;
    if (removePlayerRegiment(state, state.selectedRegimentIds[0])) {
      showFeedback('Regiment erstattet');
      syncHud();
    }
  }, [showFeedback, syncHud]);

  const handleSelectBuildFormation = useCallback(
    (shape: FormationShape) => {
      setBuildFormation(shape);
      const state = battleRef.current;
      if (state.phase === 'build' && state.selectedRegimentIds.length > 0) {
        setRegimentFormation(state, state.selectedRegimentIds, shape);
        syncHud();
      }
      notifyTutorialAction('change_formation');
    },
    [notifyTutorialAction, syncHud],
  );

  const handleSelectRegiment = useCallback(
    (id: number, additive: boolean) => {
      const state = battleRef.current;
      if (additive) {
        if (state.selectedRegimentIds.includes(id)) {
          state.selectedRegimentIds = state.selectedRegimentIds.filter(
            (x) => x !== id,
          );
        } else {
          state.selectedRegimentIds = [...state.selectedRegimentIds, id];
        }
      } else {
        state.selectedRegimentIds = [id];
      }
      syncHud();
    },
    [syncHud],
  );

  const handleSelectAll = useCallback(() => {
    const state = battleRef.current;
    state.selectedRegimentIds = getPlayerRegiments(state)
      .filter((r) => r.aliveCount > 0)
      .map((r) => r.id);
    notifyTutorialAction('select_all');
    syncHud();
  }, [notifyTutorialAction, syncHud]);

  const handleSetSimSpeed = useCallback((next: SimSpeed) => {
    if (next !== 0) {
      lastActiveSpeedRef.current = next;
    }
    setSimSpeed(next);
  }, []);

  const handleToggleTacticalPause = useCallback(() => {
    setSimSpeed((cur) => {
      if (cur === 0) return lastActiveSpeedRef.current;
      return 0;
    });
  }, []);

  const handleCycleMobileSpeed = useCallback(() => {
    setSimSpeed((cur) => {
      const next: SimSpeed =
        cur === 0 ? 0.5 : cur === 0.5 ? 1 : cur === 1 ? 2 : 0;
      if (next !== 0) lastActiveSpeedRef.current = next;
      return next;
    });
  }, []);

  const handleCycleDemoSpeed = useCallback(() => {
    setSimSpeed((cur) => {
      const next: SimSpeed = cur === 0.5 ? 1 : cur === 1 ? 2 : 0.5;
      lastActiveSpeedRef.current = next;
      return next;
    });
  }, []);

  const handleCycleStance = useCallback(() => {
    const state = battleRef.current;
    if (state.selectedRegimentIds.length === 0) return;
    const next = cycleRegimentStance(state, state.selectedRegimentIds);
    if (next) {
      showFeedback(`Haltung: ${STANCE_LABELS[next]}`);
      syncHud();
    }
  }, [showFeedback, syncHud]);

  const handleTriggerRally = useCallback(() => {
    const state = battleRef.current;
    const res = triggerCommanderRally(state, state.selectedRegimentIds);
    if (!res.ok && res.reason) {
      showFeedback(res.reason);
      return;
    }
    showFeedback('Feldherr-Signalhorn ertönt!');
    syncHud();
  }, [showFeedback, syncHud]);

  const handleToggleRouteTool = useCallback(() => {
    setCombatTool((prev) => {
      const next: CombatToolMode = prev === 'route' ? 'command' : 'route';
      if (next === 'route') {
        showFeedback('Route zeichnen: Ziehe den exakten Laufweg über das Feld');
      }
      return next;
    });
  }, [showFeedback]);

  const handleClearWaypoints = useCallback(() => {
    const state = battleRef.current;
    if (state.selectedRegimentIds.length === 0) return;
    clearRegimentWaypoints(state, state.selectedRegimentIds);
    showFeedback('Laufweg gelöscht — Regimenter halten an');
    syncHud();
  }, [showFeedback, syncHud]);

  const handleToggleAltMode = useCallback(() => {
    const state = battleRef.current;
    if (state.selectedRegimentIds.length === 0) return;
    toggleAltMode(state, state.selectedRegimentIds);
    syncHud();
  }, [syncHud]);

  const handleSetCombatFormation = useCallback(
    (shape: FormationShape) => {
      const state = battleRef.current;
      if (state.selectedRegimentIds.length === 0) return;
      setRegimentFormation(state, state.selectedRegimentIds, shape);
      syncHud();
    },
    [syncHud],
  );

  const handleToggleTacticalMap = useCallback(() => {
    if (battleRef.current.phase !== 'combat' || battleRef.current.demoScenarioId !== null) {
      return;
    }
    setTacticalMapOpen((prev) => !prev);
  }, []);

  const handleToggleWaitForSync = useCallback(() => {
    setWaitForSync((prev) => {
      const next = !prev;
      showFeedback(
        next
          ? 'Gezeichnete Routen warten auf Signal [G]'
          : 'Routen starten sofort nach dem Zeichnen',
      );
      return next;
    });
  }, [showFeedback]);

  const handleTriggerSyncSignal = useCallback(() => {
    const result = triggerSyncSignal(battleRef.current);
    if (result.ok && result.releasedCount > 0) {
      showFeedback(
        `Angriff-Signal [G]: ${result.releasedCount} ${result.releasedCount === 1 ? 'Regiment marschiert' : 'Regimenter marschieren'} los!`,
      );
      syncHud();
    } else {
      showFeedback('Keine Regimenter warten auf das Signal [G]');
    }
  }, [showFeedback, syncHud]);

  const handleSelectCommander = useCallback(() => {
    const cmd = getCommanderRegiment(battleRef.current, 'player');
    if (cmd && cmd.aliveCount > 0) {
      battleRef.current.selectedRegimentIds = [cmd.id];
      syncHud();
    }
  }, [syncHud]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      battleAudio.setMuted(next);
      return next;
    });
  }, []);

  // Global keyboard shortcuts (Title Enter/Space, Pause Esc/P, Space Befehlspause, C Route, Q Haltung, E Modus, F Horn, X Stopp)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;

      if (screen === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleStartFromTitle();
        }
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (tacticalMapOpen && e.code === 'Escape') {
          setTacticalMapOpen(false);
          return;
        }
        if (guideOpen && e.code === 'Escape') {
          setGuideOpen(false);
          return;
        }
        if (combatTool !== 'command' && e.code === 'Escape') {
          setCombatTool('command');
          return;
        }
        if (screen === 'playing') {
          setScreen('paused');
        } else if (screen === 'paused') {
          setScreen('playing');
        }
        return;
      }

      if (e.code === 'KeyM') {
        handleToggleMute();
        return;
      }

      if (e.code === 'KeyH' && screen === 'playing') {
        setDockCollapsed((prev) => !prev);
        return;
      }

      if (screen !== 'playing') return;

      const state = battleRef.current;
      if (state.phase === 'build') {
        if (e.code === 'Space') {
          e.preventDefault();
          handleStartCombat();
          return;
        }
        if (e.code === 'KeyR') {
          handleRotatePlacement();
          return;
        }
        if (e.code === 'Delete' || e.code === 'Backspace') {
          handleRemoveSelected();
          return;
        }
        if (e.key === '0') {
          handleSelectCommander();
          return;
        }
        if (e.key >= '1' && e.key <= '7') {
          const idx = Number(e.key) - 1;
          if (UNIT_ORDER[idx]) {
            setBuildSelection({ kind: 'unit', type: UNIT_ORDER[idx] });
          }
          return;
        }
        if (e.key === '8' || e.key === '9') {
          const idx = Number(e.key) - 8;
          if (FORT_ORDER[idx]) {
            setBuildSelection({ kind: 'fort', type: FORT_ORDER[idx] });
          }
          return;
        }
      } else {
        // Kampfphase Feldherr hotkeys (WASD stays exclusively on camera pan)
        if (e.code === 'Space') {
          e.preventDefault();
          handleToggleTacticalPause();
          return;
        }
        if (e.code === 'KeyK') {
          handleToggleTacticalMap();
          return;
        }
        if (e.code === 'KeyG') {
          handleTriggerSyncSignal();
          return;
        }
        if (e.key === '0') {
          handleSelectCommander();
          return;
        }
        if (e.key >= '1' && e.key <= '5') {
          const slot = Number(e.key);
          const target = getPlayerRegiments(state).find(
            (r) => r.slotNumber === slot && r.aliveCount > 0,
          );
          if (target) {
            handleSelectRegiment(target.id, e.shiftKey);
          }
          return;
        }
        if (e.code === 'KeyC') {
          handleToggleRouteTool();
          return;
        }
        if (e.code === 'KeyQ') {
          handleCycleStance();
          return;
        }
        if (e.code === 'KeyE') {
          handleToggleAltMode();
          return;
        }
        if (e.code === 'KeyF') {
          handleTriggerRally();
          return;
        }
        if (e.code === 'KeyX') {
          handleClearWaypoints();
          return;
        }
        if (e.code === 'Tab') {
          e.preventDefault();
          handleSelectAll();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    screen,
    guideOpen,
    tacticalMapOpen,
    combatTool,
    handleStartFromTitle,
    handleToggleMute,
    handleStartCombat,
    handleRotatePlacement,
    handleRemoveSelected,
    handleSelectRegiment,
    handleSelectCommander,
    handleToggleTacticalMap,
    handleTriggerSyncSignal,
    handleToggleTacticalPause,
    handleToggleRouteTool,
    handleCycleStance,
    handleToggleAltMode,
    handleTriggerRally,
    handleClearWaypoints,
    handleSelectAll,
  ]);

  const viewportCallbacks = useMemo(
    () => ({
      onHudTick: syncHud,
      onFeedback: showFeedback,
      onOutcomeReady: handleOutcomeReady,
      onTutorialAction: notifyTutorialAction,
      onResetCombatTool: () => setCombatTool('command'),
    }),
    [syncHud, showFeedback, handleOutcomeReady, notifyTutorialAction],
  );

  const activeDemoScenario = activeDemoId ? getDemoScenario(activeDemoId) : null;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#141210]">
      <BattleViewport
        battleRef={battleRef}
        screen={guideOpen ? 'paused' : screen}
        controlMode={controlMode}
        combatTool={combatTool}
        waitForSync={waitForSync}
        buildSelection={buildSelection}
        buildFormation={buildFormation}
        buildFacing={buildFacing}
        simSpeed={simSpeed}
        cameraHandleRef={cameraHandleRef}
        callbacks={viewportCallbacks}
      />

      {screen === 'title' && (
        <TitleOverlay
          selectedStage={selectedStage}
          highestUnlockedStage={highestUnlockedStage}
          controlMode={controlMode}
          onChangeControlMode={(mode) => handleChangeControlMode(mode, false)}
          onSelectStage={handleSelectStage}
          onStart={handleStartFromTitle}
          onStartTutorial={handleStartTutorial}
          onOpenGuide={handleOpenGuide}
        />
      )}

      {screen === 'playing' && (
        <>
          <BattleHud
            hud={hud}
            controlMode={controlMode}
            onToggleControlMode={handleToggleControlMode}
            tutorialOpen={tutorial.active || guideOpen}
            onToggleTutorial={handleToggleTutorial}
            demoMode={activeDemoScenario !== null}
            combatTool={combatTool}
            onChangeCombatTool={setCombatTool}
            tacticalMapOpen={tacticalMapOpen}
            onToggleTacticalMap={handleToggleTacticalMap}
            waitForSync={waitForSync}
            onToggleWaitForSync={handleToggleWaitForSync}
            onTriggerSyncSignal={handleTriggerSyncSignal}
            onSelectCommander={handleSelectCommander}
            onZoomIn={() => cameraHandleRef.current?.zoomIn()}
            onZoomOut={() => cameraHandleRef.current?.zoomOut()}
            onRotateLeft={() => cameraHandleRef.current?.rotateLeft()}
            onRotateRight={() => cameraHandleRef.current?.rotateRight()}
            onResetView={() => cameraHandleRef.current?.resetView()}
            dockCollapsed={dockCollapsed}
            onToggleDock={() => setDockCollapsed((v) => !v)}
            muted={muted}
            onToggleMute={handleToggleMute}
            simSpeed={simSpeed}
            onSetSimSpeed={handleSetSimSpeed}
            onCycleMobileSpeed={handleCycleMobileSpeed}
            onToggleTacticalPause={handleToggleTacticalPause}
            onPause={() => setScreen('paused')}
            onResetBattle={() => {
              if (activeDemoScenario) {
                handleStartDemo(activeDemoScenario.id);
              } else {
                loadStage(selectedStage, true);
              }
            }}
            buildSelection={buildSelection}
            onSelectBuildTool={setBuildSelection}
            buildFormation={buildFormation}
            onSelectBuildFormation={handleSelectBuildFormation}
            onRotatePlacement={handleRotatePlacement}
            onRemoveSelected={handleRemoveSelected}
            onApplyPreset={() => {
              applyPresetArmy(battleRef.current);
              notifyTutorialAction('apply_preset');
              showFeedback('Standard-Heer aufgestellt');
              syncHud();
            }}
            onClearArmy={() => {
              clearPlayerArmy(battleRef.current);
              showFeedback('Aufstellung geleert');
              syncHud();
            }}
            onStartCombat={handleStartCombat}
            onSelectRegiment={handleSelectRegiment}
            onSelectAll={handleSelectAll}
            onCycleStance={handleCycleStance}
            onToggleAltMode={handleToggleAltMode}
            onSetCombatFormation={handleSetCombatFormation}
            onTriggerRally={handleTriggerRally}
            onClearWaypoints={handleClearWaypoints}
            feedbackText={feedbackText}
          />
          {activeDemoScenario ? (
            <DemoOverlay
              scenario={activeDemoScenario}
              outcome={hud.outcome}
              simSpeed={simSpeed}
              onToggleSpeed={handleCycleDemoSpeed}
              onSwitchPair={() => handleStartDemo(activeDemoScenario.pairId)}
              onReplay={() => handleStartDemo(activeDemoScenario.id)}
              onOpenAllDemos={() => handleOpenGuide('demos')}
              onExitToPlay={() => loadStage(selectedStage, true)}
            />
          ) : (
            <TutorialOverlay
              tutorial={tutorial}
              controlMode={controlMode}
              onNext={handleTutorialNext}
              onPrev={handleTutorialPrev}
              onDismiss={handleTutorialDismiss}
              onOpenGuide={handleOpenGuide}
            />
          )}

          {hud.phase === 'combat' && activeDemoScenario === null && (
            <TacticalMapOverlay
              battleRef={battleRef}
              open={tacticalMapOpen}
              simSpeed={simSpeed}
              waitForSync={waitForSync}
              onToggleWaitForSync={handleToggleWaitForSync}
              onTriggerSyncSignal={handleTriggerSyncSignal}
              onToggleTacticalPause={handleToggleTacticalPause}
              onSelectRegiment={handleSelectRegiment}
              onHudSync={syncHud}
              onFeedback={showFeedback}
              onClose={() => setTacticalMapOpen(false)}
            />
          )}
        </>
      )}

      <TacticalGuideModal
        open={guideOpen}
        activeTab={guideTab}
        onChangeTab={setGuideTab}
        onStartDemo={handleStartDemo}
        onStartLiveTutorial={handleStartTutorial}
        onClose={() => setGuideOpen(false)}
      />

      <StatusModals
        screen={screen}
        stageIndex={selectedStage}
        summary={summary}
        onResume={() => setScreen('playing')}
        onRestartBuild={() => loadStage(selectedStage, true)}
        onRestartWithPreset={() => {
          loadStage(selectedStage, true);
          applyPresetArmy(battleRef.current);
          showFeedback('Standard-Heer aufgestellt');
          syncHud();
        }}
        onNextStage={() => loadStage(selectedStage + 1, true)}
        onBackToTitle={() => {
          loadStage(selectedStage, false);
          setScreen('title');
        }}
      />
    </div>
  );
}
