import { readFileSync } from 'node:fs';
import { deg, kWhPerM2, ratio } from '@oec/units';
import { describe, expect, it } from 'vitest';
import {
  decodeTmy,
  encodeTmy,
  HOURS_PER_YEAR,
  MONTH_START_HOUR,
  monthOfHour,
  scaleToMonthlyMeans,
} from '../src/tmy.ts';
import { simulateYear } from '../src/yield.ts';

const raw = decodeTmy(
  new Uint8Array(readFileSync(new URL('./fixtures/tmy-thalberg.bin', import.meta.url))),
);
const means = JSON.parse(
  readFileSync(new URL('./fixtures/monatsmittel-thalberg.json', import.meta.url), 'utf8'),
) as { monthlyGhiKWh: readonly number[] };
const tmy = scaleToMonthlyMeans(raw, means.monthlyGhiKWh.map(kWhPerM2));

/**
 * PVGIS als unabhängige Gegenprobe. Die Schranke ist bewusst weit: PVGIS rechnet die
 * Transposition nach Muneer, wir nach Hay-Davies. Die Modellwahl allein bewegt den
 * Jahresertrag um mehrere Prozent — gemessen liegen isotrop, Muneer, Hay-Davies und
 * Perez zwischen 1281 und 1327 kWh/m². Der Test soll grobe Fehler fangen, nicht eine
 * Modellentscheidung erzwingen.
 */
const PVGIS_SOUTH_35 = 1093;
const PVGIS_SW_21 = 1017;

describe('simulateYear gegen PVGIS', () => {
  it('trifft Süd 35° auf besser als 5%', () => {
    const result = simulateYear(tmy, { tiltDeg: deg(35), azimuthDeg: deg(180) });
    const deviation = Math.abs(result.specificYieldKWhPerKWp / PVGIS_SOUTH_35 - 1);
    expect(deviation, `${result.specificYieldKWhPerKWp.toFixed(0)} kWh/kWp`).toBeLessThan(
      0.05,
    );
  });

  it('trifft den Monatsgang auf besser als 12%', () => {
    const pvgis = [41, 63, 92, 122, 122, 125, 132, 124, 103, 82, 49, 38];
    const result = simulateYear(tmy, { tiltDeg: deg(35), azimuthDeg: deg(180) });
    for (let m = 0; m < 12; m++) {
      const expected = pvgis[m] ?? 0;
      const actual = result.monthlyKWhPerKWp[m] ?? 0;
      expect(Math.abs(actual / expected - 1), `Monat ${m + 1}`).toBeLessThan(0.12);
    }
  });

  it('trifft Südwest 20,8° auf besser als 8%', () => {
    const result = simulateYear(tmy, { tiltDeg: deg(20.8), azimuthDeg: deg(225) });
    expect(Math.abs(result.specificYieldKWhPerKWp / PVGIS_SW_21 - 1)).toBeLessThan(0.08);
  });
});

describe('Plausibilität', () => {
  const yieldOf = (tiltDeg: number, azimuthDeg: number): number =>
    simulateYear(tmy, { tiltDeg: deg(tiltDeg), azimuthDeg: deg(azimuthDeg) })
      .specificYieldKWhPerKWp;

  it('liegt für Deutschland im erwartbaren Band', () => {
    // Schranke aus der Skill geodata-pipeline: grob 700–1250 kWh je kWp.
    for (const [tilt, az] of [
      [0, 180],
      [20, 180],
      [35, 180],
      [35, 135],
      [45, 225],
    ] as const) {
      const value = yieldOf(tilt, az);
      expect(value, `${tilt}°/${az}°`).toBeGreaterThan(700);
      expect(value, `${tilt}°/${az}°`).toBeLessThan(1250);
    }
  });

  it('bringt Süd mehr als Ost, West und Nord', () => {
    const sued = yieldOf(35, 180);
    expect(sued).toBeGreaterThan(yieldOf(35, 90));
    expect(sued).toBeGreaterThan(yieldOf(35, 270));
    expect(sued).toBeGreaterThan(yieldOf(35, 0));
  });

  it('hat sein Optimum bei südlicher Ausrichtung zwischen 25° und 40°', () => {
    let bestTilt = 0;
    let best = 0;
    for (let tilt = 0; tilt <= 70; tilt += 5) {
      const value = yieldOf(tilt, 180);
      if (value > best) {
        best = value;
        bestTilt = tilt;
      }
    }
    expect(bestTilt).toBeGreaterThanOrEqual(25);
    expect(bestTilt).toBeLessThanOrEqual(40);
  });

  it('summiert die Monate zum Jahreswert', () => {
    const result = simulateYear(tmy, { tiltDeg: deg(30), azimuthDeg: deg(200) });
    const sum = result.monthlyKWhPerKWp.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(result.specificYieldKWhPerKWp, 6);
  });

  it('summiert die Stunden zum Jahreswert', () => {
    const result = simulateYear(tmy, { tiltDeg: deg(30), azimuthDeg: deg(200) });
    let sum = 0;
    for (const value of result.hourlyKWhPerKWp) sum += value;
    expect(sum).toBeCloseTo(result.specificYieldKWhPerKWp, 3);
  });

  it('rechnet deterministisch', () => {
    const a = simulateYear(tmy, { tiltDeg: deg(33), azimuthDeg: deg(190) });
    const b = simulateYear(tmy, { tiltDeg: deg(33), azimuthDeg: deg(190) });
    expect(a.specificYieldKWhPerKWp).toBe(b.specificYieldKWhPerKWp);
  });

  it('senkt den Ertrag, wenn der Direktanteil verschattet wird', () => {
    const shading = new Float32Array(HOURS_PER_YEAR).fill(1);
    for (let h = 0; h < HOURS_PER_YEAR; h++) if (h % 24 < 10) shading[h] = 0;
    const frei = simulateYear(tmy, { tiltDeg: deg(35), azimuthDeg: deg(180) });
    const verschattet = simulateYear(
      tmy,
      { tiltDeg: deg(35), azimuthDeg: deg(180) },
      { beamShading: shading },
    );
    expect(verschattet.specificYieldKWhPerKWp).toBeLessThan(frei.specificYieldKWhPerKWp);
  });

  it('mindert den Ertrag mit höheren Systemverlusten proportional', () => {
    const ohne = simulateYear(
      tmy,
      { tiltDeg: deg(35), azimuthDeg: deg(180) },
      { losses: { total: ratio(0) } },
    );
    const mit = simulateYear(
      tmy,
      { tiltDeg: deg(35), azimuthDeg: deg(180) },
      { losses: { total: ratio(0.2) } },
    );
    expect(mit.specificYieldKWhPerKWp / ohne.specificYieldKWhPerKWp).toBeCloseTo(0.8, 6);
  });
});

