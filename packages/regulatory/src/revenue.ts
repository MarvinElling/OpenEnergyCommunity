/**
 * Erlösseite der Betreibermodelle.
 *
 * Verbindet die Energieflüsse eines Jahres mit den Vergütungssätzen und liefert je
 * Modell einen Jahreserlös — mit allen angewandten Normen am Ergebnis.
 *
 * ## Was Gesetz ist und was Eingabe
 *
 * Der **Lieferpreis** an den Dachnutzer ist keine Rechtsgröße, sondern verhandelt. Er
 * wird eingegeben, nicht hergeleitet — eine Genossenschaft kennt ihn aus dem Vertrag,
 * und der Vergleichsmaßstab ist der Strompreis, den der Nutzer sonst zahlen würde.
 *
 * Gesetz ist dagegen, **welche Abgaben auf diese Lieferung entfallen** und **ob und in
 * welcher Höhe ein EEG-Zuschlag zukommt**. Das entscheidet mit darüber, welches Modell
 * sich für einen konkreten Standort trägt.
 *
 * ## Eigene Funktion je Modell
 *
 * Die vier Modelle werden je in einer eigenen Funktion abgebildet und nicht in eine
 * gemeinsame Verzweigung gepresst. Sie unterscheiden sich in Erlösen, Pflichten, Kosten
 * und Rechtsgrundlagen zu stark, als dass eine Sammelfunktion sie noch lesbar hielte —
 * siehe Skill `energierecht`.
 *
 * ## Nicht abgebildet
 *
 * Netzentgelte, Konzessionsabgabe und Umlagen auf gelieferte Mengen; Umsatzsteuer;
 * Mess-, Abrechnungs- und Servicekosten; Direktvermarktung. Insbesondere bei
 * Mieterstrom sind Mess- und Abrechnungskosten häufig der Grund, warum das Modell nicht
 * trägt — sie fehlen hier bewusst und müssen im Kostenmodell gesondert eingehen. Ohne
 * diese Positionen ist der Deckungsbeitrag der Direktlieferung **zu günstig** dargestellt.
 */

import { type Euro, euro, type KWh, type KWp } from '@oec/units';
import rawTax from '../data/stromstg.json' with { type: 'json' };
import { feedInRevenue, type RevenueResult } from './eeg.ts';
import { ENWG_42B, enwg42bBasis } from './enwg.ts';
import { type MieterstromRevenueResult, mieterstromRevenue } from './mieterstrom.ts';
import { basisOf, type LegalBasis, loadTaxSet, type Tax } from './schema.ts';

export const STROMSTG = loadTaxSet(rawTax);

const ELECTRICITY_TAX: Tax = (() => {
  const found = STROMSTG.steuern.find((t) => t.id === 'stromstg3-steuertarif');
  if (found === undefined) throw new Error('Regelwerk unvollständig: Stromsteuer fehlt');
  return found;
})();

export type OperatorModel =
  | 'volleinspeisung'
  | 'ueberschusseinspeisung'
  | 'gemeinschaftliche_gebaeudeversorgung'
  | 'mieterstrom';

export interface DirectSupply {
  /** Verhandelter Lieferpreis an den Dachnutzer, ct/kWh, ohne Umsatzsteuer. */
  readonly priceCtPerKWh: number;
  /**
   * Ob Anlage und Abnehmer im räumlichen Zusammenhang stehen. Rechtsfrage des
   * Einzelfalls und deshalb Eingabe, nicht Herleitung — sie entscheidet über die
   * Stromsteuerbefreiung nach § 9 Absatz 1 Nummer 3.
   */
  readonly spatialProximity: boolean;
}

export interface ElectricityTaxResult {
  /** Zu entrichtende Stromsteuer je gelieferter Kilowattstunde, ct. */
  readonly ctPerKWh: number;
  readonly exempt: boolean;
  readonly reason: string;
  readonly rechtsgrundlagen: readonly LegalBasis[];
}

/**
 * Stromsteuer auf die Direktlieferung.
 *
 * Befreit ist nach § 9 Absatz 1 Nummer 3 unter anderem Strom aus Solaranlagen bis
 * 2 Megawatt, den der Anlagenbetreiber an Letztverbraucher im räumlichen Zusammenhang
 * zur Anlage leistet — der Regelfall einer Genossenschaft auf fremdem Dach.
 */
