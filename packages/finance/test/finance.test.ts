import { kWh, kWp, rate } from '@oec/units';
import { describe, expect, it } from 'vitest';
import {
  annuity,
  financingGap,
  type ProjectInput,
  projectCashFlow,
  type Tranche,
} from '../src/cashflow.ts';
import {
  debtServiceCoverage,
  internalRateOfReturn,
  levelisedCost,
  netPresentValue,
  paybackPeriod,
} from '../src/metrics.ts';

describe('netPresentValue', () => {
  it('ist bei Zins null die einfache Summe', () => {
    expect(netPresentValue([-100, 50, 60], 0)).toBeCloseTo(10, 9);
  });

  it('diskontiert spätere Zahlungen', () => {
    expect(netPresentValue([0, 110], 0.1)).toBeCloseTo(100, 9);
  });

  it('weist einen Zins unter minus hundert Prozent zurück', () => {
    expect(() => netPresentValue([-1, 1], -1)).toThrow(RangeError);
  });
});

describe('internalRateOfReturn', () => {
  it('trifft eine von Hand rechenbare Rendite', () => {
    // −100 heute, 110 in einem Jahr entspricht 10 Prozent.
    const result = internalRateOfReturn([-100, 110]);
    expect(result.rate).toBeCloseTo(0.1, 8);
    expect(result.problem).toBeNull();
  });

  it('macht den Kapitalwert an der gefundenen Stelle zu null', () => {
    const flow = [-1000, 200, 250, 300, 350, 400];
    const result = internalRateOfReturn(flow);
    expect(result.rate).not.toBeNull();
    if (result.rate === null) return;
    // Relativ zur Investitionssumme prüfen: Der absolute Restwert des Kapitalwerts
    // skaliert mit der Größe des Zahlungsstroms und sagt für sich nichts aus.
    const residual = Math.abs(netPresentValue(flow, result.rate)) / 1000;
    expect(residual).toBeLessThan(1e-8);
  });

  it('erkennt negative Renditen', () => {
    const result = internalRateOfReturn([-1000, 200, 200, 200]);
    expect(result.rate).toBeLessThan(0);
  });

  /*
   * Der wichtigste Fall. Ein Zahlungsstrom mit mehreren Vorzeichenwechseln — etwa durch
   * einen Wechselrichtertausch, der ein Jahr ins Minus zieht — kann mehrere interne
   * Zinsfüße haben. Eine einzelne Zahl wäre dann irreführend.
   */
  it('gibt bei tatsächlich mehreren Nullstellen keine Zahl aus', () => {
    // −1000 + 2500x − 1560x² mit x = 1/(1+r) hat die Wurzeln x = 5/6 und x = 10/13,
    // also Renditen von genau 20% und 30%. Von Hand nachrechenbar.
    const result = internalRateOfReturn([-1000, 2500, -1560]);
    expect(result.rate).toBeNull();
    expect(result.problem).toBe('mehrdeutig');
    expect(result.roots).toHaveLength(2);
    expect(result.roots[0]).toBeCloseTo(0.2, 4);
    expect(result.roots[1]).toBeCloseTo(0.3, 4);
    expect(result.erklaerung).toMatch(/Kapitalwerte/);
  });

  /*
   * Zwei Vorzeichenwechsel bedeuten nicht zwei Renditen. Hier ist die Diskriminante
   * negativ — es gibt gar keine. Die reine Vorzeichenzählung nach Descartes hätte das
   * fälschlich als mehrdeutig gemeldet; gesucht wird deshalb nach echten Nullstellen.
   */
  it('unterscheidet mehrere Nullstellen von gar keiner', () => {
    const result = internalRateOfReturn([-1000, 3000, -2500]);
    expect(result.signChanges).toBe(2);
    expect(result.roots).toHaveLength(0);
    expect(result.problem).toBe('nicht-konvergiert');
  });

  it('findet trotz mehrerer Vorzeichenwechsel die eine sinnvolle Rendite', () => {
    // Ein einzelnes negatives Jahr — etwa ein Wechselrichtertausch — erzeugt drei
    // Vorzeichenwechsel, aber nur eine wirtschaftlich sinnvolle Nullstelle. Genau
    // deshalb genügt die Vorzeichenzählung als Kriterium nicht.
    const flow = [-1000, 300, 300, -50, 300, 300, 300];
    const result = internalRateOfReturn(flow);
    expect(result.signChanges).toBe(3);
    expect(result.roots).toHaveLength(1);
    expect(result.rate).not.toBeNull();
  });

  it('meldet einen Zahlungsstrom ohne Vorzeichenwechsel', () => {
    const result = internalRateOfReturn([100, 100, 100]);
    expect(result.problem).toBe('kein-vorzeichenwechsel');
  });

  it('meldet einen zu kurzen Zahlungsstrom', () => {
    expect(internalRateOfReturn([-100]).problem).toBe('leerer-zahlungsstrom');
  });
});

