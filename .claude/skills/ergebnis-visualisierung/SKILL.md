---
name: ergebnis-visualisierung
description: Welche Darstellung welche Frage beantwortet in OpenEnergyCommunity — Monatsbilanz, Energieflussdiagramm, Tagesprofil, Optimierungs-Heatmap, kumulierter Cashflow, Sensitivitätsanalyse, Ausschüttungsprofil. Regeln gegen irreführende Darstellung. Vor jedem Diagramm, Sankey, jeder Kennzahlenkachel oder Ergebnisseite lesen.
---

# Ergebnisdarstellung

Ergänzt die allgemeine `dataviz`-Skill um die produktspezifische Festlegung: **welche
Darstellung welche Frage beantwortet.** Farbsemantik für Energieflüsse und
Zahlenformatierung kommen aus `design-system` und sind bindend.

## Sieben Fragen, sieben Darstellungen

Jede Darstellung existiert, weil sie **eine** konkrete Frage beantwortet. Wer eine achte
hinzufügt, benennt vorher die Frage.

**1. „Wie viel Strom kommt da raus?"** → Monatsbilanz als gestapelte Balken.
Zwölf Balken, gegliedert nach Eigenverbrauch, Speicher und Einspeisung. Nicht 8760
Punkte. Der Jahresgang ist die Aussage, nicht die Stunde.

**2. „Was passiert mit dem Strom?"** → Energieflussdiagramm (Sankey).
Erzeugung verzweigt nach Direktverbrauch, Speicher, Einspeisung und Abregelung; Verbrauch
speist sich aus Direktverbrauch, Speicher und Netzbezug. Die stärkste Einzeldarstellung
des Produkts, weil sie Eigenverbrauchsquote und Autarkiegrad zugleich zeigt und beide
Begriffe erklärt, die dauernd verwechselt werden.

**3. „Wie sieht ein typischer Tag aus?"** → Tagesprofil als gestapelte Fläche.
Umschaltbar zwischen einem Sommer- und einem Wintertag, mindestens diese beiden. Der
Wintertag ist der ehrlichere und wird nicht versteckt.

**4. „Wie groß soll die Anlage werden?"** → Heatmap über kWp × Speichergröße.
Die Kernaussage des Werkzeugs. Eingezeichnet werden die **bindenden Nebenbedingungen** —
Netzanschlussleistung, Budget, verfügbare Dachfläche. Das Optimum ist fast immer ein
Plateau, und genau das muss sichtbar werden: eine flache Landschaft bedeutet, dass die
Entscheidung nach anderen Kriterien fallen darf.

**5. „Wann habe ich mein Geld wieder?"** → Kumulierter Cashflow über 25 Jahre.
Nulllinie markiert, Break-even beschriftet, größere Einzelereignisse wie ein
Wechselrichtertausch sichtbar. Nicht als geglättete Kurve zeichnen — die Sprünge sind die
Information.

**6. „Wie sicher ist das?"** → Sensitivitätsanalyse als Tornado-Diagramm.
Zeigt, welche Annahme das Ergebnis am stärksten bewegt. Regelmäßig sind das Strompreis-
entwicklung und Investitionskosten, nicht der Ertrag — diese Einsicht ist für die
Zielgruppe oft die wertvollste des ganzen Werkzeugs.

**7. „Was haben unsere Mitglieder davon?"** → Ausschüttungsprofil je Jahr.
Genossenschaftsspezifisch und in keinem Marktwerkzeug vorhanden. Zeigt, ab wann eine
Dividende möglich ist und wie stabil sie über die Laufzeit ist.

## Kennzahlenkacheln

Höchstens fünf, nebeneinander, in fester Reihenfolge. Jede trägt Wert, Einheit,
Bezugsgröße und Herkunftsmarke. Eine Zahl ohne Bezug ist wertlos — `1.247 kWh/kWp` sagt
erst etwas neben `Referenz Bayern: 1.050–1.150`.

Die IRR steht **nie allein**, immer zusammen mit dem Kapitalwert und dem verwendeten
Kalkulationszins (siehe `KONZEPT.md`).

## Regeln gegen irreführende Darstellung

Dieses Werkzeug erzeugt Entscheidungsgrundlagen. Eine Darstellung, die überzeugender
wirkt als die Datenlage hergibt, ist ein Fehler.

- **Achsen bei Geld- und Energiemengen beginnen bei null.** Ein abgeschnittener
  Nullpunkt lässt jeden Unterschied groß aussehen.
- **Keine doppelten Y-Achsen.** Sie erzeugen beliebige Korrelationen. Zwei Diagramme
  untereinander mit gemeinsamer X-Achse.
- **Keine Tortendiagramme.** Der Energiefluss gehört ins Sankey, alles andere in Balken.
- **Keine Nachkommastellen, die Genauigkeit vortäuschen.** Ein Kapitalwert auf den Cent
  bei einer Schätzung mit ±20% Unsicherheit ist eine Lüge in Ziffernform.
- **Unsicherheit wird gezeigt**, wo sie entscheidungsrelevant ist — als Band um die
  Kurve, nicht als Fußnote. Aber es bleibt eine klare Hauptzahl: wenn alles nur noch
  Bandbreite ist, kann niemand entscheiden.
- **Keine Extrapolation über den Modellhorizont hinaus**, auch nicht gestrichelt.
- Prognosen und gerechnete Werte sind visuell von Eingaben unterscheidbar.

## Barrierefreiheit

Verbindlich, siehe `rechtliches` zum BFSG.

**Jedes Diagramm hat eine gleichwertige Tabellenansicht** derselben Daten, erreichbar
über einen sichtbaren Umschalter. Das ist keine Behelfslösung: Projektierer benutzen die
Tabelle häufiger als das Diagramm, weil sie Zahlen zum Übertragen brauchen.

- Farbe ist nie die einzige Unterscheidung — zusätzlich Beschriftung, Muster oder Position
- Serien werden **direkt beschriftet** statt über eine Legende, wo es der Platz zulässt
- Diagrammflächen halten 3:1 Kontrast zum Hintergrund, in beiden Modi
- Datenpunkte per Tastatur erreichbar, wenn sie interaktiv sind

## Format

Zahlen nach `design-system`: deutsche Formatierung, `tabular-nums`, Einheit am Wert. Alle
Achsenbeschriftungen tragen ihre Einheit. Zeitachsen über 25 Jahre werden als
Betriebsjahre beschriftet, nicht als Kalenderjahre — das Inbetriebnahmejahr ist eine
Annahme, keine Tatsache.
