import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  centralMeridian,
  lonLatToUtm32,
  utm32ToLonLat,
  utmToLonLat,
} from '../src/crs.ts';

interface ReferencePoint {
  readonly east: number;
  readonly north: number;
  readonly lon: number;
  readonly lat: number;
}
interface Reference {
  readonly quelle: string;
  readonly transformation: string;
  readonly punkte: readonly ReferencePoint[];
}

/**
 * Golden Test gegen eine fremde Implementierung — PROJ, nicht die eigene Rechnung.
 * Erzeugt mit pyproj; Herkunft und Datum stehen in der Fixture-Datei.
 */
const reference = JSON.parse(
  readFileSync(new URL('./fixtures/utm32-referenz.json', import.meta.url), 'utf8'),
) as Reference;

/** Grober Umrechnungsfaktor Grad → Meter, für aussagekräftige Toleranzen. */
const METRES_PER_DEG_LAT = 111_320;
const metresLat = (deltaDeg: number): number => Math.abs(deltaDeg) * METRES_PER_DEG_LAT;
const metresLon = (deltaDeg: number, lat: number): number =>
  Math.abs(deltaDeg) * METRES_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);

describe('utm32ToLonLat gegen PROJ', () => {
  it('nutzt eine dokumentierte Referenzquelle', () => {
    expect(reference.quelle).toMatch(/PROJ/);
    expect(reference.punkte.length).toBeGreaterThanOrEqual(10);
  });

  it('weicht an keinem Referenzpunkt mehr als 1 µm ab', () => {
    let worst = 0;
    let worstAt = '';

    for (const p of reference.punkte) {
      const { lon, lat } = utm32ToLonLat(p.east, p.north);
      const deviation = Math.hypot(metresLon(lon - p.lon, p.lat), metresLat(lat - p.lat));
      if (deviation > worst) {
        worst = deviation;
        worstAt = `E${p.east} N${p.north}`;
      }
    }

    // Die Krüger-Reihe erreicht Sub-Mikrometer. Die zuvor erprobte Snyder-Reihe lag
    // in der erweiterten Zone 32 bei 11 mm an Bayerns Ostgrenze — die enge Schranke
    // hier hält fest, dass dieser Rückschritt auffiele.
    expect(worst, `größte Abweichung bei ${worstAt}`).toBeLessThan(1e-6);
  });

  it('bleibt auch am östlichen Rand der erweiterten Zone genau', () => {
    const fern = reference.punkte.filter((p) => p.east >= 850000);
    expect(fern.length).toBeGreaterThan(0);
    for (const p of fern) {
      const { lon, lat } = utm32ToLonLat(p.east, p.north);
      expect(
        Math.hypot(metresLon(lon - p.lon, p.lat), metresLat(lat - p.lat)),
      ).toBeLessThan(1e-6);
    }
  });
});

describe('Rundreise', () => {
  it('kehrt an allen Referenzpunkten zur Ausgangskoordinate zurück', () => {
    for (const p of reference.punkte) {
      const { lon, lat } = utm32ToLonLat(p.east, p.north);
      const back = lonLatToUtm32(lon, lat);
      expect(back.east).toBeCloseTo(p.east, 6);
      expect(back.north).toBeCloseTo(p.north, 6);
    }
  });
});

describe('Zonenbehandlung', () => {
  it('kennt die Mittelmeridiane', () => {
    expect(centralMeridian(32)).toBe(9);
    expect(centralMeridian(33)).toBe(15);
    expect(centralMeridian(1)).toBe(-177);
  });

  it('liefert auf dem Mittelmeridian exakt 9° Ost', () => {
    const { lon } = utm32ToLonLat(500000, 5400000);
    expect(lon).toBeCloseTo(9, 12);
  });

  it('verschiebt Ostbayern massiv, wenn fälschlich Zone 33 gerechnet wird', () => {
    // Ostbayern liegt in der erweiterten Zone 32. Die "natürliche" Zone wäre 33 —
    // dieser Test hält fest, wie teuer diese Verwechslung wäre.
    const richtig = utmToLonLat(850000, 5398000, 32);
    const falsch = utmToLonLat(850000, 5398000, 33);
    const abstand = metresLon(richtig.lon - falsch.lon, richtig.lat);
    expect(abstand).toBeGreaterThan(400_000);
  });
});

describe('ungültige Eingaben', () => {
  it('wirft bei nicht endlichen Koordinaten', () => {
    expect(() => utm32ToLonLat(Number.NaN, 5_400_000)).toThrow(RangeError);
    expect(() => lonLatToUtm32(11, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
