/**
 * Mieterstromzuschlag nach § 21 Absatz 3 in Verbindung mit § 48a EEG 2023.
 *
 * § 48a EEG 2023 legt die Höhe des Zuschlags nicht selbst fest, sondern verweist auf den
 * Betrag, den die Bundesnetzagentur nach § 19 Absatz 1 Nummer 2 Buchstabe b MaStRV in
 * der am 31.12.2022 geltenden Fassung veröffentlicht — mit § 49 EEG 2022 als
 * Fortschreibungsformel. Damit ist die konkrete Zahl **nicht** aus dem Gesetzestext auf
 * gesetze-im-internet.de ableitbar; die Werte werden aus der aktuellen BNetzA-Tabelle
 * übernommen und mit einem Gültigkeitsfenster hinterlegt. Für Inbetriebnahmen außerhalb
 * dieses Fensters wird nichts geschätzt — der Aufruf schlägt fehl.
 *
 * Der Zuschlag wird **nicht** nach § 49 EEG 2023 erneut abgesenkt. Die Absenkung ist in
 * den veröffentlichten Werten bereits enthalten (das gehört zur Fortschreibungslogik der
 * BNetzA); eine zweite Anwendung von `applyDegression` würde den Wert verfälschen.
 */

import { type Euro, euro, type KWh, type KWp } from '@oec/units';
import raw from '../data/eeg-mieterstrom.json' with { type: 'json' };
import { weightedTariff } from './eeg.ts';
import { basisOf, type LegalBasis, loadRuleSet, type Tariff } from './schema.ts';

export const EEG_MIETERSTROM = loadRuleSet(raw);

const ZUSCHLAG: Tariff = (() => {
  const found = EEG_MIETERSTROM.tarife.find((t) => t.id === 'eeg48a-mieterstromzuschlag');
  if (found === undefined) {
    throw new Error('Regelwerk unvollständig: Mieterstromzuschlag fehlt');
  }
  return found;
})();

/**
 * Größte Anlage, für die ein Mieterstromzuschlag hinterlegt ist.
 *
 * Ergibt sich aus der obersten Stufe der BNetzA-Tabelle. Darüber sieht das EEG keinen
 * gesetzlich bestimmten Wert vor (Ausschreibung nach § 48 Absatz 1a), also auch keinen
 * Zuschlag.
 */
export const MAX_MIETERSTROM_KAPAZITAET_KW =
  ZUSCHLAG.stufen[ZUSCHLAG.stufen.length - 1]?.bis_kw ?? 0;

function assertCommissioningInWindow(commissioning: string): void {
  const date = new Date(`${commissioning}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Unlesbares Inbetriebnahmedatum: ${commissioning}`);
  }
  const from = new Date(`${ZUSCHLAG.gueltig_ab}T00:00:00Z`);
  if (date < from) {
    throw new RangeError(
      `Inbetriebnahme ${commissioning} liegt vor dem Gültigkeitsbeginn ` +
        `${ZUSCHLAG.gueltig_ab} der hinterlegten BNetzA-Werte für den ` +
        'Mieterstromzuschlag. Ältere Halbjahresfenster sind hier nicht hinterlegt.',
    );
  }
  if (ZUSCHLAG.gueltig_bis !== null) {
    const to = new Date(`${ZUSCHLAG.gueltig_bis}T00:00:00Z`);
    if (date > to) {
      throw new RangeError(
        `Inbetriebnahme ${commissioning} liegt nach dem Gültigkeitsende ` +
          `${ZUSCHLAG.gueltig_bis} der hinterlegten BNetzA-Werte. Der Datensatz ist ` +
          'zu aktualisieren, statt den letzten Wert fortzuschreiben.',
      );
    }
  }
}

function assertWithinStatutoryRange(capacityKW: number): void {
  if (capacityKW <= 0) {
    throw new RangeError(`Anlagenleistung muss positiv sein: ${capacityKW}`);
  }
  if (capacityKW > MAX_MIETERSTROM_KAPAZITAET_KW) {
    throw new RangeError(
      `${capacityKW} kW übersteigt ${MAX_MIETERSTROM_KAPAZITAET_KW} kW: Für größere ` +
        'Anlagen ist im hinterlegten Regelwerk kein Mieterstromzuschlag bestimmt.',
    );
  }
}

export interface MieterstromTariffResult {
  /** Anteilig über die Stufen gemittelter Zuschlag, ct/kWh. */
  readonly zuschlagCtPerKWh: number;
  readonly rechtsgrundlagen: readonly LegalBasis[];
}

/**
 * Höhe des Mieterstromzuschlags für eine Anlage bei gegebener Inbetriebnahme.
 *
 * Der Wert wird — wie bei § 48 Absatz 2 — anteilig über die Leistungsstufen gemittelt
 * (Prinzip der § 23c-Aufteilung). Das entspricht der Systematik der § 48a-Nummerierung
 * nach installierter Leistung.
 */
export function mieterstromZuschlag(
  capacity: KWp,
  commissioning: string,
): MieterstromTariffResult {
  assertWithinStatutoryRange(capacity);
  assertCommissioningInWindow(commissioning);

  return {
    zuschlagCtPerKWh: weightedTariff(ZUSCHLAG, capacity),
    rechtsgrundlagen: [basisOf(ZUSCHLAG)],
  };
}

export interface MieterstromRevenueResult extends MieterstromTariffResult {
  /**
   * Erlös aus dem Zuschlag im ersten Jahr, ohne Umsatzsteuer.
   *
   * Bezugsgröße nach § 21 Absatz 3 ist die an Letztverbraucher **gelieferte und
   * verbrauchte** Menge, nicht die Erzeugung. Strom, der in einen Speicher eingespeist
   * wird, ist nach § 21 Absatz 3 Satz 4 vom Anspruch ausgenommen — der Aufrufer trennt
   * ihn also vorher heraus.
   */
  readonly zuschlagRevenue: Euro;
}

export function mieterstromRevenue(
  capacity: KWp,
  commissioning: string,
  deliveredKWh: KWh,
): MieterstromRevenueResult {
  if (deliveredKWh < 0) {
    throw new RangeError(`Gelieferte Menge darf nicht negativ sein: ${deliveredKWh}`);
  }
  const tariff = mieterstromZuschlag(capacity, commissioning);
  return {
    ...tariff,
    zuschlagRevenue: euro((tariff.zuschlagCtPerKWh * deliveredKWh) / 100),
  };
}
