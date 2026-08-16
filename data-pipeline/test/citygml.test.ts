import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { parseCityGml, type RawRoofSurface } from '../src/citygml.ts';
import { createExtractor, validateReport } from '../src/extract.ts';

/**
 * Prüfstück im Aufbau der bayerischen Kacheln: CityGML **1.0**, generische Attribute,
 * Höhen in einer eigenen posList je Polygon. Bewusst mit ungewöhnlicher Einrückung und
 * Zeilenumbrüchen in der posList — genau daran scheitern naive Parser.
 */
const FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<CityModel xmlns="http://www.opengis.net/citygml/1.0"
           xmlns:bldg="http://www.opengis.net/citygml/building/1.0"
           xmlns:gen="http://www.opengis.net/citygml/generics/1.0"
           xmlns:gml="http://www.opengis.net/gml">
  <cityObjectMember>
    <bldg:Building gml:id="DEBY_TEST_1">
      <gen:stringAttribute name="Grundrissaktualitaet">
        <gen:value>2025-12-03</gen:value>
      </gen:stringAttribute>
      <gen:stringAttribute name="Gemeindeschluessel">
        <gen:value>09174128</gen:value>
      </gen:stringAttribute>
      <bldg:roofType>3100</bldg:roofType>
      <bldg:boundedBy>
        <bldg:WallSurface gml:id="WALL_1">
          <bldg:lod2MultiSurface><gml:MultiSurface><gml:surfaceMember>
            <gml:Polygon><gml:exterior><gml:LinearRing>
              <gml:posList>0 0 0 10 0 0 10 0 10 0 0 10 0 0 0</gml:posList>
            </gml:LinearRing></gml:exterior></gml:Polygon>
          </gml:surfaceMember></gml:MultiSurface></bldg:lod2MultiSurface>
        </bldg:WallSurface>
      </bldg:boundedBy>
      <bldg:boundedBy>
        <bldg:RoofSurface gml:id="ROOF_1">
          <gen:stringAttribute name="Dachneigung">
            <gen:value>90.000</gen:value>
          </gen:stringAttribute>
          <gen:stringAttribute name="Flaeche">
            <gen:value>141.421</gen:value>
          </gen:stringAttribute>
          <bldg:lod2MultiSurface><gml:MultiSurface><gml:surfaceMember>
            <gml:Polygon><gml:exterior><gml:LinearRing>
              <gml:posList>0 0 0
                           10 0 0
                           10 10 10
                           0 10 10
                           0 0 0</gml:posList>
            </gml:LinearRing></gml:exterior>
            <gml:interior><gml:LinearRing>
              <gml:posList>2 2 2 3 2 2 3 3 3 2 2 2</gml:posList>
            </gml:LinearRing></gml:interior>
            </gml:Polygon>
          </gml:surfaceMember></gml:MultiSurface></bldg:lod2MultiSurface>
        </bldg:RoofSurface>
      </bldg:boundedBy>
    </bldg:Building>
  </cityObjectMember>
