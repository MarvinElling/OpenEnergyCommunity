---
name: geodata-pipeline
description: Verarbeitung amtlicher LoD2-Gebäudemodelle für OpenEnergyCommunity — CityGML-Parsing, Berechnung von Neigung und Azimut, Koordinatensysteme, Validierungsschranken, PMTiles-Erzeugung, Rate Limits und Datenlizenzen. Vor jeder Arbeit an data-pipeline/, packages/geo/ oder an Kartendaten lesen.
---

# Geodaten-Pipeline

Wandelt amtliche LoD2-Gebäudemodelle in kompakte, im Browser nutzbare Dachflächendaten.
Erste Region Bayern, die Pipeline ist Vorlage für weitere Bundesländer.

## ⚠️ Die gelieferten Winkelattribute sind unbrauchbar

**`Dachneigung` und `Dachorientierung` aus den bayerischen LoD2-Daten dürfen niemals
verwendet werden.**

Messung an 235 Dachflächen einer realen Kachel: **230 von 235 weichen um mehr als 5° von
der tatsächlichen Geometrie ab (98%)**. Flachdächer tragen die Sentinel-Werte
`Dachneigung = 90.000` und `Dachorientierung = -1.000`.

Wer diese Abkürzung nimmt, modelliert jedes Flachdach in Bayern als senkrechte Wand. Das
Ergebnis ist falsch, sieht aber plausibel aus und fällt erst auf, wenn eine Anlage gebaut
ist.

**Neigung und Azimut werden ausschließlich aus der Polygonnormalen berechnet**
(Newell-Verfahren, robust auch bei nicht exakt ebenen Polygonen). Das Attribut `Flaeche`
ist dagegen verifiziert korrekt und deckt sich exakt mit der berechneten 3D-Fläche — es
darf als Gegenprobe dienen.

## Datenquelle Bayern

| | |
|---|---|
| Katalog | `https://geodaten.bayern.de/odd/a/lod2/citygml/meta/metalink/09.meta4` |
| Kacheln | `https://download1.bayernwolke.de/a/lod2/citygml/<x>_<y>.gml` |
| Umfang | 18.297 Kacheln, 141,75 GB gezippt |
| Kachelgröße | Median 3,67 MB, Mittel 7,75 MB, Maximum 161 MB |
| **Format** | **CityGML 1.0** — Namespace `.../citygml/building/1.0`, nicht 2.0 |
| CRS | `ETRS89_UTM32*DE_DHHN2016_NH` → EPSG:25832, Höhen DHHN2016 |

Der Parser muss namensraum-tolerant über den lokalen Elementnamen arbeiten. Ein auf
CityGML 2.0 festgenagelter Parser findet in diesen Dateien schweigend nichts.

## Brauchbare Felder

- `bldg:RoofSurface` — **semantisch annotiert**, Dachflächen müssen nicht aus
  Volumenkörpern rekonstruiert werden
- `Flaeche` — verifiziert korrekt, und zwar die **echte 3D-Fläche der geneigten Ebene**,
  nicht der projizierte Grundriss. Gemessen an 224 Schrägdächern: 0,02% Abweichung zur
  berechneten 3D-Fläche, 11,55% zur Projektion. Wer sie als Grundriss liest, unterschätzt
  die Belegung auf Schrägdächern um rund 10%.
- `roofType` — AdV-Codeliste: 1000 Flachdach, 2100 Pultdach, 3100 Satteldach,
  3200 Walmdach, 3300 Krüppelwalmdach, 3400 Mansarddach, 3500 Zeltdach
- `Grundrissaktualitaet` — Aktualitätsdatum je Gebäude. **Gehört in die Kacheldaten und
  in die UI**, damit der Nutzer das Alter der Grundlage sieht.
- `HoeheGrund`, `HoeheDach`, `NiedrigsteTraufeDesGebaeudes` — Grundlage der
  Verschattungsrechnung
- `Gemeindeschluessel` — für regionale Zuordnung

## Validierungsschranken

Die Pipeline bricht bei Verletzung ab, statt zu korrigieren:

- Berechnete 3D-Fläche gegen Attribut `Flaeche` — Abweichung über 2% ist ein Fehler
- Neigung in [0°, 89°]. Werte darüber deuten auf eine als Dach klassifizierte Wandfläche
- Entartete Polygone, Normalenlänge nahe null → Fläche wird als ungültig markiert und
  gezählt, nicht stillschweigend verworfen
- Verteilungsprüfung je Kachel: Anteil Flachdächer, Median der Schrägdachneigung.
  Plausibel sind rund 25–35° für Satteldächer in Bayern. Ein Median außerhalb 15–50°
  bedeutet Parserfehler, nicht ungewöhnliche Architektur.
