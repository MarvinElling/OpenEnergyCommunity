/**
 * GeoJSON-Ausgabe geprüfter Dachebenen — als Sichtprüfung, nicht als Auslieferformat.
 *
 * Das Auslieferformat wird PMTiles. GeoJSON bleibt daneben dauerhaft nützlich, weil man
 * eine Kachel damit ohne eigenes Werkzeug ansehen kann: Datei auf geojson.io ziehen und
 * die Dachflächen liegen an ihrem Platz. Wenn die Pipeline einen Fehler hat, sieht man
 * ihn hier in Sekunden statt ihn aus Zahlen zu erschließen.
 *
 * Geschrieben wird strömend. Eine große Kachel enthält zehntausende Flächen; nichts
 * davon soll vollständig im Speicher liegen.
 */

import type { Writable } from 'node:stream';
import {
  type AspectRating,
  aspectRating,
  compassLabel,
  deg,
  utm32ToLonLat,
} from '@oec/geo';
import type { ExtractedPlane } from './extract.ts';

/** Ausgabegenauigkeit der Koordinaten: sieben Nachkommastellen ≈ 1 cm. */
const COORD_DECIMALS = 7;

const ROOF_TYPE_NAMES: Readonly<Record<string, string>> = {
  '1000': 'Flachdach',
  '2100': 'Pultdach',
  '2200': 'Versetztes Pultdach',
  '3100': 'Satteldach',
  '3200': 'Walmdach',
  '3300': 'Krüppelwalmdach',
  '3400': 'Mansarddach',
  '3500': 'Zeltdach',
  '3600': 'Kegeldach',
  '3700': 'Kuppeldach',
};

/**
 * Farben zur Eignungsklasse aus `@oec/geo`. Bernstein steht projektweit für Erzeugung
 * (siehe Skill `design-system`), deshalb die Abstufung von warm für südnahe zu kühl für
 * nordnahe Ausrichtungen. Orientierungshilfe, **keine Ertragsaussage**.
 */
const ASPECT_COLOURS: Readonly<Record<AspectRating, string>> = {
  best: '#d97706',
  good: '#ca8a04',
  fair: '#78716c',
  poor: '#57534e',
};

const round = (value: number): number => Number(value.toFixed(COORD_DECIMALS));

/**
 * Ring nach GeoJSON: geschlossen und gegen den Uhrzeigersinn.
 * RFC 7946 schreibt für äußere Ringe die Rechte-Hand-Regel vor.
 */
function ringToCoordinates(plane: ExtractedPlane): number[][] {
  const points = plane.ringUtm.map((p) => {
    const { lon, lat } = utm32ToLonLat(p.x, p.y);
    return [round(lon), round(lat)] as [number, number];
  });

  // Doppelten Schlusspunkt entfernen, Umlaufsinn prüfen, dann sauber schließen.
  const first = points[0];
  const last = points.at(-1);
  if (
    first !== undefined &&
    last !== undefined &&
    first[0] === last[0] &&
    first[1] === last[1]
  ) {
    points.pop();
  }

  let twiceArea = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (a === undefined || b === undefined) continue;
    twiceArea += a[0] * b[1] - b[0] * a[1];
  }
  if (twiceArea < 0) points.reverse();

  const head = points[0];
  if (head !== undefined) points.push([head[0], head[1]]);
  return points;
}

export function planeToFeature(plane: ExtractedPlane): unknown {
  const rating = aspectRating(
    plane.azimuthDeg === null ? null : deg(plane.azimuthDeg),
    deg(plane.tiltDeg),
  );
  const colour = ASPECT_COLOURS[rating];
  return {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [ringToCoordinates(plane)] },
    properties: {
      gebaeude: plane.buildingId,
      flaeche: plane.surfaceId,
      dachform:
        plane.roofType === null
          ? null
          : (ROOF_TYPE_NAMES[plane.roofType] ?? plane.roofType),
      neigung_grad: Number(plane.tiltDeg.toFixed(1)),
      azimut_grad: plane.azimuthDeg === null ? null : Number(plane.azimuthDeg.toFixed(1)),
      ausrichtung:
        plane.azimuthDeg === null ? 'horizontal' : compassLabel(deg(plane.azimuthDeg)),
      eignung: rating,
      flaeche_m2: Number(plane.areaM2.toFixed(1)),
      grundriss_m2: Number(plane.footprintAreaM2.toFixed(1)),
      traufhoehe_m: Number(plane.minHeightM.toFixed(2)),
      firsthoehe_m: Number(plane.maxHeightM.toFixed(2)),
      grundrissaktualitaet: plane.surveyDate,
      gemeindeschluessel: plane.municipalityKey,
      // simplestyle-spec — geojson.io und viele andere Werkzeuge werten das aus.
      fill: colour,
      'fill-opacity': 0.65,
      stroke: '#1c1917',
      'stroke-width': 0.5,
    },
  };
}

export interface GeoJsonWriter {
  add(plane: ExtractedPlane): void;
  close(): Promise<number>;
}

export function createGeoJsonWriter(out: Writable, attribution: string): GeoJsonWriter {
  let count = 0;
  out.write(
    '{"type":"FeatureCollection",' +
      `"attribution":${JSON.stringify(attribution)},` +
      '"features":[',
  );

  return {
    add(plane: ExtractedPlane): void {
      out.write((count === 0 ? '' : ',\n') + JSON.stringify(planeToFeature(plane)));
      count += 1;
    },
    close(): Promise<number> {
      return new Promise((resolve, reject) => {
        out.on('error', reject);
        out.end(']}\n', () => {
          resolve(count);
        });
      });
    },
  };
}
