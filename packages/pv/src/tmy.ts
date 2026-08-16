/**
 * Kompaktes Format für meteorologische Referenzjahre.
 *
 * PVGIS sendet keine CORS-Header und ist aus dem Browser nicht erreichbar. Die Daten
 * werden deshalb zur Build-Zeit geholt und als Binärdatei ausgeliefert — schneller,
 * offline-fähig, ohne Ratenbegrenzung und ohne Laufzeitabhängigkeit von einem fremden
 * Dienst. Siehe CLAUDE.md.
 *
 * Eine Zelle umfasst 8760 Stunden × 5 Größen als Int16, zusammen rund 86 KB. Der Client
 * lädt genau die Zelle, die er braucht.
 *
 * Die Auflösung ist bewusst grob gewählt und trotzdem verlustfrei genug: 1 W/m² bei der
 * Einstrahlung und 0,1 K bei der Temperatur liegen unter der Messunsicherheit der
 * Quelldaten.
 */

import {
  type KWhPerM2,
  type Lat,
  type Lon,
  lat as toLat,
  lon as toLon,
} from '@oec/units';

export const HOURS_PER_YEAR = 8760;

/** Tage je Monat im Bezugsjahr. Referenzjahre haben nie einen Schalttag. */
export const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

/** Stundenindex, bei dem jeder Monat beginnt; das letzte Element ist 8760. */
export const MONTH_START_HOUR: readonly number[] = (() => {
  const bounds = [0];
  let acc = 0;
  for (const days of DAYS_IN_MONTH) {
    acc += days * 24;
    bounds.push(acc);
  }
  return bounds;
})();

/** Monatsindex 0…11 für eine Stunde des Jahres. */
export function monthOfHour(hour: number): number {
  for (let m = 11; m >= 0; m--) {
    if (hour >= (MONTH_START_HOUR[m] ?? 0)) return m;
  }
  return 0;
}
const MAGIC = 0x4f454354; // "OECT"
const VERSION = 1;
const HEADER_BYTES = 16;
const FIELDS = 5;

export interface TmyData {
  readonly lat: Lat;
  readonly lon: Lon;
  /** Globalstrahlung horizontal, W/m². */
  readonly ghi: Int16Array;
  /** Direktstrahlung senkrecht zur Sonne, W/m². */
  readonly dni: Int16Array;
  /** Diffusstrahlung horizontal, W/m². */
  readonly dhi: Int16Array;
  /** Lufttemperatur in 2 m Höhe, °C. */
  readonly t2m: Float32Array;
  /** Windgeschwindigkeit in 10 m Höhe, m/s. */
  readonly ws10m: Float32Array;
}

const clampInt16 = (value: number): number =>
  Math.max(-32768, Math.min(32767, Math.round(value)));

