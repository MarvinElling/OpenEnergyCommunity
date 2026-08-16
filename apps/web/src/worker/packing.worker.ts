/**
 * Belegung, Verschattung und Ertrag im Hintergrund.
 *
 * Alles hier hängt nur von der Dachfläche ab, nicht von der Auswahl: einmal je Fläche
 * gerechnet, danach werden für die Kennzahlen nur noch die ausgewählten aufsummiert.
 * Auf dem Hauptthread stünde die Oberfläche dafür mehrere Sekunden.
 */

import { lonLatToUtm32, packRoofFromLonLat, type Vec2 } from '@oec/geo';
import {
  beamShadingSeries,
  buildHorizon,
  DEFAULT_NEIGHBOUR_RADIUS_M,
  decodeTmy,
  type Obstacle,
  samplePoints,
  scaleToMonthlyMeans,
  simulateYear,
  solarSeries,
  type TmyData,
} from '@oec/pv';
import { deg, kWhPerM2, metre } from '@oec/units';
import * as Comlink from 'comlink';

export interface PackRequest {
  readonly id: string;
  readonly ring: readonly (readonly [number, number])[];
  readonly tiltDeg: number;
  readonly azimuthDeg: number | null;
  /** Traufhöhe über Normalnull. */
  readonly minHeightM: number;
  /** Firsthöhe über Normalnull. */
  readonly maxHeightM: number;
  /** Kennung des Gebäudes — die eigenen Flächen verschatten sich nicht gegenseitig. */
  readonly buildingId: string;
}

export interface PackResult {
  readonly id: string;
  readonly count: number;
  readonly capacityKWp: number;
  readonly utilisation: number;
  readonly mounting: 'parallel' | 'elevated';
  readonly orientation: 'portrait' | 'landscape';
  readonly modules: readonly (readonly [number, number])[][];
  /** Jahresertrag der belegten Module, kWh. */
  readonly annualKWh: number;
  /** Spezifischer Ertrag, kWh je kWp. */
  readonly specificYield: number;
  /** Monatsertrag, kWh. */
  readonly monthlyKWh: readonly number[];
  /** Ertragsverlust durch Nachbargebäude, Anteil 0…1. */
  readonly shadingLoss: number;
  /**
   * Stündlicher Ertrag dieser Fläche in kWh.
   *
   * Wird mitgegeben, damit der Hauptthread die Energieflüsse bei jeder Änderung von
   * Auswahl, Verbrauch oder Speichergröße neu rechnen kann — das dauert dort wenige
   * Millisekunden und bleibt damit am Regler unmittelbar.
   */
  readonly hourlyKWh: Float32Array;
}

interface PreparedPlane {
  readonly request: PackRequest;
  readonly outline: Vec2[];
  readonly centroid: Vec2;
}

function toMetric(ring: readonly (readonly [number, number])[]): Vec2[] {
  const points = ring.map((p) => {
    const { east, north } = lonLatToUtm32(p[0], p[1]);
    return { x: east, y: north };
  });
  const first = points[0];
  const last = points.at(-1);
  if (
    points.length > 1 &&
    first !== undefined &&
    last !== undefined &&
    first.x === last.x &&
    first.y === last.y
  ) {
    points.pop();
  }
  return points;
}

const centroidOf = (points: readonly Vec2[]): Vec2 => {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  const n = Math.max(1, points.length);
  return { x: x / n, y: y / n };
};

let cachedTmy: TmyData | null = null;

async function loadTmy(baseUrl: string): Promise<TmyData> {
  if (cachedTmy !== null) return cachedTmy;
  const [binary, means] = await Promise.all([
    fetch(`${baseUrl}tmy.bin`).then(async (r) => {
      if (!r.ok) throw new Error(`Einstrahlungsdaten fehlen (HTTP ${r.status})`);
      return new Uint8Array(await r.arrayBuffer());
    }),
    fetch(`${baseUrl}monatsmittel.json`).then(async (r) => {
      if (!r.ok) throw new Error(`Monatsmittel fehlen (HTTP ${r.status})`);
      return (await r.json()) as { monthlyGhiKWh: number[] };
    }),
  ]);
  // Referenzjahr auf langjährige Monatsmittel ziehen — ohne diesen Schritt wäre der
  // Monatsgang irreführend, siehe packages/pv/src/tmy.ts.
  cachedTmy = scaleToMonthlyMeans(decodeTmy(binary), means.monthlyGhiKWh.map(kWhPerM2));
  return cachedTmy;
}

const api = {
  async packAll(
    requests: readonly PackRequest[],
    baseUrl: string,
    onProgress?: (done: number, total: number) => void,
  ): Promise<PackResult[]> {
    const tmy = await loadTmy(baseUrl);
    // Der Sonnenstand hängt nur vom Ort ab — einmal für alle Flächen.
    const sun = solarSeries(tmy.lat, tmy.lon);

    const prepared: PreparedPlane[] = requests.map((request) => {
      const outline = toMetric(request.ring);
      return { request, outline, centroid: centroidOf(outline) };
    });

    const results: PackResult[] = [];
    for (const plane of prepared) {
      const { request } = plane;

      const packed = packRoofFromLonLat({
        ring: request.ring,
        tilt: deg(request.tiltDeg),
        azimuth: request.azimuthDeg === null ? null : deg(request.azimuthDeg),
      });

      // Nachbargebäude als Baukörper bis Firsthöhe. Flächen desselben Gebäudes bleiben
      // außen vor: ihre gegenseitige Lage steckt bereits in Neigung und Ausrichtung.
      const obstacles: Obstacle[] = [];
      for (const other of prepared) {
        if (other.request.buildingId === request.buildingId) continue;
        const distance = Math.hypot(
          other.centroid.x - plane.centroid.x,
          other.centroid.y - plane.centroid.y,
        );
        if (distance > DEFAULT_NEIGHBOUR_RADIUS_M) continue;
        obstacles.push({
          outline: other.outline,
          topHeightM: metre(other.request.maxHeightM),
        });
      }

      const observerHeight = (request.minHeightM + request.maxHeightM) / 2;
      const horizons = samplePoints(plane.outline).map((position) =>
        buildHorizon({ position, heightM: metre(observerHeight) }, obstacles),
      );
      const shading = beamShadingSeries(horizons, tmy.lat, tmy.lon, sun);

      const surface = {
        tiltDeg: deg(request.tiltDeg),
        azimuthDeg: deg(request.azimuthDeg ?? 180),
      };
      const shaded = simulateYear(tmy, surface, { sun, beamShading: shading });

      results.push({
        id: request.id,
        count: packed.count,
        capacityKWp: packed.capacity,
        utilisation: packed.utilisation,
        mounting: packed.mounting,
        orientation: packed.orientation,
        modules: packed.modulesLonLat,
        annualKWh: shaded.specificYieldKWhPerKWp * packed.capacity,
        specificYield: shaded.specificYieldKWhPerKWp,
        monthlyKWh: shaded.monthlyKWhPerKWp.map((m) => m * packed.capacity),
        hourlyKWh: Float32Array.from(shaded.hourlyKWhPerKWp, (v) => v * packed.capacity),
        shadingLoss:
          shaded.unshadedYieldKWhPerKWp > 0
            ? 1 - shaded.specificYieldKWhPerKWp / shaded.unshadedYieldKWhPerKWp
            : 0,
      });

      if (onProgress !== undefined && results.length % 5 === 0) {
        onProgress(results.length, requests.length);
      }
    }
    return results;
  },
};

export type PackingApi = typeof api;

Comlink.expose(api);
