/**
 * Branded Types für physikalische Einheiten.
 *
 * Die teuerste Fehlerklasse in Energiemodellen ist die Verwechslung von Leistung und
 * Arbeit sowie von projizierter und geneigter Fläche. Beides fängt hier der Compiler ab,
 * nicht der Nutzer nach der Investitionsentscheidung.
 */

declare const brand: unique symbol;

export type Brand<T, B extends string> = T & { readonly [brand]: B };

export type Deg = Brand<number, 'deg'>;
export type Rad = Brand<number, 'rad'>;
export type Metre = Brand<number, 'm'>;
/** Immer qualifizieren, ob projiziert oder geneigt — siehe RoofPlane. */
export type SquareMetre = Brand<number, 'm2'>;
export type KW = Brand<number, 'kW'>;
export type KWh = Brand<number, 'kWh'>;
export type KWp = Brand<number, 'kWp'>;
export type Euro = Brand<number, 'EUR'>;
export type Years = Brand<number, 'a'>;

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
export const metre = (v: number): Metre => finite(v, 'Länge in Meter') as Metre;
export const squareMetre = (v: number): SquareMetre =>
  finite(v, 'Fläche in Quadratmeter') as SquareMetre;
export const kW = (v: number): KW => finite(v, 'Leistung in kW') as KW;
export const kWh = (v: number): KWh => finite(v, 'Arbeit in kWh') as KWh;
export const kWp = (v: number): KWp => finite(v, 'Nennleistung in kWp') as KWp;
export const euro = (v: number): Euro => finite(v, 'Betrag in Euro') as Euro;
export const years = (v: number): Years => finite(v, 'Dauer in Jahren') as Years;

export const degToRad = (d: Deg): Rad => rad((d * Math.PI) / 180);
export const radToDeg = (r: Rad): Deg => deg((r * 180) / Math.PI);
