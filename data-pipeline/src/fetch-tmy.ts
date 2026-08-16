/**
 * Holt Einstrahlungsdaten von PVGIS und legt sie im Auslieferformat ab.
 *
 *   node --experimental-strip-types data-pipeline/src/fetch-tmy.ts \
 *     --lat 48.64543 --lon 13.76594 --out packages/pv/test/fixtures
 *
 * PVGIS sendet keine CORS-Header und ist aus dem Browser nicht erreichbar — deshalb
 * läuft dieser Schritt zur Build-Zeit. Zwei Dateien entstehen:
 *
 *   `tmy-<name>.bin`    das meteorologische Referenzjahr, 8760 Stunden, rund 86 KB
 *   `monatsmittel-<name>.json`  langjährige Monatsmittel der Globalstrahlung
 *
 * Beide werden gebraucht: Das Referenzjahr liefert den Stundenverlauf für Eigenverbrauch
 * und Speicher, die Monatsmittel ziehen es auf ein repräsentatives Jahr. Ohne diese
 * Korrektur weicht ein einzelner Monat bis zu 29% vom Mittel ab — siehe
 * `scaleToMonthlyMeans` in packages/pv/src/tmy.ts.
 *
 * PVGIS ist ein öffentlich finanzierter Dienst ohne kommerzielles Angebot: gedrosselt
 * abfragen, aussagekräftigen User-Agent senden, Ergebnisse zwischenspeichern.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { encodeTmy, HOURS_PER_YEAR } from '@oec/pv';

const API = 'https://re.jrc.ec.europa.eu/api/v5_2';

/**
 * User-Agent in konventioneller Form — und zwar aus zwei gemessenen Gründen:
 *
 * 1. **Nur ASCII.** Ein Umlaut im Header führt zu HTTP 403. HTTP-Header sind auf ASCII
 *    beschränkt, die Schutzschicht vor PVGIS setzt das durch.
 * 2. **Kein freier Fließtext nach der Klammer.** Die Form `Produkt/Version (Kommentar)`
 *    kommt durch; hängt man erklärende Prosa an, antwortet die WAF mit einer
 *    HTML-Sperrseite unter Status 200 — also ohne erkennbaren Fehler.
 *
 * Gemessen an denselben Abfragen im Abstand von Sekunden. Wer den Wert ändert, sollte
 * das nachprüfen, statt sich auf Plausibilität zu verlassen.
 */
const USER_AGENT =
  'Mozilla/5.0 (compatible; OpenEnergyCommunity/0.0; +https://github.com/openenergycommunity)';

/** Zeitraum der langjährigen Mittelung. SARAH2 deckt 2005–2020 ab. */
const YEAR_MIN = 2005;
const YEAR_MAX = 2020;

interface TmyRow {
  readonly 'G(h)': number;
  readonly 'Gb(n)': number;
  readonly 'Gd(h)': number;
  readonly T2m: number;
  readonly WS10m: number;
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Holt JSON von PVGIS.
 *
 * Bei zu vielen Abfragen kurz hintereinander liefert die Schutzschicht vor PVGIS eine
 * HTML-Seite mit Status 200 statt der erwarteten Daten. Ohne Prüfung schlägt das erst
 * beim JSON-Parsen mit einer unverständlichen Meldung fehl. Deshalb: Inhaltstyp prüfen,
 * verständlich melden, mit wachsendem Abstand erneut versuchen.
 */
async function getJson(url: string, attempts = 4): Promise<unknown> {
  let lastProblem = '';
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (attempt > 1) {
      const waitMs = 5000 * 2 ** (attempt - 2);
      console.log(`  ${lastProblem} — neuer Versuch in ${waitMs / 1000} s`);
      await sleep(waitMs);
    }

    const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
    const body = await response.text();

    if (!response.ok) {
      lastProblem = `HTTP ${response.status}`;
      continue;
    }
    if (!body.trimStart().startsWith('{')) {
      // Kein JSON: fast immer die Drosselungsseite.
      lastProblem = `Antwort ist kein JSON (${body.trimStart().slice(0, 40).replace(/\s+/g, ' ')}…)`;
      continue;
    }
    return JSON.parse(body);
  }
  throw new Error(
    `PVGIS liefert nach ${attempts} Versuchen keine Daten: ${lastProblem}\n` +
      `  ${url}\n` +
      '  Wahrscheinlich Drosselung. Später erneut versuchen und langsamer abfragen.',
  );
}