export function electricityTax(
  capacity: KWp,
  supply: DirectSupply,
): ElectricityTaxResult {
  const rechtsgrundlagen = [basisOf(ELECTRICITY_TAX)];
  const exemption = ELECTRICITY_TAX.befreiung;

  if (exemption === null) {
    return {
      ctPerKWh: ELECTRICITY_TAX.ct_pro_kwh,
      exempt: false,
      reason: 'Keine Befreiung hinterlegt.',
      rechtsgrundlagen,
    };
  }

  if (capacity > exemption.max_leistung_kw) {
    return {
      ctPerKWh: ELECTRICITY_TAX.ct_pro_kwh,
      exempt: false,
      reason:
        `Anlage über ${exemption.max_leistung_kw} kW — Befreiung nach ` +
        `${exemption.fundstelle} greift nicht.`,
      rechtsgrundlagen,
    };
  }

  if (exemption.erfordert_raeumlichen_zusammenhang && !supply.spatialProximity) {
    return {
      ctPerKWh: ELECTRICITY_TAX.ct_pro_kwh,
      exempt: false,
      reason:
        `Ohne räumlichen Zusammenhang greift ${exemption.fundstelle} nicht; ` +
        'die Lieferung ist steuerpflichtig.',
      rechtsgrundlagen,
    };
  }

  return {
    ctPerKWh: 0,
    exempt: true,
    reason: `Befreit nach ${exemption.fundstelle}.`,
    rechtsgrundlagen,
  };
}

export interface AnnualFlows {
  /** Gesamte Erzeugung im Jahr. */
  readonly generation: KWh;
  /** Menge, die der Dachnutzer direkt oder über den Speicher abnimmt. */
  readonly selfUsed: KWh;
  /** Ins Netz eingespeiste Menge. */
  readonly exported: KWh;
}

export interface ModelRevenue {
  readonly model: OperatorModel;
  /** Erlös aus der Einspeisevergütung. */
  readonly feedIn: Euro;
  /** Erlös aus der Direktlieferung an den Dachnutzer, abzüglich Stromsteuer. */
  readonly directSupply: Euro;
  /** Zusätzlicher Erlös aus einem EEG-Zuschlag (aktuell nur Mieterstrom). */
  readonly zuschlag: Euro;
  readonly total: Euro;
  /** Vergütungssatz und Degressionsschritte der Einspeisevergütung. */
  readonly tariff: RevenueResult;
  readonly electricityTax: ElectricityTaxResult;
  /** Zuschlagsdetails, falls das Modell einen kennt. */
  readonly mieterstrom: MieterstromRevenueResult | null;
  readonly rechtsgrundlagen: readonly LegalBasis[];
  /** Was in dieser Rechnung fehlt. Gehört sichtbar an jede Ausgabe. */
  readonly nichtEnthalten: readonly string[];
}

const MISSING_POSITIONS_BASE: readonly string[] = [
  'Netzentgelte, Konzessionsabgabe und Umlagen auf die gelieferte Menge',
  'Umsatzsteuer',
  'Mess-, Abrechnungs- und Servicekosten',
  'Direktvermarktung und Marktprämie',
  'Kürzung bei negativen Börsenpreisen (EEG § 51)',
];

const MISSING_POSITIONS_MIETERSTROM: readonly string[] = [
  ...MISSING_POSITIONS_BASE,
  'Preisdeckel des Mieterstromvertrags gegenüber dem Grundversorgungstarif',
  'Pflichten des Elektrizitätsversorgungsunternehmens (Reststromlieferung, §§ 40 ff. EnWG)',
];

const MISSING_POSITIONS_ENWG_42B: readonly string[] = [
  ...MISSING_POSITIONS_BASE,
  'Reststrom-Bezugsvertrag des Letztverbrauchers am freien Markt (§ 42b Absatz 3 EnWG)',
];

function assertPositiveOrZero(name: string, value: number): void {
  if (value < 0) throw new RangeError(`${name} darf nicht negativ sein: ${value}`);
}

function assertSupplyInput(supply: DirectSupply): void {
  if (supply.priceCtPerKWh < 0) {
    throw new RangeError(`Lieferpreis darf nicht negativ sein: ${supply.priceCtPerKWh}`);
  }
}

/**
 * Volleinspeisung nach § 48 Absätze 2 und 2a EEG.
 *
 * Die gesamte Erzeugung wird ins Netz gespeist; keine Direktlieferung, kein Zuschlag.
 * Erhöhter Vergütungssatz nur, wenn tatsächlich nichts eigenverbraucht wird — daher
 * verwerfen wir `flows.selfUsed` und `flows.exported` bewusst.
 */
