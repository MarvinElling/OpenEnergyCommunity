---
name: ux-patterns
description: Interaktions- und Ablaufdesign für OpenEnergyCommunity — kein Wizard sondern durchgehend sichtbares Ergebnis, gestufte Detailtiefe, die zwei Nutzertypen, Korrektur als Hauptpfad, Lade- Leer- und Fehlerzustände, Variantenvergleich, Steckbrief-Export. Vor jeder Arbeit an Abläufen, Seitenaufbau, Formularen, Karteninteraktion oder Zustandsanzeigen lesen.
---

# Interaktionsdesign

`design-system` regelt das Aussehen. Diese Skill regelt das Verhalten.

## Zwei Nutzertypen, ein Ablauf

| | Vorstand einer Genossenschaft | Projektierer |
|---|---|---|
| Nutzung | wenige Male im Jahr | täglich |
| Vorwissen | schwankend, oft ehrenamtlich | fachlich sicher |
| Erwartung | „Lohnt sich das?" | Geschwindigkeit und Dichte |
| Geduld für Einarbeitung | keine | etwas, wenn es sich auszahlt |

**Nicht zwei Modi bauen.** Ein Umschalter „einfach/experte" spaltet die Entwicklung, und
Nutzer wählen erfahrungsgemäß falsch. Stattdessen: ein Ablauf, in dem Tiefe **optional**
ist. Der Vorstand bekommt ohne eine einzige Eingabe ein Ergebnis, der Projektierer kommt
per Tastatur direkt an jedes Feld, ohne durch etwas hindurchzumüssen.

## Das zentrale Muster: kein Wizard

**Das Ergebnis ist ab der ersten Sekunde sichtbar** und aktualisiert sich bei jeder
Eingabe. Es gibt keinen Schritt-für-Schritt-Trichter, keinen Fortschrittsbalken durch
Formularseiten und **keinen „Berechnen"-Knopf**.

Sobald eine Adresse eingegeben ist, steht eine vollständige Überschlagsrechnung da —
gebildet aus Vorschlagswerten. Jede weitere Eingabe verbessert sie, keine ist Pflicht.

Begründung: Genossenschaften arbeiten nicht linear. Ein Projekt wird über Wochen
angefasst, Angaben kommen in beliebiger Reihenfolge, oft unvollständig. Ein Wizard
erzwingt eine Reihenfolge, die es in der Realität nicht gibt, und bestraft jeden, der
nach zwei Wochen nur eine einzige Zahl ändern will.

## Gestufte Detailtiefe

Drei Stufen, deren aktuelle **sichtbar** ist, weil sie bestimmt, wie belastbar das
Ergebnis ist:

1. **Schnellschätzung** — nur Adresse. Alles aus Vorschlagswerten. Für Triage
   eingehender Anfragen. Das Ergebnis wird als Größenordnung dargestellt, nicht als
   Punktwert.
2. **Standard** — Dachflächen bestätigt, Verbrauch und Betreibermodell gesetzt.
   Belastbar genug für eine Vorstandsdiskussion.
3. **Detail** — Kosten, Finanzierung, Betriebskosten einzeln gepflegt. Grundlage für
   das Bankgespräch.

Der Übergang ist fließend, nie ein Moduswechsel. Die Oberfläche zeigt an, welche wenigen
Angaben die nächste Stufe erschließen — als Angebot, nicht als Mahnung.

## Korrektur ist der Hauptpfad, nicht die Ausnahme

LoD2 liefert einen ersten Wurf, nie das Endergebnis (siehe `geodata-pipeline`). Die
wertvollste Eingabe des Nutzers ist der Widerspruch.

- Jeder Vorschlagswert ist **an Ort und Stelle** überschreibbar. Kein Umweg über einen
  Einstellungsdialog.
- Ein überschriebener Wert ist sichtbar markiert und trägt einen Weg zurück zum
  Ausgangswert.
- Auf der Karte: Dachfläche antippen zum Ein- und Ausschließen, Hindernis einzeichnen,
  Neigung überschreiben — jeweils höchstens zwei Klicks.
- **Rückgängig auf jeder Ebene.** Wer 20 Minuten an einer Belegung feilt, muss einen
  Fehlklick verlustfrei zurücknehmen können.

## Zustände, die ausgestaltet werden müssen

Diese sind keine Randfälle, sondern häufige Realität:

