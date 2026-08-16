import { readFileSync } from 'node:fs';
import { cosine, deg } from '@oec/units';
import { describe, expect, it } from 'vitest';
import {
  cosAngleOfIncidence,
  extraterrestrialNormal,
  incidenceAngleModifier,
  poaHayDavies,
  SOLAR_CONSTANT,
} from '../src/irradiance.ts';
import { solarPositionForHour } from '../src/solarPosition.ts';
import { decodeTmy, HOURS_PER_YEAR, monthOfHour } from '../src/tmy.ts';

interface Case {
  readonly tiltDeg: number;
  readonly azimuthDeg: number;
  readonly poaAnnualKWh: number;
  readonly poaMonthlyKWh: readonly number[];
}
const reference = JSON.parse(
  readFileSync(new URL('./fixtures/poa-referenz.json', import.meta.url), 'utf8'),
) as { quelle: string; faelle: readonly Case[] };

const tmy = decodeTmy(
  new Uint8Array(readFileSync(new URL('./fixtures/tmy-thalberg.bin', import.meta.url))),
);

function simulatePoa(
  tiltDeg: number,
  azimuthDeg: number,
): {
  annual: number;
  monthly: number[];
} {
  const monthly = new Array<number>(12).fill(0);
  let annual = 0;
  for (let hour = 0; hour < HOURS_PER_YEAR; hour++) {
    const sun = solarPositionForHour(hour, tmy.lat, tmy.lon);
    const poa = poaHayDavies(
      tmy.ghi[hour] ?? 0,
      tmy.dni[hour] ?? 0,
      tmy.dhi[hour] ?? 0,
      sun.elevation,
      sun.azimuth,
      { tiltDeg: deg(tiltDeg), azimuthDeg: deg(azimuthDeg) },
      Math.floor(hour / 24) + 1,
    );
    annual += poa.total / 1000;
    const m = monthOfHour(hour);
    monthly[m] = (monthly[m] ?? 0) + poa.total / 1000;
  }
  return { annual, monthly };
}

describe('poaHayDavies gegen pvlib', () => {
  it('nutzt eine dokumentierte Referenzquelle', () => {
    expect(reference.quelle).toMatch(/pvlib/);
    expect(reference.faelle.length).toBeGreaterThanOrEqual(8);
  });

  /*
   * Enge Schranke, weil hier dasselbe Modell auf denselben Daten verglichen wird —
   * jede Abweichung wäre ein Implementierungsfehler, kein Modellunterschied.
   * Der Abstand zu PVGIS ist eine andere Frage, siehe yield.test.ts.
   */
  for (const c of reference.faelle) {
    it(`trifft ${c.tiltDeg}° / ${c.azimuthDeg}° auf 0,5% genau`, () => {
      const result = simulatePoa(c.tiltDeg, c.azimuthDeg);
      const deviation = Math.abs(result.annual / c.poaAnnualKWh - 1);
      expect(
        deviation,
        `${result.annual.toFixed(1)} statt ${c.poaAnnualKWh}`,
      ).toBeLessThan(0.005);
    });
  }

  it('trifft auch jeden einzelnen Monat — ein Vorzeichenfehler hebt sich sonst über das Jahr auf', () => {
    const c = reference.faelle[2];
    expect(c).toBeDefined();
    if (c === undefined) return;
    const result = simulatePoa(c.tiltDeg, c.azimuthDeg);
    for (let m = 0; m < 12; m++) {
      const expected = c.poaMonthlyKWh[m] ?? 0;
      expect(
        Math.abs((result.monthly[m] ?? 0) / expected - 1),
        `Monat ${m + 1}`,
      ).toBeLessThan(0.01);
    }
  });
});

describe('cosAngleOfIncidence', () => {
  it('ist 1, wenn die Sonne senkrecht auf die Fläche scheint', () => {
    // Sonne im Süden, 55° hoch; Fläche 35° nach Süden geneigt -> Einfall senkrecht.
    expect(
      cosAngleOfIncidence(deg(55), deg(180), { tiltDeg: deg(35), azimuthDeg: deg(180) }),
    ).toBeCloseTo(1, 9);
  });

  it('entspricht bei horizontaler Fläche dem Sinus der Sonnenhöhe', () => {
    for (const elevation of [10, 30, 60]) {
      expect(
        cosAngleOfIncidence(deg(elevation), deg(137), {
          tiltDeg: deg(0),
          azimuthDeg: deg(180),
        }),
      ).toBeCloseTo(Math.sin((elevation * Math.PI) / 180), 9);
    }
  });

  it('wird negativ, wenn die Sonne hinter der Fläche steht', () => {
    expect(
      cosAngleOfIncidence(deg(20), deg(0), { tiltDeg: deg(60), azimuthDeg: deg(180) }),
    ).toBeLessThan(0);
  });
});

describe('extraterrestrialNormal', () => {
  it('schwankt um die Solarkonstante herum um gut 3%', () => {
    const werte = Array.from({ length: 365 }, (_, i) => extraterrestrialNormal(i + 1));
    const min = Math.min(...werte);
    const max = Math.max(...werte);
    expect(max / SOLAR_CONSTANT).toBeCloseTo(1.033, 2);
    expect(min / SOLAR_CONSTANT).toBeCloseTo(0.967, 2);
    // Anfang Januar ist die Erde der Sonne am nächsten.
    expect(extraterrestrialNormal(3)).toBeGreaterThan(extraterrestrialNormal(185));
  });
});

describe('incidenceAngleModifier', () => {
  it('lässt bei senkrechtem Einfall alles durch', () => {
    expect(incidenceAngleModifier(cosine(1))).toBeCloseTo(1, 6);
  });

  it('sperrt bei streifendem Einfall', () => {
    expect(incidenceAngleModifier(cosine(0))).toBe(0);
    expect(incidenceAngleModifier(cosine(-0.5))).toBe(0);
  });

  it('fällt mit flacherem Einfall monoton ab', () => {
    let previous = 1.1;
    for (const cos of [1, 0.8, 0.6, 0.4, 0.2, 0.05]) {
      const iam = incidenceAngleModifier(cosine(cos));
      expect(iam).toBeLessThan(previous);
      previous = iam;
    }
  });

  it('kostet bei 60° Einfallswinkel wenige Prozent', () => {
    expect(incidenceAngleModifier(cosine(Math.cos(Math.PI / 3)))).toBeGreaterThan(0.9);
    expect(incidenceAngleModifier(cosine(Math.cos(Math.PI / 3)))).toBeLessThan(1);
  });
});

describe('Randfälle', () => {
  it('liefert nachts null', () => {
    const poa = poaHayDavies(
      0,
      0,
      0,
      deg(-10),
      deg(90),
      { tiltDeg: deg(30), azimuthDeg: deg(180) },
      1,
    );
    expect(poa.total).toBe(0);
  });

  it('hat bei horizontaler Fläche keinen Bodenanteil', () => {
    const poa = poaHayDavies(
      500,
      700,
      150,
      deg(45),
      deg(180),
      { tiltDeg: deg(0), azimuthDeg: deg(180) },
      180,
    );
    expect(poa.groundReflected).toBeCloseTo(0, 9);
  });

  it('hat bei senkrechter Fläche den halben Bodenanteil der Albedo', () => {
    const poa = poaHayDavies(
      1000,
      0,
      1000,
      deg(45),
      deg(180),
      { tiltDeg: deg(90), azimuthDeg: deg(180) },
      180,
    );
    expect(poa.groundReflected).toBeCloseTo(1000 * 0.2 * 0.5, 6);
  });
});
