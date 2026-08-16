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
import { availableProfiles } from '@oec/load';
import type { JSX } from 'react';
import { useEffect, useMemo } from 'react';
import { CashFlowChart } from './charts/CashFlowChart.tsx';
import { EnergyFlow } from './charts/EnergyFlow.tsx';
import { MonthlyChart } from './charts/MonthlyChart.tsx';
import {
  formatArea,
  formatCount,
  formatDate,
  formatDecimal,
  formatEnergy,
  formatEuro,
  formatPercent,
  formatPower,
  formatTilt,
} from './format.ts';
import { RoofMap } from './RoofMap.tsx';
import { computeEconomics, computeFlows, type RoofFeature, useStore } from './state.ts';

const PROFILES = availableProfiles();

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
  annualKWh: number | null;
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
              <span className="roof__modules">
                {' '}
                {formatCount(props.modules)} Module
                {props.annualKWh !== null && props.annualKWh > 0
                  ? ` · ${formatEnergy(props.annualKWh)}/a`
                  : ''}
              </span>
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
  const selectSuitable = useStore((s) => s.selectSuitable);
  const clearSelection = useStore((s) => s.clearSelection);
  const runPacking = useStore((s) => s.runPacking);
  const selectBuildingOf = useStore((s) => s.selectBuildingOf);
  const consumption = useStore((s) => s.consumption);
  const setConsumption = useStore((s) => s.setConsumption);
  const economics = useStore((s) => s.economics);
  const setEconomics = useStore((s) => s.setEconomics);

  /*
   * Ergebnis sofort sichtbar: geeignete Flächen sind vorausgewählt, und die Karte zeigt
   * auf die größte Fläche — das ist die, um die es bei einer Anfrage in aller Regel
   * geht. Die Belegung startet parallel im Worker.
   */
  useEffect(() => {
    if (status !== 'bereit' || planes.length === 0) return;
    const largest = [...planes].sort(
      (a, b) => b.properties.flaeche_m2 - a.properties.flaeche_m2,
    )[0];
    if (largest !== undefined) {
      focusOn(largest.properties.flaeche);
      selectBuildingOf(largest.properties.flaeche);
    }
    void runPacking();
  }, [status, planes, focusOn, selectBuildingOf, runPacking]);

  const chosen = useMemo(() => new Set(selected), [selected]);

  const summary = useMemo(() => {
    const picked = planes.filter((p) => chosen.has(p.properties.flaeche));
    const area = picked.reduce((sum, p) => sum + p.properties.flaeche_m2, 0);

    let modules = 0;
    let packedCapacity = 0;
    let annualKWh = 0;
    let clearKWh = 0;
    let complete = true;
    for (const plane of picked) {
      const result = packing[plane.properties.flaeche];
      if (result === undefined) {
        complete = false;
        continue;
      }
      modules += result.count;
      packedCapacity += result.capacityKWp;
      annualKWh += result.annualKWh;
      // Ertrag ohne Verschattung, um den Verlust über alle Flächen zu gewichten.
      clearKWh +=
        result.shadingLoss < 1 ? result.annualKWh / (1 - result.shadingLoss) : 0;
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
      annualKWh,
      shadingLoss: clearKWh > 0 ? 1 - annualKWh / clearKWh : 0,
      oldest: dates[0] ?? null,
    };
  }, [planes, chosen, packing]);

  /*
   * Energieflüsse zur aktuellen Auswahl. Läuft auf dem Hauptthread, weil das Aufsummieren
   * und der Dispatch zusammen wenige Millisekunden brauchen — der Regler reagiert damit
   * unmittelbar. Die teure Rechnung ist längst im Worker erledigt.
   */
  const flows = useMemo(() => {
    if (packingStatus !== 'fertig') return null;
    return computeFlows(packing, selected, consumption);
  }, [packing, selected, consumption, packingStatus]);

  const wirtschaft = useMemo(() => {
    if (flows === null || summary.isEstimate) return null;
    return computeEconomics(
      summary.capacity,
      {
        generationKWh: flows.summary.generationKWh,
        selfUsedKWh: flows.summary.directUseKWh + flows.summary.batteryDischargeKWh,
        exportedKWh: flows.summary.gridExportKWh,
      },
      economics,
    );
  }, [flows, summary.capacity, summary.isEstimate, economics]);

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
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              if (focused !== null) selectBuildingOf(focused);
            }}
            disabled={focused === null}
          >
            Gebäude
          </button>
          <button type="button" className="btn" onClick={selectSuitable}>
            Geeignete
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
          <Stat
            label="Leistung"
            value={formatPower(summary.capacity)}
            estimate={summary.isEstimate}
            hint={
              packingStatus === 'fertig'
                ? `${formatCount(summary.modules)} Module auf ${formatCount(summary.count)} Flächen`
                : `Belegung läuft… ${Math.round(packingProgress * 100)}%`
            }
          />
          <Stat label="Dachfläche" value={formatArea(summary.area)} hint="ausgewählt" />
          <Stat
            label="Jahresertrag"
            value={packingStatus === 'fertig' ? formatEnergy(summary.annualKWh) : '–'}
            hint={packingStatus === 'fertig' ? 'Wechselstrom, erstes Jahr' : undefined}
          />
          <Stat
            label="Spez. Ertrag"
            value={
              packingStatus === 'fertig' && summary.capacity > 0
                ? formatCount(Math.round(summary.annualKWh / summary.capacity))
                : '–'
            }
            hint={
              packingStatus === 'fertig'
                ? `kWh/kWp · Verschattung −${formatPercent(summary.shadingLoss)}`
                : undefined
            }
          />
        </div>

        <div className="panel__scroll">
          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
            <h2 style={{ marginBottom: 10 }}>Verbrauch am Standort</h2>

            <div className="field">
              <label className="field__label" htmlFor="profil">
                Lastprofil
              </label>
              <select
                id="profil"
                value={consumption.profile}
                onChange={(event) => {
                  const value = PROFILES.find((p) => p.code === event.target.value);
                  if (value !== undefined) setConsumption({ profile: value.code });
                }}
              >
                {PROFILES.map((profile) => (
                  <option key={profile.code} value={profile.code}>
                    {profile.bezeichnung} ({profile.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field__label" htmlFor="verbrauch">
                Jahresverbrauch
                <span className="field__value">
                  {formatEnergy(consumption.annualKWh)}
                </span>
              </label>
              <input
                id="verbrauch"
                type="number"
                min={0}
                step={1000}
                value={consumption.annualKWh}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value) && value >= 0) {
                    setConsumption({ annualKWh: value });
                  }
                }}
              />
            </div>

            <div className="field">
              <label className="field__label" htmlFor="speicher">
                Speicher
                <span className="field__value">
                  {consumption.batteryKWh === 0
                    ? 'keiner'
                    : `${formatCount(consumption.batteryKWh)} kWh`}
                </span>
              </label>
              <input
                id="speicher"
                type="range"
                min={0}
                max={400}
                step={10}
                value={consumption.batteryKWh}
                onChange={(event) => {
                  setConsumption({ batteryKWh: Number(event.target.value) });
                }}
              />
            </div>

            <div className="field">
              <label className="field__label" htmlFor="grenze">
                Einspeisegrenze
                <span className="field__value">
                  {consumption.exportLimitKW === null
                    ? 'keine'
                    : `${formatCount(consumption.exportLimitKW)} kW`}
                </span>
              </label>
              <input
                id="grenze"
                type="range"
                min={0}
                max={500}
                step={10}
                value={consumption.exportLimitKW ?? 500}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setConsumption({ exportLimitKW: value >= 500 ? null : value });
                }}
              />
            </div>
          </div>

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
                  annualKWh={packing[plane.properties.flaeche]?.annualKWh ?? null}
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
            Module geometrisch verlegt, Ertrag stündlich über ein Jahr gerechnet,
            Verschattung aus den Nachbargebäuden. Nicht enthalten: Bewuchs, Gauben,
            Schornsteine und Lüftungsaufbauten — LoD2 kennt sie nicht. Die
            Transpositionsmodelle unterscheiden sich untereinander um mehrere Prozent.
            Modellrechnung, keine Rechts-, Steuer- oder Anlageberatung.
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

      <div className="results">
        {flows === null ? (
          <div className="state">
            <div className="state__title">
              {packingStatus === 'fertig'
                ? 'Keine Dachfläche ausgewählt'
                : 'Auswertung wird gerechnet…'}
            </div>
            <p>
              {packingStatus === 'fertig'
                ? 'Wähle links mindestens eine Fläche aus.'
                : `${Math.round(packingProgress * 100)}% — Belegung, Verschattung und Ertrag`}
            </p>
          </div>
        ) : (
          <>
            <EnergyFlow
              generationKWh={flows.summary.generationKWh}
              consumptionKWh={flows.summary.consumptionKWh}
              directUseKWh={flows.summary.directUseKWh}
              batteryChargeKWh={flows.summary.batteryChargeKWh}
              batteryDischargeKWh={flows.summary.batteryDischargeKWh}
              gridExportKWh={flows.summary.gridExportKWh}
              gridImportKWh={flows.summary.gridImportKWh}
              curtailmentKWh={flows.summary.curtailmentKWh}
              selfConsumptionRatio={flows.summary.selfConsumptionRatio}
              selfSufficiencyRatio={flows.summary.selfSufficiencyRatio}
            />
            <MonthlyChart
              direct={flows.monthly.direct}
              charge={flows.monthly.charge}
              exported={flows.monthly.exported}
              curtailed={flows.monthly.curtailed}
            />
            {wirtschaft === null ? null : (
              <>
                <h2 style={{ marginBottom: 10 }}>Wirtschaftlichkeit</h2>

                <div className="field">
                  <label className="field__label" htmlFor="lieferpreis">
                    Lieferpreis an den Dachnutzer
                    <span className="field__value">
                      {economics.supplyPriceCt.toLocaleString('de-DE')} ct/kWh
                    </span>
                  </label>
                  <input
                    id="lieferpreis"
                    type="range"
                    min={0}
                    max={40}
                    step={1}
                    value={economics.supplyPriceCt}
                    onChange={(event) => {
                      setEconomics({ supplyPriceCt: Number(event.target.value) });
                    }}
                  />
                </div>

                <div className="field">
                  <label className="field__label" htmlFor="ekquote">
                    Eigenkapitalquote
                    <span className="field__value">
                      {Math.round(economics.equityShare * 100)} %
                    </span>
                  </label>
                  <input
                    id="ekquote"
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={Math.round(economics.equityShare * 100)}
                    onChange={(event) => {
                      setEconomics({ equityShare: Number(event.target.value) / 100 });
                    }}
                  />
                </div>

                <div className="stats" style={{ borderTop: '1px solid var(--border)' }}>
                  <Stat
                    label="Rendite Gesamtkapital"
                    value={
                      wirtschaft.totalCapitalIrr.rate === null
                        ? 'nicht eindeutig'
                        : formatPercent(wirtschaft.totalCapitalIrr.rate)
                    }
                    hint={
                      wirtschaft.totalCapitalIrr.rate === null
                        ? wirtschaft.totalCapitalIrr.erklaerung
                        : `Kapitalwert bei ${formatPercent(economics.discountRate)}: ${formatEuro(wirtschaft.npv)}`
                    }
                  />
                  <Stat
                    label="Rendite Eigenkapital"
                    value={
                      wirtschaft.equityIrr.rate === null
                        ? 'nicht eindeutig'
                        : formatPercent(wirtschaft.equityIrr.rate)
                    }
                    hint={`${Math.round(economics.equityShare * 100)} % Anteile`}
                  />
                  <Stat
                    label="Amortisation"
                    value={
                      wirtschaft.payback === null
                        ? 'über 25 Jahre'
                        : `${formatDecimal(wirtschaft.payback)} Jahre`
                    }
                    hint="undiskontiert"
                  />
                  <Stat
                    label="Gestehungskosten"
                    value={`${formatDecimal(wirtschaft.lcoeCt)} ct`}
                    hint="je kWh"
                  />
                </div>

                <CashFlowChart
                  flow={wirtschaft.cashFlow.totalCapitalFlow}
                  events={[{ year: 15, label: 'Wechselrichter' }]}
                  paybackYear={wirtschaft.payback}
                />

                {wirtschaft.dscrMin < 1 ? (
                  <p className="warnung">
                    Im Jahr {wirtschaft.dscrMinYear} deckt der operative Überschuss den
                    Kapitaldienst nicht ({formatDecimal(wirtschaft.dscrMin, 2)}). Für die
                    Ersatzinvestition braucht es eine Rücklage — aus dem laufenden
                    Cashflow ist sie nicht zu bestreiten.
                  </p>
                ) : null}

                <p style={{ fontSize: 12, color: 'var(--fg-subtle)' }}>
                  Nur EEG-Vergütung und Stromsteuer stammen aus belegten Primärquellen;
                  Kosten und Finanzierungssätze sind Marktschätzungen. Nicht enthalten:{' '}
                  {wirtschaft.nichtEnthalten.join(', ')}. Modellrechnung, keine Rechts-,
                  Steuer- oder Anlageberatung.
                </p>
              </>
            )}

            <p style={{ fontSize: 12, color: 'var(--fg-subtle)' }}>
              Verbrauch aus einem Standardlastprofil — einem geglätteten Mittelwert über
              viele Abnehmer. Für ein einzelnes Gebäude überschätzt das die
              Eigenverbrauchsquote systematisch, weil reale Lasten spitz sind. Belastbar
              wird die Zahl erst mit einem gemessenen Lastgang.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
