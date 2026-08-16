/**
 * Feiertage für die Tagtyp-Einteilung der Lastprofile.
 *
 * Standardlastprofile unterscheiden Werktag, Samstag sowie Sonn- und Feiertag. Ein
 * Feiertag, der auf einen Werktag fällt, trägt ein Sonntagsprofil — bei neun bundesweiten
 * Feiertagen sind das rund 2,5% der Jahresstunden mit deutlich anderer Lastkurve.
 *
 * Osterdatum nach dem Gaußschen Verfahren in der Fassung von Butcher (1876), gültig für
 * den gregorianischen Kalender. Deterministisch und ohne Tabellen.
 */

export interface CalendarDate {
  readonly month: number;
  readonly day: number;
}

/** Ostersonntag eines Jahres. */
export function easterSunday(year: number): CalendarDate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return { month: Math.floor(n / 31), day: (n % 31) + 1 };
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

const isLeap = (year: number): boolean =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** Tag des Jahres, 1-basiert. */
export function dayOfYear(year: number, month: number, day: number): number {
  let total = day;
  for (let m = 1; m < month; m++) {
    total += (DAYS_IN_MONTH[m - 1] ?? 31) + (m === 2 && isLeap(year) ? 1 : 0);
  }
  return total;
}

export interface HolidayOptions {
  /**
   * Zusätzliche Feiertage, die nur in Bayern gelten: Heilige Drei Könige,
   * Fronleichnam, Allerheiligen. Mariä Himmelfahrt bleibt außen vor — er gilt nur in
   * überwiegend katholischen Gemeinden und ist damit keine Landesregel.
   */
  readonly bavaria?: boolean;
}

/**
 * Feiertage eines Jahres als Menge von Tagesnummern.
 *
 * Enthalten sind die bundesweit einheitlichen Feiertage. Weitere Feiertage der Länder
 * verschieben das Ergebnis um wenige Zehntelprozent im Jahresverbrauch; wer es genauer
 * braucht, ergänzt sie über `bavaria` oder erweitert diese Funktion.
 */
export function holidaysOfYear(
  year: number,
  options: HolidayOptions = {},
): ReadonlySet<number> {
  const easter = easterSunday(year);
  const easterDay = dayOfYear(year, easter.month, easter.day);
  const relative = (offset: number): number => easterDay + offset;

  const days = new Set<number>([
    dayOfYear(year, 1, 1), // Neujahr
    relative(-2), // Karfreitag
    relative(1), // Ostermontag
    dayOfYear(year, 5, 1), // Tag der Arbeit
    relative(39), // Christi Himmelfahrt
    relative(50), // Pfingstmontag
    dayOfYear(year, 10, 3), // Tag der Deutschen Einheit
    dayOfYear(year, 12, 25),
    dayOfYear(year, 12, 26),
  ]);

  if (options.bavaria === true) {
    days.add(dayOfYear(year, 1, 6)); // Heilige Drei Könige
    days.add(relative(60)); // Fronleichnam
    days.add(dayOfYear(year, 11, 1)); // Allerheiligen
  }

  return days;
}

export type DayType = 'SA' | 'FT' | 'WT';

/**
 * Tagtyp für einen Tag des Jahres.
 *
 * `weekdayOfJan1` ist der Wochentag des 1. Januar, 0 = Sonntag.
 */
export function dayTypeOf(
  dayIndex: number,
  weekdayOfJan1: number,
  holidays: ReadonlySet<number>,
): DayType {
  if (holidays.has(dayIndex)) return 'FT';
  const weekday = (weekdayOfJan1 + dayIndex - 1) % 7;
  if (weekday === 0) return 'FT';
  if (weekday === 6) return 'SA';
  return 'WT';
}
