import type {
  AiPolicy,
  FormationShape,
  FortificationType,
  UnitType,
} from './types';

export interface FormationGuideEntry {
  shape: FormationShape;
  name: string;
  tagline: string;
  speedStat: string;
  defenseStat: string;
  chargeStat: string;
  pros: string[];
  cons: string[];
  bestFor: string;
}

export interface UnitGuideEntry {
  type: UnitType;
  name: string;
  tagline: string;
  recommendedFormation: FormationShape;
  pros: string[];
  cons: string[];
  strongAgainst: string;
  weakAgainst: string;
}

export interface FortGuideEntry {
  type: FortificationType;
  name: string;
  tagline: string;
  pros: string[];
  cons: string[];
  bestUse: string;
}

export type DemoKind = 'best_practice' | 'anti_pattern';

export type DemoScenarioId =
  | 'best_flank_shieldwall'
  | 'bad_cavalry_into_spears'
  | 'best_highground_counter'
  | 'bad_exposed_flanks';

export interface DemoUnitPlacement {
  type: UnitType;
  x: number;
  z: number;
  facing: number;
  formation: FormationShape;
  aiPolicy: AiPolicy;
}

export interface DemoFortPlacement {
  team: 'player' | 'enemy';
  type: FortificationType;
  x: number;
  z: number;
  facing: number;
}

export interface DemoScenario {
  id: DemoScenarioId;
  pairId: DemoScenarioId;
  kind: DemoKind;
  badgeLabel: string;
  title: string;
  subtitle: string;
  summary: string;
  watchFor: string;
  takeaway: string;
  highlights: string[];
  expectedOutcome: 'victory' | 'defeat';
  playerArmy: DemoUnitPlacement[];
  enemyArmy: DemoUnitPlacement[];
  fortifications: DemoFortPlacement[];
}

export const FORMATION_GUIDE: FormationGuideEntry[] = [
  {
    shape: 'line',
    name: 'Linie',
    tagline: 'Ausgewogene Standardformation für breite Fronten',
    speedStat: '100 % Tempo',
    defenseStat: 'Standard',
    chargeStat: 'Standard',
    pros: [
      'Volles Marschtempo (100 %) — reagiert schnell auf feindliche Bewegungen.',
      'Breite Aufstellung deckt mehr Raum ab und verhindert leichtes Umfassen.',
      'Alle Fernkämpfer haben freies Schussfeld ohne sich zu blockieren.',
    ],
    cons: [
      'Kein frontaler Schildwall-Schutz gegen Nahkampf oder Pfeilhagel.',
      'Kein zusätzlicher Durchbruchsbonus beim Sturmangriff.',
    ],
    bestFor: 'Bogenschützen, Plänkler, Infanterie & flexible Schwertkämpfer',
  },
  {
    shape: 'wedge',
    name: 'Keil',
    tagline: 'Offensiver Sturmkeil für Durchbrüche & Flanken',
    speedStat: '+12 % Tempo',
    defenseStat: 'Flanken offen',
    chargeStat: '+30 % Ansturm',
    pros: [
      '+12 % höheres Marschtempo — ideal um Flanken blitzschnell zu erreichen.',
      '+30 % stärkerer Ansturm-Bonus (Charge) mit Rückstoß beim Aufprall.',
      'Konzentriert Kampfkraft auf einen Punkt, um geschwächte Linien zu sprengen.',
    ],
    cons: [
      'Schmale Spitze entblößt beide Seiten für Flankenangriffe (+35 % bis +75 % Schaden).',
      'Kein Pfeilblock-Bonus — verliert im offenen Beschuss rasch Soldaten.',
    ],
    bestFor: 'Kavallerie-Flankenstürme & Schwertkämpfer im Durchbruch',
  },
  {
    shape: 'shieldwall',
    name: 'Schildwall',
    tagline: 'Dichte Defensivmauer gegen Frontangriffe & Pfeile',
    speedStat: '−32 % Tempo',
    defenseStat: '−28 % Front · +25 % Block',
    chargeStat: 'Kein Sturm',
    pros: [
      '−28 % erlittener Nahkampfschaden von vorn — hält selbst starke Angreifer auf.',
      '+25 % zusätzliche Schildblock-Chance gegen Pfeile und Wurfspeere.',
      'Speerträger im Schildwall reflektieren frontale Kavallerie-Anstürme vernichtend.',
    ],
    cons: [
      '−32 % langsameres Marschtempo — kaum geeignet zum Verfolgen oder Ausweichen.',
      'Schutz gilt NUR nach vorn: Flanken- (+35 %) und Rückenangriffe (+75 %) umgehen ihn komplett!',
    ],
    bestFor: 'Huskarle im Zentrum & Speerträger an kavalleriegefährdeten Flanken',
  },
];

