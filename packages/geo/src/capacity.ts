/**
 * Überschlägige Abschätzung der installierbaren Leistung.
 *
 * ⚠️ **Nur noch Zwischenwert.** Die belastbare Zahl liefert `packing.ts`, das Module
 * tatsächlich auf dem Polygon verlegt. Dieser Flächenfaktor-Überschlag bleibt, weil die
 * Belegung rund eine Sekunde je Kachel braucht und im Worker läuft: Bis sie fertig ist,
 * zeigt die Oberfläche diesen Wert — sichtbar als Überschlag markiert.
 *
 * Gemessen an einer realen Kachel liegt er rund 3% über der gerechneten Belegung
 * (984 gegenüber 951 kWp über 72 Dachflächen). Das ist Zufall der Kalibrierung und kein
 * Gütesiegel: Auf zerklüfteten oder kleinen Dächern weicht er deutlich stärker ab.
 */

import type { Deg, KWp, SquareMetre } from './units.ts';
import { kWp } from './units.ts';

export interface CapacityAssumptions {
  /**
   * Modulleistung je Quadratmeter Modulfläche. Marktübliche Module liegen 2025 bei
   * etwa 20–23% Wirkungsgrad, entsprechend 0,20–0,23 kWp/m².
   */
  readonly moduleDensityKWpPerM2: number;
  /**
   * Anteil der Dachfläche, der bei dachparalleler Montage tatsächlich belegt werden
   * kann. Abzüge für Randabstände, Dachfenster, Gauben, Schornsteine und
   * Lüftungsaufbauten — LoD2 kennt diese Aufbauten nicht, die Fläche ist also
   * systematisch zu groß.
   */
  readonly pitchedUtilisation: number;
  /**
   * Anteil bei Flachdach mit Aufständerung. Deutlich geringer, weil zwischen den
   * Modulreihen Abstand bleiben muss, damit sie sich im Winter nicht verschatten.
   */
  readonly flatUtilisation: number;
  /** Ab dieser Neigung gilt ein Dach als geneigt und wird dachparallel belegt. */
  readonly flatThresholdDeg: number;
}

/**
 * Vorbelegung als Größenordnung. Bewusst konservativ — eine zu hohe Schätzung erzeugt
 * Erwartungen, die das Projekt später nicht einlöst.
 *
 * TODO: Gegen reale Angebote und die Belegungsplanung aus M2 kalibrieren.
 */
export const DEFAULT_CAPACITY_ASSUMPTIONS: CapacityAssumptions = {
  moduleDensityKWpPerM2: 0.21,
  pitchedUtilisation: 0.7,
  flatUtilisation: 0.45,
  flatThresholdDeg: 5,
};

export interface CapacityInput {
  readonly area: SquareMetre;
  readonly tilt: Deg;
}

/**
 * Schätzt die installierbare Leistung einer Dachfläche.
 *
 * Die Ausrichtung geht **nicht** ein: sie beeinflusst den Ertrag, nicht die Anzahl der
 * Module, die aufs Dach passen. Das ist ein häufiger Denkfehler und wird deshalb hier
 * ausdrücklich festgehalten.
 */
export function estimateCapacity(
  input: CapacityInput,
  assumptions: CapacityAssumptions = DEFAULT_CAPACITY_ASSUMPTIONS,
): KWp {
  const utilisation =
    input.tilt < assumptions.flatThresholdDeg
      ? assumptions.flatUtilisation
      : assumptions.pitchedUtilisation;
  return kWp(input.area * utilisation * assumptions.moduleDensityKWpPerM2);
}

export function estimateCapacityTotal(
  planes: readonly CapacityInput[],
  assumptions: CapacityAssumptions = DEFAULT_CAPACITY_ASSUMPTIONS,
): KWp {
  let total = 0;
  for (const plane of planes) total += estimateCapacity(plane, assumptions);
  return kWp(total);
}
