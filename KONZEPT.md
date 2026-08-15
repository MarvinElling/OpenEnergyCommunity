# OpenEnergyCommunity — Konzept

Geschärfte Fassung von [projekt.md](projekt.md). Die Originaldatei bleibt als Vision-Dokument bestehen.

**Stand:** 2026-08-15

---

## 1. Positionierung

PV-Ertragsrechner gibt es reichlich — PVGIS, PV\*SOL, Sunny Design, die Solarkataster der Länder.
Was es praktisch nicht gibt: ein sauberes Modell des **genossenschaftlichen Finanzierungs- und
Betreibermodells**. Mitgliederanteile mit Dividendenerwartung, Nachrangdarlehen mit
unterschiedlichen Zinsen und Laufzeiten, KfW plus Hausbank im Wasserfall, Liquiditätsplanung über
25 Jahre, Kapitaldienstdeckung für die Bank.

Der Ertragsteil ist Commodity. Der Business-Case-Teil ist das Produkt.

**Zielgruppe:** Bürgerenergiegenossenschaften und PV-Projektierer.
**Kernaufgabe:** Eingehende Dachanfragen bewerten — von der Adresse bis zur Renditeaussage.

---

## 2. Festgelegte Entscheidungen

| Frage | Entscheidung |
|---|---|
| Herzstück v1 | Dachflächenermittlung und Belegung |
| Dachdaten | Automatisch aus amtlichen LoD2-Gebäudemodellen |
| Erste Region | Bayern |
| Betreibermodelle in v1 | Alle vier (siehe §5) |
| Zentrale Kennzahl | IRR, immer zusammen mit Kapitalwert bei genanntem Kalkulationszins |
| Hosting | GitHub Pages, statisch, kein Backend |
| Zugang | Ohne Anmeldung, kostenlos, Open Source |
| Lizenz | **AGPL-3.0** — verhindert stille kommerzielle Aneignung, ohne die Zielgruppe auszusperren |

### Warum IRR nicht allein steht

Bei 25 Jahren Laufzeit mit Finanzierungswasserfall unterscheiden sich Eigenkapital- und
Gesamtkapital-IRR je nach Hebel dramatisch. Mehrfache Vorzeichenwechsel im Cashflow (etwa beim
Wechselrichtertausch) können mathematisch mehrere gültige IRRs erzeugen. Deshalb wird die IRR nie
ohne Kapitalwert und expliziten Kalkulationszins ausgegeben — sonst werden zwei Projekte falsch
verglichen.

---

## 3. Technische Grundlagen — verifiziert

Alle folgenden Punkte sind gemessen, nicht angenommen.

### GitHub Pages trägt die Architektur

```
HTTP/2 206
accept-ranges: bytes
content-range: bytes 0-99/1004
access-control-allow-origin: *
```

Range-Requests und CORS funktionieren. Damit sind PMTiles-Archive nutzbar: eine große Datei auf
Pages, der Client holt per Byte-Range genau die benötigte Kachel. Kein Backend, keine Datenbank.

### Die Rohdaten passen nicht — die extrahierten schon

| | |
|---|---|
| LoD2-Kacheln Bayern | 18.297 CityGML-Dateien |
| Volumen Bayern, gezippt | **141,75 GB** |
| Budget GitHub Pages | ~1 GB |
| **Gemessener Kompressionsfaktor** | **605×** (1,57 MB → 2,6 KB) |
| Hochrechnung Bayern | Größenordnung 150–400 MB |

Die Hochrechnung stammt aus einer einzelnen Stichprobenkachel und ist vor dem Bulk-Lauf an
weiteren Kacheln zu validieren. Die Kachelgrößen sind rechtsschief verteilt (Median 3,67 MB,
Mittel 7,75 MB, Maximum 161 MB), städtische Kacheln sind also deutlich dichter.

### Datenquelle Bayern

