/**
 * Umrechnung zwischen UTM und geographischen Koordinaten.
 *
 * Die amtlichen LoD2-Daten Bayerns liegen in EPSG:25832 — ETRS89 / UTM Zone 32N auf dem
 * GRS80-Ellipsoid. Für die Karte werden Längen- und Breitengrad gebraucht.
 *
 * ## Zwei Fallstricke
 *
 * **Die Zone ist fest 32, nicht die „natürliche" Zone.** Ostbayern reicht bis 13,8° Ost
 * und läge naturgemäß in Zone 33. Die amtlichen Daten nutzen dort die erweiterte Zone
 * 32. Wer die Zone aus der Länge ableitet, verschiebt Ostbayern um hunderte Kilometer.
 *
 * **ETRS89 ist nicht exakt WGS84.** PROJ behandelt den Übergang als Null-Transformation
 * (geprüft: Pipeline `inv proj=utm zone=32 ellps=GRS80`), und diese Implementierung tut
 * dasselbe. ETRS89 ist an der eurasischen Platte fixiert und driftet gegenüber WGS84 um
 * rund 2,5 cm im Jahr seit 1989 — heute also knapp ein Meter. Für die Verortung von
 * Dachflächen ist das vertretbar, für Vermessungszwecke nicht. Der Hinweis gehört in
 * den Projekt-Steckbrief.
 *
 * ## Verfahren
 *
 * Krüger-Reihe sechster Ordnung in der dritten Abplattung, wie sie auch PROJ (`etmerc`)
 * verwendet. Die naheliegendere Snyder-Reihe aus USGS PP 1395 wurde verworfen: sie ist
 * nur innerhalb der regulären Zonenbreite genau und weicht in der **erweiterten** Zone
 * 32 messbar ab — 11 mm an Bayerns Ostgrenze, 29 mm bei E 900 km. Praktisch folgenlos
 * für Dachflächen, aber vermeidbar.
 *
 * Grundlage: Krüger (1912); moderne Darstellung bei Karney, "Transverse Mercator with
 * an accuracy of a few nanometers" (2011). Gegen PROJ 9.5.1 gemessen, siehe
 * test/crs.test.ts.
 */

import type { Brand } from './units.ts';

/**
 * Längen- und Breitengrad sind eigene Typen, weil ihre Vertauschung die häufigste
 * Fehlerklasse in Geo-Code ist: GeoJSON schreibt [Länge, Breite], Menschen sagen
 * „Breite, Länge".
 */
export type Lon = Brand<number, 'lon'>;
export type Lat = Brand<number, 'lat'>;

export interface LonLat {
  readonly lon: Lon;
  readonly lat: Lat;
}

export interface Utm {
  readonly east: number;
  readonly north: number;
}

/** GRS80, das Ellipsoid von ETRS89. */
const A = 6378137.0;
const F = 1 / 298.257222101;
const E2 = 2 * F - F * F;
const ECC = Math.sqrt(E2);
const K0 = 0.9996;
const FALSE_EASTING = 500000;

/** Dritte Abplattung — der Reihenparameter der Krüger-Entwicklung. */
const N = F / (2 - F);

/** Rektifizierender Radius. */
const RECT_A = (A / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64 + N ** 6 / 256);

/** Gauß-Schreiber → Gauß-Krüger (Hinweg). */
const ALPHA = [
  N / 2 - (2 * N ** 2) / 3 + (5 * N ** 3) / 16 + (41 * N ** 4) / 180 - (127 * N ** 5) / 288 + (7891 * N ** 6) / 37800,
  (13 * N ** 2) / 48 - (3 * N ** 3) / 5 + (557 * N ** 4) / 1440 + (281 * N ** 5) / 630 - (1983433 * N ** 6) / 1935360,
  (61 * N ** 3) / 240 - (103 * N ** 4) / 140 + (15061 * N ** 5) / 26880 + (167603 * N ** 6) / 181440,
  (49561 * N ** 4) / 161280 - (179 * N ** 5) / 168 + (6601661 * N ** 6) / 7257600,
  (34729 * N ** 5) / 80640 - (3418889 * N ** 6) / 1995840,
  (212378941 * N ** 6) / 319334400,
] as const;

/** Gauß-Krüger → Gauß-Schreiber (Rückweg). */
const BETA = [
  N / 2 - (2 * N ** 2) / 3 + (37 * N ** 3) / 96 - N ** 4 / 360 - (81 * N ** 5) / 512 + (96199 * N ** 6) / 604800,
  N ** 2 / 48 + N ** 3 / 15 - (437 * N ** 4) / 1440 + (46 * N ** 5) / 105 - (1118711 * N ** 6) / 3870720,
  (17 * N ** 3) / 480 - (37 * N ** 4) / 840 - (209 * N ** 5) / 4480 + (5569 * N ** 6) / 90720,
  (4397 * N ** 4) / 161280 - (11 * N ** 5) / 504 - (830251 * N ** 6) / 7257600,
  (4583 * N ** 5) / 161280 - (108847 * N ** 6) / 3991680,
  (20648693 * N ** 6) / 638668800,
] as const;

