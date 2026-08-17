/**
 * EEG-Vergütung für Solaranlagen.
 *
 * Die Kette vom Gesetz zur Zahlung, jeder Schritt belegt:
 *
 *   1. Grundwerte je Leistungsstufe            § 48 Absatz 2 (Überschuss)
 *                                              § 48 Absatz 2a (Zuschlag Volleinspeisung)
 *   2. anteilig über die Stufen mitteln        § 23c
 *   3. halbjährliche Absenkung                 § 49
 *   4. Abschlag bei Einspeisevergütung         § 53 Absatz 1 Nummer 2
 *
 * Alle Beträge ohne Umsatzsteuer (§ 23 Absatz 2).
 *
 * ## Was hier **nicht** abgebildet ist
 *
 * Direktvermarktung und Marktprämie, die Kürzung bei negativen Preisen (§ 51), die
 * Ausfallvergütung, Anlagen über 1 MW (Ausschreibung), Mieterstromzuschlag (§ 21) und
 * die gemeinschaftliche Gebäudeversorgung (§ 42b EnWG). Diese Datensätze fehlen im
 * Regelwerk — die zugehörigen Betreibermodelle sind deshalb nicht rechenbar und werden
 * nicht etwa geschätzt.
 */

import { type Euro, euro, type KWh, type KWp } from '@oec/units';
import raw from '../data/eeg-2023.json' with { type: 'json' };
import {
  type Adjustment,
  basisOf,
  type Degression,
  type LegalBasis,
  loadRuleSet,
  type RuleSet,
  type Tariff,
} from './schema.ts';

/** Wird beim Laden geprüft: ein unbelegter Datensatz lässt das Modul scheitern. */
export const EEG_2023: RuleSet = loadRuleSet(raw);

const find = <T extends { id: string }>(list: readonly T[], id: string): T => {
  const found = list.find((item) => item.id === id);
  if (found === undefined) {
    throw new Error(`Regelwerk unvollständig: Datensatz "${id}" fehlt`);
  }
  return found;
};

const BASE: Tariff = find(EEG_2023.tarife, 'eeg48-2-gebaeude-ueberschuss');
const FULL_FEED_BONUS: Tariff = find(
  EEG_2023.tarife,
  'eeg48-2a-volleinspeisung-zuschlag',
);
const DEGRESSION: Degression = find(EEG_2023.degressionen, 'eeg49-solar');
const FEED_IN_DEDUCTION: Adjustment = find(
  EEG_2023.anpassungen,
  'eeg53-1-2-solar-abschlag',
);

/** Obergrenze der gesetzlich bestimmten Vergütung; darüber wird ausgeschrieben. */
export const MAX_CAPACITY_KW = 1000;

/**
 * Anteiliger Mittelwert über die Leistungsstufen nach § 23c.
 *
 * Für eine 100-kW-Anlage werden die ersten 10 kW mit dem ersten Satz vergütet, die
 * nächsten 30 kW mit dem zweiten und der Rest mit dem dritten. Ergebnis ist der
 * leistungsgewichtete Mittelwert — **nicht** der Satz der obersten erreichten Stufe.
 */
export function weightedTariff(tariff: Tariff, capacityKW: number): number {
  if (capacityKW <= 0) return 0;
  let lower = 0;
  let weighted = 0;
  let covered = 0;

  for (const tier of tariff.stufen) {
    const share = Math.max(0, Math.min(capacityKW, tier.bis_kw) - lower);
    weighted += share * tier.ct_pro_kwh;
    covered += share;
    lower = tier.bis_kw;
  }
  if (covered <= 0) return 0;
  // Leistung oberhalb der letzten Stufe bleibt unberücksichtigt; der Aufrufer muss
  // solche Anlagen ausschließen, siehe `assertWithinStatutoryRange`.
  return weighted / covered;
}

/**
 * Anzahl der Absenkungsschritte für ein Inbetriebnahmedatum.
 *
 * Anlagen vor dem Stichtag erhalten keine Absenkung; ab dem Stichtag greift die erste,
 * danach je Intervall eine weitere.
 */
export function degressionSteps(
  commissioning: string,
  rule: Degression = DEGRESSION,
): number {
  const start = new Date(`${rule.beginn}T00:00:00Z`);
  const date = new Date(`${commissioning}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Unlesbares Inbetriebnahmedatum: ${commissioning}`);
  }
  if (date < start) return 0;
  const months =
    (date.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (date.getUTCMonth() - start.getUTCMonth()) -
    (date.getUTCDate() < start.getUTCDate() ? 1 : 0);
  return Math.floor(months / rule.intervall_monate) + 1;
}

/**
 * Wendet die Degression an.
 *
 * Gerundet wird **einmal am Ende**. Das EEG schreibt vor, dass die jeweils nächste
 * Anpassung vom ungerundeten Wert ausgeht; wer nach jedem Schritt rundet und
 * fortschreibt, weicht mit der Zeit ab.
 */
