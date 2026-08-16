/**
 * Modulbelegung einer Dachfläche.
 *
 * Ersetzt den bisherigen Flächenfaktor-Überschlag durch eine tatsächliche geometrische
 * Platzierung: Module werden in der Dachebene auf einem Raster verlegt, jedes einzeln
 * gegen Polygonrand und Randabstand geprüft.
 *
 * ## Was das Verfahren kann
 *
 * - Beide Modullagen (hochkant, quer), es gewinnt die mit mehr Modulen
 * - Randabstand zu jeder Polygonkante, auch bei einspringenden Ecken
 * - Rasterverschiebung: das Raster wird in beiden Achsen verschoben und die beste
 *   Lage genommen. Bei kleinen Dächern macht das schnell ein bis zwei Module aus.
 * - Flachdach mit Aufständerung: Reihenabstand aus Aufständerungswinkel und
 *   Auslegungs-Sonnenhöhe
 *
 * ## Was es nicht kann
 *
 * - **Dachaufbauten.** LoD2 kennt weder Gauben noch Schornsteine, Dachfenster oder
 *   Lüftungsanlagen. Die belegbare Fläche ist in Wirklichkeit kleiner. Erst wenn der
 *   Nutzer Hindernisse einzeichnet, wird die Zahl belastbar.
 * - **Ost-West-Aufständerung.** Auf Gewerbeflachdächern inzwischen die Regel und
 *   deutlich dichter als die hier gerechnete Südaufständerung.
 *   TODO: als zweite Variante ergänzen und die bessere wählen.
 * - **Statik, Traglast, Verkabelung, Wechselrichterzuschnitt.**
 */

import {
  boundingBox,
  type PlaneFrame,
  pointInPolygon,
  polygonArea2D,
  segmentDistance,
  type Vec2,
} from './plane2d.ts';
import { type KWp, kWp, type SquareMetre, squareMetre } from './units.ts';

export interface ModuleSpec {
  /** Kurze Kante in Meter. */
  readonly widthM: number;
  /** Lange Kante in Meter. */
  readonly lengthM: number;
  readonly powerWp: number;
}

/**
 * Ein marktübliches Modul als Ausgangswert. Vom Nutzer überschreibbar — die
 * Modulwahl gehört ins Angebot, nicht in den Code.
 */
export const DEFAULT_MODULE: ModuleSpec = {
  widthM: 1.134,
  lengthM: 1.762,
  powerWp: 440,
};

export type Mounting = 'parallel' | 'elevated';
export type Orientation = 'portrait' | 'landscape';

export interface PackingOptions {
  readonly module: ModuleSpec;
  /** Abstand zu jeder Dachkante. Brandschutz, Windlast, Montagetoleranz. */
  readonly edgeSetbackM: number;
  /** Spalt zwischen benachbarten Modulen. */
  readonly moduleGapM: number;
  /** Aufständerungswinkel bei Flachdach. */
  readonly elevationTiltDeg: number;
  /**
   * Sonnenhöhe, bis zu der die Reihen sich nicht gegenseitig verschatten dürfen.
   * Kleinere Werte bedeuten größere Reihenabstände und weniger Module.
   */
  readonly designSunElevationDeg: number;
  /** Ab dieser Neigung gilt ein Dach als geneigt und wird dachparallel belegt. */
  readonly flatThresholdDeg: number;
  /**
   * Wie viele Rasterlagen je Achse durchprobiert werden.
   *
   * ⚠️ **Mehr ist nicht besser.** Die Lagen sind gleichmäßig über die Rasterweite
   * verteilt, und die Menge für n Schritte ist keine Obermenge der für n−1. Gemessen an
   * 138 realen Dachflächen: 3 Schritte ergeben 4124 Module in 2,0 s, 5 Schritte nur
   * 4092 in 5,3 s. Die Spanne zwischen 2 und 5 Schritten liegt bei ±2% und damit im
   * Rauschen gegenüber den übrigen Modellunsicherheiten.
   *
   * Wer diesen Wert erhöht, sollte nachmessen statt Verbesserung anzunehmen.
   */
  readonly gridSearchSteps: number;
}

/**
 * Sonnenhöhe zur Mittagszeit am 21. Dezember für eine geographische Breite.
 *
 * Hergeleitet, nicht gesetzt: Elevation = 90° − Breite − 23,44° (Neigung der Erdachse).
 * Für 48,6° Nord ergibt das rund 18°.
 *
 * ⚠️ Das ist das **optimistische** Kriterium. In der Praxis wird häufig
 * Verschattungsfreiheit von 9 bis 15 Uhr wahrer Ortszeit gefordert; die Sonne steht
 * dann tiefer und die Reihen müssen weiter auseinander. Wer das braucht, setzt
 * `designSunElevationDeg` entsprechend niedriger.
 */
export function winterSolsticeNoonElevation(latitudeDeg: number): number {
  return 90 - latitudeDeg - 23.44;
}

export const DEFAULT_PACKING_OPTIONS: PackingOptions = {
  module: DEFAULT_MODULE,
  edgeSetbackM: 0.5,
  moduleGapM: 0.02,
  elevationTiltDeg: 15,
  designSunElevationDeg: 18,
  flatThresholdDeg: 5,
  gridSearchSteps: 3,
};

