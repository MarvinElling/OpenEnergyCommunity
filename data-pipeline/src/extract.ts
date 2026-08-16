/**
 * Auswertung roher CityGML-Dachflächen zu geprüften Dachebenen.
 *
 * Neigung und Azimut kommen ausschließlich aus der Geometrie. Die mitgelieferten
 * Attribute `Dachneigung` und `Dachorientierung` werden **nicht verwendet**, sondern nur
 * gegengemessen — der Bericht führt die Abweichung mit, damit der Befund bei jedem Lauf
 * neu belegt wird statt als Behauptung in der Dokumentation zu altern.
 *
 * Der Speicherbedarf ist von der Kachelgröße unabhängig: Verteilungen werden als
 * Histogramme geführt, nicht als Wertelisten.
 */

import {
  crossCheckArea,
  type RejectionReason,
  roofPlaneFromRing,
  squareMetre,
  type Vec3,
} from '@oec/geo';
import type { RawRoofSurface } from './citygml.ts';

/** Ab dieser Abweichung gilt ein geliefertes Winkelattribut als widersprüchlich. */
export const SUPPLIED_TILT_TOLERANCE_DEG = 5;

export interface ExtractedPlane {
  readonly buildingId: string;
  readonly surfaceId: string;
  readonly roofType: string | null;
  /** Aktualitätsdatum des Grundrisses, gehört bis in die Oberfläche. */
  readonly surveyDate: string | null;
  readonly municipalityKey: string | null;
  readonly tiltDeg: number;
  readonly azimuthDeg: number | null;
  readonly areaM2: number;
  readonly footprintAreaM2: number;
  readonly minHeightM: number;
  readonly maxHeightM: number;
  /**
   * Der Quellring in UTM. Wird durchgereicht, nicht gesammelt — der Verbraucher
   * verwertet ihn sofort und verwirft ihn, damit der Speicherbedarf unabhängig von
   * der Kachelgröße bleibt.
   */
  readonly ringUtm: readonly Vec3[];
}

export interface ExtractionReport {
  readonly roofSurfaces: number;
  readonly planesAccepted: number;
  readonly planesRejected: number;
  readonly rejectionsByReason: Readonly<Record<string, number>>;
  readonly interiorRings: number;
  readonly multiPolygonSurfaces: number;

  readonly areaChecked: number;
  readonly areaCheckFailed: number;
  readonly areaMeanRelativeDeviation: number;

  readonly suppliedTiltChecked: number;
  readonly suppliedTiltDeviating: number;
  readonly suppliedTiltDeviatingShare: number;

  readonly flatPlanes: number;
  readonly pitchedPlanes: number;
  readonly pitchedTiltMedianDeg: number | null;
  readonly totalAreaM2: number;
  readonly roofTypes: Readonly<Record<string, number>>;
}

const optional = (map: ReadonlyMap<string, string>, key: string): string | null => {
  const value = map.get(key);
  return value === undefined || value === '' ? null : value;
};

export interface Extractor {
  add(raw: RawRoofSurface): readonly ExtractedPlane[];
  report(): ExtractionReport;
}

