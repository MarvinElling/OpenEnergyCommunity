/**
 * Modulbelegung im Hintergrund.
 *
 * Die Belegung einer Kachel dauert rund eine Sekunde — auf dem Hauptthread stünde die
 * Oberfläche so lange. Sie hängt außerdem **nicht** von der Auswahl ab: einmal je
 * Dachfläche gerechnet, danach wird für die Kennzahlen nur noch aufsummiert.
 */

import { deg, packRoofFromLonLat } from '@oec/geo';
import * as Comlink from 'comlink';

export interface PackRequest {
  readonly id: string;
  readonly ring: readonly (readonly [number, number])[];
  readonly tiltDeg: number;
  readonly azimuthDeg: number | null;
}

export interface PackResult {
  readonly id: string;
  readonly count: number;
  readonly capacityKWp: number;
  readonly utilisation: number;
  readonly mounting: 'parallel' | 'elevated';
  readonly orientation: 'portrait' | 'landscape';
  readonly modules: readonly (readonly [number, number])[][];
}

const api = {
  packAll(
    requests: readonly PackRequest[],
    onProgress?: (done: number, total: number) => void,
  ): PackResult[] {
    const results: PackResult[] = [];
    for (const request of requests) {
      const packed = packRoofFromLonLat({
        ring: request.ring,
        tilt: deg(request.tiltDeg),
        azimuth: request.azimuthDeg === null ? null : deg(request.azimuthDeg),
      });
      results.push({
        id: request.id,
        count: packed.count,
        capacityKWp: packed.capacity,
        utilisation: packed.utilisation,
        mounting: packed.mounting,
        orientation: packed.orientation,
        modules: packed.modulesLonLat,
      });
      if (onProgress !== undefined && results.length % 10 === 0) {
        onProgress(results.length, requests.length);
      }
    }
    return results;
  },
};

export type PackingApi = typeof api;

Comlink.expose(api);
