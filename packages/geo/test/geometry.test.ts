import { describe, expect, it } from 'vitest';
import {
  area3D,
  azimuthFromNormal,
  newellNormal,
  projectedArea,
  tiltFromNormal,
  type Vec3,
} from '../src/geometry.ts';

/**
 * Baut ein 10×10-Quadrat, das exakt in der durch Neigung und Azimut gegebenen Ebene
 * liegt. Damit lässt sich prüfen, ob die Auswertung genau die Werte zurückgewinnt, aus
 * denen die Fläche erzeugt wurde.
 */
function planeSquare(tiltDeg: number, azimuthDeg: number, side = 10): Vec3[] {
  const t = (tiltDeg * Math.PI) / 180;
  const a = (azimuthDeg * Math.PI) / 180;

  // Konvention: Azimut = atan2(nx, ny), 0° = Nord, im Uhrzeigersinn.
  const n: Vec3 = {
    x: Math.sin(t) * Math.sin(a),
    y: Math.sin(t) * Math.cos(a),
    z: Math.cos(t),
  };
  // u liegt horizontal in der Ebene, v steht darauf senkrecht — beide Einheitsvektoren.
  const u: Vec3 = { x: Math.cos(a), y: -Math.sin(a), z: 0 };
  const v: Vec3 = {
    x: n.y * u.z - n.z * u.y,
    y: n.z * u.x - n.x * u.z,
    z: n.x * u.y - n.y * u.x,
  };

  const p = (su: number, sv: number): Vec3 => ({
    x: su * u.x + sv * v.x,
    y: su * u.y + sv * v.y,
    z: 100 + su * u.z + sv * v.z,
  });
  return [p(0, 0), p(side, 0), p(side, side), p(0, side)];
}

describe('newellNormal', () => {
  it('liefert für einen leeren Ring den Nullvektor', () => {
    expect(newellNormal([])).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('liefert bei kollinearen Punkten die Länge null', () => {
    const ring: Vec3[] = [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 1, z: 1 },
      { x: 2, y: 2, z: 2 },
    ];
    const n = newellNormal(ring);
    expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(0, 10);
  });

  it('ist unabhängig davon, ob der Anfangspunkt am Ende wiederholt wird', () => {
    const offen = planeSquare(30, 180);
    const geschlossen = [...offen, offen[0] as Vec3];
    expect(area3D(geschlossen)).toBeCloseTo(area3D(offen), 9);
    expect(tiltFromNormal(newellNormal(geschlossen))).toBeCloseTo(
      tiltFromNormal(newellNormal(offen)),
      9,
    );
  });
});

describe('horizontale Fläche', () => {
  const ring: Vec3[] = [
    { x: 0, y: 0, z: 5 },
    { x: 10, y: 0, z: 5 },
    { x: 10, y: 10, z: 5 },
    { x: 0, y: 10, z: 5 },
  ];

  it('hat die Neigung null', () => {
    expect(tiltFromNormal(newellNormal(ring))).toBeCloseTo(0, 9);
  });

  it('hat keine Ausrichtung — das ist der Fall, den die Quelldaten als -1 kodieren', () => {
    expect(azimuthFromNormal(newellNormal(ring))).toBeNull();
  });

  it('hat 3D-Fläche gleich Grundriss', () => {
    expect(area3D(ring)).toBeCloseTo(100, 9);
    expect(projectedArea(ring)).toBeCloseTo(100, 9);
  });
});

describe('Rundreise Neigung und Azimut', () => {
  const tilts = [5, 15, 22.5, 30, 45, 60, 75, 88];
  const azimuths = [0, 45, 90, 135, 180, 225, 270, 315, 12.5, 200.75];

  for (const tilt of tilts) {
    for (const azimuth of azimuths) {
      it(`gewinnt ${tilt}° / ${azimuth}° zurück`, () => {
        const n = newellNormal(planeSquare(tilt, azimuth));
        expect(tiltFromNormal(n)).toBeCloseTo(tilt, 6);
        expect(azimuthFromNormal(n)).toBeCloseTo(azimuth, 6);
      });
    }
  }

  it('ist unabhängig vom Umlaufsinn des Rings', () => {
    const vorwaerts = planeSquare(35, 210);
    const rueckwaerts = [...vorwaerts].reverse();
    expect(tiltFromNormal(newellNormal(rueckwaerts))).toBeCloseTo(35, 6);
    expect(azimuthFromNormal(newellNormal(rueckwaerts))).toBeCloseTo(210, 6);
  });
});

describe('Flächen', () => {
  it('gibt die echte 3D-Fläche, nicht den Grundriss', () => {
    // 10×10 in der Ebene, um 60° geneigt: Grundriss ist cos(60°) = die Hälfte.
    const ring = planeSquare(60, 180);
    expect(area3D(ring)).toBeCloseTo(100, 6);
    expect(projectedArea(ring)).toBeCloseTo(50, 6);
  });

  it('rechnet ein nach Süden geneigtes Satteldach von Hand nach', () => {
    // Traufe im Süden bei z=0, First im Norden bei z=10, Breite 10.
    const ring: Vec3[] = [
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
      { x: 10, y: 10, z: 10 },
      { x: 0, y: 10, z: 10 },
    ];
    const n = newellNormal(ring);
    expect(tiltFromNormal(n)).toBeCloseTo(45, 9);
    expect(azimuthFromNormal(n)).toBeCloseTo(180, 9);
    expect(area3D(ring)).toBeCloseTo(10 * Math.hypot(10, 10), 9);
  });
});

describe('entartete Eingaben', () => {
  it('wirft bei einem Normalenvektor der Länge null', () => {
    expect(() => tiltFromNormal({ x: 0, y: 0, z: 0 })).toThrow(RangeError);
    expect(() => azimuthFromNormal({ x: 0, y: 0, z: 0 })).toThrow(RangeError);
  });
});
