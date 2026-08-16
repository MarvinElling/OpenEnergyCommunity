import { readFileSync } from 'node:fs';
import { lat, lon } from '@oec/units';
import { describe, expect, it } from 'vitest';
import { julianDay, solarPosition, solarPositionForHour } from '../src/solarPosition.ts';

interface ReferencePoint {
  readonly ort: string;
  readonly lat: number;
  readonly lon: number;
  readonly utc: string;
  readonly elevation: number;
  readonly azimuth: number;
}
interface Reference {
  readonly quelle: string;
  readonly punkte: readonly ReferencePoint[];
}

/** Golden Test gegen pvlib (SPA nach Reda & Andreas), nicht gegen die eigene Rechnung. */
const reference = JSON.parse(
  readFileSync(new URL('./fixtures/sonnenstand-referenz.json', import.meta.url), 'utf8'),
) as Reference;

const jdOf = (utc: string): number => {
  const [date, time] = utc.split('T');
  const [y, m, d] = (date ?? '').split('-').map(Number);
  const [hh, mm] = (time ?? '').split(':').map(Number);
  return julianDay(y ?? 0, m ?? 0, d ?? 0, (hh ?? 0) + (mm ?? 0) / 60);
};

describe('solarPosition gegen pvlib', () => {
  it('nutzt eine dokumentierte Referenzquelle', () => {
    expect(reference.quelle).toMatch(/pvlib/);
    expect(reference.punkte.length).toBeGreaterThan(100);
  });

  it('trifft den Höhenwinkel auf 0,02° genau, wenn die Sonne über dem Horizont steht', () => {
    let worst = 0;
    let worstAt = '';
    for (const p of reference.punkte) {
      if (p.elevation < 0) continue;
      const result = solarPosition(jdOf(p.utc), lat(p.lat), lon(p.lon));
      const deviation = Math.abs(result.elevation - p.elevation);
      if (deviation > worst) {
        worst = deviation;
        worstAt = `${p.ort} ${p.utc}`;
      }
    }
    expect(worst, `größte Abweichung bei ${worstAt}`).toBeLessThan(0.02);
  });

  it('trifft den Azimut auf 0,05° genau, solange die Sonne nicht am Horizont steht', () => {
    let worst = 0;
    let worstAt = '';
    for (const p of reference.punkte) {
      // Nahe am Horizont wird der Azimut numerisch empfindlich und ist für den
      // Ertrag ohnehin bedeutungslos.
      if (p.elevation < 3) continue;
      const result = solarPosition(jdOf(p.utc), lat(p.lat), lon(p.lon));
      const raw = Math.abs(result.azimuth - p.azimuth);
      const deviation = Math.min(raw, 360 - raw);
      if (deviation > worst) {
        worst = deviation;
        worstAt = `${p.ort} ${p.utc}`;
      }
    }
    expect(worst, `größte Abweichung bei ${worstAt}`).toBeLessThan(0.05);
  });
});

describe('julianDay', () => {
  it('trifft bekannte Stützstellen', () => {
    // J2000.0 ist per Definition der 1. Januar 2000, 12:00 UTC.
    expect(julianDay(2000, 1, 1, 12)).toBeCloseTo(2451545.0, 9);
    expect(julianDay(2019, 1, 1, 0)).toBeCloseTo(2458484.5, 9);
  });
});

describe('solarPositionForHour', () => {
  it('setzt den Zeitstempel in die Mitte der Stunde', () => {
    const mittags = solarPositionForHour(12, lat(48.6), lon(13.8));
    const direkt = solarPosition(julianDay(2019, 1, 1, 12.5), lat(48.6), lon(13.8));
    expect(mittags.elevation).toBeCloseTo(direkt.elevation, 9);
  });

  it('liefert im Winter tiefere Sonnenstände als im Sommer', () => {
    const winterMittag = solarPositionForHour(11, lat(48.6), lon(13.8));
    const sommerMittag = solarPositionForHour(180 * 24 + 11, lat(48.6), lon(13.8));
    expect(sommerMittag.elevation).toBeGreaterThan(winterMittag.elevation + 30);
  });

  it('steht am 21. Dezember mittags rund 18° hoch — die Auslegungssonne für Reihenabstände', () => {
    // 21. Dezember = Tag 354 (nicht-Schaltjahr), wahre Ortszeit Mittag bei 13,8° Ost
    // liegt bei etwa 11:05 UTC.
    let hoechster = -90;
    for (let h = 10; h <= 13; h++) {
      const pos = solarPositionForHour(354 * 24 + h, lat(48.64), lon(13.77));
      if (pos.elevation > hoechster) hoechster = pos.elevation;
    }
    expect(hoechster).toBeGreaterThan(17);
    expect(hoechster).toBeLessThan(19);
  });
});
