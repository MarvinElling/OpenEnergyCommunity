/**
 * Deutsche Zahlenformatierung — Komma als Dezimaltrenner, Punkt als Tausendertrenner.
 *
 * Einheiten stehen immer am Wert, getrennt durch ein schmales Leerzeichen (U+202F).
 * Genauigkeit wird nicht vorgetäuscht: Schätzwerte bekommen weniger Nachkommastellen
 * als Messwerte, siehe .claude/skills/design-system/SKILL.md
 */

const NARROW_NBSP = ' ';

const nf = (digits: number): Intl.NumberFormat =>
  new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

const int = nf(0);
const one = nf(1);

export const formatArea = (m2: number): string =>
  `${(m2 >= 1000 ? int : one).format(m2)}${NARROW_NBSP}m²`;

export const formatTilt = (deg: number): string => `${one.format(deg)}${NARROW_NBSP}°`;

/**
 * Leistung. Über 100 kWp ohne Nachkommastelle — die Genauigkeit gibt der zugrunde
 * liegende Flächenüberschlag ohnehin nicht her.
 */
export const formatPower = (kWp: number): string =>
  `${(kWp >= 100 ? int : one).format(kWp)}${NARROW_NBSP}kWp`;

export const formatCount = (n: number): string => int.format(n);

/** Datum aus den Quelldaten (ISO) für die Anzeige. */
export function formatDate(iso: string | null): string {
  if (iso === null) return 'unbekannt';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}