- Katalog: `https://geodaten.bayern.de/odd/a/lod2/citygml/meta/metalink/09.meta4`
- Kacheln: `https://download1.bayernwolke.de/a/lod2/citygml/<x>_<y>.gml`
- Format: **CityGML 1.0** (nicht 2.0 — Namespace `.../citygml/building/1.0`)
- CRS: `ETRS89_UTM32*DE_DHHN2016_NH` → EPSG:25832, Höhen DHHN2016
- Lizenz: vor Veröffentlichung prüfen und Namensnennung in der App einbauen

### ⚠️ Kritisch: gelieferte Winkelattribute sind unbrauchbar

Bayern liefert pro `RoofSurface` die Attribute `Dachneigung` und `Dachorientierung`. **Sie dürfen
nicht verwendet werden.**

Messung an 235 Dachflächen einer realen Kachel:

```
Attribut 'Dachneigung' weicht >5° von der Geometrie ab:  230/235  (98%)
```

Bei Flachdächern steht dort `Dachneigung 90.000` und `Dachorientierung -1.000` — Sentinel-Werte,
keine Winkel. Eine Pipeline, die darauf aufbaut, modelliert **jedes Flachdach in Bayern als
senkrechte Wand**. Das Ergebnis wäre falsch, aber plausibel genug, um lange unentdeckt zu bleiben.

**Konsequenz:** Neigung und Azimut werden ausschließlich aus der Polygonnormalen berechnet
(Newell-Verfahren). Die Gegenprobe stimmt: das Attribut `Flaeche` deckt sich exakt mit der
berechneten 3D-Fläche, und die berechneten Neigungen sind stimmig (Satteldächer Median 26,2°,
Flachdächer 0,0°).

### Was LoD2 mitliefert und brauchbar ist

- `bldg:RoofSurface` ist **semantisch annotiert** — Dachflächen müssen nicht aus Volumenkörpern
  rekonstruiert werden
- `Flaeche` — verifiziert korrekt
- `roofType` — AdV-Codeliste (1000 Flachdach, 2100 Pultdach, 3100 Satteldach, 3200 Walmdach …)
- `Grundrissaktualitaet` — **Aktualitätsdatum pro Gebäude**, in der Stichprobe 2024-06-28.
  Gehört in die UI, damit die Datenaktualität sichtbar ist.
- `HoeheGrund`, `HoeheDach`, `NiedrigsteTraufeDesGebaeudes` — Grundlage der Verschattungsrechnung

### Weitere geprüfte Endpunkte

| Dienst | CORS | Nutzung |
|---|---|---|
| Nominatim (Adresssuche) | `*` | direkt zur Laufzeit |
| Overpass (OSM) | `*` | direkt zur Laufzeit |
| **PVGIS** | **keine** | **nur zur Build-Zeit** |

PVGIS ist aus dem Browser nicht aufrufbar. Das ist kein Problem, sondern die bessere Lösung:
Einstrahlungsdaten werden zur Build-Zeit als TMY für ein Deutschlandraster (0,25°) geholt und als
komprimierte Int16-Binärdateien abgelegt, ~60 KB je Zelle. Der Client lädt genau eine Zelle.
Schneller, offline-fähig, kein Rate-Limit, keine Laufzeitabhängigkeit von einem fremden Dienst.

---

## 4. Architektur

### Datenhaltung

Die Kacheldaten kommen in ein **eigenes Repo** und werden **nicht über git** ausgeliefert, sondern
per `upload-pages-artifact` direkt als Pages-Artefakt deployt. Damit entfallen sowohl das
100-MB-Limit pro Datei als auch die History-Explosion bei jedem Datenupdate. Öffentliche Repos
haben unbegrenzte Actions-Minuten.

### Verschattung wird gerechnet, nicht ausgeliefert

Der **Nahhorizont** (Nachbargebäude, der dominante Effekt) wird im Browser aus den
Nachbargebäuden mit First- und Traufhöhe berechnet — die liegen ohnehin in derselben Kachel. Das
spart rund 70% Datenvolumen und ist genauer, weil der Nutzer Gebäude nachträglich ändern kann.

Der **Fernhorizont** (Berge, Hügel — in Bayern relevant) kommt als separate kleine Ebene aus einem
Geländemodell: ein Horizont je Kilometerzelle, für ganz Deutschland gut 13 MB.

