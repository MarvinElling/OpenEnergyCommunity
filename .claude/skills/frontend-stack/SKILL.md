---
name: frontend-stack
description: Programmierkonventionen für OpenEnergyCommunity — TypeScript-Strenge, Branded Types für physikalische Einheiten, Paketgrenzen, Web Worker, Zustandsverwaltung, Validierung an Systemgrenzen, Teststrategie. Vor jeder Code-Arbeit lesen: neue Module, Komponenten, Refactorings, Abhängigkeiten, Tests.
---

# Frontend und Codebasis

pnpm-Workspace-Monorepo. React 19, TypeScript, Vite. Kein Backend — siehe `CLAUDE.md`.

## Paketgrenzen sind hart

```
packages/*   →  reine Funktionen. Kein React-Import. Kein DOM. Kein fetch.
apps/web     →  darf alles importieren. Einziger Ort mit UI-Framework.
```

Die Domänenpakete müssen ohne Browser testbar und in einem Worker lauffähig sein. Ein
`import { useState }` in `packages/pv/` ist ein Fehler, kein Stilproblem. Ebenso ein
`fetch` — Daten werden hineingereicht, nicht geholt.

## Branded Types für Einheiten

Die klassische und teuerste Fehlerklasse in Energiemodellen ist die Verwechslung von
Leistung und Arbeit — kW gegen kWh — sowie von projizierter und geneigter Fläche. Der
Compiler fängt das ab:

```ts
declare const brand: unique symbol;
type Brand<T, B> = T & { readonly [brand]: B };

export type KW    = Brand<number, 'kW'>;    // Leistung
export type KWh   = Brand<number, 'kWh'>;   // Arbeit
export type KWp   = Brand<number, 'kWp'>;   // Nennleistung
export type Euro  = Brand<number, 'EUR'>;
export type Deg   = Brand<number, 'deg'>;
export type M2    = Brand<number, 'm2'>;
export type Years = Brand<number, 'a'>;

export const kWh = (n: number) => n as KWh;
```

Regeln:

- Jede Funktionssignatur an einer Paketgrenze nutzt Branded Types, keine nackten `number`
- Umrechnungen leben in genau einer Datei je Paket, `units.ts`, und sind dort benannt:
  `energyFromPower(p: KW, h: Hours): KWh`
- Flächen werden nie ohne Qualifizierer geführt: `projectedArea` gegen `tiltedArea`.
  Diese Verwechslung war bereits in den LoD2-Rohdaten angelegt.
- Prozent und Faktor nicht mischen. Intern immer Faktor (0…1), Prozent nur in der Anzeige.

## TypeScript-Strenge

In der Wurzel-`tsconfig.json`, ohne Ausnahmen in Unterpaketen:

```jsonc
"strict": true,
"noUncheckedIndexedAccess": true,   // 8760-Schritt-Schleifen greifen ständig indiziert zu
"exactOptionalPropertyTypes": true,
"noImplicitOverride": true,
"noFallthroughCasesInSwitch": true,
"erasableSyntaxOnly": true
```

- Kein `any`. `unknown` plus Verengung.
- Kein `!` als Non-Null-Assertion ohne Kommentar, der begründet, warum es sicher ist.
- Kein `as` zum Wegtypisieren. Ausnahme: die Branded-Type-Konstruktoren oben.
- `@ts-expect-error` nur mit Begründung im gleichen Kommentar, nie `@ts-ignore`.

## Systemgrenzen validieren

Alles, was von außen kommt, ist nicht vertrauenswürdig und wird mit einem Zod-Schema
geprüft, bevor es die Domäne erreicht:

- importierte Projektdatei
- Zustand aus der URL
- `localStorage`
- geladene Kacheldaten und Regelwerk-JSON

Das ist zugleich eine Sicherheitsgrenze — siehe Skill `security`. Ein Schema-Fehler führt
zu einer verständlichen Meldung, nie zu Teilübernahme oder stillem Standardwert.

## Zustand

Ein einziger, **serialisierbarer** Projektzustand. Er muss verlustfrei in JSON und in
einen komprimierten URL-Parameter überführbar sein — das ist die gesamte Persistenz, weil
es keine Anmeldung gibt.

- Keine Klasseninstanzen, keine `Map`/`Set`, keine `Date`-Objekte im Zustand.
  ISO-8601-Strings.
- Abgeleitete Werte werden **nie** gespeichert, immer berechnet. Ein gespeichertes
  Ergebnis, das nicht mehr zu seinen Eingaben passt, ist die gefährlichste Fehlerart in
  diesem Produkt.
- Der Zustand trägt eine `schemaVersion` mit Migrationspfad. Alte geteilte Links müssen
  weiter funktionieren oder sauber ablehnen.

## Web Worker

Die Simulation läuft **nie** auf dem Hauptthread. Ein Sweep über kWp × Speichergröße sind
mehrere Millionen Zeitschritte.

- Comlink für die Worker-Schnittstelle
- Ergebnisse als `Float32Array` mit `Transferable` übergeben, nicht als Objektgraph
- Laufende Berechnungen sind abbrechbar — der Nutzer dreht an einem Regler und erwartet,
  dass die vorherige Rechnung verworfen wird
- Fortschritt melden, wenn eine Berechnung über 400 ms dauert

## Tests

Vitest. Was getestet wird, ist wichtiger als eine Abdeckungsquote:

- **Golden Tests** für jedes numerische Modell gegen eine externe Referenz. Details in
  Skill `simulation-engine`.
- **Eigenschaftstests** für Invarianten: Energieerhaltung, Monotonie (mehr Module
  erzeugen nie weniger Strom), Grenzwerte (Speicher 0 kWh verhält sich wie kein Speicher)
- **Rundreise-Tests** für Zustand: Objekt → URL → Objekt ist identisch
- **Schema-Tests** für jede Regelwerkdatei gegen ihr Zod-Schema, im CI
- Momentaufnahmen-Tests nur für stabiles Markup, nie für Zahlen

## Abhängigkeiten

Jede Abhängigkeit ist Angriffsfläche in einem Bundle ohne Backend. Vor dem Hinzufügen:
Lässt sich das in unter 50 Zeilen selbst schreiben? Dann selbst schreiben.

Gesetzt: `react`, `zod`, `comlink`, `maplibre-gl`, `pmtiles`, `zustand`.
Nicht gesetzt und begründungspflichtig: alles andere. Kein Datums-Framework, keine
Utility-Sammlung, keine Komponentenbibliothek.

## Fehlerbehandlung

Keine stillen Fallbacks. Wenn eine Dachfläche keine gültige Normale liefert, wird sie als
ungültig markiert und dem Nutzer angezeigt — nicht mit 30° Standardneigung ersetzt. Ein
geschätzter Wert, der wie ein Messwert aussieht, ist der schlimmstmögliche Ausgang für
dieses Produkt.