export function annualRevenueVolleinspeisung(
  capacity: KWp,
  commissioning: string,
  flows: AnnualFlows,
): ModelRevenue {
  const tariff = feedInRevenue(
    capacity,
    'volleinspeisung',
    commissioning,
    flows.generation,
  );
  const tax: ElectricityTaxResult = {
    ctPerKWh: 0,
    exempt: true,
    reason: 'Keine Direktlieferung, keine Stromsteuer auf gelieferte Menge.',
    rechtsgrundlagen: [],
  };
  return {
    model: 'volleinspeisung',
    feedIn: tariff.feedInRevenue,
    directSupply: euro(0),
    zuschlag: euro(0),
    total: tariff.feedInRevenue,
    tariff,
    electricityTax: tax,
    mieterstrom: null,
    rechtsgrundlagen: tariff.rechtsgrundlagen,
    nichtEnthalten: MISSING_POSITIONS_BASE,
  };
}

/**
 * Überschusseinspeisung mit klassischer Direktlieferung.
 *
 * Der Rest wird eingespeist, der Eigenverbrauch wird an den Dachnutzer geliefert. Keine
 * besondere EEG-Grundlage für die Lieferung — sie beruht auf einem gewöhnlichen
 * Stromliefervertrag.
 */
export function annualRevenueUeberschuss(
  capacity: KWp,
  commissioning: string,
  flows: AnnualFlows,
  supply: DirectSupply,
): ModelRevenue {
  assertSupplyInput(supply);
  const tariff = feedInRevenue(
    capacity,
    'ueberschusseinspeisung',
    commissioning,
    flows.exported,
  );
  const tax = electricityTax(capacity, supply);
  const directSupply = euro(
    ((supply.priceCtPerKWh - tax.ctPerKWh) * flows.selfUsed) / 100,
  );
  return {
    model: 'ueberschusseinspeisung',
    feedIn: tariff.feedInRevenue,
    directSupply,
    zuschlag: euro(0),
    total: euro(tariff.feedInRevenue + directSupply),
    tariff,
    electricityTax: tax,
    mieterstrom: null,
    rechtsgrundlagen: [...tariff.rechtsgrundlagen, ...tax.rechtsgrundlagen],
    nichtEnthalten: MISSING_POSITIONS_BASE,
  };
}

/**
 * Gemeinschaftliche Gebäudeversorgung nach § 42b EnWG.
 *
 * Wie Überschusseinspeisung, aber mit anderer Rechtsgrundlage für die Direktlieferung:
 * kein Mieterstromzuschlag (§ 42b Absatz 1 Satz 2 EnWG schließt § 21 Absatz 3 EEG aus),
 * dafür wenige Lieferantenpflichten. Für den Erlös schlägt das nicht durch — die Ersparnis
 * liegt auf der Kostenseite und ist dort abzubilden.
 */
export function annualRevenueGemeinschaftsversorgung(
  capacity: KWp,
  commissioning: string,
  flows: AnnualFlows,
  supply: DirectSupply,
): ModelRevenue {
  assertSupplyInput(supply);
  const tariff = feedInRevenue(
    capacity,
    'ueberschusseinspeisung',
    commissioning,
    flows.exported,
  );
  const tax = electricityTax(capacity, supply);
  const directSupply = euro(
    ((supply.priceCtPerKWh - tax.ctPerKWh) * flows.selfUsed) / 100,
  );
  return {
    model: 'gemeinschaftliche_gebaeudeversorgung',
    feedIn: tariff.feedInRevenue,
    directSupply,
    zuschlag: euro(0),
    total: euro(tariff.feedInRevenue + directSupply),
    tariff,
    electricityTax: tax,
    mieterstrom: null,
    rechtsgrundlagen: [
      ...tariff.rechtsgrundlagen,
      ...tax.rechtsgrundlagen,
      enwg42bBasis(),
    ],
    nichtEnthalten: MISSING_POSITIONS_ENWG_42B,
  };
}