export function applyDegression(
  baseCtPerKWh: number,
  commissioning: string,
  rule: Degression = DEGRESSION,
): number {
  const steps = degressionSteps(commissioning, rule);
  const factor = (1 - rule.schritt_anteil) ** steps;
  const exact = baseCtPerKWh * factor;
  if (!rule.auf_ungerundetem_wert) {
    throw new Error(
      `Degression "${rule.id}" verlangt Rundung nach jedem Schritt — nicht umgesetzt`,
    );
  }
  const scale = 10 ** rule.rundung_stellen;
  return Math.round(exact * scale) / scale;
}

/**
 * Zwei Tarifpfade der EEG-Einspeisevergütung.
 *
 * Betrifft ausschließlich die Wahl zwischen § 48 Absatz 2 (Überschuss) und dem Zuschlag
 * nach § 48 Absatz 2a (Volleinspeisung). Das übergeordnete Betreibermodell — inklusive
 * Mieterstrom und § 42b EnWG — wird in `revenue.ts` als `OperatorModel` geführt.
 */
export type TariffMode = 'volleinspeisung' | 'ueberschusseinspeisung';

export interface TariffResult {
  /** Anzulegender Wert nach Degression, ct/kWh. */
  readonly anzulegenderWertCt: number;
  /** Tatsächliche Einspeisevergütung nach Abschlag, ct/kWh. */
  readonly einspeiseverguetungCt: number;
  /** Anzahl angewandter Absenkungsschritte. */
  readonly degressionSteps: number;
  /** Welche Normen in dieses Ergebnis eingegangen sind. */
  readonly rechtsgrundlagen: readonly LegalBasis[];
}

/**
 * Anlagen über 1 MW werden nach § 48 Absatz 1a über Ausschreibungen vergütet. Dafür gibt
 * es keinen gesetzlich bestimmten Wert, also auch keine Rechnung — Abbruch statt Schätzung.
 */
function assertWithinStatutoryRange(capacityKW: number): void {
  if (capacityKW <= 0) {
    throw new RangeError(`Anlagenleistung muss positiv sein: ${capacityKW}`);
  }
  if (capacityKW > MAX_CAPACITY_KW) {
    throw new RangeError(
      `${capacityKW} kW übersteigt ${MAX_CAPACITY_KW} kW: Der anzulegende Wert wird ` +
        'dann über Ausschreibungen ermittelt (EEG § 48 Absatz 1a) und ist hier nicht ' +
        'hinterlegt.',
    );
  }
}

/** Vergütungssatz für eine Anlage. */
export function tariffFor(
  capacity: KWp,
  model: TariffMode,
  commissioning: string,
): TariffResult {
  assertWithinStatutoryRange(capacity);

  const base = weightedTariff(BASE, capacity);
  const bonus =
    model === 'volleinspeisung' ? weightedTariff(FULL_FEED_BONUS, capacity) : 0;
  const anzulegenderWertCt = applyDegression(base + bonus, commissioning);

  const rechtsgrundlagen: LegalBasis[] = [basisOf(BASE), basisOf(DEGRESSION)];
  if (model === 'volleinspeisung') rechtsgrundlagen.push(basisOf(FULL_FEED_BONUS));
  rechtsgrundlagen.push(basisOf(FEED_IN_DEDUCTION));

  return {
    anzulegenderWertCt,
    // § 53 Absatz 1 Nummer 2: Abschlag auf den anzulegenden Wert. Der Anspruch kann
    // nach § 23 Absatz 3 keinen negativen Wert annehmen.
    einspeiseverguetungCt: Math.max(0, anzulegenderWertCt + FEED_IN_DEDUCTION.ct_pro_kwh),
    degressionSteps: degressionSteps(commissioning),
    rechtsgrundlagen,
  };
}

export interface RevenueResult extends TariffResult {
  /** Erlös aus der Einspeisung im ersten Jahr, ohne Umsatzsteuer. */
  readonly feedInRevenue: Euro;
}

/**
 * Einspeiseerlös eines Jahres.
 *
 * `exportedKWh` ist die tatsächlich eingespeiste Menge — bei Volleinspeisung die gesamte
 * Erzeugung, bei Überschusseinspeisung der Anteil, der nach Eigenverbrauch und Speicher
 * übrig bleibt. Abgeregelte Mengen zählen nicht.
 */
export function feedInRevenue(
  capacity: KWp,
  model: TariffMode,
  commissioning: string,
  exportedKWh: KWh,
): RevenueResult {
  if (exportedKWh < 0) {
    throw new RangeError(`Eingespeiste Menge darf nicht negativ sein: ${exportedKWh}`);
  }
  const tariff = tariffFor(capacity, model, commissioning);
  return {
    ...tariff,
    feedInRevenue: euro((tariff.einspeiseverguetungCt * exportedKWh) / 100),
  };
}
