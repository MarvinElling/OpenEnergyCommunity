import { kWh } from '@oec/units';
import { describe, expect, it } from 'vitest';
import { dayOfYear, dayTypeOf, easterSunday, holidaysOfYear } from '../src/holidays.ts';
import {
  availableProfiles,
  HOURS_PER_YEAR,
  hourlyFromSeries,
  hourlyProfile,
  PROFILE_SOURCE,
} from '../src/profiles.ts';

describe('easterSunday', () => {
  it.each([
    [2019, 4, 21],
    [2020, 4, 12],
    [2021, 4, 4],
    [2024, 3, 31],
    [2025, 4, 20],
    [2026, 4, 5],
  ])('trifft Ostern %i', (year, month, day) => {
    expect(easterSunday(year)).toEqual({ month, day });
  });

  it('liegt immer zwischen dem 22. März und dem 25. April', () => {
    for (let year = 1900; year <= 2100; year++) {
      const easter = easterSunday(year);
      const index = dayOfYear(year, easter.month, easter.day);
      expect(index).toBeGreaterThanOrEqual(dayOfYear(year, 3, 22));
      expect(index).toBeLessThanOrEqual(dayOfYear(year, 4, 25));
    }
  });
});

describe('holidaysOfYear', () => {
  it('kennt die neun bundesweiten Feiertage', () => {
    expect(holidaysOfYear(2019).size).toBe(9);
  });

  it('enthält Neujahr und beide Weihnachtstage', () => {
    const days = holidaysOfYear(2019);
    expect(days.has(dayOfYear(2019, 1, 1))).toBe(true);
    expect(days.has(dayOfYear(2019, 12, 25))).toBe(true);
    expect(days.has(dayOfYear(2019, 12, 26))).toBe(true);
  });

  it('setzt Karfreitag zwei Tage vor Ostern', () => {
    // Ostern 2019 war der 21. April, Karfreitag also der 19.
    expect(holidaysOfYear(2019).has(dayOfYear(2019, 4, 19))).toBe(true);
  });

  it('ergänzt für Bayern drei weitere Tage', () => {
    expect(holidaysOfYear(2019, { bavaria: true }).size).toBe(12);
    expect(holidaysOfYear(2019, { bavaria: true }).has(dayOfYear(2019, 1, 6))).toBe(true);
  });
});

describe('dayTypeOf', () => {
  const holidays = holidaysOfYear(2019);
  // Der 1. Januar 2019 war ein Dienstag.
  const jan1 = 2;

  it('erkennt Samstag und Sonntag', () => {
    // 5. Januar 2019 war ein Samstag, der 6. ein Sonntag.
    expect(dayTypeOf(5, jan1, holidays)).toBe('SA');
    expect(dayTypeOf(6, jan1, holidays)).toBe('FT');
  });

  it('behandelt einen Feiertag am Werktag als Sonntag', () => {
    // Der 1. Januar 2019 war ein Dienstag und Feiertag.
    expect(dayTypeOf(1, jan1, holidays)).toBe('FT');
  });

  it('erkennt einen gewöhnlichen Werktag', () => {
    expect(dayTypeOf(2, jan1, holidays)).toBe('WT');
  });
});

describe('hourlyProfile', () => {
  it('nennt seine Quelle', () => {
    expect(PROFILE_SOURCE).toMatch(/BDEW/);
    expect(availableProfiles().map((p) => p.code)).toContain('H25');
  });

  it('summiert sich exakt auf den Jahresverbrauch', () => {
    for (const code of ['H25', 'G25', 'L25'] as const) {
      for (const annual of [1000, 4250, 180_000]) {
        const series = hourlyProfile(code, kWh(annual));
        let sum = 0;
        for (const value of series) sum += value;
        expect(sum, `${code} / ${annual}`).toBeCloseTo(annual, 1);
      }
    }
  });

  it('liefert 8760 Werte, alle nicht negativ', () => {
    const series = hourlyProfile('H25', kWh(4000));
    expect(series).toHaveLength(HOURS_PER_YEAR);
    expect([...series].every((v) => v >= 0)).toBe(true);
  });

  it('hat beim Haushalt abends mehr Last als nachts', () => {
    const series = hourlyProfile('H25', kWh(4000));
    let night = 0;
    let evening = 0;
    for (let day = 0; day < 365; day++) {
      night += series[day * 24 + 3] ?? 0;
      evening += series[day * 24 + 19] ?? 0;
    }
    expect(evening).toBeGreaterThan(night * 1.5);
  });

  it('unterscheidet Werktag und Sonntag beim Gewerbe', () => {
    const series = hourlyProfile('G25', kWh(50_000));
    // 7. Januar 2019 war ein Montag, der 6. ein Sonntag.
    const montag = series.slice(6 * 24, 7 * 24).reduce((a, b) => a + b, 0);
    const sonntag = series.slice(5 * 24, 6 * 24).reduce((a, b) => a + b, 0);
    expect(montag).toBeGreaterThan(sonntag);
  });

  it('rechnet deterministisch', () => {
    const a = hourlyProfile('H25', kWh(4000));
    const b = hourlyProfile('H25', kWh(4000));
    expect([...a]).toEqual([...b]);
  });

  it('weist unbekannte Profile und negative Verbräuche zurück', () => {
    // @ts-expect-error absichtlich ungültiger Code
    expect(() => hourlyProfile('X99', kWh(1000))).toThrow(/Unbekanntes Lastprofil/);
    expect(() => hourlyProfile('H25', kWh(-5))).toThrow(RangeError);
  });
});

describe('hourlyFromSeries', () => {
  it('übernimmt einen Stundenlastgang unverändert', () => {
    const values = Array.from({ length: HOURS_PER_YEAR }, (_, i) => (i % 24) / 10);
    const series = hourlyFromSeries(values);
    expect(series[100]).toBeCloseTo(values[100] ?? 0, 5);
  });

  it('fasst Viertelstunden zu Stunden zusammen', () => {
    const values = new Array<number>(HOURS_PER_YEAR * 4).fill(0.25);
    const series = hourlyFromSeries(values);
    expect(series).toHaveLength(HOURS_PER_YEAR);
    expect(series[0]).toBeCloseTo(1, 6);
  });

  it('skaliert auf einen vorgegebenen Jahresverbrauch', () => {
    const values = new Array<number>(HOURS_PER_YEAR).fill(1);
    const series = hourlyFromSeries(values, kWh(5000));
    let sum = 0;
    for (const value of series) sum += value;
    expect(sum).toBeCloseTo(5000, 1);
  });

  it('weist unpassende Längen und negative Werte zurück', () => {
    expect(() => hourlyFromSeries([1, 2, 3])).toThrow(/erwartet/);
    const negative = new Array<number>(HOURS_PER_YEAR).fill(1);
    negative[42] = -1;
    expect(() => hourlyFromSeries(negative)).toThrow(RangeError);
  });
});
