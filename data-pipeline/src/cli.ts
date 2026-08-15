/**
 * Wertet eine LoD2-Kachel aus und schreibt einen Bericht.
 *
 *   node --experimental-strip-types data-pipeline/src/cli.ts <datei.gml> [--min-area 50]
 *
 * Der Bericht ist die Grundlage der Validierungsschranken aus der Skill
 * `geodata-pipeline`. Ein Lauf, dessen Verteilungen nicht plausibel sind, endet mit
 * Rückgabewert 1 — die Pipeline bricht ab, statt fragwürdige Daten zu veröffentlichen.
 */

import { createReadStream, createWriteStream } from 'node:fs';
import { compassLabel, deg } from '@oec/geo';
import { parseCityGml } from './citygml.ts';
import { createExtractor, type ExtractedPlane, validateReport } from './extract.ts';
import { createGeoJsonWriter } from './geojson.ts';

/**
 * Namensnennung, die mit den Daten mitreist — nicht nur in der Doku stehen darf.
 *
 * TODO: Die Lizenzbedingungen der Bayerischen Vermessungsverwaltung sind noch nicht
 * verifiziert (JavaScript-gerenderte Seiten, maschinell nicht auslesbar). Vor einer
 * Veröffentlichung die exakt geforderte Formel übernehmen — siehe
 * .claude/skills/rechtliches/SKILL.md
 */
const ATTRIBUTION =
  'Datenquelle: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de ' +
  '(Lizenzformel noch nicht verifiziert)';

/**
 * Klartextnamen der AdV-Dachform-Codeliste. Reine Anzeige, ohne Einfluss auf die
 * Rechnung. Unbekannte Codes werden als Rohwert ausgegeben statt geraten.
 *
 * TODO: Liste gegen die amtliche AdV-Codeliste verifizieren und vervollständigen.
 * In realen Kacheln tritt u. a. Code 3900 auf, der hier noch fehlt.
 */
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
  '9999': 'sonstige',
};

const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const pct = new Intl.NumberFormat('de-DE', {
  style: 'percent',
  maximumFractionDigits: 1,
});

interface Options {
  readonly file: string;
  readonly minArea: number;
  readonly geojson: string | null;
}

/**
 * Werte von Schaltern werden mitverbraucht — sonst landet bei
 * `--min-area 50 datei.gml` die 50 als Dateiname im Ergebnis.
 */
function parseArgs(argv: readonly string[]): Options {
  const positional: string[] = [];
  let minArea = 0;
  let geojson: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--min-area') {
      minArea = Number(argv[++i]);
      if (!Number.isFinite(minArea) || minArea < 0) {
        throw new Error('--min-area braucht eine nicht negative Zahl');
      }
    } else if (arg === '--geojson') {
      geojson = argv[++i] ?? null;
      if (geojson === null) throw new Error('--geojson braucht einen Dateinamen');
    } else if (arg !== undefined && arg.startsWith('--')) {
      throw new Error(`Unbekannter Schalter: ${arg}`);
    } else if (arg !== undefined) {
      positional.push(arg);
    }
  }

  const file = positional[0];
  if (file === undefined) {
    throw new Error(
      'Aufruf: cli.ts <datei.gml> [--min-area <m²>] [--geojson <ausgabe.json>]',
    );
  }
  return { file, minArea, geojson };
}

