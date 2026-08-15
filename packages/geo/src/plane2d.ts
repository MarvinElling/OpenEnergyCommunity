/**
 * Abbildung zwischen Grundriss und Dachebene.
 *
 * Module werden **in der Dachebene** verlegt, nicht im Grundriss. Ein Satteldach mit 30°
 * Neigung ist entlang der Falllinie um den Faktor 1/cos(30°) = 1,155 länger als sein
 * Grundriss. Wer im Grundriss packt, verliert rund 15% der Module — und wer
 * Randabstände im Grundriss misst, misst sie falsch.
 *
 * Die Abbildung braucht nur Grundriss, Neigung und Ausrichtung. Damit funktioniert sie
 * auch dann noch, wenn der Nutzer die Werte überschrieben hat und die ursprüngliche
 * 3D-Geometrie nicht mehr gilt.
 */

import type { Deg } from './units.ts';

/** Metrische Koordinate. Im Grundriss x = Ost, y = Nord (EPSG:25832). */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export interface PlaneFrame {
  /** Ausrichtung der Falllinie. `null` bei horizontaler Fläche. */
  readonly azimuth: Deg | null;
  readonly tilt: Deg;
}

const RAD = Math.PI / 180;

/**
 * Basisvektoren im Grundriss: `along` zeigt hangabwärts, `across` steht waagerecht
 * quer dazu. Bei horizontaler Fläche wird Nord als Bezug gewählt — die Richtung ist
 * dort beliebig, muss aber zwischen Hin- und Rückweg dieselbe sein.
 */
function basis(frame: PlaneFrame): { along: Vec2; across: Vec2; stretch: number } {
  const a = (frame.azimuth ?? 180) * RAD;
  const cosTilt = Math.cos(frame.tilt * RAD);
  return {
    along: { x: Math.sin(a), y: Math.cos(a) },
    across: { x: Math.cos(a), y: -Math.sin(a) },
    // Nahezu senkrechte Flächen sind durch die Prüfschranken ausgeschlossen; die
    // Untergrenze verhindert trotzdem eine Division nahe null.
    stretch: 1 / Math.max(cosTilt, 0.02),
  };
}

/**
 * Grundriss → Dachebene.
 *
 * Ergebnis: x quer zur Falllinie, y entlang der Falllinie (hangabwärts positiv).
 * Beide Achsen sind echte Meter **auf der Dachfläche**.
 */
export function footprintToPlane(points: readonly Vec2[], frame: PlaneFrame): Vec2[] {
  const { along, across, stretch } = basis(frame);
  return points.map((p) => ({
    x: p.x * across.x + p.y * across.y,
    y: (p.x * along.x + p.y * along.y) * stretch,
  }));
}

/** Dachebene → Grundriss. Kehrwert von {@link footprintToPlane}. */
export function planeToFootprint(points: readonly Vec2[], frame: PlaneFrame): Vec2[] {
  const { along, across, stretch } = basis(frame);
  return points.map((p) => {
    const s = p.y / stretch;
    return {
      x: p.x * across.x + s * along.x,
      y: p.x * across.y + s * along.y,
    };
  });
}

/** Fläche eines geschlossenen Rings über die Schnürsenkelformel. Immer positiv. */
export function polygonArea2D(ring: readonly Vec2[]): number {
  let twice = 0;
  let prev = ring.at(-1);
  if (prev === undefined) return 0;
  for (const cur of ring) {
    twice += prev.x * cur.y - cur.x * prev.y;
    prev = cur;
  }
  return Math.abs(twice) / 2;
}

export function boundingBox(ring: readonly Vec2[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of ring) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/** Punkt-in-Polygon über Strahlenschnitt. Randlage gilt als außen. */
export function pointInPolygon(point: Vec2, ring: readonly Vec2[]): boolean {
  let inside = false;
  let prev = ring.at(-1);
  if (prev === undefined) return false;
  for (const cur of ring) {
    const crosses = cur.y > point.y !== prev.y > point.y;
    if (crosses) {
      const x = ((prev.x - cur.x) * (point.y - cur.y)) / (prev.y - cur.y) + cur.x;
      if (point.x < x) inside = !inside;
    }
    prev = cur;
  }
  return inside;
}

/** Kleinster Abstand eines Punktes zu einer Strecke. */
export function pointSegmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

const orientation = (a: Vec2, b: Vec2, c: Vec2): number =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const d1 = orientation(c, d, a);
  const d2 = orientation(c, d, b);
  const d3 = orientation(a, b, c);
  const d4 = orientation(a, b, d);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

/** Kleinster Abstand zweier Strecken. Null, wenn sie sich schneiden. */
export function segmentDistance(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(
    pointSegmentDistance(a, c, d),
    pointSegmentDistance(b, c, d),
    pointSegmentDistance(c, a, b),
    pointSegmentDistance(d, a, b),
  );
}
