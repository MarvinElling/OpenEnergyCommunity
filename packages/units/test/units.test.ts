import { describe, expect, it } from 'vitest';
import {
  type celsius,
  cosine,
  deg,
  degToRad,
  energyFromPower,
  euro,
  kW,
  kWh,
  kWhPerKWp,
  kWp,
  lat,
  type lon,
  metre,
  rad,
  radToDeg,
  ratio,
  ratioToPercent,
  squareMetre,
  wPerM2,
  yieldFromSpecific,
} from '../src/index.ts';

describe('Konstruktoren', () => {
  it('lassen endliche Zahlen durch', () => {
    expect(kWh(42)).toBe(42);
    expect(deg(-12.5)).toBe(-12.5);
    expect(euro(0)).toBe(0);
  });

  it('weisen nicht endliche Werte zurück, statt sie zu ersetzen', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => kWh(bad)).toThrow(RangeError);
      expect(() => deg(bad)).toThrow(RangeError);
      expect(() => metre(bad)).toThrow(RangeError);
    }
  });

  it('fangen den Überlauf ab, der beim JSON-Import entsteht', () => {
    // 1e400 überlebt JSON.parse nicht als Zahl, sondern wird zu Infinity.
    expect(() => kWh(JSON.parse('1e400') as number)).toThrow(RangeError);
  });
});

describe('ratio', () => {
  it('nimmt Anteile zwischen null und eins', () => {
    expect(ratio(0)).toBe(0);
    expect(ratio(0.37)).toBe(0.37);
    expect(ratio(1)).toBe(1);
  });

  /*
   * Prozent statt Anteil zu übergeben ist der häufigste Zahlenfehler in dieser Domäne.
   * Kappen würde ihn verstecken, deshalb wird abgewiesen.
   */
  it('weist Prozentwerte zurück, statt sie zu kappen', () => {
    expect(() => ratio(37)).toThrow(/Prozent statt Anteil/);
    expect(() => ratio(-0.1)).toThrow(RangeError);
  });
});

describe('Umrechnungen', () => {
  it('rechnen Grad und Radiant ineinander um', () => {
    expect(degToRad(deg(180))).toBeCloseTo(Math.PI, 12);
    expect(radToDeg(rad(Math.PI / 2))).toBeCloseTo(90, 12);
    expect(radToDeg(degToRad(deg(37.5)))).toBeCloseTo(37.5, 12);
  });

  it('machen aus Leistung und Dauer eine Arbeit', () => {
    expect(energyFromPower(kW(3.5), 2)).toBeCloseTo(7, 12);
  });

  it('machen aus spezifischem Ertrag und Anlagengröße einen absoluten', () => {
    expect(yieldFromSpecific(kWhPerKWp(1050), kWp(9.9))).toBeCloseTo(10_395, 9);
  });

  it('geben Anteile als Prozent aus', () => {
    expect(ratioToPercent(ratio(0.379))).toBeCloseTo(37.9, 9);
  });
});

/*
 * Der eigentliche Zweck dieses Pakets: Die folgenden Zeilen sind allesamt Fehler, die
 * eine Zahl liefern würden, welche plausibel aussieht und falsch ist. `@ts-expect-error`
 * schlägt fehl, wenn der Aufruf wider Erwarten übersetzt — der Test prüft also, dass der
 * Compiler weiterhin schützt, und schlägt Alarm, wenn jemand die Marken aufweicht.
 */
describe('Verwechslungen werden vom Compiler abgefangen', () => {
  it('unterscheidet Leistung von Arbeit', () => {
    // @ts-expect-error kW ist keine kWh
    const a: typeof kWh extends never ? never : ReturnType<typeof kWh> = kW(5);
    expect(a).toBe(5);
  });

  it('unterscheidet absoluten von spezifischem Ertrag', () => {
    // @ts-expect-error kWh/kWp ist keine kWh
    const a: ReturnType<typeof kWh> = kWhPerKWp(1050);
    expect(a).toBe(1050);
  });

  it('unterscheidet Grad von Radiant', () => {
    // @ts-expect-error Radiant ist kein Grad
    const a: ReturnType<typeof deg> = rad(1);
    expect(a).toBe(1);
  });

  it('unterscheidet Länge von Fläche', () => {
    // @ts-expect-error Quadratmeter sind keine Meter
    const a: ReturnType<typeof metre> = squareMetre(10);
    expect(a).toBe(10);
  });

  it('unterscheidet Länge von Breite', () => {
    // @ts-expect-error Breite ist keine Länge
    const a: ReturnType<typeof lon> = lat(48.6);
    expect(a).toBe(48.6);
  });

  it('unterscheidet Anteil von Kosinus', () => {
    // @ts-expect-error ein Kosinus ist kein Anteil
    const a: ReturnType<typeof ratio> = cosine(0.5);
    expect(a).toBe(0.5);
  });

  it('unterscheidet Temperatur von Bestrahlungsstärke', () => {
    // @ts-expect-error W/m² sind keine °C
    const a: ReturnType<typeof celsius> = wPerM2(800);
    expect(a).toBe(800);
  });

  it('lässt eine nackte Zahl nicht als Einheit durchgehen', () => {
    // @ts-expect-error ohne Konstruktor keine Marke
    const a: ReturnType<typeof kWh> = 42;
    expect(a).toBe(42);
  });
});
