/**
 * Dachflächengeometrie aus Polygonringen.
 *
 * Winkelkonvention für das gesamte Projekt:
 *   Azimut  0° = Nord, 90° = Ost, 180° = Süd, 270° = West (im Uhrzeigersinn)
 *   Neigung 0° = horizontal, 90° = senkrecht
 *
 * Eingangskoordinaten sind metrisch und rechtwinklig (für Bayern EPSG:25832):
 *   x = Ost, y = Nord, z = Höhe.
 * Winkel und Flächen werden ausschließlich im metrischen System gerechnet. Wer erst
 * nach WGS84 projiziert und dann Winkel bildet, bekommt breitenabhängige Fehler.
 */

import { type Deg, deg, type SquareMetre, squareMetre } from './units.ts';

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Unterhalb dieser Neigung gilt eine Fläche als horizontal und hat keine sinnvolle
 * Ausrichtung. Die Quelldaten kodieren diesen Fall als `Dachorientierung = -1`; wir
 * geben `null` zurück, damit der Typ den undefinierten Zustand trägt statt eines
 * Zahlenwerts, der wie eine Himmelsrichtung aussieht.
 */
export const HORIZONTAL_THRESHOLD_DEG = 0.5;

/**
 * Newell-Normale eines geschlossenen Rings.
 *
 * Gegenüber dem Kreuzprodukt dreier Punkte robust bei nicht exakt ebenen Polygonen —
 * LoD2-Dachflächen stammen aus Laserscanning und sind selten perfekt planar. Die Länge
 * des Ergebnisvektors ist das Doppelte der Polygonfläche im Raum.
 *
 * Quelle: Newell (1972); Darstellung u. a. bei Sunday, "Practical Geometry Algorithms".
 *
 * Der Ring darf den Anfangspunkt am Ende wiederholen (so liefert es gml:LinearRing) oder
 * nicht — die schließende Kante trägt dann nichts bei.
 */
export function newellNormal(ring: readonly Vec3[]): Vec3 {
  let nx = 0;
  let ny = 0;
  let nz = 0;

  let prev = ring.at(-1);
  if (prev === undefined) return { x: 0, y: 0, z: 0 };

  for (const cur of ring) {
    nx += (prev.y - cur.y) * (prev.z + cur.z);
    ny += (prev.z - cur.z) * (prev.x + cur.x);
    nz += (prev.x - cur.x) * (prev.y + cur.y);
    prev = cur;
  }

  return { x: nx, y: ny, z: nz };
}

export const vectorLength = (v: Vec3): number => Math.hypot(v.x, v.y, v.z);

/** Echte Fläche im Raum, nicht der projizierte Grundriss. */
export function area3D(ring: readonly Vec3[]): SquareMetre {
  return squareMetre(vectorLength(newellNormal(ring)) / 2);
}

/** Auf die Horizontale projizierte Grundfläche. Für Reihenabstände bei Aufständerung. */
export function projectedArea(ring: readonly Vec3[]): SquareMetre {
  return squareMetre(Math.abs(newellNormal(ring).z) / 2);
}

/**
 * Neigung gegen die Horizontale in Grad, immer in [0, 90].
 * Die Orientierung der Normalen (nach oben oder unten) ist dafür unerheblich.
 */
export function tiltFromNormal(n: Vec3): Deg {
  const len = vectorLength(n);
  if (len === 0) {
    throw new RangeError('Entartete Geometrie: Normalenvektor hat die Länge null');
  }
  const cos = Math.min(1, Math.abs(n.z) / len);
  return deg((Math.acos(cos) * 180) / Math.PI);
}

/**
 * Ausrichtung der Falllinie in Grad, oder `null` bei horizontaler Fläche.
 *
 * Die Normale wird nach oben orientiert; ihre Horizontalkomponente zeigt dann in die
 * Richtung, in die das Dach blickt.
 */
export function azimuthFromNormal(n: Vec3): Deg | null {
  const len = vectorLength(n);
  if (len === 0) {
    throw new RangeError('Entartete Geometrie: Normalenvektor hat die Länge null');
  }

  const sign = n.z < 0 ? -1 : 1;
  const x = sign * n.x;
  const y = sign * n.y;

  const horizontal = Math.hypot(x, y);
  const limit = Math.sin((HORIZONTAL_THRESHOLD_DEG * Math.PI) / 180);
  if (horizontal / len < limit) return null;

  // atan2(Ost, Nord) ergibt direkt die Konvention 0° = Nord, im Uhrzeigersinn.
  const a = (Math.atan2(x, y) * 180) / Math.PI;
  return deg((a + 360) % 360);
}