export function createExtractor(): Extractor {
  let roofSurfaces = 0;
  let planesAccepted = 0;
  let planesRejected = 0;
  let interiorRings = 0;
  let multiPolygonSurfaces = 0;
  const rejectionsByReason: Record<string, number> = {};

  let areaChecked = 0;
  let areaCheckFailed = 0;
  let areaDeviationSum = 0;

  let suppliedTiltChecked = 0;
  let suppliedTiltDeviating = 0;

  let flatPlanes = 0;
  let totalAreaM2 = 0;
  const roofTypes: Record<string, number> = {};
  // Histogramm statt Werteliste: konstanter Speicher auch über 141 GB Eingangsdaten.
  const tiltHistogram = new Uint32Array(91);

  const reject = (reason: RejectionReason | 'keine-geometrie'): void => {
    planesRejected += 1;
    rejectionsByReason[reason] = (rejectionsByReason[reason] ?? 0) + 1;
  };

  return {
    add(raw: RawRoofSurface): readonly ExtractedPlane[] {
      roofSurfaces += 1;
      interiorRings += raw.interiorRingCount;
      if (raw.exteriorRings.length > 1) multiPolygonSurfaces += 1;

      const type = raw.roofType ?? 'unbekannt';
      roofTypes[type] = (roofTypes[type] ?? 0) + 1;

      if (raw.exteriorRings.length === 0) {
        reject('keine-geometrie');
        return [];
      }

      const surveyDate = optional(raw.buildingAttributes, 'Grundrissaktualitaet');
      const municipalityKey = optional(raw.buildingAttributes, 'Gemeindeschluessel');

      const planes: ExtractedPlane[] = [];
      let computedAreaSum = 0;

      for (const ring of raw.exteriorRings) {
        const result = roofPlaneFromRing(ring);
        if (!result.ok) {
          reject(result.reason);
          continue;
        }

        const { tilt, azimuth, area, footprintArea } = result.plane;
        computedAreaSum += area;
        planesAccepted += 1;
        totalAreaM2 += area;

        const bucket = Math.min(90, Math.max(0, Math.round(tilt)));
        tiltHistogram[bucket] = (tiltHistogram[bucket] ?? 0) + 1;
        if (azimuth === null) flatPlanes += 1;

        let minHeightM = Number.POSITIVE_INFINITY;
        let maxHeightM = Number.NEGATIVE_INFINITY;
        for (const point of ring) {
          if (point.z < minHeightM) minHeightM = point.z;
          if (point.z > maxHeightM) maxHeightM = point.z;
        }

        planes.push({
          buildingId: raw.buildingId,
          surfaceId: raw.surfaceId,
          roofType: raw.roofType,
          surveyDate,
          municipalityKey,
          tiltDeg: tilt,
          azimuthDeg: azimuth,
          areaM2: area,
          footprintAreaM2: footprintArea,
          minHeightM,
          maxHeightM,
          ringUtm: ring,
        });

        // Gegenprobe gegen das gelieferte Winkelattribut — nur zur Messung.
        const suppliedTilt = raw.surfaceAttributes.get('Dachneigung');
        if (suppliedTilt !== undefined) {
          const value = Number(suppliedTilt);
          if (Number.isFinite(value)) {
            suppliedTiltChecked += 1;
            if (Math.abs(value - tilt) > SUPPLIED_TILT_TOLERANCE_DEG) {
              suppliedTiltDeviating += 1;
            }
          }
        }
      }

      // Gegenprobe der Fläche gegen das Attribut, das sich als zuverlässig erwiesen hat.
      const suppliedArea = raw.surfaceAttributes.get('Flaeche');
      if (suppliedArea !== undefined && computedAreaSum > 0) {
        const value = Number(suppliedArea);
        if (Number.isFinite(value) && value > 0) {
          const check = crossCheckArea(squareMetre(computedAreaSum), value);
          areaChecked += 1;
          areaDeviationSum += check.relativeDeviation;
          if (!check.agrees) areaCheckFailed += 1;
        }
      }

      return planes;
    },

    report(): ExtractionReport {
      const pitchedPlanes = planesAccepted - flatPlanes;

      let pitchedTiltMedianDeg: number | null = null;
      // Median aus dem Histogramm, Flachdächer (Bucket 0…2) ausgenommen.
      let pitchedTotal = 0;
      for (let i = 3; i < tiltHistogram.length; i++)
        pitchedTotal += tiltHistogram[i] ?? 0;
      if (pitchedTotal > 0) {
        let seen = 0;
        for (let i = 3; i < tiltHistogram.length; i++) {
          seen += tiltHistogram[i] ?? 0;
          if (seen >= pitchedTotal / 2) {
            pitchedTiltMedianDeg = i;
            break;
          }
        }
      }

      return {
        roofSurfaces,
        planesAccepted,
        planesRejected,
        rejectionsByReason,
        interiorRings,
        multiPolygonSurfaces,
        areaChecked,
        areaCheckFailed,
        areaMeanRelativeDeviation: areaChecked === 0 ? 0 : areaDeviationSum / areaChecked,
        suppliedTiltChecked,
        suppliedTiltDeviating,
        suppliedTiltDeviatingShare:
          suppliedTiltChecked === 0 ? 0 : suppliedTiltDeviating / suppliedTiltChecked,
        flatPlanes,
        pitchedPlanes,
        pitchedTiltMedianDeg,
        totalAreaM2,
        roofTypes,
      };
    },
  };
}

/**
 * Plausibilitätsschranken für einen abgeschlossenen Lauf.
 *
 * Sie prüfen nicht einzelne Flächen, sondern die Verteilung — ein Parserfehler zeigt
 * sich zuverlässiger im Median als im Einzelwert. Verletzungen sind ein Abbruchgrund,
 * kein Anlass zur Korrektur.
 */
export function validateReport(report: ExtractionReport): readonly string[] {
  const problems: string[] = [];

  if (report.planesAccepted === 0) {
    problems.push(
      'Keine einzige gültige Dachfläche — vermutlich Parser- oder Formatfehler',
    );
  }

  const median = report.pitchedTiltMedianDeg;
  if (median !== null && (median < 15 || median > 50)) {
    problems.push(
      `Median der Schrägdachneigung ${median}° liegt außerhalb von 15–50° — ` +
        'das ist keine ungewöhnliche Architektur, sondern ein Auswertungsfehler',
    );
  }

  if (report.areaChecked > 0) {
    const failShare = report.areaCheckFailed / report.areaChecked;
    if (failShare > 0.01) {
      problems.push(
        `${(failShare * 100).toFixed(1)}% der Flächen weichen vom Attribut 'Flaeche' ab — ` +
          'die eigene Flächenrechnung stimmt nicht mehr mit der Quelle überein',
      );
    }
  }

  if (report.planesAccepted > 0) {
    const rejectShare =
      report.planesRejected / (report.planesAccepted + report.planesRejected);
    if (rejectShare > 0.05) {
      problems.push(
        `${(rejectShare * 100).toFixed(1)}% der Polygone wurden abgelehnt — ` +
          'ungewöhnlich hoch, Ursache klären',
      );
    }
  }

  return problems;
}
