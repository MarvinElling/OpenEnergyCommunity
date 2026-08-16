import { describe, expect, it } from 'vitest';
import {
  footprintToPlane,
  planeToFootprint,
  pointInPolygon,
  polygonArea2D,
  segmentDistance,
  type Vec2,
} from '../src/plane2d.ts';
import { deg } from '../src/units.ts';

const square = (size: number): Vec2[] => [
  { x: 0, y: 0 },
  { x: size, y: 0 },
  { x: size, y: size },
  { x: 0, y: size },
];

describe('footprintToPlane', () => {
  it('lässt eine horizontale Fläche unverändert groß', () => {
    const frame = { azimuth: null, tilt: deg(0) };
    expect(polygonArea2D(footprintToPlane(square(10), frame))).toBeCloseTo(100, 9);
  });

  it('streckt die Fläche um 1/cos(Neigung)', () => {
    for (const tilt of [15, 30, 45, 60]) {
      const frame = { azimuth: deg(180), tilt: deg(tilt) };
      const area = polygonArea2D(footprintToPlane(square(10), frame));
      expect(area).toBeCloseTo(100 / Math.cos((tilt * Math.PI) / 180), 6);
    }
  });

  it('streckt nur entlang der Falllinie, nicht quer dazu', () => {
    // Süddach: die Falllinie zeigt nach Süden, also entlang der Nord-Achse.
    const frame = { azimuth: deg(180), tilt: deg(60) };
    // Strecke rein in Ost-West-Richtung — quer zur Falllinie, bleibt gleich lang.
    const quer = footprintToPlane(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      frame,
    );
    expect(Math.hypot(quer[1]!.x - quer[0]!.x, quer[1]!.y - quer[0]!.y)).toBeCloseTo(
      10,
      9,
    );

    // Strecke rein in Nord-Süd-Richtung — entlang der Falllinie, wird gestreckt.
    const laengs = footprintToPlane(
      [
        { x: 0, y: 0 },
        { x: 0, y: 10 },
      ],
      frame,
    );
    expect(
      Math.hypot(laengs[1]!.x - laengs[0]!.x, laengs[1]!.y - laengs[0]!.y),
    ).toBeCloseTo(10 / Math.cos((60 * Math.PI) / 180), 6);
  });

  it('kehrt beim Rückweg zum Ausgangsgrundriss zurück', () => {
    for (const azimuth of [0, 45, 137.5, 180, 300]) {
      for (const tilt of [0, 12, 35, 70]) {
        const frame = { azimuth: deg(azimuth), tilt: deg(tilt) };
        const original = square(17.5);
        const back = planeToFootprint(footprintToPlane(original, frame), frame);
        for (let i = 0; i < original.length; i++) {
          expect(back[i]!.x).toBeCloseTo(original[i]!.x, 9);
          expect(back[i]!.y).toBeCloseTo(original[i]!.y, 9);
        }
      }
    }
  });
});

describe('pointInPolygon', () => {
  const ring = square(10);

  it('erkennt innen und außen', () => {
    expect(pointInPolygon({ x: 5, y: 5 }, ring)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 5 }, ring)).toBe(false);
    expect(pointInPolygon({ x: -1, y: 5 }, ring)).toBe(false);
  });

  it('kommt mit einer einspringenden Ecke zurecht', () => {
    // L-Form: die Kerbe oben rechts ist außen.
    const l: Vec2[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ];
    expect(pointInPolygon({ x: 2, y: 2 }, l)).toBe(true);
    expect(pointInPolygon({ x: 8, y: 8 }, l)).toBe(false);
  });
});

describe('segmentDistance', () => {
  it('ist null bei sich schneidenden Strecken', () => {
    expect(
      segmentDistance({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 }),
    ).toBe(0);
  });

  it('misst parallele Strecken', () => {
    expect(
      segmentDistance({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 3 }, { x: 10, y: 3 }),
    ).toBeCloseTo(3, 9);
  });

  it('misst über die Endpunkte hinaus', () => {
    expect(
      segmentDistance({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 4, y: 0 }, { x: 5, y: 0 }),
    ).toBeCloseTo(3, 9);
  });
});
