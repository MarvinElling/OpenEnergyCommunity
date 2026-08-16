/**
 * Zahlungsstrom eines PV-Projekts über die Betrachtungsdauer.
 *
 * ## Zwei Punkte, die über 25 Jahre erheblich sind
 *
 * **Die Einspeisevergütung steigt nicht mit.** Sie ist bei Inbetriebnahme festgelegt und
 * bleibt nominal konstant; real verliert sie mit der Inflation. Der Lieferpreis an den
 * Dachnutzer steigt dagegen typischerweise. Wer beide Erlösarten mit demselben Faktor
 * fortschreibt, überschätzt die Einspeisung deutlich.
 *
 * **Sie läuft aus.** Der Anspruch besteht für 20 Kalenderjahre zuzüglich des Jahres der
 * Inbetriebnahme (EEG § 25). Bei einer Betrachtung über 25 Jahre fallen die letzten
 * Jahre also ohne Einspeisevergütung an — hier mit einem eingebbaren Restwert je
 * Kilowattstunde, der die Weitervermarktung abbildet und im Zweifel null ist.
 *
 * ## Was hier nicht abgebildet ist
 *
 * Steuern auf Ebene der Genossenschaft, Umsatzsteuer, Rückbau- und
 * Entsorgungsrückstellungen, Versicherungsfälle, Ertragsausfälle. Alle mindern das
 * Ergebnis; die Rechnung fällt ohne sie zu günstig aus.
 */

import { type Euro, euro, type KWh, type KWp, type Rate } from '@oec/units';

export interface ProjectCosts {
  /** Anlagenkosten je Kilowatt-Peak, schlüsselfertig. */
  readonly pvPerKWp: number;
  /** Speicherkosten je nutzbarer Kilowattstunde. */
  readonly batteryPerKWh: number;
  /** Netzanschluss und Baukostenzuschuss. */
  readonly gridConnection: number;
  /** Planung, Genehmigung, Gutachten. */
  readonly planning: number;
}

export interface OperatingCosts {
  /** Versicherung, Verwaltung, Zählermiete — unabhängig von der Anlagengröße. */
  readonly fixedPerYear: number;
  /** Wartung und Reinigung je Kilowatt-Peak und Jahr. */
  readonly perKWpPerYear: number;
  /** Dachpacht oder Nutzungsentgelt. */
  readonly roofRentPerYear: number;
  /** Jährliche Steigerung der Betriebskosten. */
  readonly escalationRate: Rate;
}

export interface Replacement {
  /** Jahr der Ersatzinvestition, 1-basiert. */
  readonly year: number;
  readonly amount: number;
  readonly label: string;
}

export type RepaymentType = 'annuitaet' | 'endfaellig' | 'keine';

export interface Tranche {
  readonly label: string;
  readonly amount: number;
  readonly interestRate: Rate;
  readonly termYears: number;
  /**
   * `keine` steht für Genossenschaftsanteile: Sie werden nicht getilgt, und der Zinssatz
   * ist die erwartete Dividende. Solche Tranchen zählen als Eigenkapital.
   */
  readonly repayment: RepaymentType;
}

export const isEquity = (tranche: Tranche): boolean => tranche.repayment === 'keine';

export interface RevenueStreams {
  /** Einspeiseerlös im ersten Jahr. Nominal konstant, solange der Anspruch besteht. */
  readonly feedInFirstYear: number;
  /** Erlös aus Direktlieferung im ersten Jahr. Steigt mit dem Lieferpreis. */
  readonly directSupplyFirstYear: number;
  /** Jährliche Steigerung des Lieferpreises. */
  readonly supplyEscalationRate: Rate;
  /** Jahre mit Anspruch auf Einspeisevergütung, üblich 20 zuzüglich Inbetriebnahmejahr. */
  readonly feedInYears: number;
  /**
   * Erlös je eingespeister Kilowattstunde nach Auslaufen der Vergütung, ct/kWh.
   * Im Zweifel null — eine Weitervermarktung ist heute nicht zugesichert.
   */
  readonly postSupportCtPerKWh: number;
  /** Eingespeiste Menge im ersten Jahr, für den Zeitraum nach der Förderung. */
  readonly exportedFirstYearKWh: number;
}

