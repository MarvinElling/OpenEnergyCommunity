import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../src/geometry.ts';
import {
  AREA_CROSSCHECK_TOLERANCE,
  compassLabel,
  crossCheckArea,
  MAX_TILT_DEG,
  roofPlaneFromRing,
} from '../src/roof.ts';
import { deg, squareMetre } from '../src/units.ts';

const satteldachSued: Vec3[] = [
  { x: 0, y: 0, z: 0 },
  { x: 10, y: 0, z: 0 },
  { x: 10, y: 10, z: 10 },
  { x: 0, y: 10, z: 10 },
];

describe('roofPlaneFromRing', () => {
  it('wertet ein gültiges Dach vollständig aus', () => {
    const result = roofPlaneFromRing(satteldachSued);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plane.tilt).toBeCloseTo(45, 9);
    expect(result.plane.azimuth).toBeCloseTo(180, 9);
    expect(result.plane.area).toBeCloseTo(141.421, 3);
    expect(result.plane.footprintArea).toBeCloseTo(100, 9);
  });

  it('lehnt zu wenige Punkte ab, statt sie zu ergänzen', () => {
    const result = roofPlaneFromRing([
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
    ]);
    expect(result).toMatchObject({ ok: false, reason: 'zu-wenige-punkte' });
  });

  it('lehnt kollineare Punkte als entartet ab', () => {
    const result = roofPlaneFromRing([
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 1, z: 1 },
      { x: 2, y: 2, z: 2 },
    ]);
    expect(result).toMatchObject({ ok: false, reason: 'entartete-geometrie' });
  });

  it('lehnt Splitterflächen ab', () => {
    const result = roofPlaneFromRing([
      { x: 0, y: 0, z: 0 },
      { x: 0.1, y: 0, z: 0 },
      { x: 0.1, y: 0.1, z: 0 },
      { x: 0, y: 0.1, z: 0 },
    ]);
    expect(result).toMatchObject({ ok: false, reason: 'flaeche-zu-klein' });
  });

  it('lehnt senkrechte Flächen ab — das sind als Dach klassifizierte Wände', () => {
    const wand: Vec3[] = [
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
      { x: 10, y: 0, z: 10 },
      { x: 0, y: 0, z: 10 },
    ];
    const result = roofPlaneFromRing(wand);
    expect(result).toMatchObject({ ok: false, reason: 'neigung-ausserhalb-bereich' });
  });

  it('akzeptiert knapp unterhalb der Obergrenze', () => {
    const t = ((MAX_TILT_DEG - 1) * Math.PI) / 180;
    const ring: Vec3[] = [
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
      { x: 10, y: Math.cos(t) * 10, z: Math.sin(t) * 10 },
      { x: 0, y: Math.cos(t) * 10, z: Math.sin(t) * 10 },
    ];
    expect(roofPlaneFromRing(ring).ok).toBe(true);
  });

  it('gibt bei einer horizontalen Fläche null als Ausrichtung', () => {
    const flach: Vec3[] = [
      { x: 0, y: 0, z: 3 },
      { x: 10, y: 0, z: 3 },
      { x: 10, y: 10, z: 3 },
      { x: 0, y: 10, z: 3 },
    ];
    const result = roofPlaneFromRing(flach);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plane.azimuth).toBeNull();
  });
});

describe('crossCheckArea', () => {
  it('bestätigt Übereinstimmung innerhalb der Toleranz', () => {
    expect(crossCheckArea(squareMetre(100), 100.5).agrees).toBe(true);
  });

  it('meldet Abweichung oberhalb der Toleranz', () => {
    const check = crossCheckArea(squareMetre(100), 90);
    expect(check.agrees).toBe(false);
    expect(check.relativeDeviation).toBeGreaterThan(AREA_CROSSCHECK_TOLERANCE);
  });

  it('behandelt einen gelieferten Wert von null als Abweichung, nicht als Treffer', () => {
    expect(crossCheckArea(squareMetre(100), 0).agrees).toBe(false);
  });
});

describe('compassLabel', () => {
  it('benennt horizontale Flächen als solche', () => {
    expect(compassLabel(null)).toBe('horizontal');
  });

  it.each([
    [0, 'N'],
    [45, 'NO'],
    [90, 'O'],
    [180, 'S'],
    [200, 'S'],
    [225, 'SW'],
    [359, 'N'],
  ])('ordnet %i° der Richtung %s zu', (azimuth, expected) => {
    expect(compassLabel(deg(azimuth))).toBe(expected);
  });
});
