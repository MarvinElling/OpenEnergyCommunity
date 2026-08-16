/**
 * Lastprofile: aus einem Jahresverbrauch werden 8760 Stundenwerte.
 *
 * Grundlage sind die BDEW-Standardlastprofile in der Fassung 2025 (H25, G25, L25, P25,
 * S25). Sie lösen nach Monat und Tagtyp auf; die Dynamisierungsformel der älteren
 * Fassung entfällt damit.
 *
 * ## ⚠️ Was ein Standardlastprofil ist — und was nicht
 *
 * Ein SLP ist der **geglättete Mittelwert über sehr viele Abnehmer**. Für die Abrechnung
 * eines Netzgebiets ist das genau richtig. Für ein einzelnes Gebäude ist es zu glatt:
 * Reale Lasten sind spitz, ein Wasserkocher zieht zwei Kilowatt für vier Minuten. Diese
 * Spitzen fehlen im Profil.
 *
 * Die Folge ist systematisch und geht immer in dieselbe Richtung: **Die
 * Eigenverbrauchsquote wird überschätzt.** Wo die reale Last kurz über die Erzeugung
 * springt, zeigt das geglättete Profil einen sanften Verlauf, der scheinbar noch von der
 * Anlage gedeckt wird. Bei Kirchen ist der Effekt besonders groß — sehr niedrige
 * Grundlast, scharfe Sonntagsspitzen.
 *
 * Wer belastbare Zahlen braucht, hinterlegt gemessene Lastgänge. Die Schnittstelle
 * dafür ist `hourlyFromSeries`.
 */

import type { KWh } from '@oec/units';
import raw from '../data/bdew-2025.json' with { type: 'json' };
import { type DayType, dayTypeOf, holidaysOfYear } from './holidays.ts';

export const HOURS_PER_YEAR = 8760;
const DAY_TYPE_INDEX: Readonly<Record<DayType, number>> = { SA: 0, FT: 1, WT: 2 };

interface ProfileFile {
  readonly quelle: string;
  readonly abgerufen_am: string;
  readonly profile: Readonly<
    Record<string, { bezeichnung: string; werte: number[][][] }>
  >;
}

const file = raw as unknown as ProfileFile;

export type ProfileCode = 'H25' | 'G25' | 'L25' | 'P25' | 'S25';

export interface ProfileInfo {
  readonly code: ProfileCode;
  readonly bezeichnung: string;
}

export const PROFILE_SOURCE = file.quelle;

export function availableProfiles(): readonly ProfileInfo[] {
  return Object.entries(file.profile).map(([code, value]) => ({
    code: code as ProfileCode,
    bezeichnung: value.bezeichnung,
  }));
}

export interface ProfileOptions {
  /** Bezugsjahr für Wochentage und Feiertage. */
  readonly year?: number;
  /** Wochentag des 1. Januar, 0 = Sonntag. Für 2019 ist das Dienstag = 2. */
  readonly weekdayOfJan1?: number;
  /** Bayerische Feiertage zusätzlich berücksichtigen. */
  readonly bavaria?: boolean;
}

/**
 * Stündliches Lastprofil, auf den Jahresverbrauch skaliert.
 *
 * Rückgabe in kWh je Stunde. Die Summe entspricht exakt `annualKWh` — das ist die
 * Eigenschaft, auf die sich alles Weitere verlässt.
 */
export function hourlyProfile(
  code: ProfileCode,
  annual: KWh,
  options: ProfileOptions = {},
): Float32Array {
  const entry = file.profile[code];
  if (entry === undefined) {
    throw new Error(`Unbekanntes Lastprofil: ${code}`);
  }
  if (annual < 0) {
    throw new RangeError(`Jahresverbrauch darf nicht negativ sein: ${annual}`);
  }

  const year = options.year ?? 2019;
  const weekdayOfJan1 = options.weekdayOfJan1 ?? 2;
  const holidays = holidaysOfYear(year, { bavaria: options.bavaria ?? false });

  const hourly = new Float32Array(HOURS_PER_YEAR);
  let total = 0;

  for (let day = 0; day < 365; day++) {
    // Monatszuordnung über die Tagesnummer; das Bezugsjahr hat keinen Schalttag.
    const month = monthOfDay(day);
    const type = dayTypeOf(day + 1, weekdayOfJan1, holidays);
    const quarters = entry.werte[month]?.[DAY_TYPE_INDEX[type]];
    if (quarters === undefined) {
      throw new Error(
        `Profil ${code}: keine Werte für Monat ${month + 1}, Tagtyp ${type}`,
      );
    }

    for (let hour = 0; hour < 24; hour++) {
      let sum = 0;
      for (let q = 0; q < 4; q++) sum += quarters[hour * 4 + q] ?? 0;
      const index = day * 24 + hour;
      hourly[index] = sum;
      total += sum;
    }
  }

  if (total <= 0) {
    throw new Error(`Profil ${code}: Summe ist null, Daten unbrauchbar`);
  }

  // Auf den Jahresverbrauch normieren. Die absolute Skalierung der Quelldaten ist damit
  // ohne Belang — nur die Form zählt.
  const factor = annual / total;
  for (let i = 0; i < HOURS_PER_YEAR; i++) hourly[i] = (hourly[i] ?? 0) * factor;
  return hourly;
}

const MONTH_START_DAY: readonly number[] = (() => {
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const starts = [0];
  let acc = 0;
  for (const d of days) {
    acc += d;
    starts.push(acc);
  }
  return starts;
})();

function monthOfDay(dayIndex: number): number {
  for (let m = 11; m >= 0; m--) {
    if (dayIndex >= (MONTH_START_DAY[m] ?? 0)) return m;
  }
  return 0;
}

/**
 * Gemessenen Lastgang übernehmen.
 *
 * Der Vorzugsweg, sobald echte Daten vorliegen: Ein Lastgang aus dem Zähler bildet die
 * Spitzen ab, die ein Standardlastprofil wegglättet. Erwartet werden 8760 Stundenwerte
 * oder 35040 Viertelstundenwerte; letztere werden zu Stunden zusammengefasst.
 */
export function hourlyFromSeries(values: readonly number[], annual?: KWh): Float32Array {
  let hourly: Float32Array;

  if (values.length === HOURS_PER_YEAR) {
    hourly = Float32Array.from(values);
  } else if (values.length === HOURS_PER_YEAR * 4) {
    hourly = new Float32Array(HOURS_PER_YEAR);
    for (let h = 0; h < HOURS_PER_YEAR; h++) {
      hourly[h] =
        (values[h * 4] ?? 0) +
        (values[h * 4 + 1] ?? 0) +
        (values[h * 4 + 2] ?? 0) +
        (values[h * 4 + 3] ?? 0);
    }
  } else {
    throw new Error(
      `Lastgang mit ${values.length} Werten: erwartet ${HOURS_PER_YEAR} (stündlich) ` +
        `oder ${HOURS_PER_YEAR * 4} (viertelstündlich)`,
    );
  }

  for (const value of hourly) {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError('Lastgang enthält negative oder nicht endliche Werte');
    }
  }

  if (annual !== undefined) {
    let total = 0;
    for (const value of hourly) total += value;
    if (total <= 0) throw new Error('Lastgang summiert sich zu null');
    const factor = annual / total;
    for (let i = 0; i < hourly.length; i++) hourly[i] = (hourly[i] ?? 0) * factor;
  }
  return hourly;
}