/** Konforme → geodätische Breite. */
const DELTA = [
  2 * N - (2 * N ** 2) / 3 - 2 * N ** 3 + (116 * N ** 4) / 45 + (26 * N ** 5) / 45 - (2854 * N ** 6) / 675,
  (7 * N ** 2) / 3 - (8 * N ** 3) / 5 - (227 * N ** 4) / 45 + (2704 * N ** 5) / 315 + (2323 * N ** 6) / 945,
  (56 * N ** 3) / 15 - (136 * N ** 4) / 35 - (1262 * N ** 5) / 105 + (73814 * N ** 6) / 2835,
  (4279 * N ** 4) / 630 - (332 * N ** 5) / 35 - (399572 * N ** 6) / 14175,
  (4174 * N ** 5) / 315 - (144838 * N ** 6) / 6237,
  (601676 * N ** 6) / 22275,
] as const;

const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;

/** Mittelmeridian einer UTM-Zone in Grad. */
export const centralMeridian = (zone: number): number => (zone - 1) * 6 - 180 + 3;

/**
 * UTM → geographische Koordinaten.
 *
 * `zone` muss die Zone der Quelldaten sein, nicht die aus der Länge abgeleitete.
 * Nur Nordhalbkugel (false northing = 0), was für Deutschland genügt.
 */
export function utmToLonLat(east: number, north: number, zone: number): LonLat {
  if (!Number.isFinite(east) || !Number.isFinite(north)) {
    throw new RangeError(`Nicht endliche UTM-Koordinate: ${east}, ${north}`);
  }

  const xiPrime = north / (K0 * RECT_A);
  const etaPrime = (east - FALSE_EASTING) / (K0 * RECT_A);

  let xi = xiPrime;
  let eta = etaPrime;
  for (let j = 1; j <= BETA.length; j++) {
    const b = BETA[j - 1] ?? 0;
    xi -= b * Math.sin(2 * j * xiPrime) * Math.cosh(2 * j * etaPrime);
    eta -= b * Math.cos(2 * j * xiPrime) * Math.sinh(2 * j * etaPrime);
  }

  // Konforme Breite und Längendifferenz aus der Gauß-Schreiber-Ebene.
  const chi = Math.asin(Math.min(1, Math.max(-1, Math.sin(xi) / Math.cosh(eta))));
  const deltaLambda = Math.atan2(Math.sinh(eta), Math.cos(xi));

  let phi = chi;
  for (let j = 1; j <= DELTA.length; j++) {
    phi += (DELTA[j - 1] ?? 0) * Math.sin(2 * j * chi);
  }

  return {
    lon: ((centralMeridian(zone) * RAD + deltaLambda) * DEG) as Lon,
    lat: (phi * DEG) as Lat,
  };
}

/** Geographische Koordinaten → UTM in der angegebenen Zone. */
export function lonLatToUtm(lon: number, lat: number, zone: number): Utm {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    throw new RangeError(`Nicht endliche geographische Koordinate: ${lon}, ${lat}`);
  }

  const phi = lat * RAD;
  const deltaLambda = (lon - centralMeridian(zone)) * RAD;

  // Konforme Breite.
  const q = Math.asinh(Math.tan(phi)) - ECC * Math.atanh(ECC * Math.sin(phi));
  const chi = Math.atan(Math.sinh(q));

  const etaPrime = Math.atanh(Math.cos(chi) * Math.sin(deltaLambda));
  const xiPrime = Math.atan2(Math.sin(chi), Math.cos(chi) * Math.cos(deltaLambda));

  let xi = xiPrime;
  let eta = etaPrime;
  for (let j = 1; j <= ALPHA.length; j++) {
    const a = ALPHA[j - 1] ?? 0;
    xi += a * Math.sin(2 * j * xiPrime) * Math.cosh(2 * j * etaPrime);
    eta += a * Math.cos(2 * j * xiPrime) * Math.sinh(2 * j * etaPrime);
  }

  return {
    east: FALSE_EASTING + K0 * RECT_A * eta,
    north: K0 * RECT_A * xi,
  };
}

/** EPSG:25832 → geographische Koordinaten. Die Zone ist fest 32. */
export const utm32ToLonLat = (east: number, north: number): LonLat =>
  utmToLonLat(east, north, 32);

/** Geographische Koordinaten → EPSG:25832. Die Zone ist fest 32. */
export const lonLatToUtm32 = (lon: number, lat: number): Utm => lonLatToUtm(lon, lat, 32);
