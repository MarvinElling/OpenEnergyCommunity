/**
 * Dachfläche als geprüftes Domänenobjekt.
 *
 * Die Prüfungen setzen die Validierungsschranken der Skill `geodata-pipeline` um. Sie
 * verwerfen nichts stillschweigend und ersetzen nichts durch Standardwerte: ein
 * abgelehntes Polygon trägt seinen Grund, damit die Pipeline zählen und melden kann.
 */

import {
  area3D,
  azimuthFromNormal,
  newellNormal,
  projectedArea,
  tiltFromNormal,
  type Vec3,
  vectorLength,
} from './geometry.ts';
import type { Deg, SquareMetre } from './units.ts';

/**
 * Obergrenze der Neigung. Was steiler ist, ist keine nutzbare Dachfläche, sondern eine
 * als Dach klassifizierte Wand — in den Quelldaten ein bekannter Fehlerfall.
 */
export const MAX_TILT_DEG = 89;

/** Kleinstes Polygon, das noch als Dachfläche zählt. */
export const MIN_AREA_M2 = 0.5;

export interface RoofPlane {
  /** Neigung gegen die Horizontale, [0, MAX_TILT_DEG]. */
  readonly tilt: Deg;
  /** Ausrichtung, `null` bei horizontaler Fläche. */
  readonly azimuth: Deg | null;
  /** Echte Fläche der geneigten Ebene. */
  readonly area: SquareMetre;
  /** Auf die Horizontale projizierter Grundriss. */
  readonly footprintArea: SquareMetre;
}

export type RejectionReason =
  | 'zu-wenige-punkte'
  | 'entartete-geometrie'
  | 'flaeche-zu-klein'
  | 'neigung-ausserhalb-bereich';

export type RoofPlaneResult =
  | { readonly ok: true; readonly plane: RoofPlane }
  | { readonly ok: false; readonly reason: RejectionReason; readonly detail: string };

/**
 * Wertet einen Polygonring zu einer geprüften Dachfläche aus.
 *
 * Neigung und Azimut kommen ausschließlich aus der Geometrie. Die in den bayerischen
 * Quelldaten mitgelieferten Attribute `Dachneigung` und `Dachorientierung` weichen in
 * 98% der Fälle um mehr als 5° ab und dürfen nicht verwendet werden — siehe Skill
 * `geodata-pipeline`.
 */
export function roofPlaneFromRing(ring: readonly Vec3[]): RoofPlaneResult {
  if (ring.length < 3) {
    return { ok: false, reason: 'zu-wenige-punkte', detail: `${ring.length} Punkte` };
  }

  const normal = newellNormal(ring);
  if (vectorLength(normal) === 0) {
    return {
      ok: false,
      reason: 'entartete-geometrie',
      detail: 'Normalenvektor hat die Länge null (kollineare oder doppelte Punkte)',
    };
  }

  const area = area3D(ring);
  if (area < MIN_AREA_M2) {
    return {
      ok: false,
      reason: 'flaeche-zu-klein',
      detail: `${area.toFixed(3)} m² < ${MIN_AREA_M2} m²`,
    };
  }

  const tilt = tiltFromNormal(normal);
  if (tilt > MAX_TILT_DEG) {
    return {
      ok: false,
      reason: 'neigung-ausserhalb-bereich',
      detail: `${tilt.toFixed(1)}° > ${MAX_TILT_DEG}° — vermutlich eine Wandfläche`,
    };
  }

  return {
    ok: true,
    plane: {
      tilt,
      azimuth: azimuthFromNormal(normal),
      area,
      footprintArea: projectedArea(ring),
    },
  };
}

/**
 * Höchstzulässige relative Abweichung zwischen berechneter und gelieferter Fläche.
 *
 * Das Attribut `Flaeche` der bayerischen Daten ist die echte 3D-Fläche der geneigten
 * Ebene, nicht der Grundriss — gemessen an 224 Schrägdächern mit 0,02% Abweichung
 * gegenüber 11,55% zur Projektion. Es taugt damit als unabhängige Gegenprobe zur
 * eigenen Rechnung.
 */
export const AREA_CROSSCHECK_TOLERANCE = 0.02;

export interface AreaCrossCheck {
  readonly agrees: boolean;
  readonly relativeDeviation: number;
}

export function crossCheckArea(
  computed: SquareMetre,
  supplied: number,
): AreaCrossCheck {
  if (supplied <= 0) {
    return { agrees: false, relativeDeviation: Number.POSITIVE_INFINITY };
  }
  const relativeDeviation = Math.abs(computed - supplied) / supplied;
  return {
    agrees: relativeDeviation <= AREA_CROSSCHECK_TOLERANCE,
    relativeDeviation,
  };
}

/**
 * Grobe Eignungsklasse nach Ausrichtung.
 *
 * ⚠️ Reine Orientierungshilfe für die Darstellung, **keine Ertragsaussage**. Der Ertrag
 * folgt aus der Simulation und hängt zusätzlich von Neigung, Verschattung und Standort
 * ab. Eine nach Norden geneigte Fläche kann bei geringer Neigung durchaus tragfähig
 * sein — deshalb wird hier nichts ausgeschlossen, nur eingeordnet.
 *
 * Einzige Stelle, an der diese Klassifikation definiert ist: Karte, Liste und
 * GeoJSON-Ausgabe leiten ihre Farben daraus ab.
 */
export type AspectRating = 'best' | 'good' | 'fair' | 'poor';

export function aspectRating(azimuth: Deg | null, tilt: Deg): AspectRating {
  // Flachdächer werden aufgeständert und nach Süden ausgerichtet — die Dachausrichtung
  // spielt dort keine Rolle.
  if (azimuth === null || tilt < 5) return 'best';
  const offSouth = Math.abs(((azimuth - 180 + 180) % 360) - 180);
  if (offSouth <= 45) return 'best';
  if (offSouth <= 90) return 'good';
  if (offSouth <= 135) return 'fair';
  return 'poor';
}

/** Himmelsrichtung als Text, für Anzeige und Protokolle. */
export function compassLabel(azimuth: Deg | null): string {
  if (azimuth === null) return 'horizontal';
  const points = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'] as const;
  const index = Math.round(azimuth / 45) % 8;
  return points[index] ?? 'N';
}