export const UNIT_GUIDE: UnitGuideEntry[] = [
  {
    type: 'spearman',
    name: 'Speerträger',
    tagline: 'Anti-Kavallerie · Unverzichtbarer Flankenschutz',
    recommendedFormation: 'shieldwall',
    pros: [
      'Vernichtender 2,35× Schaden gegen Kavallerie — wirft frontale Reiter-Anstürme zurück.',
      'Guter Schildblock (48 %, im Schildwall 73 %) und faire Kosten (110 Gold).',
    ],
    cons: [
      'Verliert Nahkampfduelle gegen Schwertkämpfer (Schwerter +35 % Bonus).',
      'Geringer Grundschaden (14) gegen schwer gepanzerte Huskarle.',
    ],
    strongAgainst: 'Kavallerie',
    weakAgainst: 'Schwertkämpfer, Flanken',
  },
  {
    type: 'housecarl',
    name: 'Huskarle',
    tagline: 'Schwere Elite-Front · Fels in der Brandung',
    recommendedFormation: 'shieldwall',
    pros: [
      'Höchste Lebenspunkte (165 LP) und stärkste Rüstung (9) aller Fußtruppen.',
      'Exzellenter Schildblock (58 %, im Schildwall 83 %) — schluckt Pfeilsalven mühelos.',
    ],
    cons: [
      'Langsamste Einheit im Spiel (3,45 Tempo) und hohe Kosten (150 Gold).',
      'Anfällig gegen rüstungsbrechende Plänkler (+30 %) und Umfassung im Rücken.',
    ],
    strongAgainst: 'Bogenschützen, Infanterie',
    weakAgainst: 'Plänkler, Rückenangriffe',
  },
  {
    type: 'swordsman',
    name: 'Schwertkämpfer',
    tagline: 'Nahkampf-Durchbruch · Hoher Schaden',
    recommendedFormation: 'wedge',
    pros: [
      'Höchster Nahkampfschaden (24) mit schneller Schlagfolge — schlägt Speere & Infanterie (+35 %).',
      'Stark im Sturmangriff (Keil +11 Charge-Bonus) zum Aufbrechen gegnerischer Fronten.',
    ],
    cons: [
      'Kein richtiger Schild (nur 10 % Block) — extrem verwundbar durch Bogenschützen (+35 %).',
      'Niedrige Rüstung (4) — wird von Kavallerie (+25 %) schnell niedergeritten.',
    ],
    strongAgainst: 'Speerträger, Infanterie',
    weakAgainst: 'Bogenschützen, Kavallerie',
  },
  {
    type: 'infantry',
    name: 'Infanterie',
    tagline: 'Flinke Allrounder · Große Kopfstärke',
    recommendedFormation: 'line',
    pros: [
      'Größte Truppstärke (16 Mann) bei nur 100 Gold — deckt breite Frontabschnitte ab.',
      'Flink (5,25 Tempo) — ideal zum schnellen Flankieren oder Lückenschließen.',
    ],
    cons: [
      'Niedrige Rüstung (3) und leichter Schild (25 %) — verliert gegen Huskarle & Schwerter.',
      'Kein spezieller Konterbonus gegen Kavallerie.',
    ],
    strongAgainst: 'Offene Flanken, Bogenschützen',
    weakAgainst: 'Schwertkämpfer, Huskarle',
  },
  {
    type: 'archer',
    name: 'Bogenschützen',
    tagline: 'Langstrecken-Salven · Höhenvorteil',
    recommendedFormation: 'line',
    pros: [
      'Günstigste Einheit (90 Gold) mit maximaler Reichweite (25 m) und +22 % Höhenbonus.',
      '+35 % Bonus gegen schildlose Schwertkämpfer — zermürbt Feinde schon vor dem Aufprall.',
    ],
    cons: [
      'Extrem zerbrechlich (68 LP, Rüstung 1, kein Schild) — stirbt im Nahkampf sofort.',
      'Kavallerie (+65 % Schaden) reibt ungeschützte Schützen in Sekunden auf.',
    ],
    strongAgainst: 'Schwertkämpfer, ungeschützte Ziele',
    weakAgainst: 'Kavallerie, Schildwall-Fronten',
  },
  {
    type: 'skirmisher',
    name: 'Plänkler',
    tagline: 'Wurfspeere · Rüstungsbrecher',
    recommendedFormation: 'line',
    pros: [
      'Schwere Wurfspeere (23 Schaden) durchbrechen Huskarle (+30 % Konterbonus).',
      'Sehr beweglich (5,55 Tempo) und trägt leichten Schild (20 % Block).',
    ],
    cons: [
      'Deutlich kürzere Reichweite (14,5 m) als Bogen — muss nah ans Gefecht heran.',
      'Wird von Kavallerie (+65 %) leicht eingeholt, wenn keine Speere decken.',
    ],
    strongAgainst: 'Huskarle, schwere Infanterie',
    weakAgainst: 'Kavallerie, Bogenschützen',
  },
  {
    type: 'cavalry',
    name: 'Kavallerie',
    tagline: 'Schock-Flankierer · Spielentscheider',
    recommendedFormation: 'wedge',
    pros: [
      'Extrem schnell (8,6 Tempo) mit verheerendem Lanzen-Ansturm (+34 Charge-Bonus).',
      'Zerschmettert Bogenschützen & Plänkler (+65 %) sowie Schwertkämpfer (+25 %) und erzielt +75 % Rückenschaden.',
    ],
    cons: [
      'Teuerste Einheit (160 Gold, nur 8 Reiter) — jeder Verlust schmerzt stark.',
      'Frontale Speerträger (0,55× Schaden + Rückstoß) und Holzpfähle (48 Schaden) vernichten sie!',
    ],
    strongAgainst: 'Bogenschützen, Plänkler, Flanken/Rücken',
    weakAgainst: 'Speerträger (frontal), Holzpfähle',
  },
];

