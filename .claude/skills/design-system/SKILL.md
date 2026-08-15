---
name: design-system
description: Design-System für OpenEnergyCommunity — Farbtokens, Typografie, Abstände, Energiefluss-Farbsemantik, deutsche Zahlenformatierung, Hell/Dunkel-Modus. Vor jeder UI-Arbeit lesen: neue Komponenten, Layouts, Farben, Diagramme, Tabellen, Formulare, Kennzahlendarstellung.
---

# Design-System

Zielbild: das reduzierte, dichte Werkzeug-Design von Linear, Vercel, Stripe. Kein
Marketing-Look. Das hier ist ein **Datenwerkzeug** — Lesbarkeit schlägt Dekoration,
Informationsdichte schlägt Weißraum.

## Grundregel

Struktur entsteht durch **1px-Rahmen in geringem Kontrast**, nicht durch Schatten.
Schatten nur für echte Überlagerung (Dialog, Popover, Dropdown). Wer eine Karte mit
Schatten vom Hintergrund abheben will, hat den falschen Hintergrund gewählt.

## Farbtokens

Alle Farben ausschließlich über CSS Custom Properties. Nie ein Literal im Komponentencode.

```css
:root {
  /* Neutrale Basis — echtes Grau, minimal warm. Keine Blaustich-Grautöne. */
  --bg:            #ffffff;
  --bg-subtle:     #fafaf9;
  --bg-muted:      #f5f5f4;
  --border:        #e7e5e4;
  --border-strong: #d6d3d1;
  --fg:            #1c1917;
  --fg-muted:      #57534e;
  --fg-subtle:     #a8a29e;

  /* Ein Akzent für UI-Chrome. Bewusst NICHT grün — Grün ist im Energiefluss belegt. */
  --accent:        #4f46e5;
  --accent-hover:  #4338ca;
  --accent-fg:     #ffffff;
  --accent-subtle: #eef2ff;

  --danger:        #b91c1c;
  --warning:       #b45309;
  --success:       #15803d;

  --radius:     8px;
  --radius-lg:  12px;
  --radius-sm:  6px;
}

:root:not([data-theme="light"]) { /* nur innerhalb @media (prefers-color-scheme: dark) */ }
```

Hell- und Dunkelmodus sind **beide erstklassig**. Die vollständige Hell-Palette steht auf
blankem `:root`; im Dunkelmodus werden nur die Tokens neu belegt — einmal unter
`@media (prefers-color-scheme: dark)` mit `:root:not([data-theme="light"])` und einmal
unter `:root[data-theme="dark"]`, damit der manuelle Umschalter in beide Richtungen
gewinnt. Nie eine Farbe ausschließlich in einem Media-Block definieren.

## Energiefluss-Semantik

**Diese Zuordnung ist im gesamten Produkt bindend** — Diagramme, Sankey, Tabellen,
Legenden, Kennzahlenkacheln. Ein Nutzer, der einmal gelernt hat, dass Bernstein Erzeugung
bedeutet, darf das nie neu lernen müssen.

| Größe | Token | Farbe |
|---|---|---|
| PV-Erzeugung | `--flow-generation` | Bernstein `#d97706` |
| Eigenverbrauch | `--flow-selfuse` | Grün `#15803d` |
| Netzbezug | `--flow-import` | Rosé `#be123c` |
| Einspeisung | `--flow-export` | Blau `#0369a1` |
| Speicher | `--flow-storage` | Violett `#7c3aed` |
| Abregelung | `--flow-curtail` | Grau `#78716c` |

Farbe trägt hier **Bedeutung**, nicht Dekoration. Sie darf nie die einzige
Unterscheidung sein: immer zusätzlich Label, Muster oder Position. Vor dem Bau von
Diagrammen zusätzlich die `dataviz`-Skill lesen und die Palette gegen Farbfehlsichtigkeit
und beide Modi prüfen.

## Typografie

```css
font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
```

`system-ui` liefert auf macOS SF Pro — der gewünschte Look kommt hier buchstäblich vom
Betriebssystem. Falls eine eigene Schrift nötig wird: **selbst hosten** als
Variable-Font-Subset. Nie von einem CDN, das verstößt gegen die CSP und gegen die
DSGVO-Zusage.

- Überschriften: `letter-spacing: -0.02em` bis `-0.03em`, Gewicht 600
- Fließtext: `line-height: 1.6`, Gewicht 400, nie unter 14px
- Zeilenlänge maximal 75 Zeichen

**Alle Zahlen bekommen `font-variant-numeric: tabular-nums`.** Ohne das springen Ziffern
in Tabellen und bei Live-Aktualisierung. In einem Finanzwerkzeug ist das nicht optional.

## Zahlen und Einheiten

```ts
new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(x)
```

- Komma als Dezimaltrenner, Punkt als Tausendertrenner — durchgehend
- Einheit **immer** am Wert, mit schmalem Leerzeichen: `12,4 kWp`, nicht `12.4kWp`
- In Tabellen: rechtsbündig, am Dezimaltrenner ausgerichtet
- Geldbeträge mit zwei Nachkommastellen, Energiemengen mit einer, Prozent mit einer
- Genauigkeit nicht vortäuschen: `1.247.831,52 €` bei einer Schätzung ist eine Lüge.
  Auf sinnvolle signifikante Stellen runden und die Unsicherheit sichtbar machen.

## Abstände und Bewegung

4px-Basisraster: `4 8 12 16 24 32 48 64`. Keine krummen Zwischenwerte.

Bewegung 150–200 ms, `ease-out`, nur für Zustandswechsel die sonst springen würden.
`prefers-reduced-motion: reduce` wird respektiert — dann keine Transition, nicht bloß
eine kürzere.

## Barrierefreiheit

Verbindlich, nicht optional — siehe Skill `rechtliches` zum BFSG.

- Kontrast mindestens WCAG AA: 4,5:1 für Text, 3:1 für UI-Elemente und Diagrammflächen
- Jedes interaktive Element per Tastatur erreichbar, sichtbarer Fokusring
- Karte und Diagramme brauchen eine nicht-visuelle Alternative — Tabellenansicht der
  gleichen Daten genügt und ist ohnehin nützlich
- Klickflächen mindestens 24×24px, auf Touch 44×44px

## Was hier nicht gebaut wird

- Verlaufsflächen als Dekoration, Glassmorphismus, Neon-Glow
- Emoji als Icon-Ersatz
- Kennzahlen in riesiger dünner Schrift ohne Kontext — eine Zahl ohne Bezugsgröße,
  Einheit und Herkunft ist wertlos
- Animierte Zahlen-Hochzähler
- Karussells
- Farbe als einziger Bedeutungsträger
- Vollflächige Ladebalken für Berechnungen, die 200 ms dauern

## Vertrauensdarstellung

Das Produkt lebt von Nachvollziehbarkeit. Dafür gibt es feste Muster:

- **Herkunftsmarke** an jedem Vorschlagswert: kleine, zurückhaltende Kennzeichnung mit
  Quelle und Stand, bei Hover ausführlich
- **Änderungsmarke**, sobald der Nutzer einen Vorschlagswert überschreibt — deutlich
  sichtbar, mit Weg zurück zum Ausgangswert
- **Bandbreite statt Punktwert**, wo die Unsicherheit relevant ist
- **Rechtsstand** sichtbar an jedem Ergebnis, das von Regulatorik abhängt
