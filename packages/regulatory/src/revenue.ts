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
 * Gesetz ist dagegen, **welche Abgaben auf diese Lieferung entfallen**. Das entscheidet
 * mit darüber, ob sich die Direktlieferung gegenüber der Einspeisung lohnt.
 *
 * ## Nicht abgebildet
 *
 * Netzentgelte, Konzessionsabgabe und Umlagen auf gelieferte Mengen; Umsatzsteuer;
 * Mess- und Abrechnungskosten; Direktvermarktung. Ohne diese Positionen ist der
 * Deckungsbeitrag der Direktlieferung **zu günstig** dargestellt — was fehlt, mindert
 * ihn. Der Hinweis gehört an jede Ausgabe.
 */

import { type Euro, euro, type KWh, type KWp } from '@oec/units';
import rawTax from '../data/stromstg.json' with { type: 'json' };
import { feedInRevenue, type OperatorModel, type RevenueResult } from './eeg.ts';
import { basisOf, type LegalBasis, loadTaxSet, type Tax } from './schema.ts';

export const STROMSTG = loadTaxSet(rawTax);

const ELECTRICITY_TAX: Tax = (() => {
  const found = STROMSTG.steuern.find((t) => t.id === 'stromstg3-steuertarif');
  if (found === undefined) throw new Error('Regelwerk unvollständig: Stromsteuer fehlt');
  return found;
})();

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
  readonly total: Euro;
  /** Vergütungssatz und Degressionsschritte. */
  readonly tariff: RevenueResult;
  readonly electricityTax: ElectricityTaxResult;
  readonly rechtsgrundlagen: readonly LegalBasis[];
  /** Was in dieser Rechnung fehlt. Gehört sichtbar an jede Ausgabe. */
  readonly nichtEnthalten: readonly string[];
}

const MISSING_POSITIONS: readonly string[] = [
  'Netzentgelte, Konzessionsabgabe und Umlagen auf die gelieferte Menge',
  'Umsatzsteuer',
  'Mess-, Abrechnungs- und Servicekosten',
  'Direktvermarktung und Marktprämie',
  'Kürzung bei negativen Börsenpreisen (EEG § 51)',
];

/**
 * Jahreserlös eines Betreibermodells.
 *
 * Bei **Volleinspeisung** wird die gesamte Erzeugung eingespeist; eine Direktlieferung
 * findet nicht statt, und der Eigenverbrauch wird verworfen. Bei
 * **Überschusseinspeisung** kommt zur Einspeisevergütung der Erlös aus der
 * Direktlieferung hinzu.
 */
export function annualRevenue(
  capacity: KWp,
  model: OperatorModel,
  commissioning: string,
  flows: AnnualFlows,
  supply: DirectSupply,
): ModelRevenue {
  if (supply.priceCtPerKWh < 0) {
    throw new RangeError(`Lieferpreis darf nicht negativ sein: ${supply.priceCtPerKWh}`);
  }

  // Bei Volleinspeisung gilt der erhöhte Satz nur, wenn tatsächlich alles eingespeist
  // wird. Ein Eigenverbrauch würde den Anspruch nach § 48 Absatz 2a entfallen lassen.
  const exported = model === 'volleinspeisung' ? flows.generation : flows.exported;
  const supplied = model === 'volleinspeisung' ? 0 : flows.selfUsed;

  const tariff = feedInRevenue(capacity, model, commissioning, exported);
  const tax = electricityTax(capacity, supply);

  const directSupply = euro(((supply.priceCtPerKWh - tax.ctPerKWh) * supplied) / 100);

  return {
    model,
    feedIn: tariff.feedInRevenue,
    directSupply,
    total: euro(tariff.feedInRevenue + directSupply),
    tariff,
    electricityTax: tax,
    rechtsgrundlagen: [...tariff.rechtsgrundlagen, ...tax.rechtsgrundlagen],
    nichtEnthalten: MISSING_POSITIONS,
  };
}

/**
 * Vergleicht die rechenbaren Betreibermodelle.
 *
 * Bewusst nur die beiden, für die vollständige Rechtsgrundlagen hinterlegt sind.
 * Mieterstrom und gemeinschaftliche Gebäudeversorgung fehlen im Regelwerk und werden
 * deshalb nicht geschätzt.
 */
export function compareModels(
  capacity: KWp,
  commissioning: string,
  flows: AnnualFlows,
  supply: DirectSupply,
): readonly ModelRevenue[] {
  return (['ueberschusseinspeisung', 'volleinspeisung'] as const).map((model) =>
    annualRevenue(capacity, model, commissioning, flows, supply),
  );
}
