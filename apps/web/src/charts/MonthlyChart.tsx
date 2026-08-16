/**
 * Monatsbilanz der Erzeugung.
 *
 * Beantwortet „Wie viel Strom kommt da raus?" — zwölf gestapelte Balken, gegliedert nach
 * dem, was mit dem Strom passiert. Nicht 8760 Punkte: Der Jahresgang ist die Aussage,
 * nicht die einzelne Stunde.
 *
 * Die Achse beginnt bei null, es gibt keine zweite Y-Achse, und dieselben Daten stehen
 * als Tabelle daneben. Siehe .claude/skills/ergebnis-visualisierung/SKILL.md
 */

import type { JSX } from 'react';
import { formatEnergy } from '../format.ts';

export interface MonthlyChartProps {
  readonly direct: readonly number[];
  readonly charge: readonly number[];
  readonly exported: readonly number[];
  readonly curtailed: readonly number[];
}

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'] as const;
const MONTH_NAMES = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
] as const;

const WIDTH = 620;
const HEIGHT = 220;
const TOP = 16;
const BOTTOM = 28;
const LEFT = 56;

const SERIES = [
  { key: 'direct', label: 'Direktverbrauch', colour: 'var(--flow-selfuse)' },
  { key: 'charge', label: 'in den Speicher', colour: 'var(--flow-storage)' },
  { key: 'exported', label: 'Einspeisung', colour: 'var(--flow-export)' },
  { key: 'curtailed', label: 'Abregelung', colour: 'var(--flow-curtail)' },
] as const;

export function MonthlyChart(props: MonthlyChartProps): JSX.Element {
  const totals = MONTHS.map(
    (_, m) =>
      (props.direct[m] ?? 0) +
      (props.charge[m] ?? 0) +
      (props.exported[m] ?? 0) +
      (props.curtailed[m] ?? 0),
  );
  const maximum = Math.max(...totals, 1);
  // Achsenende auf eine runde Zahl bringen, damit die Beschriftung lesbar bleibt.
  const step = 10 ** Math.floor(Math.log10(maximum)) / 2;
  const axisTop = Math.ceil(maximum / step) * step;
  const scale = (HEIGHT - TOP - BOTTOM) / axisTop;
  const bandWidth = (WIDTH - LEFT - 12) / 12;
  const barWidth = bandWidth * 0.62;

  return (
    <figure className="chart">
      <figcaption className="chart__title">Erzeugung im Jahresgang</figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="chart__svg"
        role="img"
        aria-label="Monatsbilanz der Erzeugung, gegliedert nach Verwendung. Werte in der Tabelle darunter."
      >
        {[0, 0.5, 1].map((f) => {
          const y = TOP + (HEIGHT - TOP - BOTTOM) * (1 - f);
          return (
            <g key={f}>
              <line x1={LEFT} y1={y} x2={WIDTH - 12} y2={y} className="chart__grid" />
              <text x={LEFT - 8} y={y + 4} textAnchor="end" className="chart__label">
                {formatEnergy(axisTop * f)}
              </text>
            </g>
          );
        })}

        {MONTHS.map((initial, m) => {
          const x = LEFT + m * bandWidth + (bandWidth - barWidth) / 2;
          let y = TOP + (HEIGHT - TOP - BOTTOM);
          return (
            <g key={MONTH_NAMES[m]}>
              {SERIES.map((series) => {
                const value = props[series.key][m] ?? 0;
                const h = value * scale;
                y -= h;
                return h < 0.4 ? null : (
                  <rect
                    key={series.key}
                    x={x}
                    y={y}
                    width={barWidth}
                    height={h}
                    fill={series.colour}
                  >
                    <title>{`${MONTH_NAMES[m]} — ${series.label}: ${formatEnergy(value)}`}</title>
                  </rect>
                );
              })}
              <text
                x={x + barWidth / 2}
                y={HEIGHT - 10}
                textAnchor="middle"
                className="chart__label"
              >
                {initial}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="chart__legend">
        {SERIES.map((series) => (
          <span key={series.key} className="chart__legend-item">
            <span
              className="legend__swatch"
              style={{ background: series.colour }}
              aria-hidden="true"
            />
            {series.label}
          </span>
        ))}
      </div>

      <details className="chart__details">
        <summary>Werte als Tabelle</summary>
        <table className="chart__table">
          <thead>
            <tr>
              <th scope="col">Monat</th>
              {SERIES.map((s) => (
                <th scope="col" key={s.key}>
                  {s.label}
                </th>
              ))}
              <th scope="col">Summe</th>
            </tr>
          </thead>
          <tbody>
            {MONTH_NAMES.map((name, m) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {SERIES.map((s) => (
                  <td key={s.key}>{formatEnergy(props[s.key][m] ?? 0)}</td>
                ))}
                <td>{formatEnergy(totals[m] ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