export const FORT_GUIDE: FortGuideEntry[] = [
  {
    type: 'stakes',
    name: 'Holzpfähle',
    tagline: 'Tödliche Kavallerie-Falle (40 Gold)',
    pros: [
      'Fügt anstürmender Kavallerie sofort 48 Schaden zu und stoppt ihren Charge.',
      'Sehr günstig (40 Gold) — sichert eine ganze Flanke ohne eigenes Regiment zu binden.',
    ],
    cons: [
      'Blockt kaum Pfeile (nur 10 %) und wird von langsamer Infanterie allmählich eingerissen.',
    ],
    bestUse: 'Vor die Flanken oder direkt vor Bogenschützen gegen feindliche Reiter setzen.',
  },
  {
    type: 'barricade',
    name: 'Holzbarrikade',
    tagline: 'Pfeilschutz & Engpass-Bremse (50 Gold)',
    pros: [
      'Blockt 65 % aller feindlichen Pfeile und Wurfspeere ab.',
      'Bremst angreifende Truppen auf 32 % Tempo ab — ideale Zeit für eigene Salven.',
    ],
    cons: [
      'Richtet wenig Eigenschaden an und schützt nicht, wenn Feinde sie weit umgehen.',
    ],
    bestUse: 'Vor Bogenschützen, Plänkler oder an schmalen Zugängen im Zentrum platzieren.',
  },
];

