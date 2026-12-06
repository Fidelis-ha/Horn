import type { BattlePhase, ControlMode } from './types';

export type TutorialStepId =
  | 'recruit'
  | 'formations'
  | 'unit_counters'
  | 'forts_terrain'
  | 'start_combat'
  | 'command'
  | 'tactics';

export type TutorialActionEvent =
  | 'place_entity'
  | 'apply_preset'
  | 'change_formation'
  | 'rotate_or_move'
  | 'start_combat'
  | 'issue_order'
  | 'select_all';

export interface TutorialFactRow {
  label: string;
  pro: string;
  con: string;
}

export interface TutorialStepDef {
  id: TutorialStepId;
  index: number;
  phase: BattlePhase;
  title: string;
  mobileBody: string;
  desktopBody: string;
  goalHint: string;
  facts?: TutorialFactRow[];
  recommendedGuideTab?: 'formations' | 'units' | 'demos';
}

export const TUTORIAL_STEPS: TutorialStepDef[] = [
  {
    id: 'recruit',
    index: 0,
    phase: 'build',
    title: '1. Armee aufstellen',
    mobileBody:
      'Wähle unten eine Einheit oder ein Bauwerk und tippe in die grüne Zone — oder nutze „Auto-Heer“ für eine fertige Aufstellung.',
    desktopBody:
      'Wähle unten eine Einheit oder ein Bauwerk und klicke in die grüne Zone — oder nutze „Standard-Heer“.',
    goalHint: 'Platziere eine Einheit oder tippe auf „Auto-Heer“.',
    recommendedGuideTab: 'units',
  },
  {
    id: 'formations',
    index: 1,
    phase: 'build',
    title: '2. Formationen: Vor- & Nachteile',
    mobileBody:
      'Wechsle über „Form“ zwischen Linie, Keil und Schildwall — jede Form verändert Tempo, Schutz und Ansturm spürbar:',
    desktopBody:
      'Wechsle zwischen Linie, Keil und Schildwall (oder drehe mit [R]) — jede Form hat klare Stärken und Schwächen:',
    goalHint: 'Ändere die Formation oder drehe ein Regiment.',
    recommendedGuideTab: 'formations',
    facts: [
      {
        label: 'Linie',
        pro: '+ 100 % Tempo, breite Front & freies Schussfeld',
        con: '− Kein Schildwall- oder Sturm-Bonus',
      },
      {
        label: 'Keil',
        pro: '+12 % Tempo & +30 % Ansturm-Durchbruch',
        con: '− Offene Flanken (+35 %/+75 % Schaden)',
      },
      {
        label: 'Schildwall',
        pro: '+ −28 % Frontschaden, +25 % Pfeilblock',
        con: '− 32 % langsamer & ungeschützt im Rücken',
      },
    ],
  },
  {
    id: 'unit_counters',
    index: 2,
    phase: 'build',
    title: '3. Einheiten-Konter verstehen',
    mobileBody:
      'Jede Einheit hat klare Stärken und Schwächen. Nutze „Handbuch“ für alle 7 Klassen oder „Demos“ für Live-Beispiele:',
    desktopBody:
      'Lies die rote Gegner-Armee und kontere gezielt. Öffne das Handbuch für alle 7 Einheiten oder sieh dir Live-Demos an:',
    goalHint: 'Lerne die wichtigsten Konter-Ketten.',
    recommendedGuideTab: 'units',
    facts: [
      {
        label: 'Speere & Huskarle',
        pro: '+ Speere stoppen Reiter (2,35×); Huskarle halten Front',
        con: '− Speere vs Schwerter (−35 %), Huskarle vs Plänkler',
      },
      {
        label: 'Schwerter & Reiter',
        pro: '+ Schwerter > Speere; Reiter > Schützen (+65 %)',
        con: '− Schwerter ohne Schild; Reiter sterben an Speeren',
      },
      {
        label: 'Bogen & Plänkler',
        pro: '+ Bogen 25m Reichweite; Plänkler brechen Rüstung (+30 %)',
        con: '− Zerbrechlich im Nahkampf — immer decken!',
      },
    ],
  },
  {
    id: 'forts_terrain',
    index: 3,
    phase: 'build',
    title: '4. Befestigungen & Gelände',
    mobileBody:
      'Holzpfähle (40g) und Barrikaden (50g) schützen Flanken ohne einen Regimentsplatz zu verbrauchen:',
    desktopBody:
      'Baue bis zu 6 Befestigungen vor deine Linien und nutze Anhöhen für +22 % Höhenschaden:',
    goalHint: 'Nutze Pfähle gegen Reiter & Barrikaden gegen Pfeile.',
    recommendedGuideTab: 'demos',
    facts: [
      {
        label: 'Holzpfähle',
        pro: '+ 48 Schaden & sofortiger Stopp gegen Reiter',
        con: '− Nur 10 % Pfeilblock, Infanterie räumt sie ab',
      },
      {
        label: 'Barrikade',
        pro: '+ Blockt 65 % Pfeile & bremst Feinde auf 32 %',
        con: '− Kaum Eigenschaden, umgehbar an offenen Flanken',
      },
    ],
  },
  {
    id: 'start_combat',
    index: 4,
    phase: 'build',
    title: '5. Schlacht beginnen',
    mobileBody:
      'Alles bereit? Tippe unten auf „Schlacht starten“, oder schau dir über „Demos“ zuerst Best-Practice-Beispiele an.',
    desktopBody:
      'Klicke auf „Schlacht starten“ (Leertaste) oder teste dein Wissen zuerst mit den Live-Demoschlachten.',
    goalHint: 'Starte die Schlacht.',
    recommendedGuideTab: 'demos',
  },
  {
    id: 'command',
    index: 5,
    phase: 'combat',
    title: '6. Befehle & Kamera',
    mobileBody:
      'Ziehe mit dem Finger direkt von einer eigenen Einheit zum Ziel oder Feind — oder tippe einfach aufs Feld. Wischen bewegt, 2 Finger zoomen & drehen die Karte.',
    desktopBody:
      'Wähle Regimenter (1–5) und gib mit Rechtsklick Marsch- oder Angriffsbefehle. Rechtsklick-Ziehen richtet die Formation aus.',
    goalHint: 'Gib einem Regiment einen Bewegungs- oder Angriffsbefehl.',
    recommendedGuideTab: 'demos',
  },
  {
    id: 'tactics',
    index: 6,
    phase: 'combat',
    title: '7. Flanken & Kampfmodus',
    mobileBody:
      'Seitenangriffe bringen +35 %, Rückenangriffe +75 % Schaden! Über „Modus“ wechselst du z. B. Speerwall/Vorstoß oder Bogen/Dolch.',
    desktopBody:
      'Seitenangriffe bringen +35 %, Rückenangriffe +75 % Schaden! [Q] Auto-Angriff, [E] Kampfmodus (z. B. Speerwall/Vorstoß).',
    goalHint: 'Viel Erfolg auf dem Schlachtfeld!',
    recommendedGuideTab: 'demos',
  },
];