export function encodeTmy(data: {
  lat: number;
  lon: number;
  ghi: readonly number[];
  dni: readonly number[];
  dhi: readonly number[];
  t2m: readonly number[];
  ws10m: readonly number[];
}): Uint8Array {
  for (const [name, series] of Object.entries({
    ghi: data.ghi,
    dni: data.dni,
    dhi: data.dhi,
    t2m: data.t2m,
    ws10m: data.ws10m,
  })) {
    if (series.length !== HOURS_PER_YEAR) {
      throw new Error(`${name}: ${series.length} Stunden statt ${HOURS_PER_YEAR}`);
    }
  }

  const buffer = new ArrayBuffer(HEADER_BYTES + FIELDS * HOURS_PER_YEAR * 2);
  const view = new DataView(buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint8(4, VERSION);
  view.setFloat32(8, data.lat, true);
  view.setFloat32(12, data.lon, true);

  const values = new Int16Array(buffer, HEADER_BYTES, FIELDS * HOURS_PER_YEAR);
  for (let i = 0; i < HOURS_PER_YEAR; i++) {
    values[i] = clampInt16(data.ghi[i] ?? 0);
    values[HOURS_PER_YEAR + i] = clampInt16(data.dni[i] ?? 0);
    values[2 * HOURS_PER_YEAR + i] = clampInt16(data.dhi[i] ?? 0);
    values[3 * HOURS_PER_YEAR + i] = clampInt16((data.t2m[i] ?? 0) * 10);
    values[4 * HOURS_PER_YEAR + i] = clampInt16((data.ws10m[i] ?? 0) * 10);
  }
  return new Uint8Array(buffer);
}

/**
 * Zieht das Referenzjahr auf langjährige Monatsmittel.
 *
 * ## Warum das nötig ist
 *
 * Ein meteorologisches Referenzjahr setzt sich aus Monaten **verschiedener realer
 * Jahre** zusammen. Als Jahr ist es repräsentativ, monatsweise nicht: Für Thalberg
 * stammt der April aus 2007 und liegt 29% über dem Mittel von 2005–2020, der März 13%
 * darunter — bei nur 1,5% Abweichung in der Jahressumme.
 *
 * Ein Monatsdiagramm aus ungezogenen Referenzjahrdaten wäre damit irreführend, und
 * saisonale Aussagen zum Eigenverbrauch ebenfalls.
 *
 * ## Was die Korrektur macht
 *
 * Jeder Monat wird mit einem Faktor skaliert, bis seine Globalstrahlungssumme dem
 * langjährigen Mittel entspricht. Direkt- und Diffusanteil werden mit demselben Faktor
 * skaliert, wodurch ihr Verhältnis und die Beziehung
 * `GHI = DNI · cos(Zenit) + DHI` erhalten bleiben.
 *
 * Der **Stundenverlauf innerhalb des Monats bleibt unverändert** — er wird für
 * Eigenverbrauch und Speicher gebraucht und ist genau das, was ein Referenzjahr gut
 * abbildet.
 *
 * Temperatur und Wind werden nicht angefasst: für sie gibt es keine entsprechende
 * Zielgröße, und ihr Einfluss auf den Ertrag ist eine Größenordnung kleiner.
 */
export function scaleToMonthlyMeans(
  tmy: TmyData,
  monthlyGhiKWhPerM2: readonly KWhPerM2[],
): TmyData {
  if (monthlyGhiKWhPerM2.length !== 12) {
    throw new Error(`Monatsmittel: ${monthlyGhiKWhPerM2.length} Werte statt 12`);
  }

  const ghi = Int16Array.from(tmy.ghi);
  const dni = Int16Array.from(tmy.dni);
  const dhi = Int16Array.from(tmy.dhi);

  for (let month = 0; month < 12; month++) {
    const from = MONTH_START_HOUR[month] ?? 0;
    const to = MONTH_START_HOUR[month + 1] ?? HOURS_PER_YEAR;

    let sum = 0;
    for (let h = from; h < to; h++) sum += ghi[h] ?? 0;
    const actual = sum / 1000;
    const target = monthlyGhiKWhPerM2[month] ?? 0;

    // Ein Monat ohne Einstrahlung kommt in Deutschland nicht vor; die Prüfung
    // verhindert nur eine Division durch null bei fehlerhaften Eingangsdaten.
    if (actual <= 0 || target <= 0) continue;
    const factor = target / actual;

    for (let h = from; h < to; h++) {
      ghi[h] = Math.round((ghi[h] ?? 0) * factor);
      dni[h] = Math.round((dni[h] ?? 0) * factor);
      dhi[h] = Math.round((dhi[h] ?? 0) * factor);
    }
  }

  return { lat: tmy.lat, lon: tmy.lon, ghi, dni, dhi, t2m: tmy.t2m, ws10m: tmy.ws10m };
}

export function decodeTmy(bytes: Uint8Array): TmyData {
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== MAGIC) {
    throw new Error('Keine TMY-Datei: Kennung stimmt nicht');
  }
  const version = view.getUint8(4);
  if (version !== VERSION) {
    throw new Error(`TMY-Format Version ${version} wird nicht unterstützt`);
  }
  const expected = HEADER_BYTES + FIELDS * HOURS_PER_YEAR * 2;
  if (buffer.byteLength !== expected) {
    throw new Error(`TMY-Datei hat ${buffer.byteLength} statt ${expected} Bytes`);
  }

  const values = new Int16Array(buffer, HEADER_BYTES, FIELDS * HOURS_PER_YEAR);
  const scaled = (offset: number): Float32Array => {
    const out = new Float32Array(HOURS_PER_YEAR);
    for (let i = 0; i < HOURS_PER_YEAR; i++) out[i] = (values[offset + i] ?? 0) / 10;
    return out;
  };

  return {
    lat: toLat(view.getFloat32(8, true)),
    lon: toLon(view.getFloat32(12, true)),
    ghi: values.slice(0, HOURS_PER_YEAR),
    dni: values.slice(HOURS_PER_YEAR, 2 * HOURS_PER_YEAR),
    dhi: values.slice(2 * HOURS_PER_YEAR, 3 * HOURS_PER_YEAR),
    t2m: scaled(3 * HOURS_PER_YEAR),
    ws10m: scaled(4 * HOURS_PER_YEAR),
  };
}
