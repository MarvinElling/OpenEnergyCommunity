/**
 * Arbeitsfläche.
 *
 * Kein Assistent, keine Schrittfolge: Das Ergebnis steht ab der ersten Sekunde da und
 * aktualisiert sich bei jeder Auswahl. Solange die Belegung im Hintergrund läuft, zeigt
 * die Leistung den Flächenüberschlag und ist als solcher markiert; sobald die Module
 * tatsächlich verlegt sind, tritt die gerechnete Zahl an die Stelle.
 * Siehe .claude/skills/ux-patterns/SKILL.md
 */

import { deg, estimateCapacityTotal, squareMetre } from '@oec/geo';
import type { JSX } from 'react';
import { useEffect, useMemo } from 'react';
import {
  formatArea,
  formatCount,
  formatDate,
  formatPower,
  formatTilt,
} from './format.ts';
import { RoofMap } from './RoofMap.tsx';
import { type RoofFeature, useStore } from './state.ts';

const ASPECT_LABEL: Readonly<Record<string, string>> = {
  best: 'südnah oder flach',
  good: 'ost- oder westnah',
  fair: 'ungünstig',
  poor: 'nordnah',
};

function Stat(props: {
  label: string;
  value: string;
  // exactOptionalPropertyTypes: bedingte Werte dürfen explizit undefined sein.
  hint?: string | undefined;
  estimate?: boolean | undefined;
}): JSX.Element {
  return (
    <div className="stat">
      <div className="stat__label">{props.label}</div>
      <div className="stat__value">{props.value}</div>
      {props.estimate === true ? (
        <div className="stat__hint">
          <span className="badge badge--estimate">Überschlag</span>
        </div>
      ) : null}
      {props.hint !== undefined ? <div className="stat__hint">{props.hint}</div> : null}
    </div>
  );
}

function RoofRow(props: {
  plane: RoofFeature;
  selected: boolean;
  focused: boolean;
  modules: number | null;
  onToggle: () => void;
}): JSX.Element {
  const p = props.plane.properties;
  return (
    <li>
      <button
        type="button"
        className="roof"
        aria-pressed={props.selected}
        data-focused={props.focused ? 'true' : undefined}
        onClick={props.onToggle}
      >
        <span className="roof__aspect" data-aspect={p.eignung} aria-hidden="true" />
        <span className="roof__main">
          <span className="roof__title">
            {formatArea(p.flaeche_m2)} · {p.ausrichtung}
            {props.modules !== null ? (
              <span className="roof__modules"> {formatCount(props.modules)} Module</span>
            ) : null}
          </span>
          <br />
          <span className="roof__meta">
            {formatTilt(p.neigung_grad)} Neigung · {p.dachform ?? 'Dachform unbekannt'} ·{' '}
            {ASPECT_LABEL[p.eignung] ?? p.eignung}
          </span>
        </span>
        <span className="roof__check" aria-hidden="true">
          ✓
        </span>
      </button>
    </li>
  );
}

