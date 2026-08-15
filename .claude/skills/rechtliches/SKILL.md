---
name: rechtliches
description: Rechtliche Anforderungen an OpenEnergyCommunity — Datenlizenzen und Namensnennung, ODbL-Falle, Projektlizenz, DSGVO ohne Anmeldung, Impressumspflicht, Haftungsabgrenzung, Barrierefreiheit nach BFSG. Vor Veröffentlichung, vor Einbindung neuer Datenquellen und vor Lizenzentscheidungen lesen.
---

# Rechtliche Anforderungen

> Diese Skill ist eine technische Prüfliste, **keine Rechtsberatung**. Die mit ⚠️
> markierten Punkte müssen vor der Veröffentlichung von einem Menschen geklärt und die
> Texte für Impressum, Datenschutzerklärung und Haftungsausschluss fachlich geprüft
> werden.

## Datenlizenzen

| Quelle | Nutzung | Pflicht |
|---|---|---|
| LoD2 Bayern | Dachgeometrie, Grundrisse | Namensnennung ⚠️ |
| PVGIS (EU-Kommission) | Einstrahlungsdaten, Build-Zeit | Quellenangabe |
| Nominatim (OSMF) | Adresssuche zur Laufzeit | Namensnennung, Nutzungsrichtlinie |
| Geländemodell | Fernhorizont | je nach Quelle ⚠️ |

⚠️ **Offen: Lizenzbedingungen Bayern LoD2.** Die Lizenzseiten der Bayerischen
Vermessungsverwaltung sind JavaScript-gerendert und maschinell nicht auslesbar. Es gibt
starke Hinweise auf CC BY 4.0 mit der Namensnennung „Datenquelle: Bayerische
Vermessungsverwaltung", **das ist aber nicht verifiziert**. Vor der Veröffentlichung
manuell prüfen und die exakt geforderte Namensnennungsformel übernehmen.

Die Namensnennung gehört an drei Stellen: sichtbar in der Kartenansicht, auf einer
Lizenzseite, und als Metadatum **in den erzeugten Kacheldateien selbst**. Wer nur die
Doku bedenkt, verliert die Zuordnung beim ersten Weiterverwender.

## ⚠️ Die ODbL-Falle

**OpenStreetMap-Geometrie darf nicht in die Kacheldatenbank übernommen werden.**

OSM steht unter ODbL. Ein Zusammenführen mit den amtlichen Daten erzeugte eine
„Derivative Database", womit die **gesamte** Kacheldatenbank unter ODbL zu stellen wäre —
im Konflikt mit den Bedingungen der amtlichen Quelle und mit der eigenen Lizenzwahl.

Die Architektur vermeidet das: LoD2 liefert die Grundrisse, Nominatim wird nur zur
Adresssuche zur Laufzeit genutzt, das Ergebnis fließt in keine gespeicherte Datenbank.
**Diese Trennung ist keine Bequemlichkeit, sie ist die Lizenzstrategie.** Wer später OSM-
Gebäudedaten einbinden will, löst damit eine Lizenzfrage für das gesamte Projekt aus.

## Projektlizenz: AGPL-3.0 — entschieden

Der Widerspruch aus [projekt.md](../../../projekt.md) — „Open Source, kein kommerzieller
Nutzen" — ist aufgelöst. Eine Nicht-Kommerz-Klausel wäre per Definition keine
Open-Source-Lizenz gewesen und hätte die eigene Zielgruppe ausgesperrt: eine
Energiegenossenschaft ist ein wirtschaftlich tätiges Unternehmen, ein Projektierer erst
recht.

**Gewählt: AGPL-3.0.** Wer eine geänderte Fassung betreibt, muss den Quelltext
offenlegen. Das verhindert die stille kommerzielle Aneignung, ohne die Nutzung durch die
Zielgruppe einzuschränken.

### Pflichten, die daraus für die Umsetzung folgen

- **§ 13 AGPL — Netzwerknutzung.** Wer die Anwendung über ein Netzwerk anbietet, muss
  Nutzern den Quelltext der betriebenen Fassung anbieten. Praktisch: **ein sichtbarer
  Link zum Quelltext gehört dauerhaft in die Oberfläche**, nicht in eine Unterseite. Das
  wird gern übersehen und ist der häufigste AGPL-Verstoß bei Webanwendungen.
- Der Link muss auf die **tatsächlich betriebene** Fassung zeigen. Sinnvoll ist die
  Ausgabe des Commit-Stands im Build und dessen Verlinkung.
- Lizenzkopf in den Quelldateien beziehungsweise ein eindeutiger Verweis auf `LICENSE`
- Abhängigkeiten auf AGPL-Verträglichkeit prüfen. Die in Skill `frontend-stack` gesetzten
  Pakete sind unproblematisch; jede neue Abhängigkeit wird mitgeprüft.
- `LICENSE` enthält den unveränderten kanonischen Text von gnu.org

Die Lizenz der **Daten** ist davon getrennt und wird von den Bedingungen der amtlichen
Quellen bestimmt. AGPL gilt für den Code, nicht für die verarbeiteten Geodaten.

## DSGVO

