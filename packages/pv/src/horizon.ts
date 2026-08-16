/**
 * Verschattung durch Nachbargebäude.
 *
 * Für einen Beobachtungspunkt auf dem Dach wird ein **Horizontprofil** aufgebaut: je
 * Azimutrichtung der höchste Winkel, bis zu dem etwas die Sicht auf den Himmel
 * verstellt. Steht die Sonne tiefer als dieser Winkel, fällt der Direktanteil aus.
 *
 * Das Profil wird im Browser gerechnet, nicht ausgeliefert: Die Nachbargebäude mit
 * First- und Traufhöhe liegen ohnehin in derselben Kachel. Das spart rund 70% Datenmenge
 * und bleibt richtig, wenn der Nutzer Gebäude ändert oder ergänzt — siehe KONZEPT.md.
 *
 * ## Was das Verfahren abbildet
 *
 * Gebäude als Baukörper mit senkrechten Wänden bis zur Firsthöhe. Das ist etwas
 * konservativ: ein Satteldach verschattet weniger als der Quader, der es umhüllt.
 *
 * ## Was es nicht abbildet
 *
 * - **Bewuchs.** Bäume stehen nicht in LoD2 und wachsen. Der häufigste Grund, warum eine
 *   reale Anlage hinter der Prognose bleibt.
 * - **Gelände.** Berge und Hügel jenseits der Kachel. In PVGIS' Referenzjahr steckt eine
 *   Geländeabschattung bereits in den horizontalen Werten; sie hier erneut anzusetzen
 *   würde doppelt zählen. Ein sauberer Fernhorizont bleibt offen.
 * - **Diffuslicht.** Ein verstellter Himmel mindert auch den Diffusanteil. Hier wirkt
 *   die Verschattung nur auf den Direktanteil — die Rechnung fällt dadurch etwas zu
 *   günstig aus.
 */

import type { Vec2 } from '@oec/geo';
import { type Deg, deg, type Lat, type Lon, type Metre, metre } from '@oec/units';
import { type SolarSeries, solarPositionForHour } from './solarPosition.ts';
import { HOURS_PER_YEAR } from './tmy.ts';

const DEG = 180 / Math.PI;

/** Auflösung des Horizontprofils in Grad. */
export const HORIZON_BINS = 360;

/** Abstand, in dem die Umrisskante abgetastet wird. */
const SAMPLE_STEP_M = 1.5;

/** Jenseits dieser Entfernung müsste ein Gebäude unrealistisch hoch sein, um zu stören. */
export const DEFAULT_NEIGHBOUR_RADIUS_M: Metre = metre(150);

export interface Observer {
  /** Metrische Lage, x = Ost, y = Nord. */
  readonly position: Vec2;
  /** Absolute Höhe über Normalnull. */
  readonly heightM: Metre;
}

export interface Obstacle {
  /** Umriss in denselben metrischen Koordinaten. */
  readonly outline: readonly Vec2[];
  /** Absolute Höhe der Oberkante über Normalnull. */
  readonly topHeightM: Metre;
}

/**
 * Trägt den Bogen zwischen zwei Sichtstrahlen ein.
 *
 * Punktweises Abtasten allein reicht nicht: Bei 1°-Fächern fällt zwischen zwei
 * Abtastpunkten regelmäßig ein Fach leer aus, und die Sonne schiene durch ein Loch, das
 * es in Wirklichkeit nicht gibt. Ein Gebäude genau im Süden bekam so einen
 * Horizontwinkel von null. Deshalb wird die Silhouette **zwischen** den Punkten
 * linear interpoliert eingetragen.
 */