/**
 * Mieterstrom nach § 21 Absatz 3 EEG.
 *
 * Wie Überschusseinspeisung plus **zusätzlichen** Mieterstromzuschlag nach § 48a EEG auf
 * die tatsächlich an Letztverbraucher gelieferte Menge. Der Zuschlag kommt zum
 * verhandelten Lieferpreis hinzu, er ersetzt ihn nicht.
 *
 * Nach § 21 Absatz 3 Satz 4 EEG besteht kein Zuschlagsanspruch für Strom, der in einen
 * Speicher eingespeist wird. Das ist eine Frage der Bilanzierung im Aufrufer — hier wird
 * die übergebene `selfUsed`-Menge in voller Höhe angesetzt.
 */
export function annualRevenueMieterstrom(
  capacity: KWp,
  commissioning: string,
  flows: AnnualFlows,
  supply: DirectSupply,
): ModelRevenue {
  assertSupplyInput(supply);
  const tariff = feedInRevenue(
    capacity,
    'ueberschusseinspeisung',
    commissioning,
    flows.exported,
  );
  const tax = electricityTax(capacity, supply);
  const directSupply = euro(
    ((supply.priceCtPerKWh - tax.ctPerKWh) * flows.selfUsed) / 100,
  );
  const zuschlag = mieterstromRevenue(capacity, commissioning, flows.selfUsed);
  return {
    model: 'mieterstrom',
    feedIn: tariff.feedInRevenue,
    directSupply,
    zuschlag: zuschlag.zuschlagRevenue,
    total: euro(tariff.feedInRevenue + directSupply + zuschlag.zuschlagRevenue),
    tariff,
    electricityTax: tax,
    mieterstrom: zuschlag,
    rechtsgrundlagen: [
      ...tariff.rechtsgrundlagen,
      ...tax.rechtsgrundlagen,
      ...zuschlag.rechtsgrundlagen,
    ],
    nichtEnthalten: MISSING_POSITIONS_MIETERSTROM,
  };
}

/**
 * Erlös eines beliebigen Modells, per Diskriminator ausgewählt.
 *
 * Bewahrt die alte Aufrufsignatur für Aufrufer, die einen `OperatorModel`-Wert
 * durchreichen — intern werden die vier dedizierten Funktionen aufgerufen, ohne
 * Verzweigung in der Rechnung selbst.
 */
export function annualRevenue(
  capacity: KWp,
  model: OperatorModel,
  commissioning: string,
  flows: AnnualFlows,
  supply: DirectSupply,
): ModelRevenue {
  assertPositiveOrZero('generation', flows.generation);
  assertPositiveOrZero('selfUsed', flows.selfUsed);
  assertPositiveOrZero('exported', flows.exported);

  switch (model) {
    case 'volleinspeisung':
      return annualRevenueVolleinspeisung(capacity, commissioning, flows);
    case 'ueberschusseinspeisung':
      return annualRevenueUeberschuss(capacity, commissioning, flows, supply);
    case 'gemeinschaftliche_gebaeudeversorgung':
      return annualRevenueGemeinschaftsversorgung(capacity, commissioning, flows, supply);
    case 'mieterstrom':
      return annualRevenueMieterstrom(capacity, commissioning, flows, supply);
  }
}

/**
 * Vergleicht die vier Betreibermodelle.
 *
 * Reihenfolge bewusst nach zunehmender rechtlicher Komplexität: Volleinspeisung,
 * Überschusseinspeisung, § 42b EnWG, Mieterstrom. Das entspricht auch der Reihenfolge im
 * Skill `energierecht`. Für Anlagen außerhalb des Gültigkeitsfensters des
 * Mieterstromzuschlags scheitert `annualRevenueMieterstrom` — der Aufrufer entscheidet,
 * wie mit dem sichtbaren Fehler umgegangen wird, statt still einen Ersatzwert zu
 * bekommen.
 */
export function compareModels(
  capacity: KWp,
  commissioning: string,
  flows: AnnualFlows,
  supply: DirectSupply,
): readonly ModelRevenue[] {
  return (
    [
      'volleinspeisung',
      'ueberschusseinspeisung',
      'gemeinschaftliche_gebaeudeversorgung',
      'mieterstrom',
    ] as const
  ).map((model) => annualRevenue(capacity, model, commissioning, flows, supply));
}

/**
 * Strukturmerkmale der beiden Direktliefermodelle als Klartext, damit sie im Ergebnis
 * sichtbar bleiben — die entscheiden über die Anwendbarkeit, nicht die Rechnung.
 */
export const supplyFrameworks = {
  gemeinschaftliche_gebaeudeversorgung: ENWG_42B,
} as const;
