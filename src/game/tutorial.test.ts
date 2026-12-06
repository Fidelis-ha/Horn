import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoBattleState, stepBattleSimulation } from './simulation';
import {
  DEMO_SCENARIOS,
  FORMATION_GUIDE,
  FORT_GUIDE,
  UNIT_GUIDE,
} from './tacticalGuide';
import {
  advanceTutorialStep,
  applyTutorialAction,
  COMBAT_TUTORIAL_START_INDEX,
  createTutorialState,
  dismissTutorial,
  getTutorialBody,
  getTutorialStep,
  previousTutorialStep,
  TUTORIAL_STEPS,
} from './tutorial';
import { FORT_ORDER, UNIT_ORDER } from './units';

test('tutorial progresses through all 7 steps and completes cleanly', () => {
  let state = createTutorialState(true);
  assert.equal(TUTORIAL_STEPS.length, 7);
  assert.equal(state.active, true);
  assert.equal(state.stepIndex, 0);

  state = advanceTutorialStep(state);
  assert.equal(state.stepIndex, 1);
  assert.equal(getTutorialStep(state.stepIndex).id, 'formations');

  state = previousTutorialStep(state);
  assert.equal(state.stepIndex, 0);

  for (let i = 0; i < TUTORIAL_STEPS.length - 1; i++) {
    state = advanceTutorialStep(state);
  }
  assert.equal(state.active, true);
  assert.equal(state.stepIndex, TUTORIAL_STEPS.length - 1);

  state = advanceTutorialStep(state);
  assert.equal(state.active, false);
  assert.equal(state.completed, true);
});

test('applyTutorialAction auto-advances on real gameplay actions', () => {
  let state = createTutorialState(true);
  state = applyTutorialAction(state, 'place_entity');
  assert.equal(state.stepIndex, 1);

  state = applyTutorialAction(state, 'change_formation');
  assert.equal(state.stepIndex, 2);

  state = applyTutorialAction(state, 'start_combat');
  assert.equal(state.stepIndex, COMBAT_TUTORIAL_START_INDEX);
  assert.equal(getTutorialStep(state.stepIndex).id, 'command');

  state = applyTutorialAction(state, 'issue_order');
  assert.equal(state.stepIndex, COMBAT_TUTORIAL_START_INDEX + 1);
  assert.equal(getTutorialStep(state.stepIndex).id, 'tactics');

  state = dismissTutorial(state);
  assert.equal(state.active, false);
  assert.equal(state.completed, true);
});

test('getTutorialBody selects mobile vs desktop copy accurately', () => {
  const step0 = getTutorialStep(0);
  assert.match(getTutorialBody(step0, 'mobile'), /tippe/i);
  assert.match(getTutorialBody(step0, 'desktop'), /klicke/i);
});

test('tactical guide covers pros and cons for every formation, unit, and fortification', () => {
  assert.deepEqual(
    FORMATION_GUIDE.map((f) => f.shape),
    ['line', 'wedge', 'shieldwall'],
  );
  for (const f of FORMATION_GUIDE) {
    assert.ok(f.pros.length >= 2, `${f.shape} needs pros`);
    assert.ok(f.cons.length >= 2, `${f.shape} needs cons`);
  }

  assert.deepEqual(
    UNIT_GUIDE.map((u) => u.type),
    UNIT_ORDER,
  );
  for (const u of UNIT_GUIDE) {
    assert.ok(u.pros.length >= 2, `${u.type} needs pros`);
    assert.ok(u.cons.length >= 2, `${u.type} needs cons`);
  }

  assert.deepEqual(
    FORT_GUIDE.map((f) => f.type),
    FORT_ORDER,
  );
  for (const f of FORT_GUIDE) {
    assert.ok(f.pros.length >= 2, `${f.type} needs pros`);
    assert.ok(f.cons.length >= 1, `${f.type} needs cons`);
  }
});

test('all live 3D demo battles reach their intended Best-Practice victory or So-Nicht defeat', () => {
  assert.ok(DEMO_SCENARIOS.length >= 4);
  for (const scenario of DEMO_SCENARIOS) {
    const state = createDemoBattleState(scenario);
    assert.equal(state.phase, 'combat');
    assert.equal(state.demoScenarioId, scenario.id);

    for (let i = 0; i < 1800 && state.outcome === 'ongoing'; i++) {
      stepBattleSimulation(state, 0.05);
    }

    assert.equal(
      state.outcome,
      scenario.expectedOutcome,
      `Demo "${scenario.id}" expected ${scenario.expectedOutcome}, got ${state.outcome}`,
    );
  }
});
