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
pnpm test         # 150 Tests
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

Im Hintergrund verlegt ein Web Worker die Module: einzeln platziert, mit Randabstand zu
jeder Dachkante, in der günstigeren von zwei Modullagen, und bei Flachdach mit
Reihenabstand gegen gegenseitige Verschattung. Auf der Karte sind die verlegten Module
der ausgewählten Flächen zu sehen.

**Ohne Luftbild-Grundkarte.** Die Lizenzfrage für Kachelbilder ist offen; die
Dachflächen selbst sind der Inhalt. Eine Grundkarte lässt sich später als zusätzliche
Quelle einhängen.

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
| PMTiles-Erzeugung | offen |
| Ertrags- und Verbrauchsmodell | offen |
| Betreibermodelle, Finanzierung | offen |

Der Meilensteinplan steht in [KONZEPT.md](KONZEPT.md#8-meilensteine).

## Aufbau

```
packages/geo/      Geometrie, Koordinaten, Modulbelegung, Einheiten als Branded Types
                   — kein React, kein DOM, im Browser wie in Node lauffähig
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
