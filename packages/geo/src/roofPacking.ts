/**
 * Belegung einer Dachfläche, die als geographischer Grundriss vorliegt.
 *
 * Verbindet die drei Schritte: Grundriss nach UTM, UTM in die Dachebene, dort belegen —
 * und die fertigen Module denselben Weg zurück. Die Rechnung braucht nur Grundriss,
 * Neigung und Ausrichtung; sie gilt damit unverändert weiter, wenn der Nutzer Neigung
 * oder Ausrichtung überschreibt.
 */

import { lonLatToUtm32, utm32ToLonLat } from './crs.ts';
import {
  DEFAULT_PACKING_OPTIONS,
  type PackingOptions,
  type PackingResult,
  packRoofPlane,
} from './packing.ts';
import { footprintToPlane, planeToFootprint, type Vec2 } from './plane2d.ts';
import type { Deg } from './units.ts';

/** Ringpunkt als [Länge, Breite] — die Reihenfolge von GeoJSON. */
export type LonLatPoint = readonly [number, number];

export interface RoofPackingInput {
  readonly ring: readonly LonLatPoint[];
  readonly tilt: Deg;
  readonly azimuth: Deg | null;
}

export interface RoofPackingOutput extends PackingResult {
  /** Die platzierten Module als geschlossene Ringe in [Länge, Breite]. */
  readonly modulesLonLat: readonly LonLatPoint[][];
}

export function packRoofFromLonLat(
  input: RoofPackingInput,
  options: PackingOptions = DEFAULT_PACKING_OPTIONS,
): RoofPackingOutput {
  const frame = { azimuth: input.azimuth, tilt: input.tilt };

  // Geschlossenen Ring entdoppeln — der Wiederholungspunkt stört die Flächenrechnung
  // nicht, aber er kostet bei jedem Kandidatentest eine entartete Kante.
  const points = [...input.ring];
  const first = points[0];
  const last = points.at(-1);
  if (
    points.length > 1 &&
    first !== undefined &&
    last !== undefined &&
    first[0] === last[0] &&
    first[1] === last[1]
  ) {
    points.pop();
  }

  const footprint: Vec2[] = points.map((p) => {
    const { east, north } = lonLatToUtm32(p[0], p[1]);
    return { x: east, y: north };
  });

  const planeRing = footprintToPlane(footprint, frame);
  const result = packRoofPlane(planeRing, frame, options);

  const modulesLonLat = result.modules.map((module) => {
    const back = planeToFootprint([...module], frame);
    const ring: LonLatPoint[] = back.map((p) => {
      const { lon, lat } = utm32ToLonLat(p.x, p.y);
      return [lon, lat] as const;
    });
    const head = ring[0];
    if (head !== undefined) ring.push(head);
    return ring;
  });

  return { ...result, modulesLonLat };
}