Ohne Anmeldung, ohne Konten, ohne Tracking — die Ausgangslage ist gut, aber nicht
personenbezugsfrei.

Was den Browser verlässt:

1. **Nominatim-Adresssuche** — überträgt Suchbegriff und IP-Adresse an die OpenStreetMap
   Foundation. Personenbezogene Datenverarbeitung durch einen Dritten, gehört mit Zweck
   und Empfänger in die Datenschutzerklärung. Erwägenswert: die Suche erst auf aktive
   Nutzerhandlung auslösen, nicht bei jedem Tastendruck — das reduziert die Datenmenge
   und erfüllt zugleich die Ratenbegrenzung.
2. **GitHub Pages** protokolliert IP-Adressen beim Ausliefern. GitHub ist Auftrags-
   verarbeiter mit Bezug in die USA. Gehört in die Datenschutzerklärung.

Was im Browser bleibt: Projektdaten inklusive Adresse und Verbrauchsangaben in
`localStorage`. Kein Einwilligungsbanner nötig, solange ausschließlich technisch
erforderlicher Speicher genutzt wird und keinerlei Tracking stattfindet — **diese Zusage
ist einzuhalten, sie ist Teil der Architektur.**

Ein Teilen-Link trägt Projektdaten im Klartext in der URL. Der Nutzer wird beim Erzeugen
darauf hingewiesen. Siehe Skill `security`.

## ⚠️ Impressum

Seit Mai 2024 richtet sich die Anbieterkennzeichnung nach **§ 5 DDG**, nicht mehr nach
dem TMG. Ob die Pflicht für ein unentgeltliches, nichtkommerzielles Open-Source-Projekt
greift, ist auslegungsbedürftig. Da die Anwendung sich an Unternehmen richtet und ein
fehlendes Impressum abmahnfähig ist, ist ein Impressum die deutlich sicherere Wahl.

Zu klären: welche Angaben eine Privatperson beziehungsweise die Genossenschaft als
Herausgeberin machen muss.

## Haftungsabgrenzung

Der kritischste Punkt. Das Werkzeug erzeugt Renditeaussagen, auf deren Grundlage
Genossenschaften über sechsstellige Investitionen und Mitgliederkapital entscheiden.

Verbindlich umzusetzen:

- Deutlich sichtbarer Hinweis, dass es sich um eine **Modellrechnung** handelt und
  **keine Rechts-, Steuer- oder Anlageberatung** dargestellt wird
- Der Hinweis erscheint auch auf jedem exportierten Steckbrief, nicht nur in der App
- Keine Formulierung, die eine Zusicherung nahelegt: „modellierte Rendite unter den
  angegebenen Annahmen", nie „Ihre Rendite"
- Gewährleistungsausschluss der Lizenz reicht **nicht** als alleinige Absicherung
- Die Grenzen des Modells sind sichtbar auszuweisen, nicht in Fußnoten zu verstecken —
  siehe Skills `simulation-engine` und `energierecht`

⚠️ Zu prüfen: Abgrenzung zur erlaubnispflichtigen Anlageberatung, insbesondere sobald
Mitgliederdarlehen und Genossenschaftsanteile modelliert werden. Ein allgemeiner Rechner
ohne Bezug auf ein konkretes Anlageprodukt und ohne persönliche Empfehlung sollte
unproblematisch sein — das Werkzeug rechnet Varianten, es empfiehlt keine.

## Barrierefreiheit

Das **Barrierefreiheitsstärkungsgesetz** gilt seit dem 28. Juni 2025. Ob es für ein
kostenloses, nichtkommerzielles Angebot dieser Art greift — Ausnahmen bestehen unter
anderem für Kleinstunternehmen —, ist zu prüfen. ⚠️

Unabhängig davon gilt **WCAG 2.1 Stufe AA als Zielvorgabe**, weil die Zielgruppe
ehrenamtliche Vorstände jeden Alters umfasst. Die Anforderungen sind in der Skill
`design-system` als Baubestimmungen hinterlegt. Karte und Diagramme brauchen eine
gleichwertige nicht-visuelle Alternative — eine Tabellenansicht derselben Daten genügt
und ist ohnehin nützlich.

## Prüfliste vor Veröffentlichung

- [ ] Lizenzbedingungen Bayern LoD2 verifiziert, Namensnennungsformel übernommen
- [ ] Namensnennung sichtbar in App, Lizenzseite und Kachel-Metadaten
- [x] Projektlizenz entschieden: AGPL-3.0, `LICENSE` vorhanden
- [ ] § 13 AGPL erfüllt: sichtbarer Quelltext-Link in der Oberfläche, auf den
      betriebenen Commit-Stand zeigend
- [ ] Datenschutzerklärung: Nominatim und GitHub Pages benannt
- [ ] Impressum vorhanden
- [ ] Haftungshinweis in App **und** im Steckbrief-Export
- [ ] Keine Trackingdienste, keine externen Schriftarten, keine CDNs im Bundle
- [ ] Rechtsstand an jedem regulatorikabhängigen Ergebnis sichtbar
- [ ] Kontrast- und Tastaturbedienung geprüft
- [ ] Warnhinweis beim Erzeugen eines Teilen-Links