- Höhen: `HoeheDach` ≥ `NiedrigsteTraufeDesGebaeudes` ≥ `HoeheGrund`

Ergebniszahlen jedes Laufs werden protokolliert und mit dem Vorlauf verglichen. Ein
plötzlicher Sprung im Anteil ungültiger Flächen ist ein Alarm.

## Koordinaten

Quelle ist EPSG:25832. Umrechnung nach WGS84 erst **nach** der Geometrieauswertung —
Neigung, Azimut und Fläche werden im metrischen UTM-System gerechnet, wo Meter Meter
sind. Wer erst nach WGS84 projiziert und dann Winkel rechnet, bekommt breitenabhängige
Fehler.

Höhenbezug DHHN2016 ist Normalhöhe über NHN. Für die Verschattungsrechnung sind nur
Höhendifferenzen relevant, der absolute Bezug ist unkritisch — aber nicht mit
ellipsoidischen Höhen mischen.

## Ausgabeformat

PMTiles je Region, ausgeliefert als **Pages-Artefakt, nicht über git** (umgeht das
100-MB-Limit pro Datei und die History-Explosion).

Je Dachfläche quantisiert: Neigung, Azimut, Fläche, Trauf- und Firsthöhe. Je Gebäude:
delta-kodierter Grundriss, Dachform, Aktualitätsdatum. Gemessener Kompressionsfaktor
gegenüber dem CityGML-Rohbestand: **605×**.

**Verschattung wird nicht ausgeliefert, sondern im Browser gerechnet.** Der Nahhorizont
folgt aus den Nachbargebäuden mit First- und Traufhöhe, die ohnehin in derselben Kachel
liegen. Das spart rund 70% Volumen und bleibt korrekt, wenn der Nutzer Gebäude ändert.
Der Fernhorizont kommt als getrennte, sehr kleine Ebene aus einem Geländemodell — in
Bayern relevant.

Die Flächenschwelle für die Aufnahme ist ein Pipeline-Parameter, kein fester Wert. 100 m²
war die Testannahme; 50 m² erscheint sinnvoller und passt ins Budget.

## Lizenzen — die ODbL-Falle

**OpenStreetMap-Geometrie wird nicht in die Kacheldaten übernommen.** OSM steht unter
ODbL. Ein Zusammenführen mit unseren LoD2-Daten würde eine „Derivative Database"
erzeugen, die gesamte Kacheldatenbank müsste dann unter ODbL stehen — im Konflikt mit den
Lizenzbedingungen der amtlichen Daten.

LoD2 liefert die Grundrisse ohnehin. Nominatim wird ausschließlich zur Adresssuche zur
Laufzeit genutzt, das Ergebnis fließt nicht in eine gespeicherte Datenbank.

Die Lizenzangabe muss als Metadatum **in den Kacheldateien selbst** mitreisen, nicht nur
in der Doku. Details und offene Punkte in Skill `rechtliches`.

## Umgang mit den Servern

Es handelt sich um Behördenserver ohne kommerzielles Angebot.

- Ein aussagekräftiger `User-Agent` mit Projekt-URL — aber **in konventioneller Form**:
  `Mozilla/5.0 (compatible; Produkt/Version; +URL)`. Zwei Fallen, beide gemessen:
  Nicht-ASCII im Header (ein Umlaut genügt) führt zu HTTP 403, und freier Fließtext
  nach der Klammer lässt Schutzschichten mit einer HTML-Sperrseite unter **Status 200**
  antworten — also ohne erkennbaren Fehler. Jede Abfrage muss deshalb den Inhaltstyp
  prüfen und nicht bloß den Statuscode.
- Drosselung mit Pausen zwischen Anfragen, nie parallel eskalieren
- Bulk-Download von 141 GB vorab mit dem Anbieter klären
- Bereits geladene Kacheln zwischenspeichern, `If-Modified-Since` nutzen
- **Nominatim:** maximal eine Anfrage je Sekunde, identifizierender User-Agent, kein
  Bulk-Geocoding. Die Nutzungsrichtlinie ist bindend, ein Verstoß sperrt die gesamte
  Anwendung.

## Erst ein Landkreis, dann Bayern

Der Bulk-Lauf wird erst gestartet, wenn die Pipeline auf einem einzelnen Landkreis
vollständig validiert ist. GitHub-Actions-Läufer haben begrenzte Laufzeit und Plattenplatz
— Kacheln werden **gestreamt**: laden, auswerten, verwerfen. Nie den Gesamtbestand
materialisieren.

Die Pipeline ist idempotent. Ein erneuter Lauf über dieselbe Eingabe erzeugt bitgleiche
Ausgabe, damit Änderungen im Ergebnis auf Änderungen der Quelle zurückführbar sind.
