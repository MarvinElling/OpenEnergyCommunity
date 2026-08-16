/**
 * Investitionsrechnerische Kennzahlen.
 *
 * ## Warum die IRR hier nie allein steht
 *
 * Der interne Zinsfuß ist die Nullstelle des Kapitalwerts über dem Zinssatz. Bei einem
 * Zahlungsstrom mit **mehr als einem Vorzeichenwechsel** kann es mehrere Nullstellen
 * geben — und bei einer PV-Anlage kommt das vor, etwa wenn der Wechselrichtertausch den
 * Cashflow eines Jahres unter null drückt. Dann ist „die" Rendite nicht definiert.
 *
 * Diese Umsetzung zählt die Vorzeichenwechsel und gibt bei Mehrdeutigkeit **keine Zahl**
 * aus, sondern den Grund. Ein plausibel aussehender Prozentwert wäre hier schlimmer als
 * gar keiner: Er würde zwei Projekte falsch vergleichbar machen.
 *
 * Deshalb wird die IRR immer zusammen mit dem Kapitalwert bei genanntem Kalkulationszins
 * ausgegeben — siehe KONZEPT.md.
 */

import { type Euro, euro, type Rate, rate } from '@oec/units';

/** Zahlungsstrom: Index 0 ist der Zeitpunkt der Investition. */
export type CashFlow = readonly number[];

/**
 * Kapitalwert bei gegebenem Kalkulationszins.
 *
 * Der Zins ist ein Anteil: 0,04 entspricht vier Prozent.
 */
export function netPresentValue(flow: CashFlow, discountRate: number): Euro {
  if (discountRate <= -1) {
    throw new RangeError(`Kalkulationszins muss über −100% liegen: ${discountRate}`);
  }
  let sum = 0;
  for (let t = 0; t < flow.length; t++) {
    sum += (flow[t] ?? 0) / (1 + discountRate) ** t;
  }
  return euro(sum);
}

export type IrrProblem =
  | 'kein-vorzeichenwechsel'
  | 'mehrdeutig'
  | 'nicht-konvergiert'
  | 'leerer-zahlungsstrom';

export interface IrrResult {
  /** Interner Zinsfuß als Anteil, oder `null`, wenn er nicht eindeutig bestimmbar ist. */
  readonly rate: Rate | null;
  readonly problem: IrrProblem | null;
  readonly erklaerung: string;
  /** Anzahl der Vorzeichenwechsel im Zahlungsstrom. */
  readonly signChanges: number;
  /** Alle gefundenen Nullstellen des Kapitalwerts. Bei Mehrdeutigkeit mehr als eine. */
  readonly roots: readonly number[];
}

function countSignChanges(flow: CashFlow): number {
  let changes = 0;
  let previous = 0;
  for (const value of flow) {
    if (value === 0) continue;
    const sign = value > 0 ? 1 : -1;
    if (previous !== 0 && sign !== previous) changes += 1;
    previous = sign;
  }
  return changes;
}

/** Bisektion auf einem Intervall, in dem der Kapitalwert das Vorzeichen wechselt. */
function bisect(flow: CashFlow, low: number, high: number, tolerance: number): number {
  let a = low;
  let b = high;
  let valueA = netPresentValue(flow, a);
  for (let i = 0; i < 200; i++) {
    const mid = (a + b) / 2;
    const value = netPresentValue(flow, mid);
    if (Math.abs(value) < tolerance || b - a < 1e-12) return mid;
    if (value * valueA < 0) {
      b = mid;
    } else {
      a = mid;
      valueA = value;
    }
  }
  return (a + b) / 2;
}

/**
 * Interner Zinsfuß.
 *
 * ## Warum nicht allein die Vorzeichenregel entscheidet
 *
 * Die Zahl der Vorzeichenwechsel im Zahlungsstrom ist nach Descartes nur eine
 * **Obergrenze** für die Zahl der Nullstellen — nicht deren tatsächliche Anzahl. Ein
 * Wechselrichtertausch, der ein einzelnes Jahr ins Minus zieht, erzeugt zwei
 * Vorzeichenwechsel, aber in aller Regel trotzdem nur eine wirtschaftlich sinnvolle
 * Rendite.
 *
 * Deshalb wird der Kapitalwert über den plausiblen Zinsbereich abgetastet und **werden
 * die Nullstellen tatsächlich gesucht**. Nur wenn es wirklich mehrere gibt, verweigert
 * die Funktion eine Zahl — dann ist „die" Rendite nicht definiert, und ein einzelner
 * Prozentwert wäre irreführend.
 *
 * Bisektion statt Newton: langsamer, aber ohne Startwertproblem und mit garantierter
 * Konvergenz im eingeschlossenen Intervall. Bei 25 Zahlungen ist das ohne Belang.
 */