### Module

| Paket | Inhalt |
|---|---|
| `data-pipeline/` | CityGML → Dachflächen → Quantisierung → PMTiles. GitHub-Action-Matrix. |
| `packages/geo/` | Dachflächenauswahl, Hindernisse ausschneiden, Modul-Packing, Nahhorizont |
| `packages/pv/` | Einstrahlungszerlegung, POA-Transposition, Temperaturmodell, DC→AC, Clipping, Degradation |
| `packages/load/` | Lastprofile nach Gebäudeklasse, Skalierung, Aggregation mehrerer Parteien |
| `packages/battery/` | Speicher-Dispatch (Eigenverbrauchsoptimierung, Peak Shaving) |
| `packages/regulatory/` | **Regelwerk als versionierte JSON-Daten** |
| `packages/finance/` | 25-Jahres-Cashflow, Finanzierungswasserfall, IRR/NPV/LCOE/DSCR |
| `packages/optimizer/` | Sweep kWp × kWh im Web Worker |
| `apps/web/` | React, TypeScript, Vite, MapLibre, PMTiles |

Rechenzeit ist unkritisch: 8760 Stunden × ~600 Varianten laufen im Web Worker in etwa einer
Sekunde. Brute Force genügt, es braucht keinen Solver.

### Regulatorik gehört in Daten, nicht in Code

EEG-Sätze mit halbjährlicher Degression, Solarspitzengesetz, Direktvermarktungspflicht, §14a,
Umsatzsteuer-Nullsatz, Mieterstromzuschlag — das ändert sich laufend. Alle Rechtsparameter als
JSON mit `gueltig_ab`, `quelle`, `stand`. Dann kann die Community per Pull Request aktualisieren,
jede Rechnung trägt einen Rechtsstand, und Ergebnisse bleiben reproduzierbar und zitierbar.

Das ist der Punkt, an dem Open Source hier realen Wert schafft.

---

## 5. Betreibermodelle

Der Ergebnisunterschied zwischen den Modellen ist größer als jede Modulanzahl-Optimierung.
Das Betreibermodell ist deshalb das **erste** Eingabefeld, nicht das letzte.

1. **Volleinspeisung** — erhöhter EEG-Satz, einfachster Fall, dient als Referenz-Baseline
2. **Überschusseinspeisung mit Eigenverbrauch** — Direktlieferung an den Dachnutzer, Rest ins Netz
3. **Gemeinschaftliche Gebäudeversorgung (§42b EnWG)** — deutlich schlanker als Mieterstrom, da
   ohne Lieferantenpflichten
4. **Mieterstrom (§21 EEG)** — mit Zuschlag und Preisdeckel, regulatorisch am aufwendigsten,
   inklusive Service- und Abrechnungskosten

---

## 6. Ergebnisdarstellung

### „Optimal" ist ein Plateau, kein Punkt

Die ehrliche Antwort ist selten eine Zahl, sondern eine Fläche: eine Heatmap über
kWp × Speichergröße mit eingezeichneten bindenden Nebenbedingungen. In der Praxis ist der
**Netzverknüpfungspunkt beziehungsweise die Einspeisezusage öfter die bindende Restriktion als die
Dachfläche**.

Rein aus Eigenverbrauchsoptimierung rechnet sich ein Speicher bei gewerblicher PV in Deutschland
häufig nicht. Wenn das Tool das zeigt statt es wegzurechnen, ist genau das der Vertrauensanker
gegenüber jedem Anbieterangebot.

### Projekt-Steckbrief als eigentliches Ausgabeformat

Nicht das Diagramm ist das Ergebnis, sondern ein Ein-Seiten-Dokument mit allen Annahmen — das
Papier, das im Vorstand oder bei der Bank auf den Tisch kommt. Jeder Vorschlagswert führt Quelle
und Stand mit, und es ist sichtbar, welche Werte der Nutzer geändert hat.

### Persistenz ohne Anmeldung

