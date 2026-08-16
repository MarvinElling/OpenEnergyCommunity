/**
 * Physikalische Einheiten als Branded Types.
 *
 * Eigenes Paket, weil Einheiten die Grundlage aller Rechenpakete sind. Vorher lagen sie
 * in `@oec/geo` — dadurch hätte ein Lastprofil von einem Geometriepaket abhängen müssen,
 * ohne je eine Dachfläche anzufassen.
 *
 * ## Wozu das gut ist
 *
 * Die teuersten Fehlerklassen in Energiemodellen sind Verwechslungen, die sich als
 * plausible Zahl tarnen:
 *
 * - **Leistung gegen Arbeit** — kW statt kWh
 * - **absolut gegen spezifisch** — kWh statt kWh/kWp
 * - **Grad gegen Radiant**
 * - **Anteil gegen Prozent** — 0,15 statt 15
 * - **projizierte gegen geneigte Fläche**
 *
 * Keine davon fällt beim Lesen auf, alle fallen beim Übersetzen auf.
 *
 * ## Wie damit gearbeitet wird
 *
 * Gebrandet werden **Paketgrenzen**: exportierte Signaturen und Schnittstellen. Innerhalb
 * einer Funktion wird mit gewöhnlichen Zahlen gerechnet und erst beim Rückgabewert wieder
 * gebrandet. Sonst erstickt jede Schleife an Konstruktoraufrufen.
 */

declare const brand: unique symbol;

export type Brand<T, B extends string> = T & { readonly [brand]: B };

/* ---------- Winkel ---------- */

export type Deg = Brand<number, 'deg'>;
export type Rad = Brand<number, 'rad'>;
/** Kosinus eines Winkels, −1…1. Verhindert, dass ein Winkel selbst übergeben wird. */
export type Cosine = Brand<number, 'cos'>;

/* ---------- Länge und Fläche ---------- */

export type Metre = Brand<number, 'm'>;
/** Immer qualifizieren, ob projiziert oder geneigt — siehe RoofPlane in @oec/geo. */
export type SquareMetre = Brand<number, 'm2'>;

/* ---------- Leistung, Arbeit, Einstrahlung ---------- */

export type KW = Brand<number, 'kW'>;
export type KWh = Brand<number, 'kWh'>;
export type KWp = Brand<number, 'kWp'>;
/** Bestrahlungsstärke, ein Momentanwert. */
export type WPerM2 = Brand<number, 'W/m2'>;
/** Bestrahlung über einen Zeitraum, eine Menge. */
export type KWhPerM2 = Brand<number, 'kWh/m2'>;
/** Spezifischer Ertrag. Nicht mit dem absoluten Ertrag in kWh verwechselbar. */
export type KWhPerKWp = Brand<number, 'kWh/kWp'>;

/* ---------- Sonstige ---------- */

export type Celsius = Brand<number, '°C'>;
export type Euro = Brand<number, 'EUR'>;
/** Dimensionsloser Anteil, 0…1. **Nicht** Prozent. */
export type Ratio = Brand<number, 'ratio'>;
/**
 * Zinssatz oder Rendite als Anteil je Periode.
 *
 * Getrennt von `Ratio`, weil ein Zins **negativ** und **über eins** sein darf: eine
 * Verzinsung von 120% ist ungewöhnlich, aber keine Fehleingabe, und ein negativer
 * interner Zinsfuß ist eine gültige Aussage über ein Projekt.
 */
export type Rate = Brand<number, 'rate'>;
/** Dauer in Jahren. Nicht mit einer Jahreszahl verwechselbar. */
export type Years = Brand<number, 'a'>;
/** Jahreszahl im Kalender, etwa 2026. */
export type CalendarYear = Brand<number, 'year'>;
/** Tag des Jahres, 1…366. */
export type DayOfYear = Brand<number, 'doy'>;
/** Geographische Länge. Getrennt von der Breite, weil GeoJSON [Länge, Breite] schreibt. */
export type Lon = Brand<number, 'lon'>;
export type Lat = Brand<number, 'lat'>;

/**
 * Keine stillen Fallbacks: ein nicht endlicher Wert ist ein Fehler, kein Anlass für
 * einen Ersatzwert. `1e400` wird beim JSON-Import zu Infinity und vergiftet sonst jede
 * nachgelagerte Rechnung, ohne aufzufallen.
 */
function finite(value: number, was: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${was}: kein endlicher Zahlenwert (${String(value)})`);
  }
  return value;
}

export const deg = (v: number): Deg => finite(v, 'Winkel in Grad') as Deg;
export const rad = (v: number): Rad => finite(v, 'Winkel in Radiant') as Rad;
export const cosine = (v: number): Cosine => finite(v, 'Kosinus') as Cosine;
export const metre = (v: number): Metre => finite(v, 'Länge in Meter') as Metre;
export const squareMetre = (v: number): SquareMetre =>
  finite(v, 'Fläche in Quadratmeter') as SquareMetre;
export const kW = (v: number): KW => finite(v, 'Leistung in kW') as KW;
export const kWh = (v: number): KWh => finite(v, 'Arbeit in kWh') as KWh;
export const kWp = (v: number): KWp => finite(v, 'Nennleistung in kWp') as KWp;
export const wPerM2 = (v: number): WPerM2 =>
  finite(v, 'Bestrahlungsstärke in W/m²') as WPerM2;
export const kWhPerM2 = (v: number): KWhPerM2 =>
  finite(v, 'Bestrahlung in kWh/m²') as KWhPerM2;
export const kWhPerKWp = (v: number): KWhPerKWp =>
  finite(v, 'spezifischer Ertrag in kWh/kWp') as KWhPerKWp;
export const celsius = (v: number): Celsius => finite(v, 'Temperatur in °C') as Celsius;
export const euro = (v: number): Euro => finite(v, 'Betrag in Euro') as Euro;
export const rate = (v: number): Rate => finite(v, 'Zinssatz') as Rate;
export const years = (v: number): Years => finite(v, 'Dauer in Jahren') as Years;
export const calendarYear = (v: number): CalendarYear =>
  finite(v, 'Jahreszahl') as CalendarYear;
export const dayOfYear = (v: number): DayOfYear =>
  finite(v, 'Tag des Jahres') as DayOfYear;
export const lon = (v: number): Lon => finite(v, 'geographische Länge') as Lon;
export const lat = (v: number): Lat => finite(v, 'geographische Breite') as Lat;

/**
 * Anteil zwischen 0 und 1.
 *
 * Werte außerhalb werden abgewiesen statt gekappt — ein Anteil von 1,3 ist ein
 * Rechenfehler, und stilles Kappen würde ihn verstecken.
 */
export function ratio(v: number): Ratio {
  finite(v, 'Anteil');
  if (v < 0 || v > 1) {
    throw new RangeError(
      `Anteil außerhalb von 0…1: ${v} (Prozent statt Anteil übergeben?)`,
    );
  }
  return v as Ratio;
}

/* ---------- Umrechnungen ---------- */

export const degToRad = (d: Deg): Rad => rad((d * Math.PI) / 180);
export const radToDeg = (r: Rad): Deg => deg((r * 180) / Math.PI);
export const ratioToPercent = (r: Ratio): number => r * 100;
export const rateToPercent = (r: Rate): number => r * 100;

/** Arbeit aus Leistung über eine Dauer in Stunden. */
export const energyFromPower = (power: KW, hours: number): KWh => kWh(power * hours);

/** Absoluter Ertrag aus spezifischem Ertrag und Anlagengröße. */
export const yieldFromSpecific = (specific: KWhPerKWp, size: KWp): KWh =>
  kWh(specific * size);
