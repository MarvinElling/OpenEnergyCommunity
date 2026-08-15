---
name: simulation-engine
description: Regeln für die numerischen Modelle von OpenEnergyCommunity — Determinismus, Energieerhaltung, Modellwahl mit Quellenangabe, Golden Tests gegen PVGIS, Genauigkeit über 8760 Zeitschritte, Performance in Hot Loops. Vor jeder Arbeit an Ertrags-, Speicher-, Last- oder Finanzrechnung lesen.
---

# Simulationskern

Die Ergebnisse dieses Werkzeugs fließen in Investitionsentscheidungen von
Genossenschaften über sechsstellige Beträge und 25 Jahre Laufzeit. Ein Modellfehler, der
plausibel aussieht, ist schlimmer als ein Absturz.

## Determinismus

Gleiche Eingabe erzeugt bitgleiche Ausgabe. Immer.

- Kein `Math.random()` ohne gesetzten Seed. Wenn Zufall gebraucht wird, kommt der Seed
  aus dem Projektzustand und wird mit ausgegeben.
- Kein `Date.now()` in der Rechnung. Der Bezugszeitpunkt ist ein expliziter Parameter.
- Keine Abhängigkeit von der Iterationsreihenfolge über Objektschlüssel.
- Summen über 8760 Schritte immer in derselben Reihenfolge akkumulieren.

## Einheiten

Branded Types nach Skill `frontend-stack`. Intern durchgehend SI beziehungsweise die im
Fach übliche Einheit, Umrechnung ausschließlich an der Anzeigegrenze.

Winkelkonvention **einmal** festlegen und in jeder Signatur dokumentieren. Für dieses
Projekt gilt: **Azimut 0° = Nord, 90° = Ost, 180° = Süd, im Uhrzeigersinn.** Neigung 0° =
horizontal. Abweichende Konventionen aus Fremdbibliotheken werden am Rand konvertiert,
nie durchgereicht.

## Energieerhaltung als Invariante

In **jedem** Zeitschritt muss gelten, bis auf eine explizite Epsilon-Toleranz:

```
Erzeugung = Direktverbrauch + Speicherladung + Einspeisung + Abregelung
Verbrauch = Direktverbrauch + Speicherentladung + Netzbezug
```

Diese Prüfung läuft als Assertion in Tests und in Entwicklungsbauten über den gesamten
Jahresgang. Sie ist das wirksamste Einzelwerkzeug gegen Modellfehler im
Speicher-Dispatch. Verletzungen werden nicht geglättet, sondern gemeldet.

Zusätzlich am Jahresende: Speicherfüllstand Anfang und Ende plausibel, kumulierte
Wirkungsgradverluste positiv, Autarkiegrad und Eigenverbrauchsquote beide in [0, 1].

## Modelle brauchen eine Quelle

Jede physikalische Formel trägt im Kommentar ihre Herkunft — Autor, Jahr, Publikation.
Kein Modell aus dem Gedächtnis, keine handgestrickte Näherung ohne Beleg.

Für den Ertragspfad zu belegen sind mindestens: Zerlegung der Globalstrahlung in
Direkt- und Diffusanteil, Transposition auf die geneigte Ebene, Einfallswinkelverluste,
Modultemperatur, Wechselrichterkennlinie und Degradation.

Wo mehrere etablierte Modelle existieren, wird die Wahl im Code begründet und die
Alternative benannt. Die Modellwahl ist ein Ergebnisparameter und gehört in den
Projekt-Steckbrief.

## Golden Tests gegen eine externe Referenz

Für eine feste Menge Referenzkonfigurationen — verschiedene Standorte, Neigungen,
Azimute, inklusive der Randfälle Flachdach und Nordausrichtung — wird der Jahresertrag
einmalig gegen PVGIS berechnet und als Testfixture eingecheckt.

- Abweichung über 3% beim Jahresertrag lässt den Test fehlschlagen
- Zusätzlich Monatssummen prüfen, nicht nur die Jahressumme. Ein Vorzeichenfehler in der
  Deklination hebt sich über das Jahr auf und fällt sonst nicht auf.
- PVGIS wird dafür zur **Build- beziehungsweise Testzeit** abgefragt, nie zur Laufzeit
  (kein CORS, siehe `CLAUDE.md`). Die Fixtures sind eingecheckt, damit Tests offline
  laufen.

## Eingangsdaten sind nicht vertrauenswürdig

Die Lektion aus den LoD2-Attributen gilt allgemein: **berechnete Größe schlägt geliefertes
Attribut**, und wo beides vorliegt, wird gegengeprüft.

Bei jeder Fremddatenquelle:

1. Aus der Rohgeometrie beziehungsweise den Rohwerten selbst rechnen
2. Gegen das gelieferte Attribut vergleichen
3. Bei systematischer Abweichung nicht anpassen, sondern die Quelle als unbrauchbar
   markieren und dokumentieren
4. Plausibilitätsgrenzen erzwingen: Dachneigung 0–89°, Jahresertrag je kWp in Deutschland
   grob 700–1250 kWh, Eigenverbrauchsquote in [0, 1]

Werte außerhalb der Grenzen sind ein Fehler, kein Anlass zum Klemmen. Stilles Klemmen
erzeugt genau die plausibel aussehenden Falschergebnisse, die dieses Produkt ruinieren.

## Genauigkeit

- Akkumulation über 8760 Schritte in `Float64Array`, auch wenn die Reihen als `Float32`
  vorliegen. Der Speichervorteil von Float32 gilt für die Daten, nicht für die Summe.
- Keine wiederholte Subtraktion nahezu gleich großer Zahlen im Speichermodell
- Geldbeträge über 25 Jahre nicht in Cent-Ganzzahlen zwingen — der Diskontierungsfehler
  ist größer als der Rundungsfehler. Auf Ausgabegenauigkeit runden, nicht vorher.
- Interner Zinsfuß: iteratives Verfahren mit definierter Abbruchtoleranz und
  Maximaliteration. Bei mehrfachem Vorzeichenwechsel im Cashflow keine Zahl ausgeben,
  sondern den Fall melden — siehe `KONZEPT.md`, IRR steht nie allein.

## Performance

Zielgröße: der vollständige Sweep über kWp × Speicher bleibt unter einer Sekunde.

- Typisierte Arrays, vorab alloziert. Keine Objekterzeugung in der Stundenschleife.
- Konstante Größen wie Sonnenstand je Standort einmal für 8760 Schritte vorberechnen und
  über alle Sweep-Varianten wiederverwenden. Das ist der größte Hebel.
- Erst messen, dann optimieren. Lesbarkeit hat Vorrang, solange das Zeitziel hält.

## Was das Modell nicht kann, wird ausgegeben

Jedes Ergebnis führt seine Annahmen und Grenzen mit. Nicht modelliert sind unter anderem
Verschattung durch Vegetation und deren Wachstum, Verschmutzung, Schnee, Ausfallzeiten,
Bauteiltoleranzen und regionale Netzentgeltunterschiede. Diese Liste gehört sichtbar in
den Projekt-Steckbrief, nicht in eine Fußnote.