export function internalRateOfReturn(
  flow: CashFlow,
  options: { tolerance?: number; maxIterations?: number } = {},
): IrrResult {
  const tolerance = options.tolerance ?? 1e-9;
  const maxIterations = options.maxIterations ?? 200;

  if (flow.length < 2) {
    return {
      rate: null,
      problem: 'leerer-zahlungsstrom',
      erklaerung: 'Ein Zahlungsstrom mit weniger als zwei Zahlungen hat keine Rendite.',
      signChanges: 0,
      roots: [],
    };
  }

  const signChanges = countSignChanges(flow);
  if (signChanges === 0) {
    return {
      rate: null,
      problem: 'kein-vorzeichenwechsel',
      erklaerung:
        'Alle Zahlungen haben dasselbe Vorzeichen — es gibt keinen internen Zinsfuß.',
      signChanges,
      roots: [],
    };
  }

  /*
   * Den Kapitalwert über den plausiblen Zinsbereich abtasten und jedes Intervall mit
   * Vorzeichenwechsel einzeln auflösen. Quadratische Verteilung der Stützstellen: nahe
   * null liegen die wirtschaftlich sinnvollen Werte dichter beieinander als bei
   * mehreren hundert Prozent.
   */
  const from = -0.9999;
  const to = 10;
  const samples = Math.max(400, maxIterations);
  const roots: number[] = [];
  let previousRate = from;
  let previousValue = netPresentValue(flow, from);

  for (let i = 1; i <= samples; i++) {
    const currentRate = from + (to - from) * (i / samples) ** 2;
    const currentValue = netPresentValue(flow, currentRate);
    if (currentValue === 0) {
      roots.push(currentRate);
    } else if (previousValue * currentValue < 0) {
      roots.push(bisect(flow, previousRate, currentRate, tolerance));
    }
    previousRate = currentRate;
    previousValue = currentValue;
  }

  if (roots.length === 0) {
    return {
      rate: null,
      problem: 'nicht-konvergiert',
      erklaerung:
        'Im Bereich von −100% bis +1000% liegt keine Nullstelle des Kapitalwerts.',
      signChanges,
      roots,
    };
  }

  if (roots.length > 1) {
    return {
      rate: null,
      problem: 'mehrdeutig',
      erklaerung:
        `Der Kapitalwert hat ${roots.length} Nullstellen ` +
        `(${roots.map((r) => `${(r * 100).toFixed(1)}%`).join(', ')}). ` +
        'Eine einzelne Renditezahl wäre irreführend; vergleicht stattdessen die ' +
        'Kapitalwerte bei gleichem Kalkulationszins.',
      signChanges,
      roots,
    };
  }

  return { rate: rate(roots[0] ?? 0), problem: null, erklaerung: '', signChanges, roots };
}

/**
 * Zeitpunkt, zu dem der kumulierte Zahlungsstrom erstmals positiv wird.
 *
 * **Undiskontiert** — das ist die Zahl, die in Genossenschaftsversammlungen genannt
 * wird. Der diskontierte Kapitalrückfluss dauert länger und steht daneben.
 */
export function paybackPeriod(flow: CashFlow, discountRate = 0): number | null {
  let cumulative = 0;
  for (let t = 0; t < flow.length; t++) {
    const previous = cumulative;
    cumulative += (flow[t] ?? 0) / (1 + discountRate) ** t;
    if (previous < 0 && cumulative >= 0) {
      const value = (flow[t] ?? 0) / (1 + discountRate) ** t;
      // Lineare Interpolation innerhalb des Jahres.
      return value === 0 ? t : t - 1 + -previous / value;
    }
  }
  return null;
}

/**
 * Stromgestehungskosten.
 *
 * Barwert aller Kosten geteilt durch den Barwert der erzeugten Arbeit. Beide Größen
 * werden mit demselben Zins diskontiert — die Energiemenge ebenfalls, weil sonst
 * spätere Jahre überbewertet würden.
 */
export function levelisedCost(
  costs: CashFlow,
  energyKWh: CashFlow,
  discountRate: number,
): number {
  const costPv = netPresentValue(costs, discountRate);
  let energyPv = 0;
  for (let t = 0; t < energyKWh.length; t++) {
    energyPv += (energyKWh[t] ?? 0) / (1 + discountRate) ** t;
  }
  if (energyPv <= 0) {
    throw new RangeError('Ohne erzeugte Arbeit sind keine Gestehungskosten bestimmbar.');
  }
  return costPv / energyPv;
}

export interface DebtServiceCoverage {
  /** Kapitaldienstdeckungsgrad je Jahr. */
  readonly perYear: readonly number[];
  /** Kleinster Wert über die Laufzeit — die Zahl, die die Bank ansieht. */
  readonly minimum: number;
  /** Jahr des Minimums, 1-basiert. */
  readonly minimumYear: number;
}

/**
 * Kapitaldienstdeckungsgrad.
 *
 * Verhältnis des operativen Überschusses zum Kapitaldienst desselben Jahres. Banken
 * verlangen üblicherweise einen Mindestwert über die gesamte Laufzeit; entscheidend ist
 * deshalb nicht der Mittelwert, sondern das Minimum.
 *
 * ## Welcher Überschuss eingesetzt wird, ist eine Entscheidung
 *
 * Wer Ersatzinvestitionen abzieht, erhält im Jahr des Wechselrichtertauschs einen
 * **negativen** Wert — die Aussage lautet dann: Aus dem Cashflow dieses Jahres lässt
 * sich der Kapitaldienst nicht bestreiten, es braucht eine Rücklage. Wer sie nicht
 * abzieht, unterstellt stillschweigend genau diese Rücklage.
 *
 * Beides ist vertretbar, aber nicht dasselbe. Die Funktion entscheidet das nicht, der
 * Aufrufer übergibt den Überschuss — und die gewählte Lesart gehört an das Ergebnis.
 */
export function debtServiceCoverage(
  operatingSurplus: readonly number[],
  debtService: readonly number[],
): DebtServiceCoverage {
  const perYear: number[] = [];
  for (let i = 0; i < operatingSurplus.length; i++) {
    const service = debtService[i] ?? 0;
    // Ohne Kapitaldienst ist die Deckung unbeschränkt; als Zahl wäre das irreführend,
    // deshalb Unendlich statt einer gegriffenen Obergrenze.
    perYear.push(
      service <= 0 ? Number.POSITIVE_INFINITY : (operatingSurplus[i] ?? 0) / service,
    );
  }
  let minimum = Number.POSITIVE_INFINITY;
  let minimumYear = 0;
  perYear.forEach((value, index) => {
    if (value < minimum) {
      minimum = value;
      minimumYear = index + 1;
    }
  });
  return { perYear, minimum, minimumYear };
}