Projekt als JSON im localStorage, Export und Import als Datei, plus teilbarer Link mit
komprimiertem Zustand in der URL.

---

## 7. Grenzen von LoD2 — ehrlich benannt

LoD2 kennt zehn standardisierte Dachformen. **Keine Gauben, Schornsteine, Dachfenster oder
Lüftungsaufbauten** — das wäre LoD3 und existiert flächendeckend nicht. Die geometrische Fläche
ist damit systematisch größer als die belegbare.

- Bestehende PV-Anlagen sind unsichtbar
- Neigungsgenauigkeit aus Laserscanning typisch ±2–3°
- Neubauten fehlen je nach Aktualisierungszyklus
- Keine Aussage zu Statik, Traglast oder Restlebensdauer der Dachhaut — und genau das kippt in der
  Praxis Projekte. Gehört als Checkliste ins Ergebnis, nicht in die Rechnung.

**Konsequenz für die UI:** LoD2 liefert den ersten Wurf, nie das Endergebnis. Der Korrekturpfad —
Dachfläche antippen, Hindernis ausschneiden, Neigung überschreiben — ist keine Notlösung, sondern
die Hauptfunktion. Das deckt sich mit der ursprünglichen Anforderung: Schätzwert vorschlagen,
Nutzer korrigiert.

### Vorsicht bei Standardlastprofilen

BDEW-SLP (H0, G0–G6) sind geglättete Mittelwerte. Für ein einzelnes Gebäude **überschätzen sie die
Eigenverbrauchsquote systematisch**, weil reale Lasten spitzer sind. Bei Kirchen besonders
ausgeprägt: sehr niedrige Grundlast, scharfe Sonntagsspitzen. Es braucht hochaufgelöste Profile
oder mindestens eine ehrliche Bandbreite statt einer Punktzahl.

---

## 8. Meilensteine

Jeder Meilenstein ist einzeln lauffähig und deploybar.

| | Inhalt | Ergebnis |
|---|---|---|
| **M1** | Datenpipeline Bayern, ein Regierungsbezirk | Dachflächen auf der Karte, anklickbar |
| **M2** | Modul-Packing mit Rand- und Reihenabständen, Aufständerung Flachdach | belastbare kWp-Zahl |
| **M3** | Ertragssimulation, Nah- und Fernhorizont | Jahresertrag, Verschattungsverluste |
| **M4** | Lastprofile, Speicher-Dispatch | Eigenverbrauchsquote, Autarkiegrad |
| **M5** | Regelwerk und die vier Betreibermodelle | Erlösseite vollständig |
| **M6** | Finanzierungswasserfall | IRR, Kapitalwert, Ausschüttungsprofil, DSCR |
| **M7** | Optimierer | Heatmap kWp × Speicher, Steckbrief-Export |

**M1 zuerst auf einem Landkreis, nicht auf ganz Bayern.** 141 GB von einem Behördenserver zu
ziehen dauert und gehört gedrosselt und mit sauberem User-Agent gefahren. Erst wenn die Pipeline
auf einem Landkreis stimmt, wird sie hochskaliert.

---

## 9. Offene Punkte

- [ ] Lizenzbedingungen Bayern LoD2 prüfen, Namensnennung in der App vorsehen
- [ ] Kompressionsfaktor an weiteren Kacheln validieren, insbesondere an städtischen
- [ ] Flächenschwelle festlegen — 100 m² war die Testannahme, 50 m² erscheint sinnvoller und
      passt ins Budget
- [ ] Bulk-Download-Strategie mit dem Datenanbieter klären
- [ ] Quelle für hochaufgelöste Lastprofile, besonders für Kirchen und Gewerbe
- [ ] Größe des Pages-Artefakt-Limits gegenprüfen
- [ ] Netzanschluss-/Einspeisezusage als explizite Nebenbedingung modellieren

---

## 10. Spätere Ausbaustufen

- Weitere Bundesländer über dieselbe Pipeline (NRW ist als nächstes am besten erschlossen)
- Mehrere Anlagen im Verbund, Energy Sharing
- Asset-Management für den Bestand
