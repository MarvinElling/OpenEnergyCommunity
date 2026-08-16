# OpenEnergyCommunity

Kostenloses, quelloffenes Planungswerkzeug für Bürgerenergiegenossenschaften und
PV-Projektierer. Von der Adresse über die Dachbelegung bis zum Business Case.

Vision: [projekt.md](projekt.md) · Geschärftes Konzept: [KONZEPT.md](KONZEPT.md)

---

## Nicht verhandelbar

| | |
|---|---|
| Hosting | GitHub Pages, **statisch**. Kein Backend, keine Datenbank, kein Server. |
| Zugang | Ohne Anmeldung, kostenlos, keine Bezahlschranke |
| Secrets | **Keine.** Alles im Bundle ist öffentlich. Ein API-Key im Code ist ein Leak. |
| Laufzeit-Abhängigkeiten | Keine CDNs, keine externen Skripte, keine Analytics |
| Sprache | UI und Doku auf Deutsch. Code, Bezeichner und Commits auf Englisch. |
| Zahlenformat | `Intl.NumberFormat('de-DE')` — Komma als Dezimaltrenner, überall |

Diese Punkte sind Konsequenz aus Zielgruppe und Hosting, nicht Geschmack. Wenn eine
Anforderung damit kollidiert, ist das eine Entscheidung für den Menschen — nicht still
umgehen.

---

## Verifizierte Grundlagen

Gemessen, nicht angenommen. Details und Messprotokoll in [KONZEPT.md](KONZEPT.md).

- **GitHub Pages beherrscht Range-Requests und sendet `access-control-allow-origin: *`.**
  Damit funktionieren PMTiles-Archive ohne Backend.
- **Bayerns LoD2-Attribute `Dachneigung` und `Dachorientierung` sind unbrauchbar** —
  98% Abweichung >5° gegenüber der Geometrie, Flachdächer tragen den Sentinel `90.000`.
  Neigung und Azimut werden **immer** aus der Polygonnormalen gerechnet. Siehe Skill
  `geodata-pipeline`.
- **PVGIS sendet keine CORS-Header** → nur zur Build-Zeit nutzbar, nie aus dem Browser.
- Nominatim und Overpass senden `*` → zur Laufzeit nutzbar, unter Beachtung der
  Nutzungsrichtlinien.
- Rohdaten Bayern LoD2: 18.297 Kacheln, 141,75 GB. Gemessener Kompressionsfaktor der
  Extraktion: **605×**.

---

## Architektur

```
apps/web/              React + TypeScript + Vite + MapLibre + PMTiles
packages/units/        Physikalische Einheiten als Branded Types — Grundlage aller Pakete
packages/geo/          Dachflächen, Modul-Packing, Nahhorizont
packages/pv/           Einstrahlung, POA, Temperatur, DC→AC, Degradation
packages/load/         BDEW-Lastprofile, Feiertage, Lastgang-Import
packages/battery/      Speicher-Dispatch, Energieflüsse, Eigenverbrauch und Autarkie
packages/regulatory/   Regelwerk als versionierte JSON-Daten
packages/finance/      Cashflow, Finanzierungswasserfall, IRR/NPV/DSCR
packages/optimizer/    Sweep kWp × kWh im Web Worker
data-pipeline/         CityGML → PMTiles, läuft in GitHub Actions
```

**Die Pakete unter `packages/` importieren kein React.** Sie sind reine, testbare
Funktionen. Nur `apps/web` kennt das UI-Framework.

Die Kacheldaten liegen in einem **eigenen Repo** und werden per
`upload-pages-artifact` deployt, nicht über git. Das umgeht das 100-MB-Limit pro Datei
und die History-Explosion bei Datenupdates.

---

## Skills

