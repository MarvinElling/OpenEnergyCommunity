# OpenEnergyCommunity

Kostenloses, quelloffenes Planungswerkzeug für Bürgerenergiegenossenschaften und
PV-Projektierer. Von der Adresse über die Dachbelegung bis zum Business Case.

Konzept und Messprotokolle: [KONZEPT.md](KONZEPT.md)

---

## Voraussetzungen

- Node.js ≥ 22 (getestet mit 24)
- pnpm über Corepack

```bash
corepack enable pnpm
pnpm install
```

## Prüfen

```bash
pnpm test         # 340 Tests
pnpm lint         # Biome: Linter und Formatter
pnpm typecheck    # TypeScript im strict-Modus, keine Ausgabe = in Ordnung
```

Der Testlauf braucht kein Netz und keine Kacheldaten — die Prüfstücke liegen im Code.

Interessant sind vor allem die 80 Rundreise-Tests in
[packages/geo/test/geometry.test.ts](packages/geo/test/geometry.test.ts): sie bauen aus
einer gegebenen Neigung und Ausrichtung eine Dachfläche im Raum und prüfen, ob die
Auswertung genau diese beiden Werte zurückgewinnt.

## Extraktor an echten Daten ausprobieren

Eine LoD2-Kachel der Bayerischen Vermessungsverwaltung laden und auswerten:

```bash
curl -o kacheln/850_5398.gml \
  https://download1.bayernwolke.de/a/lod2/citygml/850_5398.gml

pnpm extract kacheln/850_5398.gml --min-area 50
```

Erwartete Ausgabe für diese Kachel: 111 Gebäude, 235 Dachflächen, Median der
Schrägdachneigung 26°, 14.212 m² Gesamtdachfläche, größte Einzelfläche 584,2 m² nach
Südwest bei 20,8° Neigung.

Aufschlussreich ist der Block **Gegenprobe Attribut „Dachneigung"**: Er meldet, dass
97,9% der mitgelieferten Neigungswerte um mehr als 5° von der tatsächlichen Geometrie
abweichen. Deshalb rechnet die Pipeline grundsätzlich selbst — Hintergrund in
[.claude/skills/geodata-pipeline/SKILL.md](.claude/skills/geodata-pipeline/SKILL.md).

### Die Dächer ansehen

```bash
pnpm extract kacheln/850_5398.gml --min-area 50 --geojson kacheln/dachflaechen.geojson
```