export interface ProjectInput {
  readonly capacity: KWp;
  readonly batteryKWh: KWh;
  /** Betrachtungsdauer in Jahren. */
  readonly years: number;
  readonly generationFirstYear: KWh;
  /** Jährlicher Ertragsverlust durch Alterung. */
  readonly degradationRate: Rate;
  readonly revenue: RevenueStreams;
  readonly costs: ProjectCosts;
  readonly opex: OperatingCosts;
  readonly replacements: readonly Replacement[];
  readonly financing: readonly Tranche[];
}

export interface YearRow {
  readonly year: number;
  readonly generationKWh: number;
  readonly feedIn: number;
  readonly directSupply: number;
  readonly revenue: number;
  readonly opex: number;
  readonly replacement: number;
  /** Operativer Überschuss vor Kapitaldienst. */
  readonly ebitda: number;
  readonly interest: number;
  readonly principal: number;
  readonly debtService: number;
  /** Was nach Kapitaldienst übrig bleibt — die Grundlage jeder Ausschüttung. */
  readonly freeCashFlow: number;
  readonly remainingDebt: number;
}

export interface CashFlowResult {
  readonly rows: readonly YearRow[];
  readonly totalCapex: Euro;
  readonly equity: Euro;
  readonly debt: Euro;
  /** Zahlungsstrom auf das Gesamtkapital: Investition, dann operative Überschüsse. */
  readonly totalCapitalFlow: readonly number[];
  /** Zahlungsstrom auf das Eigenkapital: Einlage, dann Überschuss nach Kapitaldienst. */
  readonly equityFlow: readonly number[];
  /** Erzeugte Arbeit je Jahr, für die Gestehungskosten. */
  readonly generationSeries: readonly number[];
  /** Kostenseite je Jahr, für die Gestehungskosten. */
  readonly costSeries: readonly number[];
}

/** Jährliche Annuität für einen Kredit. */
export function annuity(amount: number, interestRate: number, years: number): number {
  if (years <= 0) throw new RangeError(`Laufzeit muss positiv sein: ${years}`);
  if (interestRate === 0) return amount / years;
  return (amount * interestRate) / (1 - (1 + interestRate) ** -years);
}

interface TrancheState {
  readonly tranche: Tranche;
  remaining: number;
}

/**
 * Kapitaldienst eines Jahres für eine Tranche.
 *
 * Nach Ende der Laufzeit fallen weder Zins noch Tilgung an — außer bei
 * Genossenschaftsanteilen, die nicht getilgt werden und für die die erwartete Dividende
 * über die gesamte Betrachtungsdauer anfällt.
 */
function serviceFor(
  state: TrancheState,
  year: number,
): { interest: number; principal: number } {
  const { tranche } = state;
  if (tranche.repayment === 'keine') {
    return { interest: state.remaining * tranche.interestRate, principal: 0 };
  }
  if (year > tranche.termYears || state.remaining <= 0) {
    return { interest: 0, principal: 0 };
  }

  const interest = state.remaining * tranche.interestRate;
  if (tranche.repayment === 'endfaellig') {
    return { interest, principal: year === tranche.termYears ? state.remaining : 0 };
  }

  const payment = annuity(tranche.amount, tranche.interestRate, tranche.termYears);
  // Im letzten Jahr die Restschuld vollständig tilgen, damit Rundungsreste nicht bleiben.
  const principal =
    year === tranche.termYears
      ? state.remaining
      : Math.min(state.remaining, payment - interest);
  return { interest, principal };
}

