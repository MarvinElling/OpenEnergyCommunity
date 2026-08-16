import { deg, lat, lon, metre } from '@oec/units';
import { describe, expect, it } from 'vitest';
import {
  beamShadingSeries,
  buildHorizon,
  DEFAULT_NEIGHBOUR_RADIUS_M,
  HORIZON_BINS,
  isSunVisible,
  type Obstacle,
  samplePoints,
} from '../src/horizon.ts';
import { HOURS_PER_YEAR } from '../src/tmy.ts';

const observer = { position: { x: 0, y: 0 }, heightM: metre(400) };

/** Rechteckiger Baukörper, Kanten achsparallel. */
const block = (
  cx: number,
  cy: number,
  width: number,
  depth: number,
  topHeight: number,
): Obstacle => ({
  outline: [
    { x: cx - width / 2, y: cy - depth / 2 },
    { x: cx + width / 2, y: cy - depth / 2 },
    { x: cx + width / 2, y: cy + depth / 2 },
    { x: cx - width / 2, y: cy + depth / 2 },
  ],
  topHeightM: metre(topHeight),
});

describe('buildHorizon', () => {
  it('ist ohne Hindernisse überall null', () => {
    const horizon = buildHorizon(observer, []);
    expect(horizon).toHaveLength(HORIZON_BINS);
    expect(Math.max(...horizon)).toBe(0);
  });

  it('rechnet den Winkel einer Wand von Hand nach', () => {
    // Wand 10 m südlich, 10 m über dem Beobachter -> atan(10/10) = 45°.
    const horizon = buildHorizon(observer, [block(0, -12, 40, 4, 410)]);
    // Die nächste Kante liegt bei y = -10.
    expect(horizon[180]).toBeCloseTo(45, 0);
  });

  it('ordnet die Richtung korrekt zu', () => {
    const sued = buildHorizon(observer, [block(0, -20, 30, 4, 420)]);
    expect(sued[180]).toBeGreaterThan(30);
    expect(sued[0]).toBe(0);

    const osten = buildHorizon(observer, [block(20, 0, 4, 30, 420)]);
    expect(osten[90]).toBeGreaterThan(30);
    expect(osten[270]).toBe(0);
  });

  it('ignoriert Gebäude, die nicht höher liegen als der Beobachter', () => {
    const horizon = buildHorizon(observer, [block(0, -10, 40, 4, 400)]);
    expect(Math.max(...horizon)).toBe(0);
  });

  it('ignoriert Gebäude jenseits des Suchradius', () => {
    const weit = buildHorizon(observer, [
      block(0, -(DEFAULT_NEIGHBOUR_RADIUS_M + 50), 40, 4, 500),
    ]);
    expect(Math.max(...weit)).toBe(0);
  });

  it('nimmt bei mehreren Hindernissen je Richtung das höchste', () => {
    const horizon = buildHorizon(observer, [
      block(0, -20, 30, 4, 410),
      block(0, -15, 30, 4, 430),
    ]);
    // Das nähere und höhere Gebäude bestimmt den Winkel.
    expect(horizon[180]).toBeGreaterThan(50);
  });

  it('liefert für ein weiter entferntes Gebäude einen flacheren Winkel', () => {
    const nah = buildHorizon(observer, [block(0, -12, 40, 4, 410)]);
    const fern = buildHorizon(observer, [block(0, -32, 40, 4, 410)]);
    expect(fern[180]).toBeLessThan(nah[180] ?? 0);
  });
});

describe('isSunVisible', () => {
  const horizon = new Float32Array(HORIZON_BINS);
  horizon[180] = 30;

  it('verdeckt die Sonne unterhalb des Horizontwinkels', () => {
    expect(isSunVisible(horizon, deg(20), deg(180))).toBe(false);
  });

  it('lässt die Sonne oberhalb durch', () => {
    expect(isSunVisible(horizon, deg(40), deg(180))).toBe(true);
  });

  it('lässt andere Richtungen unberührt', () => {
    expect(isSunVisible(horizon, deg(5), deg(90))).toBe(true);
  });

  it('meldet nachts keine Sicht', () => {
    expect(isSunVisible(horizon, deg(-3), deg(120))).toBe(false);
  });
});

describe('beamShadingSeries', () => {
  const latitude = lat(48.64);
  const longitude = lon(13.77);

  it('ist ohne Hindernisse tagsüber eins und nachts null', () => {
    const frei = beamShadingSeries([new Float32Array(HORIZON_BINS)], latitude, longitude);
    expect(frei).toHaveLength(HOURS_PER_YEAR);
    const tagsueber = [...frei].filter((f) => f > 0).length;
    // Rund die Hälfte des Jahres steht die Sonne über dem Horizont.
    expect(tagsueber).toBeGreaterThan(3800);
    expect(tagsueber).toBeLessThan(4800);
    expect(Math.max(...frei)).toBe(1);
  });

  it('mindert den Direktanteil, wenn ein Gebäude im Süden steht', () => {
    const horizon = buildHorizon(observer, [block(0, -12, 60, 6, 415)]);
    const verschattet = beamShadingSeries([horizon], latitude, longitude);
    const frei = beamShadingSeries([new Float32Array(HORIZON_BINS)], latitude, longitude);
    const summe = (a: Float32Array): number => [...a].reduce((x, y) => x + y, 0);
    expect(summe(verschattet)).toBeLessThan(summe(frei) * 0.75);
  });

  it('stört im Norden deutlich weniger als im Süden', () => {
    const summe = (a: Float32Array): number => [...a].reduce((x, y) => x + y, 0);
    const sued = summe(
      beamShadingSeries(
        [buildHorizon(observer, [block(0, -15, 60, 6, 420)])],
        latitude,
        longitude,
      ),
    );
    const nord = summe(
      beamShadingSeries(
        [buildHorizon(observer, [block(0, 15, 60, 6, 420)])],
        latitude,
        longitude,
      ),
    );
    expect(nord).toBeGreaterThan(sued);
  });

  it('ergibt bei mehreren Punkten Zwischenwerte statt eines Schalters', () => {
    const frei = new Float32Array(HORIZON_BINS);
    const dicht = buildHorizon(observer, [block(0, -8, 60, 6, 430)]);
    const gemischt = beamShadingSeries([frei, dicht], latitude, longitude);
    expect([...gemischt].some((f) => f > 0 && f < 1)).toBe(true);
  });

  it('gibt ohne Beobachtungspunkte keine Verschattung an', () => {
    const factors = beamShadingSeries([], latitude, longitude);
    expect([...factors].every((f) => f === 1)).toBe(true);
  });
});

describe('samplePoints', () => {
  const quadrat = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];

  it('beginnt mit dem Schwerpunkt', () => {
    const points = samplePoints(quadrat);
    expect(points[0]).toEqual({ x: 5, y: 5 });
  });

  it('hält alle Punkte innerhalb des Umrisses', () => {
    for (const p of samplePoints(quadrat)) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(10);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(10);
    }
  });

  it('überschreitet die Obergrenze nicht', () => {
    const viele = Array.from({ length: 50 }, (_, i) => ({
      x: Math.cos((i / 50) * 2 * Math.PI) * 10,
      y: Math.sin((i / 50) * 2 * Math.PI) * 10,
    }));
    expect(samplePoints(viele, 9).length).toBeLessThanOrEqual(9);
  });

  it('kommt mit einem leeren Umriss zurecht', () => {
    expect(samplePoints([])).toEqual([]);
  });
});