describe('scaleToMonthlyMeans', () => {
  it('trifft die Zielmonatssummen', () => {
    for (let m = 0; m < 12; m++) {
      const from = MONTH_START_HOUR[m] ?? 0;
      const to = MONTH_START_HOUR[m + 1] ?? HOURS_PER_YEAR;
      let sum = 0;
      for (let h = from; h < to; h++) sum += tmy.ghi[h] ?? 0;
      expect(sum / 1000, `Monat ${m + 1}`).toBeCloseTo(means.monthlyGhiKWh[m] ?? 0, 0);
    }
  });

  it('lässt den Stundenverlauf innerhalb des Monats unverändert', () => {
    // Verhältnisse zweier Stunden desselben Monats bleiben gleich.
    const a = (raw.ghi[4000] ?? 0) / (raw.ghi[4001] ?? 1);
    const b = (tmy.ghi[4000] ?? 0) / (tmy.ghi[4001] ?? 1);
    expect(b).toBeCloseTo(a, 1);
  });

  it('lässt Temperatur und Wind unangetastet', () => {
    expect(tmy.t2m[500]).toBe(raw.t2m[500]);
    expect(tmy.ws10m[500]).toBe(raw.ws10m[500]);
  });

  it('weist eine falsche Anzahl Monatswerte zurück', () => {
    expect(() => scaleToMonthlyMeans(raw, [1, 2, 3].map(kWhPerM2))).toThrow(/12/);
  });
});

describe('TMY-Format', () => {
  it('überlebt die Rundreise durch Kodierung und Dekodierung', () => {
    const bytes = encodeTmy({
      lat: 48.5,
      lon: 11.2,
      ghi: Array.from({ length: HOURS_PER_YEAR }, (_, i) => i % 900),
      dni: Array.from({ length: HOURS_PER_YEAR }, (_, i) => (i * 3) % 1000),
      dhi: Array.from({ length: HOURS_PER_YEAR }, (_, i) => i % 400),
      t2m: Array.from({ length: HOURS_PER_YEAR }, (_, i) => ((i % 500) - 200) / 10),
      ws10m: Array.from({ length: HOURS_PER_YEAR }, (_, i) => (i % 150) / 10),
    });
    const back = decodeTmy(bytes);
    expect(back.lat).toBeCloseTo(48.5, 5);
    expect(back.ghi[1234]).toBe(1234 % 900);
    expect(back.t2m[777]).toBeCloseTo(((777 % 500) - 200) / 10, 5);
  });

  it('lehnt fremde Dateien ab', () => {
    expect(() => decodeTmy(new Uint8Array(64))).toThrow(/Kennung/);
  });

  it('ordnet Stunden den richtigen Monaten zu', () => {
    expect(monthOfHour(0)).toBe(0);
    expect(monthOfHour(743)).toBe(0);
    expect(monthOfHour(744)).toBe(1);
    expect(monthOfHour(HOURS_PER_YEAR - 1)).toBe(11);
  });
});
