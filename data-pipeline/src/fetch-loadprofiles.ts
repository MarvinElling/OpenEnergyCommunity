/**
 * Holt die BDEW-Standardlastprofile und legt sie im Auslieferformat ab.
 *
 *   node --experimental-strip-types data-pipeline/src/fetch-loadprofiles.ts
 *
 * Quelle ist `oemof/oemof-demand` (MIT), das die Tabellen der BDEW-Profile enthält.
 * Die Profile selbst stammen vom Bundesverband der Energie- und Wasserwirtschaft.
 *
 * Verwendet werden die **Profile der Fassung 2025** (H25, G25, L25, P25, S25). Sie lösen
 * nach Monat und Tagtyp auf und ersetzen damit die Dynamisierungsformel der älteren
 * Fassung, die nur nach Jahreszeit unterschied.
 *
 * ⚠️ Standardlastprofile sind **geglättete Mittelwerte über viele Abnehmer**. Für ein
 * einzelnes Gebäude überschätzen sie die Eigenverbrauchsquote systematisch, weil reale
 * Lasten spitzer sind. Siehe .claude/skills/energierecht/SKILL.md
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const BASE =
  'https://raw.githubusercontent.com/oemof/oemof-demand/dev/src/oemof/demand/bdew/bdew_data';

const USER_AGENT =
  'Mozilla/5.0 (compatible; OpenEnergyCommunity/0.0; +https://github.com/openenergycommunity)';

/** Die BDEW-Profile der Fassung 2025 und wofür sie stehen. */
const PROFILES = {
  H25: 'Haushalt',
  G25: 'Gewerbe',
  L25: 'Landwirtschaft',
  P25: 'Wärmepumpe',
  S25: 'Speicherheizung',
} as const;

const MONTHS = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
] as const;

/** SA = Samstag, FT = Sonn- und Feiertag, WT = Werktag. */
const DAY_TYPES = ['SA', 'FT', 'WT'] as const;

const QUARTERS_PER_DAY = 96;

function parseCsv(text: string): string[][] {
  return text
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => line.split(','));
}

/**
 * Wandelt eine Profildatei in `[Monat][Tagtyp][Viertelstunde]`.
 *
 * Die Kopfzeilen tragen Monatsnamen und Tagtypen getrennt; die Zuordnung wird über
 * beide gemeinsam aufgebaut, statt sich auf die Spaltenreihenfolge zu verlassen.
 */
function convert(text: string, name: string): number[][][] {
  const rows = parseCsv(text);
  const monthRow = rows[0];
  const typeRow = rows[1];
  if (monthRow === undefined || typeRow === undefined) {
    throw new Error(`${name}: Kopfzeilen fehlen`);
  }

  const data = rows.slice(2).filter((r) => (r[0] ?? '').includes(':'));
  if (data.length !== QUARTERS_PER_DAY) {
    throw new Error(`${name}: ${data.length} Viertelstunden statt ${QUARTERS_PER_DAY}`);
  }

  const result: number[][][] = MONTHS.map(() =>
    DAY_TYPES.map(() => new Array<number>(QUARTERS_PER_DAY).fill(0)),
  );

  let assigned = 0;
  for (let column = 1; column < monthRow.length; column++) {
    const monthIndex = MONTHS.indexOf((monthRow[column] ?? '').trim() as never);
    const typeIndex = DAY_TYPES.indexOf((typeRow[column] ?? '').trim() as never);
    if (monthIndex < 0 || typeIndex < 0) continue;

    for (let quarter = 0; quarter < QUARTERS_PER_DAY; quarter++) {
      const value = Number(data[quarter]?.[column]);
      if (!Number.isFinite(value)) {
        throw new Error(`${name}: unlesbarer Wert in Spalte ${column}, Zeile ${quarter}`);
      }
      const bucket = result[monthIndex]?.[typeIndex];
      if (bucket !== undefined) bucket[quarter] = Number(value.toFixed(4));
    }
    assigned += 1;
  }

  const expected = MONTHS.length * DAY_TYPES.length;
  if (assigned !== expected) {
    throw new Error(`${name}: ${assigned} Spalten zugeordnet statt ${expected}`);
  }
  return result;
}

async function main(): Promise<void> {
  const out = 'packages/load/data';
  await mkdir(out, { recursive: true });

  const profiles: Record<string, { bezeichnung: string; werte: number[][][] }> = {};

  for (const [code, bezeichnung] of Object.entries(PROFILES)) {
    const url = `${BASE}/${code.toLowerCase()}.csv`;
    const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
    if (!response.ok) {
      throw new Error(`${code}: HTTP ${response.status} von ${url}`);
    }
    const werte = convert(await response.text(), code);
    profiles[code] = { bezeichnung, werte };

    const total = werte.flat(2).reduce((a, b) => a + b, 0);
    console.log(`  ${code}  ${bezeichnung.padEnd(16)} Summe ${total.toFixed(0)}`);
    // Höflichkeitspause gegenüber der Quelle.
    await new Promise((resolve) => setTimeout(resolve, 400));
  }

  const path = join(out, 'bdew-2025.json');
  await writeFile(
    path,
    `${JSON.stringify(
      {
        quelle:
          'BDEW-Standardlastprofile Fassung 2025, Tabellen aus oemof/oemof-demand (MIT)',
        quelle_url: 'https://github.com/oemof/oemof-demand',
        abgerufen_am: new Date().toISOString().slice(0, 10),
        aufbau: 'werte[Monat 0-11][Tagtyp 0=SA 1=FT 2=WT][Viertelstunde 0-95]',
        hinweis:
          'Geglättete Mittelwerte über viele Abnehmer. Für ein einzelnes Gebäude ' +
          'überschätzen sie die Eigenverbrauchsquote systematisch.',
        profile: profiles,
      },
      null,
      0,
    )}\n`,
  );
  console.log(`\n  ${path}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