describe('paybackPeriod', () => {
  it('findet den Zeitpunkt des Umschlags', () => {
    // Nach zwei Jahren sind 100 zurück.
    expect(paybackPeriod([-100, 50, 50])).toBeCloseTo(2, 6);
  });

  it('interpoliert innerhalb des Jahres', () => {
    expect(paybackPeriod([-100, 50, 100])).toBeCloseTo(1.5, 6);
  });

  it('gibt null zurück, wenn sich das Projekt nie trägt', () => {
    expect(paybackPeriod([-100, 10, 10])).toBeNull();
  });

  it('dauert diskontiert länger als undiskontiert', () => {
    const flow = [-1000, 300, 300, 300, 300, 300];
    const ohne = paybackPeriod(flow, 0);
    const mit = paybackPeriod(flow, 0.05);
    expect(ohne).not.toBeNull();
    expect(mit).not.toBeNull();
    if (ohne === null || mit === null) return;
    expect(mit).toBeGreaterThan(ohne);
  });
});

describe('levelisedCost', () => {
  it('teilt Barwert der Kosten durch Barwert der Arbeit', () => {
    expect(levelisedCost([1000, 0, 0], [0, 500, 500], 0)).toBeCloseTo(1, 9);
  });

  it('weist eine Rechnung ohne erzeugte Arbeit zurück', () => {
    expect(() => levelisedCost([1000], [0], 0)).toThrow(RangeError);
  });
});