export function App(): JSX.Element {
  const status = useStore((s) => s.status);
  const error = useStore((s) => s.error);
  const planes = useStore((s) => s.planes);
  const selected = useStore((s) => s.selected);
  const focused = useStore((s) => s.focused);
  const attribution = useStore((s) => s.attribution);
  const packing = useStore((s) => s.packing);
  const packingStatus = useStore((s) => s.packingStatus);
  const packingProgress = useStore((s) => s.packingProgress);
  const toggle = useStore((s) => s.toggle);
  const focusOn = useStore((s) => s.focusOn);
  const selectAll = useStore((s) => s.selectAll);
  const selectSuitable = useStore((s) => s.selectSuitable);
  const clearSelection = useStore((s) => s.clearSelection);
  const runPacking = useStore((s) => s.runPacking);

  /*
   * Ergebnis sofort sichtbar: geeignete Flächen sind vorausgewählt, und die Karte zeigt
   * auf die größte Fläche — das ist die, um die es bei einer Anfrage in aller Regel
   * geht. Die Belegung startet parallel im Worker.
   */
  useEffect(() => {
    if (status !== 'bereit' || planes.length === 0) return;
    selectSuitable();
    const largest = [...planes].sort(
      (a, b) => b.properties.flaeche_m2 - a.properties.flaeche_m2,
    )[0];
    if (largest !== undefined) focusOn(largest.properties.flaeche);
    void runPacking();
  }, [status, planes, selectSuitable, focusOn, runPacking]);

  const chosen = useMemo(() => new Set(selected), [selected]);

  const summary = useMemo(() => {
    const picked = planes.filter((p) => chosen.has(p.properties.flaeche));
    const area = picked.reduce((sum, p) => sum + p.properties.flaeche_m2, 0);

    let modules = 0;
    let packedCapacity = 0;
    let complete = true;
    for (const plane of picked) {
      const result = packing[plane.properties.flaeche];
      if (result === undefined) {
        complete = false;
        continue;
      }
      modules += result.count;
      packedCapacity += result.capacityKWp;
    }

    const estimated = estimateCapacityTotal(
      picked.map((p) => ({
        area: squareMetre(p.properties.flaeche_m2),
        tilt: deg(p.properties.neigung_grad),
      })),
    );

    const dates = picked
      .map((p) => p.properties.grundrissaktualitaet)
      .filter((d): d is string => d !== null)
      .sort();

    return {
      count: picked.length,
      area,
      modules,
      capacity: complete && picked.length > 0 ? packedCapacity : estimated,
      isEstimate: !complete || picked.length === 0,
      oldest: dates[0] ?? null,
    };
  }, [planes, chosen, packing]);

  const oldestOverall = useMemo(() => {
    const dates = planes
      .map((p) => p.properties.grundrissaktualitaet)
      .filter((d): d is string => d !== null)
      .sort();
    return dates[0] ?? null;
  }, [planes]);

  if (status === 'laden') {
    return (
      <div className="state">
        <div className="state__title">Kacheldaten werden geladen…</div>
      </div>
    );
  }

  if (status === 'fehler') {
    return (
      <div className="state">
        <div className="state__title">Kacheldaten konnten nicht geladen werden</div>
        <p>{error}</p>
        <p>
          Eine Kachel erzeugen mit:
          <br />
          <code>
            pnpm extract kacheln/850_5398.gml --geojson
            apps/web/public/dachflaechen.geojson
          </code>
        </p>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="panel">
        <div className="panel__head">
          <h1>Dachflächen</h1>
          <div className="roof__meta">
            {formatCount(planes.length)} Flächen · Grundriss von{' '}
            {formatDate(oldestOverall)}
          </div>
        </div>

        <div className="toolbar">
          <button type="button" className="btn btn--primary" onClick={selectSuitable}>
            Geeignete
          </button>
          <button type="button" className="btn" onClick={selectAll}>
            Alle
          </button>
          <button type="button" className="btn" onClick={clearSelection}>
            Keine
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              focusOn(null);
            }}
            style={{ marginLeft: 'auto' }}
          >
            Übersicht
          </button>
        </div>

        <div className="stats">
          <Stat label="Ausgewählt" value={formatCount(summary.count)} hint="Dachflächen" />
          <Stat label="Dachfläche" value={formatArea(summary.area)} />
          <Stat
            label="Module"
            value={packingStatus === 'fertig' ? formatCount(summary.modules) : '–'}
            hint={
              packingStatus === 'fertig'
                ? undefined
                : `Belegung läuft… ${Math.round(packingProgress * 100)}%`
            }
          />
          <Stat
            label="Leistung"
            value={formatPower(summary.capacity)}
            estimate={summary.isEstimate}
          />
        </div>

        <div className="panel__scroll">
          <ul className="roof-list">
            {[...planes]
              .sort((a, b) => b.properties.flaeche_m2 - a.properties.flaeche_m2)
              .map((plane) => (
                <RoofRow
                  key={plane.properties.flaeche}
                  plane={plane}
                  selected={chosen.has(plane.properties.flaeche)}
                  focused={focused === plane.properties.flaeche}
                  modules={packing[plane.properties.flaeche]?.count ?? null}
                  onToggle={() => {
                    toggle(plane.properties.flaeche);
                    focusOn(plane.properties.flaeche);
                  }}
                />
              ))}
          </ul>
        </div>

        <div className="panel__foot">
          <p>
            Die Module sind geometrisch verlegt, mit Randabstand und bei Flachdach mit
            Reihenabstand gegen Eigenverschattung. LoD2 kennt aber weder Gauben noch
            Schornsteine oder Lüftungsaufbauten — die tatsächlich belegbare Fläche ist
            kleiner. Modellrechnung, keine Rechts-, Steuer- oder Anlageberatung.
          </p>
          {attribution === '' ? null : <p>{attribution}</p>}
          <p>
            <a href="https://github.com/" rel="noreferrer">
              Quelltext (AGPL-3.0)
            </a>
          </p>
        </div>
      </div>

      <div className="map">
        <RoofMap />
        <div className="legend">
          <strong>Ausrichtung</strong>
          {(['best', 'good', 'fair', 'poor'] as const).map((key) => (
            <div className="legend__row" key={key}>
              <span
                className="legend__swatch"
                style={{ background: `var(--aspect-${key})` }}
                aria-hidden="true"
              />
              {ASPECT_LABEL[key]}
            </div>
          ))}
          <div style={{ marginTop: 6 }}>Orientierungshilfe, keine Ertragsaussage.</div>
        </div>
      </div>
    </div>
  );
}