/** Ein platziertes Modul, als Rechteck in Dachebenen-Koordinaten. */
export type ModuleRect = readonly [Vec2, Vec2, Vec2, Vec2];

export interface PackingResult {
  readonly modules: readonly ModuleRect[];
  readonly count: number;
  readonly capacity: KWp;
  /** Von Modulen bedeckte Fläche. */
  readonly coveredArea: SquareMetre;
  /** Anteil der Dachfläche, der belegt ist. */
  readonly utilisation: number;
  readonly orientation: Orientation;
  readonly mounting: Mounting;
  /** Abstand von Reihenanfang zu Reihenanfang. Bei Aufständerung deutlich größer. */
  readonly rowPitchM: number;
}

const EMPTY: Omit<PackingResult, 'orientation' | 'mounting' | 'rowPitchM'> = {
  modules: [],
  count: 0,
  capacity: kWp(0),
  coveredArea: squareMetre(0),
  utilisation: 0,
};

function rectangle(x: number, y: number, w: number, h: number): ModuleRect {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

/**
 * Passt das Rechteck vollständig mit Randabstand ins Polygon?
 *
 * Erst die vier Ecken (billig, schließt die meisten Kandidaten aus), dann der Abstand
 * jeder Rechteckkante zu jeder Polygonkante. Beides zusammen deckt auch einspringende
 * Ecken ab, bei denen alle Ecken innen liegen, das Rechteck aber trotzdem über eine
 * Kante ragt.
 */
function fits(rect: ModuleRect, ring: readonly Vec2[], setback: number): boolean {
  for (const corner of rect) {
    if (!pointInPolygon(corner, ring)) return false;
  }
  let prev = ring.at(-1);
  if (prev === undefined) return false;
  for (const cur of ring) {
    for (let i = 0; i < 4; i++) {
      const a = rect[i] ?? rect[0];
      const b = rect[(i + 1) % 4] ?? rect[0];
      if (segmentDistance(a, b, prev, cur) < setback) return false;
    }
    prev = cur;
  }
  return true;
}

/**
 * Belegt eine Dachfläche mit Modulen.
 *
 * `ring` muss bereits in Dachebenen-Koordinaten vorliegen (siehe `plane2d.ts`) —
 * Abstände sind dort echte Abstände auf dem Dach.
 */
export function packRoofPlane(
  ring: readonly Vec2[],
  frame: PlaneFrame,
  options: PackingOptions = DEFAULT_PACKING_OPTIONS,
): PackingResult {
  const mounting: Mounting =
    frame.tilt < options.flatThresholdDeg ? 'elevated' : 'parallel';
  const { module: spec, edgeSetbackM, moduleGapM } = options;

  const roofArea = polygonArea2D(ring);
  if (ring.length < 3 || roofArea <= 0) {
    return { ...EMPTY, orientation: 'portrait', mounting, rowPitchM: 0 };
  }

  const box = boundingBox(ring);
  let best: PackingResult = {
    ...EMPTY,
    orientation: 'portrait',
    mounting,
    rowPitchM: 0,
  };

  for (const orientation of ['portrait', 'landscape'] as const) {
    // Hochkant: lange Kante entlang der Falllinie.
    const across = orientation === 'portrait' ? spec.widthM : spec.lengthM;
    const alongFull = orientation === 'portrait' ? spec.lengthM : spec.widthM;

    // Bei Aufständerung ist nur die Projektion des Moduls belegt, der Reihenabstand
    // ergibt sich aus dem Schattenwurf der aufgestellten Reihe.
    const tiltRad = (options.elevationTiltDeg * Math.PI) / 180;
    const along = mounting === 'elevated' ? alongFull * Math.cos(tiltRad) : alongFull;
    const shadow =
      mounting === 'elevated'
        ? (alongFull * Math.sin(tiltRad)) /
          Math.tan((options.designSunElevationDeg * Math.PI) / 180)
        : 0;

    const colPitch = across + moduleGapM;
    const rowPitch = along + moduleGapM + shadow;

    const steps = Math.max(1, options.gridSearchSteps);
    for (let ix = 0; ix < steps; ix++) {
      for (let iy = 0; iy < steps; iy++) {
        const offsetX = (colPitch * ix) / steps;
        const offsetY = (rowPitch * iy) / steps;
        const modules: ModuleRect[] = [];

        for (let y = box.minY + offsetY; y + along <= box.maxY; y += rowPitch) {
          for (let x = box.minX + offsetX; x + across <= box.maxX; x += colPitch) {
            const rect = rectangle(x, y, across, along);
            if (fits(rect, ring, edgeSetbackM)) modules.push(rect);
          }
        }

        if (modules.length > best.count) {
          const covered = modules.length * spec.widthM * spec.lengthM;
          best = {
            modules,
            count: modules.length,
            capacity: kWp((modules.length * spec.powerWp) / 1000),
            coveredArea: squareMetre(covered),
            utilisation: covered / roofArea,
            orientation,
            mounting,
            rowPitchM: rowPitch,
          };
        }
      }
    }
  }

  return best;
}