describe('debtServiceCoverage', () => {
  it('findet das Minimum und dessen Jahr', () => {
    const result = debtServiceCoverage([120, 100, 150], [100, 100, 100]);
    expect(result.minimum).toBeCloseTo(1.0, 9);
    expect(result.minimumYear).toBe(2);
  });

  it('meldet ohne Kapitaldienst unbeschränkte Deckung statt einer erfundenen Zahl', () => {
    expect(debtServiceCoverage([100], [0]).minimum).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('annuity', () => {
  it('rechnet ein Lehrbuchbeispiel nach', () => {
    // 100.000 über 10 Jahre zu 5 Prozent ergibt rund 12.950 im Jahr.
    expect(annuity(100_000, 0.05, 10)).toBeCloseTo(12_950.46, 1);
  });

  it('teilt bei Zins null gleichmäßig auf', () => {
    expect(annuity(1000, 0, 4)).toBeCloseTo(250, 9);
  });

  it('weist eine Laufzeit von null zurück', () => {
    expect(() => annuity(1000, 0.05, 0)).toThrow(RangeError);
  });
});

/** Ein durchgerechnetes Projekt nach dem Zuschnitt der Testkachel. */
const anteile: Tranche = {
  label: 'Genossenschaftsanteile',
  amount: 40_000,
  interestRate: rate(0.025),
  termYears: 25,
  repayment: 'keine',
};
const darlehen: Tranche = {
  label: 'Bankdarlehen',
  amount: 60_000,
  interestRate: rate(0.04),
  termYears: 15,
  repayment: 'annuitaet',
};

const project: ProjectInput = {
  capacity: kWp(101.6),
  batteryKWh: kWh(0),
  years: 25,
  generationFirstYear: kWh(109_000),
  degradationRate: rate(0.005),
  revenue: {
    feedInFirstYear: 4638,
    directSupplyFirstYear: 9020,
    supplyEscalationRate: rate(0.02),
    feedInYears: 20,
    postSupportCtPerKWh: 0,
    exportedFirstYearKWh: 68_000,
  },
  costs: { pvPerKWp: 900, batteryPerKWh: 0, gridConnection: 6000, planning: 3000 },
  opex: {
    fixedPerYear: 1200,
    perKWpPerYear: 8,
    roofRentPerYear: 1500,
    escalationRate: rate(0.02),
  },
  replacements: [{ year: 15, amount: 12_000, label: 'Wechselrichtertausch' }],
  financing: [anteile, darlehen],
};

describe('projectCashFlow', () => {
  const result = projectCashFlow(project);

  it('summiert die Investition aus ihren Bestandteilen', () => {
    expect(result.totalCapex).toBeCloseTo(101.6 * 900 + 6000 + 3000, 6);
  });

  it('trennt Eigen- von Fremdkapital', () => {
    expect(result.equity).toBe(40_000);
    expect(result.debt).toBe(60_000);
  });

  it('meldet eine Finanzierungslücke, statt sie zu unterstellen', () => {
    expect(financingGap(project)).toBeCloseTo(101.6 * 900 + 9000 - 100_000, 6);
  });

  it('mindert die Erzeugung jährlich um die Alterung', () => {
    const first = result.rows[0];
    const eleventh = result.rows[10];
    expect(first?.generationKWh).toBeCloseTo(109_000, 6);
    expect(eleventh?.generationKWh).toBeCloseTo(109_000 * 0.995 ** 10, 6);
  });

  /*
   * Der Punkt, an dem viele Rechnungen zu günstig ausfallen: Die Einspeisevergütung ist
   * nominal fest, während der Lieferpreis steigt.
   */
  it('lässt die Einspeisevergütung nicht mitsteigen', () => {
    const first = result.rows[0];
    const tenth = result.rows[9];
    if (first === undefined || tenth === undefined) throw new Error('fehlt');
    // Nur die Alterung mindert sie, kein Preisanstieg hebt sie.
    expect(tenth.feedIn).toBeCloseTo(first.feedIn * 0.995 ** 9, 6);
    // Die Direktlieferung steigt dagegen trotz Alterung.
    expect(tenth.directSupply).toBeGreaterThan(first.directSupply);
  });

  it('lässt die Einspeisevergütung nach der Förderdauer entfallen', () => {
    const letzteGefoerdert = result.rows[19];
    const ersteDanach = result.rows[20];
    expect(letzteGefoerdert?.feedIn).toBeGreaterThan(0);
    expect(ersteDanach?.feedIn).toBe(0);
  });

  it('tilgt das Darlehen vollständig innerhalb der Laufzeit', () => {
    expect(result.rows[14]?.remainingDebt).toBeCloseTo(0, 6);
    expect(result.rows[15]?.debtService).toBeCloseTo(40_000 * 0.025, 6);
  });

  it('bedient Genossenschaftsanteile dauerhaft, ohne sie zu tilgen', () => {
    const letzte = result.rows[24];
    expect(letzte?.interest).toBeCloseTo(40_000 * 0.025, 6);
    expect(letzte?.principal).toBeCloseTo(0, 9);
  });

  it('bildet die Ersatzinvestition im richtigen Jahr ab', () => {
    expect(result.rows[14]?.replacement).toBe(12_000);
    expect(result.rows[13]?.replacement).toBe(0);
  });

  it('führt Zahlungsströme auf Gesamt- und Eigenkapital getrennt', () => {
    expect(result.totalCapitalFlow[0]).toBeCloseTo(-result.totalCapex, 6);
    expect(result.equityFlow[0]).toBeCloseTo(-result.equity, 6);
    expect(result.totalCapitalFlow).toHaveLength(26);
  });

  it('rechnet deterministisch', () => {
    const a = projectCashFlow(project);
    const b = projectCashFlow(project);
    expect(a.equityFlow).toEqual(b.equityFlow);
  });

  it('weist eine Betrachtungsdauer von null zurück', () => {
    expect(() => projectCashFlow({ ...project, years: 0 })).toThrow(RangeError);
  });
});