async function main(): Promise<number> {
  const { file, minArea, geojson } = parseArgs(process.argv.slice(2));

  const extractor = createExtractor();
  const largest: ExtractedPlane[] = [];
  let kept = 0;
  let keptArea = 0;

  const writer =
    geojson === null
      ? null
      : createGeoJsonWriter(createWriteStream(geojson, 'utf8'), ATTRIBUTION);

  const started = performance.now();
  const stats = await parseCityGml(createReadStream(file), (raw) => {
    for (const plane of extractor.add(raw)) {
      if (plane.areaM2 >= minArea) {
        kept += 1;
        keptArea += plane.areaM2;
        writer?.add(plane);
      }
      // Nur die zehn größten festhalten — konstanter Speicher.
      largest.push(plane);
      if (largest.length > 200) {
        largest.sort((a, b) => b.areaM2 - a.areaM2);
        largest.length = 10;
      }
    }
  });
  const seconds = (performance.now() - started) / 1000;

  largest.sort((a, b) => b.areaM2 - a.areaM2);
  const report = extractor.report();

  console.log(`\nKachel: ${file}`);
  console.log(`Gelesen in ${nf.format(seconds)} s\n`);

  console.log('Bestand');
  console.log(`  Gebäude                 ${stats.buildings}`);
  console.log(`  Gebäudeteile            ${stats.buildingParts}`);
  console.log(`  Dachflächen             ${report.roofSurfaces}`);
  console.log(`  davon mehrteilig        ${report.multiPolygonSurfaces}`);
  console.log(`  innere Ringe (Löcher)   ${report.interiorRings}`);

  console.log('\nAuswertung');
  console.log(`  angenommen              ${report.planesAccepted}`);
  console.log(`  abgelehnt               ${report.planesRejected}`);
  for (const [reason, count] of Object.entries(report.rejectionsByReason)) {
    console.log(`    ${reason.padEnd(20)}${count}`);
  }
  console.log(`  Flachdachebenen         ${report.flatPlanes}`);
  console.log(`  Schrägdachebenen        ${report.pitchedPlanes}`);
  console.log(`  Median Schrägdach       ${report.pitchedTiltMedianDeg ?? '–'}°`);
  console.log(`  Gesamtdachfläche        ${nf.format(report.totalAreaM2)} m²`);
  if (minArea > 0) {
    console.log(
      `  ab ${minArea} m²                 ${kept} Flächen, ${nf.format(keptArea)} m²`,
    );
  }

  console.log('\nGegenprobe Attribut "Flaeche" (gilt als zuverlässig)');
  console.log(`  geprüft                 ${report.areaChecked}`);
  console.log(`  abweichend              ${report.areaCheckFailed}`);
  console.log(
    `  mittlere Abweichung     ${pct.format(report.areaMeanRelativeDeviation)}`,
  );

  console.log('\nGegenprobe Attribut "Dachneigung" (wird NICHT verwendet)');
  console.log(`  geprüft                 ${report.suppliedTiltChecked}`);
  console.log(
    `  abweichend > 5°         ${report.suppliedTiltDeviating} ` +
      `(${pct.format(report.suppliedTiltDeviatingShare)})`,
  );

  console.log('\nDachformen');
  const types = Object.entries(report.roofTypes).sort((a, b) => b[1] - a[1]);
  for (const [code, count] of types) {
    console.log(`  ${(ROOF_TYPE_NAMES[code] ?? code).padEnd(22)}${count}`);
  }

  console.log('\nGrößte Dachflächen');
  for (const plane of largest.slice(0, 5)) {
    const richtung =
      plane.azimuthDeg === null ? 'horizontal' : compassLabel(deg(plane.azimuthDeg));
    console.log(
      `  ${nf.format(plane.areaM2).padStart(8)} m²  ` +
        `${nf.format(plane.tiltDeg).padStart(5)}°  ${richtung.padEnd(10)} ` +
        `Stand ${plane.surveyDate ?? '–'}`,
    );
  }

  if (writer !== null && geojson !== null) {
    const written = await writer.close();
    console.log(`\nGeoJSON: ${written} Flächen nach ${geojson}`);
    console.log('  Zum Ansehen die Datei auf https://geojson.io ziehen.');
  }

  const problems = validateReport(report);
  if (problems.length > 0) {
    console.error('\n❌ Validierung fehlgeschlagen:');
    for (const problem of problems) console.error(`  - ${problem}`);
    return 1;
  }
  console.log('\n✅ Validierungsschranken eingehalten\n');
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