function fillArc(
  horizon: Float32Array,
  azimuthA: number,
  elevationA: number,
  azimuthB: number,
  elevationB: number,
): void {
  let delta = azimuthB - azimuthA;
  // Immer über den kürzeren Bogen — eine Gebäudekante spannt nie mehr als 180 Grad,
  // solange der Beobachter außerhalb des Umrisses steht.
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;

  const steps = Math.max(1, Math.ceil(Math.abs(delta)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const azimuth = azimuthA + delta * t;
    const elevation = elevationA + (elevationB - elevationA) * t;
    const bin = ((Math.floor(azimuth) % HORIZON_BINS) + HORIZON_BINS) % HORIZON_BINS;
    if (elevation > (horizon[bin] ?? 0)) horizon[bin] = elevation;
  }
}

/**
 * Horizontprofil: je Azimutgrad der höchste verstellende Winkel in Grad.
 * Index 0 zeigt nach Norden, im Uhrzeigersinn.
 */
export function buildHorizon(
  observer: Observer,
  obstacles: readonly Obstacle[],
  radiusM: Metre = DEFAULT_NEIGHBOUR_RADIUS_M,
): Float32Array {
  const horizon = new Float32Array(HORIZON_BINS);

  for (const obstacle of obstacles) {
    const rise = obstacle.topHeightM - observer.heightM;
    // Was nicht höher liegt als der Beobachter, kann ihn nicht verschatten.
    if (rise <= 0) continue;

    // Sichtstrahlen zu allen Abtastpunkten des geschlossenen Umrisses.
    const rays: { azimuth: number; elevation: number }[] = [];
    let previous = obstacle.outline.at(-1);
    if (previous === undefined) continue;

    for (const current of obstacle.outline) {
      const dx = current.x - previous.x;
      const dy = current.y - previous.y;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / SAMPLE_STEP_M));

      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const ox = previous.x + dx * t - observer.position.x;
        const oy = previous.y + dy * t - observer.position.y;
        const distance = Math.hypot(ox, oy);
        if (distance < 0.5 || distance > radiusM) {
          // Lücke: der Bogen über diesen Bereich lässt sich nicht sinnvoll füllen.
          rays.push({ azimuth: Number.NaN, elevation: 0 });
          continue;
        }
        rays.push({
          azimuth: (Math.atan2(ox, oy) * DEG + 360) % 360,
          elevation: Math.atan2(rise, distance) * DEG,
        });
      }
      previous = current;
    }

    for (let i = 0; i < rays.length; i++) {
      const a = rays[i];
      const b = rays[(i + 1) % rays.length];
      if (a === undefined || b === undefined) continue;
      if (Number.isNaN(a.azimuth) || Number.isNaN(b.azimuth)) continue;
      fillArc(horizon, a.azimuth, a.elevation, b.azimuth, b.elevation);
    }
  }

  return horizon;
}

/** Steht die Sonne über dem Horizont dieser Richtung? */
export function isSunVisible(
  horizon: Float32Array,
  solarElevationDeg: Deg,
  solarAzimuthDeg: Deg,
): boolean {
  if (solarElevationDeg <= 0) return false;
  const bin = Math.floor(((solarAzimuthDeg % 360) + 360) % 360) % HORIZON_BINS;
  return solarElevationDeg > (horizon[bin] ?? 0);
}

/**
 * Stündlicher Verschattungsfaktor für eine Dachfläche.
 *
 * Der Faktor ist der Anteil der Beobachtungspunkte, die die Sonne sehen. Mehrere Punkte
 * über die Fläche verteilt ergeben einen gleitenden Übergang statt eines Schalters —
 * eine große Dachfläche wird nie auf einen Schlag ganz verschattet.
 */
export function beamShadingSeries(
  horizons: readonly Float32Array[],
  latitude: Lat,
  longitude: Lon,
  sun?: SolarSeries,
): Float32Array {
  const factors = new Float32Array(HOURS_PER_YEAR);
  if (horizons.length === 0) {
    factors.fill(1);
    return factors;
  }

  for (let hour = 0; hour < HOURS_PER_YEAR; hour++) {
    const position =
      sun === undefined
        ? solarPositionForHour(hour, latitude, longitude)
        : {
            // Typisierte Felder können keine Marke tragen; hier wird sie wieder angelegt.
            elevation: deg(sun.elevation[hour] ?? 0),
            azimuth: deg(sun.azimuth[hour] ?? 0),
          };
    if (position.elevation <= 0) {
      factors[hour] = 0;
      continue;
    }
    let visible = 0;
    for (const horizon of horizons) {
      if (isSunVisible(horizon, position.elevation, position.azimuth)) visible += 1;
    }
    factors[hour] = visible / horizons.length;
  }
  return factors;
}

/**
 * Verteilt Beobachtungspunkte über ein Polygon.
 *
 * Ein einzelner Punkt in der Mitte unterschätzt die Verschattung an der Traufe und
 * überschätzt sie am First. Genommen werden der Schwerpunkt und die Umrisspunkte, jeweils
 * ein Stück zur Mitte gezogen, damit sie sicher innerhalb der Fläche liegen.
 */
export function samplePoints(outline: readonly Vec2[], max = 9): Vec2[] {
  if (outline.length === 0) return [];

  let cx = 0;
  let cy = 0;
  for (const p of outline) {
    cx += p.x;
    cy += p.y;
  }
  const centroid = { x: cx / outline.length, y: cy / outline.length };

  const points: Vec2[] = [centroid];
  const step = Math.max(1, Math.ceil(outline.length / (max - 1)));
  for (let i = 0; i < outline.length && points.length < max; i += step) {
    const p = outline[i];
    if (p === undefined) continue;
    points.push({
      x: centroid.x + (p.x - centroid.x) * 0.8,
      y: centroid.y + (p.y - centroid.y) * 0.8,
    });
  }
  return points;
}