</CityModel>`;

const parseFixture = async (xml: string): Promise<RawRoofSurface[]> => {
  const surfaces: RawRoofSurface[] = [];
  await parseCityGml(Readable.from([xml]), (s) => surfaces.push(s));
  return surfaces;
};

describe('parseCityGml', () => {
  it('findet Dachflächen in CityGML 1.0', async () => {
    const surfaces = await parseFixture(FIXTURE);
    expect(surfaces).toHaveLength(1);
    expect(surfaces[0]?.surfaceId).toBe('ROOF_1');
    expect(surfaces[0]?.buildingId).toBe('DEBY_TEST_1');
    expect(surfaces[0]?.roofType).toBe('3100');
  });

  it('ignoriert Wandflächen', async () => {
    const surfaces = await parseFixture(FIXTURE);
    expect(surfaces.map((s) => s.surfaceId)).not.toContain('WALL_1');
  });

  it('trennt Gebäude- von Flächenattributen', async () => {
    const [surface] = await parseFixture(FIXTURE);
    expect(surface?.buildingAttributes.get('Grundrissaktualitaet')).toBe('2025-12-03');
    expect(surface?.buildingAttributes.get('Gemeindeschluessel')).toBe('09174128');
    expect(surface?.surfaceAttributes.get('Flaeche')).toBe('141.421');
    expect(surface?.buildingAttributes.has('Flaeche')).toBe(false);
  });

  it('liest posList über Zeilenumbrüche hinweg', async () => {
    const [surface] = await parseFixture(FIXTURE);
    // Fünf Punkte, weil gml:LinearRing den Anfangspunkt wiederholt.
    expect(surface?.exteriorRings[0]).toHaveLength(5);
    expect(surface?.exteriorRings[0]?.[2]).toEqual({ x: 10, y: 10, z: 10 });
  });

  it('zählt innere Ringe, statt sie unbemerkt als Außenring zu nehmen', async () => {
    const [surface] = await parseFixture(FIXTURE);
    expect(surface?.exteriorRings).toHaveLength(1);
    expect(surface?.interiorRingCount).toBe(1);
  });

  it('bricht bei fehlerhaftem XML ab, statt ein Teilergebnis zu liefern', async () => {
    await expect(
      parseFixture('<CityModel><bldg:Building></CityModel>'),
    ).rejects.toThrow();
  });

  it('bricht bei einer posList ab, die nicht durch drei teilbar ist', async () => {
    const broken = FIXTURE.replace(
      '0 0 0\n                           10 0 0',
      '0 0 0 10 0',
    );
    await expect(parseFixture(broken)).rejects.toThrow(/nicht durch 3 teilbar/);
  });
});

describe('createExtractor', () => {
  it('rechnet aus der Geometrie und ignoriert das Attribut Dachneigung', async () => {
    const surfaces = await parseFixture(FIXTURE);
    const extractor = createExtractor();
    const planes = surfaces.flatMap((s) => extractor.add(s));

    expect(planes).toHaveLength(1);
    // Das Attribut behauptet 90°, die Geometrie ergibt 45°.
    expect(planes[0]?.tiltDeg).toBeCloseTo(45, 6);
    expect(planes[0]?.azimuthDeg).toBeCloseTo(180, 6);

    const report = extractor.report();
    expect(report.suppliedTiltChecked).toBe(1);
    expect(report.suppliedTiltDeviating).toBe(1);
  });

  it('bestätigt die Fläche gegen das Attribut Flaeche', async () => {
    const surfaces = await parseFixture(FIXTURE);
    const extractor = createExtractor();
    for (const surface of surfaces) extractor.add(surface);
    const report = extractor.report();
    expect(report.areaChecked).toBe(1);
    expect(report.areaCheckFailed).toBe(0);
  });

  it('reicht Gebäudeattribute bis in die Dachebene durch', async () => {
    const surfaces = await parseFixture(FIXTURE);
    const extractor = createExtractor();
    const [plane] = surfaces.flatMap((s) => extractor.add(s));
    expect(plane?.surveyDate).toBe('2025-12-03');
    expect(plane?.municipalityKey).toBe('09174128');
  });
});

describe('validateReport', () => {
  it('meldet einen leeren Lauf als Fehler', () => {
    const problems = validateReport(createExtractor().report());
    expect(problems.join(' ')).toMatch(/Keine einzige gültige Dachfläche/);
  });

  it('meldet einen unplausiblen Neigungsmedian', async () => {
    // Ein Dach mit 80° Neigung ist einzeln zulässig, als Median aber ein Auswertungsfehler.
    const steil = FIXTURE.replace(
      '10 10 10\n                           0 10 10',
      '10 1.7632 10\n                           0 1.7632 10',
    );
    const surfaces = await parseFixture(steil);
    const extractor = createExtractor();
    for (const surface of surfaces) extractor.add(surface);
    expect(validateReport(extractor.report()).join(' ')).toMatch(/außerhalb von 15–50/);
  });
});
