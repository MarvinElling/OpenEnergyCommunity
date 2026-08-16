import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MODULE,
  DEFAULT_PACKING_OPTIONS,
  type ModuleRect,
  packRoofPlane,
  winterSolsticeNoonElevation,
} from '../src/packing.ts';
import type { Vec2 } from '../src/plane2d.ts';
import { deg } from '../src/units.ts';

const rect = (w: number, h: number): Vec2[] => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
];

const pitched = { azimuth: deg(180), tilt: deg(30) };
const flat = { azimuth: null, tilt: deg(0) };

/**
 * Unabhängige Nachprüfung für rechteckige Dächer: Jede Modulecke muss innerhalb des
 * um den Randabstand verkleinerten Rechtecks liegen. Prüft das Ergebnis, ohne die
 * Logik der Belegung zu wiederholen.
 */
function allInsideWithSetback(
  modules: readonly ModuleRect[],
  w: number,
  h: number,
  setback: number,
): boolean {
  const eps = 1e-9;
  return modules.every((m) =>
    m.every(
      (c) =>
        c.x >= setback - eps &&
        c.y >= setback - eps &&
        c.x <= w - setback + eps &&
        c.y <= h - setback + eps,
    ),
  );
}

function anyOverlap(modules: readonly ModuleRect[]): boolean {
  const box = (m: ModuleRect) => ({
    minX: Math.min(...m.map((c) => c.x)),
    maxX: Math.max(...m.map((c) => c.x)),
    minY: Math.min(...m.map((c) => c.y)),
    maxY: Math.max(...m.map((c) => c.y)),
  });
  const boxes = modules.map(box);
  const eps = 1e-9;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      if (
        a.minX < b.maxX - eps &&
        b.minX < a.maxX - eps &&
        a.minY < b.maxY - eps &&
        b.minY < a.maxY - eps
      ) {
        return true;
      }
    }
  }
  return false;
}

describe('packRoofPlane auf einem Schrägdach', () => {
  const roof = rect(20, 12);
  const result = packRoofPlane(roof, pitched);

  it('belegt die Fläche', () => {
    expect(result.count).toBeGreaterThan(40);
    expect(result.mounting).toBe('parallel');
  });

  it('hält bei jedem einzelnen Modul den Randabstand ein', () => {
    expect(
      allInsideWithSetback(result.modules, 20, 12, DEFAULT_PACKING_OPTIONS.edgeSetbackM),
    ).toBe(true);
  });

  it('legt keine Module übereinander', () => {
    expect(anyOverlap(result.modules)).toBe(false);
  });

  it('rechnet Leistung und Belegungsgrad passend zur Modulzahl', () => {
    expect(result.capacity).toBeCloseTo(
      (result.count * DEFAULT_MODULE.powerWp) / 1000,
      9,
    );
    expect(result.coveredArea).toBeCloseTo(
      result.count * DEFAULT_MODULE.widthM * DEFAULT_MODULE.lengthM,
      9,
    );
    // Ein rechteckiges Dach lässt sich gut ausnutzen, aber nie vollständig.
    expect(result.utilisation).toBeGreaterThan(0.6);
    expect(result.utilisation).toBeLessThan(1);
  });
});

describe('Randabstand', () => {
  it('verringert die Modulzahl monoton', () => {
    const roof = rect(15, 10);
    let previous = Infinity;
    for (const setback of [0.2, 0.5, 1.0, 1.5]) {
      const count = packRoofPlane(roof, pitched, {
        ...DEFAULT_PACKING_OPTIONS,
        edgeSetbackM: setback,
      }).count;
      expect(count).toBeLessThanOrEqual(previous);
      previous = count;
    }
  });

  it('lässt bei einem winzigen Dach nichts übrig, ohne zu scheitern', () => {
    const result = packRoofPlane(rect(1.5, 1.5), pitched);
    expect(result.count).toBe(0);
    expect(result.capacity).toBe(0);
    expect(result.modules).toHaveLength(0);
  });
});

describe('Flachdach mit Aufständerung', () => {
  const roof = rect(20, 12);
  const elevated = packRoofPlane(roof, flat);
  const parallel = packRoofPlane(roof, pitched);

  it('erkennt die Montageart', () => {
    expect(elevated.mounting).toBe('elevated');
    expect(parallel.mounting).toBe('parallel');
  });

  it('braucht wegen des Schattenwurfs mehr Reihenabstand als Modultiefe', () => {
    expect(elevated.rowPitchM).toBeGreaterThan(DEFAULT_MODULE.lengthM);
  });

  it('bringt dadurch deutlich weniger Module unter als eine dachparallele Belegung', () => {
    expect(elevated.count).toBeLessThan(parallel.count * 0.75);
  });

  it('wird bei tiefer stehender Auslegungssonne noch dünner', () => {
    const streng = packRoofPlane(roof, flat, {
      ...DEFAULT_PACKING_OPTIONS,
      designSunElevationDeg: 12,
    });
    expect(streng.count).toBeLessThanOrEqual(elevated.count);
    expect(streng.rowPitchM).toBeGreaterThan(elevated.rowPitchM);
  });
});

describe('einspringende Ecken', () => {
  it('belegt kein Modul über die Kerbe einer L-Form hinweg', () => {
    const l: Vec2[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 5 },
      { x: 8, y: 5 },
      { x: 8, y: 14 },
      { x: 0, y: 14 },
    ];
    const result = packRoofPlane(l, pitched);
    expect(result.count).toBeGreaterThan(0);
    // Kein Modul darf in den ausgesparten Bereich oben rechts ragen.
    for (const module of result.modules) {
      for (const corner of module) {
        expect(corner.x > 8 && corner.y > 5).toBe(false);
      }
    }
  });
});

describe('winterSolsticeNoonElevation', () => {
  it('liefert für Niederbayern rund 18 Grad', () => {
    expect(winterSolsticeNoonElevation(48.64)).toBeCloseTo(17.92, 2);
  });

  it('sinkt mit zunehmender Breite', () => {
    expect(winterSolsticeNoonElevation(54)).toBeLessThan(winterSolsticeNoonElevation(47));
  });
});