export const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: 'best_flank_shieldwall',
    pairId: 'bad_cavalry_into_spears',
    kind: 'best_practice',
    badgeLabel: 'Best Practice',
    title: 'Schildwall, Pfähle & Flankensturm',
    subtitle: 'So greifen Konter, Formationen und Flanken perfekt ineinander',
    summary:
      'Speerträger im Schildwall + Holzpfähle fangen die feindliche Kavallerie ab, Huskarle binden das Zentrum, Bogenschützen feuern sicher aus der zweiten Reihe und eigene Reiter im Keil stürmen in den feindlichen Rücken.',
    watchFor:
      'Beobachte links, wie die roten Reiter an Pfählen & Speeren zerschellen, während deine blauen Reiter rechts im Keil die roten Schützen überrennen!',
    takeaway:
      'Kombinierte Waffen gewinnen: Schildwall hält die Front, Speere + Pfähle sichern Flanken, Kavallerie im Keil räumt den Rücken auf.',
    highlights: [
      'Speere + Pfähle kontern Reiter (2,35×)',
      'Huskarle im Schildwall blocken Front & Pfeile',
      'Eigene Kavallerie im Keil flankiert Bogenschützen (+75 %)',
    ],
    expectedOutcome: 'victory',
    playerArmy: [
      {
        type: 'spearman',
        x: -12,
        z: 9.5,
        facing: Math.PI,
        formation: 'shieldwall',
        aiPolicy: 'anchor',
      },
      {
        type: 'housecarl',
        x: 0,
        z: 9.2,
        facing: Math.PI,
        formation: 'shieldwall',
        aiPolicy: 'anchor',
      },
      {
        type: 'archer',
        x: -3,
        z: 15.6,
        facing: Math.PI,
        formation: 'line',
        aiPolicy: 'kiter',
      },
      {
        type: 'skirmisher',
        x: 5,
        z: 14.8,
        facing: Math.PI,
        formation: 'line',
        aiPolicy: 'kiter',
      },
      {
        type: 'cavalry',
        x: 16.5,
        z: 11.5,
        facing: Math.PI,
        formation: 'wedge',
        aiPolicy: 'flanker',
      },
    ],
    enemyArmy: [
      {
        type: 'cavalry',
        x: -14,
        z: -11.5,
        facing: 0,
        formation: 'wedge',
        aiPolicy: 'breacher',
      },
      {
        type: 'infantry',
        x: -1,
        z: -11.5,
        facing: 0,
        formation: 'line',
        aiPolicy: 'breacher',
      },
      {
        type: 'swordsman',
        x: 9,
        z: -12,
        facing: 0,
        formation: 'line',
        aiPolicy: 'breacher',
      },
      {
        type: 'archer',
        x: 4,
        z: -18.5,
        facing: 0,
        formation: 'line',
        aiPolicy: 'kiter',
      },
    ],
    fortifications: [
      { team: 'player', type: 'stakes', x: -13, z: 6.2, facing: Math.PI },
      { team: 'player', type: 'barricade', x: 0, z: 6.4, facing: Math.PI },
    ],
  },
  {
    id: 'bad_cavalry_into_spears',
    pairId: 'best_flank_shieldwall',
    kind: 'anti_pattern',
    badgeLabel: 'So nicht!',
    title: 'Reiter frontal in Speere & Schützen vorn',
    subtitle: 'Typischer Anfängerfehler: Falsche Aufstellung & Ignorieren von Kontern',
    summary:
      'Blaue Bogenschützen stehen ungeschützt in erster Reihe, während blaue Kavallerie frontal in rote Speerträger im Schildwall und Holzpfähle hineinreitet. Ohne Deckung bricht die gesamte Armee in Sekunden zusammen.',
    watchFor:
      'Sieh zu, wie die blauen Reiter an den roten Pfählen & Speerträgern abprallen und die ungeschützten blauen Bogenschützen sofort überrannt werden!',
    takeaway:
      'Schicke Kavallerie NIEMALS frontal in Speerträger oder Pfähle und stelle Fernkämpfer immer hinter einen Schildwall.',
    highlights: [
      'Kavallerie frontal gegen Speere: 0,55× Schaden + Rückstoß',
      'Bogenschützen vorn ohne Schild fallen im Nahkampf sofort',
      'Schwertkämpfer im offenen Feld schlucken roten Pfeilhagel',
    ],
    expectedOutcome: 'defeat',
    playerArmy: [
      {
        type: 'archer',
        x: -6,
        z: 7.5,
        facing: Math.PI,
        formation: 'line',
        aiPolicy: 'breacher',
      },
      {
        type: 'archer',
        x: 6,
        z: 7.5,
        facing: Math.PI,
        formation: 'line',
        aiPolicy: 'breacher',
      },
      {
        type: 'cavalry',
        x: 0,
        z: 11.5,
        facing: Math.PI,
        formation: 'line',
        aiPolicy: 'breacher',
      },
      {
        type: 'swordsman',
        x: 13,
        z: 12.5,
        facing: Math.PI,
        formation: 'wedge',
        aiPolicy: 'breacher',
      },
    ],
    enemyArmy: [
      {
        type: 'spearman',
        x: -2,
        z: -9.5,
        facing: 0,
        formation: 'shieldwall',
        aiPolicy: 'anchor',
      },
      {
        type: 'spearman',
        x: 7,
        z: -9.5,
        facing: 0,
        formation: 'shieldwall',
        aiPolicy: 'anchor',
      },
      {
        type: 'cavalry',
        x: -14,
        z: -11,
        facing: 0,
        formation: 'wedge',
        aiPolicy: 'flanker',
      },
      {
        type: 'archer',
        x: 0,
        z: -17,
        facing: 0,
        formation: 'line',
        aiPolicy: 'kiter',
      },
      {
        type: 'housecarl',
        x: 14,
        z: -10.5,
        facing: 0,
        formation: 'shieldwall',
        aiPolicy: 'anchor',
      },
    ],
    fortifications: [
      { team: 'enemy', type: 'stakes', x: 0, z: -6.2, facing: 0 },
      { team: 'enemy', type: 'barricade', x: 8, z: -6.4, facing: 0 },
    ],
  },
  {
    id: 'best_highground_counter',
    pairId: 'bad_exposed_flanks',
    kind: 'best_practice',
    badgeLabel: 'Best Practice',
    title: 'Konter-Meister: Plänkler & Schwerter',
    subtitle: 'Gezielte Konter gegen schwere Huskarle und feindliche Speere',
    summary:
      'Gegen schwere rote Huskarle und Speerträger setzen wir auf rüstungsbrechende Plänkler (+30 % gegen Huskarle), Schwertkämpfer im Keil (+35 % gegen Speere) und schützende Barrikaden.',
    watchFor:
      'Achte darauf, wie blaue Schwertkämpfer die roten Speere sprengen und blaue Plänkler die schweren roten Huskarle durchlöchern!',
    takeaway:
      'Lies die feindliche Aufstellung in der Bauphase: Gegen Huskarle helfen Plänkler, gegen Speere helfen Schwertkämpfer.',
    highlights: [
      'Plänkler-Wurfspeere brechen Huskarl-Rüstung (+30 %)',
      'Schwertkämpfer im Keil zerschlagen Speerträger (+35 %)',
      'Barrikade schützt Fernkämpfer vor 65 % feindlicher Pfeile',
    ],
    expectedOutcome: 'victory',
    playerArmy: [
      {
        type: 'housecarl',
        x: -3,
        z: 9.2,
        facing: Math.PI,
        formation: 'shieldwall',
        aiPolicy: 'anchor',
      },
      {
        type: 'swordsman',
        x: 8.5,
        z: 9.8,
        facing: Math.PI,
        formation: 'wedge',
        aiPolicy: 'breacher',
      },
      {
        type: 'swordsman',
        x: -12,
        z: 10.2,
        facing: Math.PI,
        formation: 'wedge',
        aiPolicy: 'breacher',
      },
      {
        type: 'skirmisher',
        x: -3,
        z: 15.2,
        facing: Math.PI,
        formation: 'line',
        aiPolicy: 'kiter',
      },
      {
        type: 'archer',
        x: 6,
        z: 15.8,
        facing: Math.PI,
        formation: 'line',
        aiPolicy: 'kiter',
      },
    ],
    enemyArmy: [
      {
        type: 'housecarl',
        x: -3,
        z: -10.5,
        facing: 0,
        formation: 'shieldwall',
        aiPolicy: 'anchor',
      },
      {
        type: 'spearman',
        x: 8,
        z: -11,
        facing: 0,
        formation: 'line',
        aiPolicy: 'anchor',
      },
      {
        type: 'spearman',
        x: -12,
        z: -11,
        facing: 0,
        formation: 'line',
        aiPolicy: 'anchor',
      },
      {
        type: 'archer',
        x: 2,
        z: -18,
        facing: 0,
        formation: 'line',
        aiPolicy: 'kiter',
      },
    ],
    fortifications: [
      { team: 'player', type: 'barricade', x: -3, z: 6.5, facing: Math.PI },
      { team: 'player', type: 'barricade', x: 6, z: 12.6, facing: Math.PI },
    ],
  },
  {
    id: 'bad_exposed_flanks',
    pairId: 'best_highground_counter',
    kind: 'anti_pattern',
    badgeLabel: 'So nicht!',
    title: 'Langsamer Schildwall mit offenen Flanken',
    subtitle: 'Warum ein isolierter Schildwall ohne Flankendeckung zerrieben wird',
    summary:
      'Langsame blaue Einheiten stehen im Schildwall bzw. isolierten Keil ohne Flankenschutz gegen schnelle rote Reiter und Plänkler. Die Feinde umgehen die Front und treffen mit +35 %/+75 % Flankenbonus.',
    watchFor:
      'Sieh zu, wie rote Kavallerie den langsamen blauen Schildwall umreitet und von hinten angreift, während rote Plänkler die Rüstung brechen!',
    takeaway:
      'Der Schildwall schützt NUR von vorn! Decke deine Seiten immer mit Speeren, Pfählen oder einer zweiten Linie ab.',
    highlights: [
      'Schildwall ist 32 % langsamer — kann Reitern nicht ausweichen',
      'Rückenangriffe (+75 %) ignorieren den frontalen Schildschutz',
      'Keine Speere oder Pfähle gegen feindliche Kavallerie',
    ],
    expectedOutcome: 'defeat',
    playerArmy: [
      {
        type: 'housecarl',
        x: -2,
        z: 9.5,
        facing: Math.PI,
        formation: 'shieldwall',
        aiPolicy: 'anchor',
      },
      {
        type: 'infantry',
        x: 11,
        z: 11.5,
        facing: Math.PI,
        formation: 'shieldwall',
        aiPolicy: 'anchor',
      },
      {
        type: 'swordsman',
        x: -14,
        z: 12.5,
        facing: Math.PI,
        formation: 'wedge',
        aiPolicy: 'breacher',
      },
    ],
    enemyArmy: [
      {
        type: 'housecarl',
        x: -1,
        z: -10.5,
        facing: 0,
        formation: 'shieldwall',
        aiPolicy: 'anchor',
      },
      {
        type: 'skirmisher',
        x: -6,
        z: -15.5,
        facing: 0,
        formation: 'line',
        aiPolicy: 'kiter',
      },
      {
        type: 'skirmisher',
        x: 6,
        z: -15.5,
        facing: 0,
        formation: 'line',
        aiPolicy: 'kiter',
      },
      {
        type: 'cavalry',
        x: 16,
        z: -11,
        facing: 0,
        formation: 'wedge',
        aiPolicy: 'flanker',
      },
      {
        type: 'cavalry',
        x: -16,
        z: -11,
        facing: 0,
        formation: 'wedge',
        aiPolicy: 'flanker',
      },
    ],
    fortifications: [],
  },
];

export function getDemoScenario(id: DemoScenarioId): DemoScenario {
  return (
    DEMO_SCENARIOS.find((s) => s.id === id) ?? DEMO_SCENARIOS[0]
  );
}