Die erzeugte Datei auf [geojson.io](https://geojson.io) ziehen — die Dachflächen liegen
an ihrem Platz auf der Karte, eingefärbt nach Ausrichtung: warm für südnahe Flächen,
kühl für nordnahe. Die Färbung ist eine Orientierungshilfe, **keine Ertragsaussage**.

Diese Kachel liegt in Thalberg, Gemeinde Wegscheid im Landkreis Passau. Jede Fläche
trägt Neigung, Ausrichtung, Größe, Trauf- und Firsthöhe sowie das Aktualitätsdatum des
Grundrisses.

GeoJSON ist bewusst nicht das Auslieferformat — das wird PMTiles. Es bleibt daneben als
Sichtprüfung: Wenn die Pipeline einen Fehler hat, sieht man ihn hier in Sekunden.

## Die App starten

```bash
pnpm extract kacheln/850_5398.gml --min-area 30 \
  --geojson apps/web/public/dachflaechen.geojson

pnpm --filter @oec/web dev
```

Öffnet auf `http://localhost:5173`. Die Karte zeigt auf das größte Gebäude der Kachel;
über die Liste links lässt sich jede Fläche an- und abwählen, ein Klick zeigt sie auf
der Karte. Kennzahlen aktualisieren sich sofort — es gibt keinen Rechnen-Knopf und
keine Schrittfolge.

Im Hintergrund rechnet ein Web Worker die ganze Kette: Module einzeln platziert mit
Randabstand zu jeder Dachkante, Horizontprofil aus den Nachbargebäuden, dann 8760
Stunden Ertrag. Für eine Kachel mit 138 Dachflächen dauert das rund vier Sekunden, mit
Fortschrittsanzeige. Auf der Karte sind die verlegten Module der ausgewählten Flächen
zu sehen.

Aufschlussreich ist der Vergleich zweier Hälften desselben Satteldachs: gleich viele
Module, aber ein Drittel Ertragsunterschied zwischen Südwest und Nordost.

Beim Laden ist das **Gebäude** mit der größten Dachfläche vorausgewählt, nicht die ganze
Kachel — eine Genossenschaft bewertet ein Dach, nicht ein Dorf. Rechts stehen
Energieflussdiagramm und Monatsbilanz; Lastprofil, Jahresverbrauch, Speichergröße und
Einspeisegrenze lassen sich links unmittelbar verstellen.

**Ohne Luftbild-Grundkarte.** Die Lizenzfrage für Kachelbilder ist offen; die
Dachflächen selbst sind der Inhalt. Eine Grundkarte lässt sich später als zusätzliche
Quelle einhängen.

## Einstrahlungsdaten holen

```bash
pnpm fetch-tmy --lat 48.64543 --lon 13.76594 --name thalberg
```

Holt von PVGIS ein meteorologisches Referenzjahr (8760 Stunden, rund 86 KB) und die
langjährigen Monatsmittel. Läuft zur Build-Zeit, weil PVGIS keine CORS-Header sendet und
aus dem Browser nicht erreichbar ist.

**Beide Dateien werden gebraucht.** Ein Referenzjahr setzt sich aus Monaten verschiedener
realer Jahre zusammen: Für Thalberg stammt der April aus 2007 und liegt 29% über dem
Mittel von 2005–2020, der März 13% darunter — bei nur 1,5% Abweichung in der
Jahressumme. Ohne die Korrektur auf die Monatsmittel wäre ein Monatsdiagramm
irreführend. `scaleToMonthlyMeans` zieht die Monatssummen zurecht und lässt den
Stundenverlauf unangetastet, der für Eigenverbrauch und Speicher gebraucht wird.

## Lastprofile holen

```bash
pnpm fetch-loadprofiles
```

Holt die BDEW-Standardlastprofile der Fassung 2025 (H25 Haushalt, G25 Gewerbe, L25
Landwirtschaft, P25 Wärmepumpe, S25 Speicherheizung) aus `oemof/oemof-demand` (MIT).

⚠️ **Standardlastprofile sind geglättete Mittelwerte über viele Abnehmer.** Für ein
einzelnes Gebäude überschätzen sie die Eigenverbrauchsquote systematisch, weil reale
Lasten spitz sind. Bei Kirchen ist der Effekt besonders groß. Sobald ein gemessener
Lastgang vorliegt, ist `hourlyFromSeries` der Vorzugsweg.

### Andere Kacheln finden

Der vollständige Katalog liegt als Metalink vor:

```
https://geodaten.bayern.de/odd/a/lod2/citygml/meta/metalink/09.meta4
```

Die Dateinamen folgen dem Muster `<Ostwert>_<Nordwert>.gml` in Kilometern nach
EPSG:25832. Bitte gedrosselt laden — es handelt sich um einen Behördenserver ohne
kommerzielles Angebot.

## Stand

| Baustein | Zustand |
|---|---|
| Geometrie: Neigung, Azimut, Fläche, Prüfschranken | läuft, getestet |
| CityGML-Leser, streamend | läuft, an echten Kacheln geprüft |
| Auswertung mit Validierungsbericht | läuft |
| Koordinatentransformation nach WGS84 | läuft, gegen PROJ 9.5.1 geprüft |
| GeoJSON-Ausgabe zur Sichtprüfung | läuft |
| Kartenoberfläche mit Auswahl | läuft |
| Modul-Belegung mit Randabständen | läuft, im Web Worker |
| Sonnenstand, Einstrahlung, Ertrag | läuft, gegen pvlib und PVGIS geprüft |
| Verschattung durch Nachbargebäude | läuft |
| Verschattung durch Bewuchs und Gelände | offen |
| Lastprofile (BDEW 2025) | läuft |
| Speicher-Dispatch, Eigenverbrauch, Autarkie | läuft |
| Energieflussdiagramm und Monatsbilanz | läuft |
| EEG-Regelwerk mit Herkunftszwang | läuft |
| Volleinspeisung, Überschusseinspeisung | läuft |
| Stromsteuer und Befreiung (StromStG) | läuft |
| Modellvergleich mit Kipppunkt | läuft |
| Mieterstrom (§ 21), § 42b EnWG | offen — Datensätze bewusst nicht hinterlegt |
| Netzentgelte, Umlagen, Umsatzsteuer | offen |
| Direktvermarktung, negative Preise (§ 51) | offen |
| Cashflow über 25 Jahre, Finanzierungswasserfall | läuft |
| Kapitalwert, IRR, Amortisation, LCOE, Kapitaldienstdeckung | läuft |
| Ausgabe in der Oberfläche | offen |
| PMTiles-Erzeugung | offen |
| Ertrags- und Verbrauchsmodell | offen |
| Betreibermodelle, Finanzierung | offen |

Der Meilensteinplan steht in [KONZEPT.md](KONZEPT.md#8-meilensteine).

## Aufbau

```
packages/geo/      Geometrie, Koordinaten, Modulbelegung, Einheiten als Branded Types
                   — kein React, kein DOM, im Browser wie in Node lauffähig
packages/pv/       Sonnenstand, Einstrahlung, Verschattung, Ertrag, Referenzjahr-Format
packages/load/     BDEW-Lastprofile, Feiertage, Lastgang-Import
packages/battery/  Speicher-Dispatch, Energieflüsse, Eigenverbrauch und Autarkie
packages/units/    Physikalische Einheiten als Branded Types — Grundlage aller Pakete
packages/regulatory/ EEG und StromStG als versionierte Daten mit Herkunftszwang
packages/finance/  Cashflow, Finanzierungswasserfall, Investitionskennzahlen
data-pipeline/     CityGML → geprüfte Dachebenen → GeoJSON, läuft in Node
apps/web/          Oberfläche: React, MapLibre, Belegung im Web Worker
.claude/skills/    Verbindliche Konventionen für Design, Code, Recht, Sicherheit
```

## Lizenz

[AGPL-3.0-or-later](LICENSE). Wer eine geänderte Fassung über ein Netzwerk anbietet,
muss den Quelltext der betriebenen Fassung zugänglich machen.

Die verarbeiteten Geodaten stehen unter den Bedingungen ihrer amtlichen Quellen und sind
davon getrennt zu betrachten. **Die Lizenzbedingungen der bayerischen LoD2-Daten sind
noch nicht abschließend verifiziert** — siehe
[.claude/skills/rechtliches/SKILL.md](.claude/skills/rechtliches/SKILL.md). Vor einer
Veröffentlichung muss das geklärt und die geforderte Namensnennung übernommen werden.