/** Rechnet den vollständigen Zahlungsstrom. */
export function projectCashFlow(input: ProjectInput): CashFlowResult {
  if (input.years <= 0) throw new RangeError(`Betrachtungsdauer muss positiv sein`);

  const capex =
    input.costs.pvPerKWp * input.capacity +
    input.costs.batteryPerKWh * input.batteryKWh +
    input.costs.gridConnection +
    input.costs.planning;

  const equityAmount = input.financing
    .filter(isEquity)
    .reduce((sum, t) => sum + t.amount, 0);
  const debtAmount = input.financing
    .filter((t) => !isEquity(t))
    .reduce((sum, t) => sum + t.amount, 0);

  const states: TrancheState[] = input.financing.map((tranche) => ({
    tranche,
    remaining: tranche.amount,
  }));

  const rows: YearRow[] = [];
  const totalCapitalFlow: number[] = [-capex];
  const equityFlow: number[] = [-equityAmount];
  const generationSeries: number[] = [0];
  const costSeries: number[] = [capex];

  for (let year = 1; year <= input.years; year++) {
    const ageFactor = (1 - input.degradationRate) ** (year - 1);
    const generationKWh = input.generationFirstYear * ageFactor;

    // Einspeisevergütung: nominal konstant, nur die Alterung mindert die Menge.
    // Nach Ablauf der Förderdauer bleibt der eingebbare Restwert.
    const withinSupport = year <= input.revenue.feedInYears;
    const feedIn = withinSupport
      ? input.revenue.feedInFirstYear * ageFactor
      : (input.revenue.postSupportCtPerKWh *
          input.revenue.exportedFirstYearKWh *
          ageFactor) /
        100;

    // Direktlieferung: Menge sinkt mit der Alterung, Preis steigt.
    const directSupply =
      input.revenue.directSupplyFirstYear *
      ageFactor *
      (1 + input.revenue.supplyEscalationRate) ** (year - 1);

    const revenue = feedIn + directSupply;

    const opex =
      (input.opex.fixedPerYear +
        input.opex.perKWpPerYear * input.capacity +
        input.opex.roofRentPerYear) *
      (1 + input.opex.escalationRate) ** (year - 1);

    const replacement = input.replacements
      .filter((r) => r.year === year)
      .reduce((sum, r) => sum + r.amount, 0);

    const ebitda = revenue - opex;

    let interest = 0;
    let principal = 0;
    for (const state of states) {
      const service = serviceFor(state, year);
      interest += service.interest;
      principal += service.principal;
      state.remaining -= service.principal;
    }
    const debtService = interest + principal;
    const remainingDebt = states
      .filter((s) => !isEquity(s.tranche))
      .reduce((sum, s) => sum + s.remaining, 0);

    rows.push({
      year,
      generationKWh,
      feedIn,
      directSupply,
      revenue,
      opex,
      replacement,
      ebitda,
      interest,
      principal,
      debtService,
      freeCashFlow: ebitda - replacement - debtService,
      remainingDebt,
    });

    totalCapitalFlow.push(ebitda - replacement);
    equityFlow.push(ebitda - replacement - debtService);
    generationSeries.push(generationKWh);
    costSeries.push(opex + replacement);
  }

  return {
    rows,
    totalCapex: euro(capex),
    equity: euro(equityAmount),
    debt: euro(debtAmount),
    totalCapitalFlow,
    equityFlow,
    generationSeries,
    costSeries,
  };
}

/**
 * Prüft, ob die Finanzierung die Investition deckt.
 *
 * Eine Lücke wird gemeldet, nicht stillschweigend als weiteres Eigenkapital unterstellt —
 * sonst sähe ein unterfinanziertes Projekt gerechnet aus.
 */
export function financingGap(input: ProjectInput): number {
  const capex =
    input.costs.pvPerKWp * input.capacity +
    input.costs.batteryPerKWh * input.batteryKWh +
    input.costs.gridConnection +
    input.costs.planning;
  const raised = input.financing.reduce((sum, t) => sum + t.amount, 0);
  return capex - raised;
}