- **Adresse außerhalb Bayern.** In v1 der **häufigste** Fall überhaupt. Kein Fehler,
  keine 404-Seite: klare Aussage, welche Regionen abgedeckt sind, plus sofortiger Weg zur
  manuellen Eingabe von Fläche, Neigung und Ausrichtung. Wer aus Niedersachsen kommt,
  muss trotzdem rechnen können.
- **Kacheldaten werden geladen** — Kartenbereich zeigt Aktivität, die Oberfläche bleibt
  bedienbar.
- **Kein Gebäude an der Adresse gefunden** — Neubau oder veralteter Datenstand. Das
  Aktualitätsdatum aus `Grundrissaktualitaet` anzeigen und manuelle Eingabe anbieten.
- **Dachfläche mit ungültiger Geometrie** — sichtbar markiert, nicht stillschweigend
  weggelassen und nicht durch einen Standardwert ersetzt.
- **Berechnung läuft.**
- **Regelwerk für den gewählten Zeitpunkt unvollständig** — meldet fehlende Grundlage,
  liefert keine Zahl (siehe `energierecht`).

## Rechenzeit

Zielgröße ist unter einer Sekunde für den vollen Sweep.

- Unter 400 ms: **keine** Anzeige. Ein Ladezustand, der aufblitzt, wirkt langsamer als
  gar keiner.
- Über 400 ms: dezenter Fortschritt an der betroffenen Stelle, nicht als Sperrschicht
  über der Seite.
- Reglerbewegungen werden entprellt, laufende Rechnungen verworfen — der Nutzer zieht
  weiter, während gerechnet wird.
- Die Oberfläche bleibt während der Rechnung **immer** bedienbar.

## Varianten vergleichen

Genossenschaften entscheiden zwischen Möglichkeiten, nicht über eine einzelne. Der
Vergleich zweier oder dreier Varianten — mit und ohne Speicher, zwei Betreibermodelle,
zwei Finanzierungen — ist eine **Kernfunktion**, keine Zusatzausstattung.

Nebeneinander, gleiche Kennzahlen in gleicher Reihenfolge, Unterschiede hervorgehoben.
Was identisch ist, tritt zurück.

## Der Steckbrief ist das Produkt

Die gesamte Anwendung ist eine Maschine zur Erzeugung eines Ein-Seiten-Dokuments, das im
Vorstand oder bei der Bank auf den Tisch kommt. Der Export ist deshalb kein nachgelagertes
Feature.

Er enthält vollständig: Ergebnis, alle verwendeten Annahmen mit Quelle und Stand, welche
Werte der Nutzer geändert hat, den Rechtsstand, die Modellgrenzen und den Haftungshinweis
(siehe `rechtliches`). Er ist ohne die Anwendung lesbar und ohne sie nachvollziehbar.

## Ohne Anmeldung heißt ohne Netz

Es gibt keinen Trichter, keine Registrierung, keine E-Mail-Abfrage vor dem Export. Wer
über einen Link aus einem Genossenschafts-Rundschreiben kommt, muss in unter einer Minute
ein Ergebnis sehen, ohne etwas gelesen zu haben.

Projekte leben im Browser. Beim Erzeugen eines Teilen-Links wird darauf hingewiesen, dass
er Projektdaten im Klartext trägt (siehe `security`). Es gibt eine sichtbare Funktion, um
lokale Daten vollständig zu löschen.

## Karte

- Startet auf der gefundenen Adresse in einer Zoomstufe, in der einzelne Dachflächen
  unterscheidbar sind
- Ausgewählte und nicht ausgewählte Flächen sind **auch ohne Farbe** unterscheidbar
- Die Karte ist nie der einzige Weg: jede Auswahl ist ebenso über eine Liste der
  Dachflächen erreichbar. Das erfüllt zugleich die Anforderung an Tastaturbedienbarkeit.

## Was hier nicht gebaut wird

- Wizard mit Fortschrittsbalken
- Modale Dialoge für reguläre Eingaben
- Tooltips als einziger Ort für entscheidungsrelevante Information
- Pflichtfelder, ohne die kein Ergebnis erscheint
- Registrierung, E-Mail-Abfrage oder Wartezeit vor dem Export
- Automatisches Scrollen zu Ergebnissen
- Zahlen ohne Einheit, Bezugsgröße und Herkunft