| Skill | Wofür |
|---|---|
| `design-system` | Farben, Typografie, Abstände, Energiefluss-Semantik, Zahlendarstellung |
| `ux-patterns` | Ablauf ohne Wizard, Detailstufen, Zustände, Variantenvergleich, Steckbrief |
| `ergebnis-visualisierung` | Welche Darstellung welche Frage beantwortet, Regeln gegen Irreführung |
| `frontend-stack` | React/TypeScript-Konventionen, Branded Types für Einheiten, Worker, Tests |
| `simulation-engine` | Numerik, Determinismus, Energieerhaltung, Golden Tests |
| `geodata-pipeline` | CityGML, Koordinatensysteme, PMTiles, Rate Limits |
| `energierecht` | EEG/EnWG als Daten, Quellenpflicht, Betreibermodelle |
| `security` | CSP, untrusted Input, Lieferkette, Actions-Härtung |
| `rechtliches` | Datenlizenzen, DSGVO, Impressum, Haftung, Barrierefreiheit |

---

## Parallele Arbeit in mehreren Worktrees

An diesem Projekt wird zeitweise in mehreren Git-Worktrees gleichzeitig gearbeitet, je
einer mit eigener Sitzung und eigenem `node_modules`. Damit sich die Zweige nicht in die
Quere kommen, gilt eine feste Zuständigkeit:

| Zweig | Worktree | Besitzt |
|---|---|---|
| `feat/mieterstrom` | `../oec-regulatorik` | `packages/regulatory` |
| `feat/pmtiles` | `../oec-pipeline` | `data-pipeline` |
| `feat/verschattung` | `../oec-ertrag` | `packages/pv` |
| Integration | Hauptverzeichnis | `apps/web`, `packages/optimizer`, gemeinsame Dateien |

**Drei Regeln, die das zusammenhalten:**

1. **Kein Zweig ändert Pakete, die er nicht besitzt.** Wird eine fremde Änderung
   gebraucht, wird sie angefragt statt vorgenommen.
2. **`packages/units` ist eingefroren**, solange parallel gearbeitet wird. Acht Pakete
   hängen daran; jede Änderung dort bricht alle anderen Zweige.
3. **Gemeinsame Dateien ändert nur die Integration**: `pnpm-lock.yaml`,
   `vitest.config.ts`, `biome.json`, `tsconfig*.json`, `CLAUDE.md`, `README.md`,
   `.github/`.

Ein neues Paket braucht nur sein eigenes Verzeichnis und einen Eintrag im Lockfile —
`pnpm-workspace.yaml` erfasst `packages/*` über ein Muster, und Vitest wie TypeScript
lösen die Pakete über die pnpm-Verknüpfungen auf. Es gibt bewusst **keine** Alias- oder
`paths`-Listen, die je Paket gepflegt werden müssten.

Zusammengeführt wird nach Abhängigkeit: reine Paketzweige zuerst, die Integration zuletzt.
Jeder Merge erst, wenn die CI grün ist.

---

## Arbeitsweise

**Umfang wird nicht eigenmächtig gekürzt.** Wenn etwas groß ist, ist die Antwort eine
Reihenfolge aus einzeln lauffähigen Meilensteinen — nicht ein reduziertes Ergebnis.
Aufwand und Risiko klar benennen, aber als Planungsgrundlage.

**Keine Zahl ohne Herkunft.** Jeder Vorschlagswert in der App führt Quelle und Stand
mit. Das gilt genauso für Werte im Code: kein regulatorischer Wert aus dem Gedächtnis,
immer belegt. Siehe Skill `energierecht`.

**Keine stillen Fallbacks.** Fehlende oder unplausible Daten führen zu einem sichtbaren
Fehler, nie zu einem geschätzten Ersatzwert, der wie ein Messwert aussieht.

**Ehrlichkeit über Grenzen ist ein Produktmerkmal.** Wo das Modell nicht trägt — LoD2
kennt keine Gauben, Speicher rechnen sich oft nicht, der Netzanschluss ist meist die
bindende Restriktion — wird das angezeigt, nicht wegoptimiert.
