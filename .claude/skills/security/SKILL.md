---
name: security
description: Sicherheit für OpenEnergyCommunity als statische Anwendung ohne Backend — Umgang mit Geheimnissen, Content-Security-Policy, Validierung nicht vertrauenswürdiger Eingaben aus Datei und URL, Lieferkettenrisiko bei Abhängigkeiten, Härtung der GitHub Actions. Vor Arbeit an Build, Abhängigkeiten, Import/Export, URL-Zustand oder CI lesen.
---

# Sicherheit

Eine statische Anwendung hat eine ungewöhnliche Bedrohungslage: kein Server, der
kompromittiert werden könnte, aber auch keine Instanz, die Fehler abfängt. Alles läuft im
Browser des Nutzers, und alles im Bundle ist öffentlich lesbar.

## Es gibt keine Geheimnisse

**Jeder Wert im Bundle ist öffentlich.** Ein API-Schlüssel im Frontend ist kein Schlüssel,
sondern ein Leak mit Verzögerung. Das ist kein Nachteil, sondern ein Architekturfilter:

- Kartendienste, die einen Schlüssel brauchen — Mapbox, Google, Bing — scheiden aus.
  Deshalb amtliche Dienste und selbst erzeugte PMTiles.
- Keine `.env`-Datei mit Produktivwerten im Repo, auch nicht in `.gitignore` verlassend
- Secrets existieren ausschließlich als GitHub-Actions-Secrets für die Build-Zeit und
  dürfen niemals in ein Build-Artefakt gelangen
- Vor jedem Release prüfen, dass keine Zugangsdaten im Bundle landen. `gitleaks` im CI.

## Content-Security-Policy

Wird als `<meta http-equiv>` gesetzt, da GitHub Pages keine eigenen Header erlaubt.
Restriktiv, ohne `unsafe-inline` und ohne `unsafe-eval`:

```
default-src 'self';
script-src 'self';
style-src 'self';
img-src 'self' data: blob:;
connect-src 'self' https://nominatim.openstreetmap.org;
worker-src 'self' blob:;
frame-ancestors 'none';
base-uri 'none';
object-src 'none';
```

`connect-src` ist die eigentliche Schutzwirkung: selbst bei eingeschleustem Code kann
nichts an einen fremden Host abfließen. Jede Erweiterung dieser Liste ist eine bewusste
Entscheidung mit Begründung im Commit.

Vite darf für den Produktivbau keine Inline-Skripte erzeugen — Konfiguration entsprechend
prüfen, sonst erzwingt man `unsafe-inline` durch die Hintertür.

## Nicht vertrauenswürdige Eingaben

Drei Wege, auf denen fremde Daten in die Anwendung gelangen, alle vom Angreifer
kontrollierbar:

1. **Importierte Projektdatei** — der Nutzer öffnet eine JSON-Datei aus fremder Quelle
2. **Zustand aus der URL** — ein geteilter Link ist ein Angriffsvektor. Jemand schickt
   einen präparierten Link an ein Genossenschaftsmitglied.
3. **Geladene Kachel- und Regelwerkdaten**

Für alle drei gilt dieselbe Regel: **Zod-Schema-Validierung vor jeder Verwendung.**
Keine Teilübernahme bei Fehlern, keine Reparaturversuche, keine stillen Standardwerte.

Zusätzlich:

- Kein `eval`, kein `new Function`, kein `dangerouslySetInnerHTML`
- Kein `innerHTML` mit Werten aus dem Zustand
- Zahlenfelder auf endliche Werte prüfen — `NaN` und `Infinity` überleben JSON nicht,
  aber `1e400` wird zu `Infinity` und vergiftet die gesamte Rechnung
- Arraylängen begrenzen. Ein Projekt mit 10 Millionen Dachflächen ist ein
  Denial-of-Service gegen den Browser des Nutzers.
- Beim Dekomprimieren des URL-Zustands eine Größenobergrenze setzen, sonst ist eine
  Dekompressionsbombe möglich

## Abhängigkeiten

Die realistischste Bedrohung für dieses Projekt ist ein kompromittiertes npm-Paket. Ohne
Backend gibt es keine zweite Verteidigungslinie — eingeschleuster Code läuft direkt im
Browser jedes Nutzers.

- Jede Abhängigkeit ist begründungspflichtig, siehe Skill `frontend-stack`
- `pnpm-lock.yaml` ist eingecheckt, Installation im CI ausschließlich mit
  `--frozen-lockfile`
- `pnpm audit` als Blocker im CI, nicht als Warnung
- Dependabot aktiv, aber Aktualisierungen werden gelesen, nicht automatisch gemergt
- Keine Abhängigkeit ohne nennenswerte Verbreitung und erkennbare Pflege
- **Zur Laufzeit werden keine externen Skripte geladen.** Kein CDN, keine Schriftarten
  von fremden Hosts, keine Analytics, keine Fehler-Telemetrie.
- `pnpm` mit deaktivierten Installationsskripten betreiben, wo möglich

## GitHub Actions

Die Pipeline hat Schreibrechte auf die veröffentlichten Daten und ist damit ein lohnendes
Ziel.

- Rechte je Workflow explizit minimal setzen, Vorgabe `permissions: {}`
- Fremde Actions **auf Commit-SHA gepinnt**, nicht auf einen beweglichen Tag
- Kein `pull_request_target` in Kombination mit dem Auschecken von Fork-Code. Das ist der
  klassische Weg, wie Beitragende an Repository-Secrets gelangen.
- Workflows aus Forks laufen ohne Zugriff auf Secrets
- Der Datenpipeline-Workflow braucht keine Secrets — er lädt öffentliche Daten und
  veröffentlicht ein Artefakt

## Personenbezug im Browser

Die Anwendung kennt keine Anmeldung, verarbeitet aber personenbezogene Daten:

- Ein Projekt enthält typischerweise eine **Adresse** und Angaben zum Verbrauch. Das ist
  personenbezogen, auch wenn es den Browser nie verlässt.
- `localStorage` ist nicht verschlüsselt und über Gerätezugriff lesbar
- Ein geteilter Link trägt diese Daten **im Klartext in der URL** und landet damit in
  Browserverläufen, Chatprotokollen und Serverlogs des Empfängers. Der Nutzer muss beim
  Erzeugen eines Teilen-Links darauf hingewiesen werden.
- Es gibt eine sichtbare Funktion zum vollständigen Löschen lokaler Daten

Die Adresssuche über Nominatim überträgt Suchbegriff und IP-Adresse an einen Dritten.
Das gehört in die Datenschutzerklärung — siehe Skill `rechtliches`.

## Was ausdrücklich nicht gebaut wird

- Keine Telemetrie, kein Tracking, keine Fehlerberichte an Dritte, auch nicht anonymisiert
- Keine Einbindung fremder Inhalte per iframe
- Keine Verkürzungsdienste für Teilen-Links — das gäbe Projektdaten an einen Dritten
- Keine Serverfunktion „nur für dieses eine Feature". Der statische Charakter ist die
  Sicherheitsarchitektur.
