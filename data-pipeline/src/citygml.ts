/**
 * Streamender CityGML-Leser für amtliche LoD2-Gebäudemodelle.
 *
 * Die bayerischen Kacheln sind **CityGML 1.0**, nicht 2.0 — ein auf 2.0 festgenagelter
 * Namensraum findet in diesen Dateien schweigend nichts. Der Leser arbeitet deshalb
 * ausschließlich über den lokalen Elementnamen und ist damit für beide Fassungen und
 * für die Daten anderer Bundesländer verwendbar.
 *
 * Gestreamt wird, weil einzelne Kacheln bis 161 MB groß sind und der Gesamtbestand
 * Bayerns 141,75 GB umfasst. Nichts davon darf je vollständig im Speicher liegen.
 */

import type { Readable } from 'node:stream';
import { SaxesParser } from 'saxes';
import type { Vec3 } from '@oec/geo';

/** Eine Dachfläche, wie sie in der Quelldatei steht — ungeprüft. */
export interface RawRoofSurface {
  readonly buildingId: string;
  readonly surfaceId: string;
  /** AdV-Codeliste: 1000 Flachdach, 3100 Satteldach, … */
  readonly roofType: string | null;
  readonly buildingAttributes: ReadonlyMap<string, string>;
  readonly surfaceAttributes: ReadonlyMap<string, string>;
  /** Äußere Ringe. Mehrere, falls die Fläche aus mehreren Polygonen besteht. */
  readonly exteriorRings: readonly (readonly Vec3[])[];
  /** Anzahl innerer Ringe (Löcher). Wird gezählt, nicht stillschweigend übergangen. */
  readonly interiorRingCount: number;
}

export interface ParseStats {
  readonly buildings: number;
  readonly buildingParts: number;
  readonly roofSurfaces: number;
  readonly interiorRings: number;
}

const localName = (qualified: string): string => {
  const colon = qualified.indexOf(':');
  return colon === -1 ? qualified : qualified.slice(colon + 1);
};

function parsePosList(text: string): Vec3[] {
  const parts = text.trim().split(/\s+/);
  if (parts.length % 3 !== 0) {
    throw new Error(
      `posList mit ${parts.length} Werten ist nicht durch 3 teilbar — ` +
        'unerwartete srsDimension',
    );
  }
  const ring: Vec3[] = [];
  for (let i = 0; i < parts.length; i += 3) {
    const x = Number(parts[i]);
    const y = Number(parts[i + 1]);
    const z = Number(parts[i + 2]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      throw new Error(`Nicht endliche Koordinate in posList an Position ${i}`);
    }
    ring.push({ x, y, z });
  }
  return ring;
}

/**
 * Liest den Strom und ruft `onRoofSurface` für jede gefundene Dachfläche auf.
 * Fehler im XML führen zum Abbruch, nicht zu einem Teilergebnis.
 */
export function parseCityGml(
  input: Readable,
  onRoofSurface: (surface: RawRoofSurface) => void,
): Promise<ParseStats> {
  return new Promise((resolve, reject) => {
    const parser = new SaxesParser({ fragment: false });

    let buildings = 0;
    let buildingParts = 0;
    let roofSurfaces = 0;
    let interiorRings = 0;

    let buildingId = '';
    let buildingAttributes = new Map<string, string>();
    let roofType: string | null = null;

    let inRoofSurface = false;
    let surfaceId = '';
    let surfaceAttributes = new Map<string, string>();
    let exteriorRings: Vec3[][] = [];
    let interiorRingCount = 0;

    let interiorDepth = 0;
    /** Name des zuletzt geöffneten gen:*Attribute, dessen <value> noch folgt. */
    let pendingAttributeName: string | null = null;
    /** Wohin der gerade gesammelte Text gehört. */
    let capture: 'none' | 'value' | 'posList' | 'roofType' = 'none';
    let buffer = '';

    parser.on('opentag', (tag) => {
      const name = localName(tag.name);

      switch (name) {
        case 'Building':
          buildings += 1;
          buildingId = String(tag.attributes['gml:id'] ?? '');
          buildingAttributes = new Map();
          roofType = null;
          break;

        case 'BuildingPart':
          // Erbt die Gebäudekennung, führt aber eigene Dachflächen.
          buildingParts += 1;
          break;

        case 'RoofSurface':
          inRoofSurface = true;
          roofSurfaces += 1;
          surfaceId = String(tag.attributes['gml:id'] ?? '');
          surfaceAttributes = new Map();
          exteriorRings = [];
          interiorRingCount = 0;
          break;

        case 'roofType':
          capture = 'roofType';
          buffer = '';
          break;

        case 'stringAttribute':
        case 'doubleAttribute':
        case 'intAttribute':
          pendingAttributeName = String(tag.attributes['name'] ?? '');
          break;

        case 'value':
          if (pendingAttributeName !== null) {
            capture = 'value';
            buffer = '';
          }
          break;

        case 'interior':
          interiorDepth += 1;
          break;

        case 'posList':
          if (inRoofSurface) {
            capture = 'posList';
            buffer = '';
          }
          break;

        default:
          break;
      }
    });

    parser.on('text', (text) => {
      if (capture !== 'none') buffer += text;
    });

    parser.on('closetag', (tag) => {
      const name = localName(tag.name);

      switch (name) {
        case 'roofType':
          if (capture === 'roofType') {
            roofType = buffer.trim() || null;
            capture = 'none';
          }
          break;

        case 'value':
          if (capture === 'value' && pendingAttributeName !== null) {
            const target = inRoofSurface ? surfaceAttributes : buildingAttributes;
            target.set(pendingAttributeName, buffer.trim());
            capture = 'none';
          }
          break;

        case 'stringAttribute':
        case 'doubleAttribute':
        case 'intAttribute':
          pendingAttributeName = null;
          break;

        case 'interior':
          interiorDepth -= 1;
          break;

        case 'posList':
          if (capture === 'posList') {
            capture = 'none';
            if (interiorDepth > 0) {
              interiorRingCount += 1;
              interiorRings += 1;
            } else {
              exteriorRings.push(parsePosList(buffer));
            }
          }
          break;

        case 'RoofSurface':
          if (inRoofSurface) {
            onRoofSurface({
              buildingId,
              surfaceId,
              roofType,
              buildingAttributes: new Map(buildingAttributes),
              surfaceAttributes,
              exteriorRings,
              interiorRingCount,
            });
            inRoofSurface = false;
          }
          break;

        default:
          break;
      }
    });

    parser.on('error', reject);

    input.on('data', (chunk: Buffer | string) => {
      try {
        parser.write(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      } catch (cause) {
        reject(cause instanceof Error ? cause : new Error(String(cause)));
        input.destroy();
      }
    });
    input.on('error', reject);
    input.on('end', () => {
      try {
        parser.close();
        resolve({ buildings, buildingParts, roofSurfaces, interiorRings });
      } catch (cause) {
        reject(cause instanceof Error ? cause : new Error(String(cause)));
      }
    });
  });
}