function parseArgs(argv: readonly string[]): {
  lat: number;
  lon: number;
  out: string;
  name: string;
} {
  const get = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index === -1 ? undefined : argv[index + 1];
  };
  const lat = Number(get('--lat'));
  const lon = Number(get('--lon'));
  const out = get('--out') ?? 'packages/pv/test/fixtures';
  const name = get('--name') ?? `${lat.toFixed(3)}_${lon.toFixed(3)}`;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new Error(
      'Aufruf: fetch-tmy.ts --lat <Breite> --lon <Länge> [--out <Ordner>] [--name <Kurzname>]',
    );
  }
  return { lat, lon, out, name };
}

async function main(): Promise<void> {
  const { lat, lon, out, name } = parseArgs(process.argv.slice(2));
  await mkdir(out, { recursive: true });

  console.log(`PVGIS: Referenzjahr für ${lat}, ${lon}`);
  const tmy = (await getJson(`${API}/tmy?lat=${lat}&lon=${lon}&outputformat=json`)) as {
    outputs: { tmy_hourly: readonly TmyRow[] };
    inputs: unknown;
  };

  const rows = tmy.outputs.tmy_hourly;
  if (rows.length !== HOURS_PER_YEAR) {
    throw new Error(`PVGIS liefert ${rows.length} Stunden statt ${HOURS_PER_YEAR}`);
  }

  const bytes = encodeTmy({
    lat,
    lon,
    ghi: rows.map((r) => r['G(h)']),
    dni: rows.map((r) => r['Gb(n)']),
    dhi: rows.map((r) => r['Gd(h)']),
    t2m: rows.map((r) => r.T2m),
    ws10m: rows.map((r) => r.WS10m),
  });
  const binPath = join(out, `tmy-${name}.bin`);
  await writeFile(binPath, bytes);
  console.log(`  ${binPath}  ${(bytes.length / 1024).toFixed(1)} KB`);

  // Höflichkeitspause zwischen zwei Abfragen desselben Dienstes.
  await new Promise((resolve) => setTimeout(resolve, 1500));

  console.log('PVGIS: langjährige Monatsmittel');
  const monthly = (await getJson(
    `${API}/MRcalc?lat=${lat}&lon=${lon}&horirrad=1&startyear=${YEAR_MIN}&endyear=${YEAR_MAX}&outputformat=json`,
  )) as { outputs: { monthly: readonly { month: number; 'H(h)_m': number }[] } };

  const sums = new Array<number>(12).fill(0);
  const counts = new Array<number>(12).fill(0);
  for (const row of monthly.outputs.monthly) {
    const m = row.month - 1;
    sums[m] = (sums[m] ?? 0) + row['H(h)_m'];
    counts[m] = (counts[m] ?? 0) + 1;
  }
  const means = sums.map((sum, m) => Number((sum / (counts[m] ?? 1)).toFixed(2)));

  const jsonPath = join(out, `monatsmittel-${name}.json`);
  await writeFile(
    jsonPath,
    `${JSON.stringify(
      {
        monthlyGhiKWh: means,
        quelle: `PVGIS MRcalc, SARAH2, Mittel ${YEAR_MIN}-${YEAR_MAX}`,
        abgerufen_am: new Date().toISOString().slice(0, 10),
        lat,
        lon,
      },
      null,
      1,
    )}\n`,
  );
  console.log(`  ${jsonPath}`);
  console.log(`  Jahressumme ${means.reduce((a, b) => a + b, 0).toFixed(0)} kWh/m²`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
