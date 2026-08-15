---
name: energierecht
description: Modellierung des deutschen Energierechts in OpenEnergyCommunity — EEG- und EnWG-Parameter als versionierte Daten statt Code, Quellenpflicht für jeden Wert, die vier Betreibermodelle, Rechtsstand an jedem Ergebnis, Abgrenzung zur Beratung. Vor jeder Arbeit an packages/regulatory/, packages/finance/ oder an Erlös- und Kostenrechnung lesen.
---

# Energierecht als Datenmodell

Das deutsche Energierecht ändert sich mehrmals jährlich. Ein Werkzeug, das
Vergütungssätze im Code trägt, ist ab dem Tag der Veröffentlichung veraltet und liefert
falsche Ergebnisse, ohne dass es jemand merkt.

## Regel 1: Kein regulatorischer Wert im Code

Vergütungssätze, Schwellen, Fristen, Steuersätze, Umlagen, Degressionsschritte,
Preisdeckel — **alles** lebt in versionierten JSON-Dateien unter
`packages/regulatory/data/`. Im Code steht nur die Mechanik, die diese Werte anwendet.

```jsonc
{
  "id": "eeg-verguetung-ueberschuss",
  "gueltig_ab": "JJJJ-MM-TT",
  "gueltig_bis": "JJJJ-MM-TT | null",
  "fundstelle": "EEG § …, Absatz …",
  "quelle_url": "https://…",
  "abgerufen_am": "JJJJ-MM-TT",
  "einheit": "ct/kWh",
  "stufen": [ { "bis_kwp": 0, "wert": 0 } ],
  "anmerkung": "…"
}
```

Pflichtfelder ohne Ausnahme: `gueltig_ab`, `fundstelle`, `quelle_url`, `abgerufen_am`,
`einheit`. Ein Datensatz ohne belegbare Fundstelle wird nicht eingecheckt. Ein
CI-Schematest erzwingt das.

## Regel 2: Kein Wert aus dem Gedächtnis

**Regulatorische Zahlen werden nie aus dem Modellwissen eingetragen** — weder von mir
noch von einem Beitragenden. Jeder Wert wird zum Zeitpunkt der Eintragung aus der
Primärquelle geholt: Gesetzestext auf `gesetze-im-internet.de`, Veröffentlichungen der
Bundesnetzagentur, `marktstammdatenregister.de`.

Wenn eine Quelle gerade nicht zugänglich ist, wird der Wert **nicht geschätzt**. Der
Datensatz bleibt offen und die Funktion, die ihn braucht, meldet fehlende Grundlage.
Das ist unbequem und genau richtig — siehe `CLAUDE.md`, keine stillen Fallbacks.

## Regel 3: Rechtsstand an jedem Ergebnis

Jede Ausgabe, die von Regulatorik abhängt, führt sichtbar mit, auf welchem Rechtsstand
sie beruht, und welche Datensätze konkret angewendet wurden. Der Projekt-Steckbrief
listet sie vollständig auf.

Damit ist jedes Ergebnis reproduzierbar und zitierbar — das ist der eigentliche Grund,
warum dieses Werkzeug quelloffen sinnvoll ist. Beitragende aktualisieren das Regelwerk
per Pull Request, ohne Code anzufassen.

## Die vier Betreibermodelle

Das Betreibermodell ist die **erste** Eingabe im Ablauf, nicht die letzte. Sein Einfluss
auf das Ergebnis übersteigt jede Modulanzahl-Optimierung.

1. **Volleinspeisung** — erhöhter Vergütungssatz, kein Eigenverbrauch. Einfachster Fall,
   dient als Referenz-Baseline für jeden Vergleich.
2. **Überschusseinspeisung mit Eigenverbrauch** — Direktlieferung an den Dachnutzer,
   Rest ins Netz. Der klassische Genossenschaftsfall.
3. **Gemeinschaftliche Gebäudeversorgung nach § 42b EnWG** — deutlich schlanker als
   Mieterstrom, da ohne Lieferantenpflichten. Für Genossenschaften oft der praktikablere
   Weg und entsprechend prominent zu behandeln.
4. **Mieterstrom nach § 21 EEG** — mit Zuschlag und Preisdeckel gegenüber dem
   Grundversorgungstarif. Regulatorisch am aufwendigsten. Service-, Mess- und
   Abrechnungskosten sind keine Nebensache, sondern häufig der Grund, warum das Modell
   nicht trägt — sie gehören vollständig ins Kostenmodell.

Jedes Modell wird als eigener, getesteter Erlöspfad implementiert. Keine gemeinsame
Funktion mit Verzweigungen — die Modelle unterscheiden sich in Erlösen, Pflichten,
Kosten und Steuern zu stark.

## Mechanik, die stimmen muss

Je Modell ist zu prüfen und zu belegen, ob und wie zutreffend: Anlagengrößenklassen und
ihre Schwellen, Degression und deren Rhythmus, Vergütungsdauer und Bezugszeitpunkt der
Inbetriebnahme, Pflicht zur Direktvermarktung ab Schwellenleistung, Behandlung von
Stunden mit negativen Börsenpreisen, Anforderungen an Messkonzept und Steuerbarkeit,
umsatzsteuerliche Behandlung inklusive Schwellen, Stromsteuer, Netzentgelte,
Konzessionsabgabe und Umlagen auf gelieferte Mengen, sowie ertragsteuerliche Behandlung
in der Rechtsform eingetragene Genossenschaft.

Diese Liste ist eine Prüfliste, keine Behauptung über den aktuellen Inhalt der Normen.
Jeder Punkt wird bei der Umsetzung an der Primärquelle verifiziert.

## Was ausdrücklich nicht modelliert wird

Sichtbar im Ergebnis auszuweisen, nicht in einer Fußnote:

- Regionale Unterschiede der Netzentgelte und Konzessionsabgaben
- Individuelle Netzanschlusskosten und Auflagen des Netzbetreibers
- Baukostenzuschüsse
- Steuerliche Besonderheiten des Einzelfalls
- Förderprogramme auf Landes- und Kommunalebene
- Genehmigungsrechtliche Auflagen, Denkmalschutz, Statik

**Der Netzverknüpfungspunkt ist in der Praxis häufiger die bindende Restriktion als die
Dachfläche.** Er wird als explizite Nebenbedingung modelliert und im Optimierungsergebnis
eingezeichnet, nicht als Randnotiz behandelt.

## Abgrenzung zur Beratung

Dieses Werkzeug liefert eine Modellrechnung. Es leistet **keine Rechts-, Steuer- oder
Anlageberatung**. Diese Abgrenzung ist nicht bloß ein Textbaustein im Impressum, sie hat
Konsequenzen für die Umsetzung:

- Keine Formulierung, die eine Zusicherung nahelegt. „Modellierte Rendite unter den
  angegebenen Annahmen", nicht „Ihre Rendite".
- Keine Empfehlung einer konkreten Finanzierungsform gegenüber einer anderen. Das
  Werkzeug rechnet Varianten, es rät nicht.
- Unsicherheiten werden als Bandbreite dargestellt, wo sie relevant sind
- Jedes Ergebnis trägt den Hinweis auf fachliche Prüfung vor einer Investitions-
  entscheidung

Siehe Skill `rechtliches` für die vollständige rechtliche Absicherung.