export interface TutorialState {
  active: boolean;
  stepIndex: number;
  completed: boolean;
}

export function createTutorialState(
  active: boolean,
  completed = false,
): TutorialState {
  return {
    active,
    stepIndex: 0,
    completed,
  };
}

export function getTutorialStep(stepIndex: number): TutorialStepDef {
  const clamped = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, stepIndex));
  return TUTORIAL_STEPS[clamped];
}

export function getTutorialBody(
  step: TutorialStepDef,
  controlMode: ControlMode,
): string {
  return controlMode === 'mobile' ? step.mobileBody : step.desktopBody;
}

export function advanceTutorialStep(state: TutorialState): TutorialState {
  if (!state.active) return state;
  if (state.stepIndex >= TUTORIAL_STEPS.length - 1) {
    return {
      active: false,
      stepIndex: TUTORIAL_STEPS.length - 1,
      completed: true,
    };
  }
  return {
    ...state,
    stepIndex: state.stepIndex + 1,
  };
}

export function previousTutorialStep(state: TutorialState): TutorialState {
  if (!state.active) return state;
  return {
    ...state,
    stepIndex: Math.max(0, state.stepIndex - 1),
  };
}

export function dismissTutorial(state: TutorialState): TutorialState {
  return {
    ...state,
    active: false,
    completed: true,
  };
}

export const COMBAT_TUTORIAL_START_INDEX = 5;

/**
 * Automatically advances the live tutorial when the player completes the current step's gameplay action.
 */
export function applyTutorialAction(
  state: TutorialState,
  action: TutorialActionEvent,
): TutorialState {
  if (!state.active) return state;
  const current = getTutorialStep(state.stepIndex);

  if (
    current.id === 'recruit' &&
    (action === 'place_entity' || action === 'apply_preset')
  ) {
    return advanceTutorialStep(state);
  }
  if (
    current.id === 'formations' &&
    (action === 'change_formation' || action === 'rotate_or_move')
  ) {
    return advanceTutorialStep(state);
  }
  if (action === 'start_combat' && state.stepIndex < COMBAT_TUTORIAL_START_INDEX) {
    // Jump directly to combat command step when combat starts
    return {
      ...state,
      stepIndex: COMBAT_TUTORIAL_START_INDEX,
    };
  }
  if (
    current.id === 'command' &&
    (action === 'issue_order' || action === 'select_all')
  ) {
    return advanceTutorialStep(state);
  }
  return state;
}
