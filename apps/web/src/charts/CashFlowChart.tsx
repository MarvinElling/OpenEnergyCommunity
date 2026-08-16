/**
 * Kumulierter Zahlungsstrom über die Betrachtungsdauer.
 *
 * Beantwortet „Wann habe ich mein Geld wieder?". Die Nulllinie ist markiert, der
 * Break-even beschriftet, und die Kurve wird **nicht geglättet**: Der Knick im Jahr des
 * Wechselrichtertauschs und der Absturz nach Auslaufen der Einspeisevergütung sind die
 * eigentliche Information.
 *
 * Die Achse beginnt nicht zwingend bei null — der Zahlungsstrom startet negativ, und
 * eine abgeschnittene Achse wäre hier keine Schönfärberei, sondern notwendig. Die
 * Nulllinie ist deshalb ausdrücklich eingezeichnet.
 *
 * Siehe .claude/skills/ergebnis-visualisierung/SKILL.md
 */

import type { JSX } from 'react';
import { formatDecimal } from '../format.ts';

export interface CashFlowChartProps {
  /** Zahlungsstrom je Jahr, Index 0 ist die Investition. */
  readonly flow: readonly number[];
  /** Jahre mit Ersatzinvestition, für die Beschriftung. */
  readonly events: readonly { year: number; label: string }[];
  readonly paybackYear: number | null;
}

const WIDTH = 620;
const HEIGHT = 240;
const TOP = 18;
const BOTTOM = 30;
const LEFT = 62;

const euro = new Intl.NumberFormat('de-DE', {
  maximumFractionDigits: 0,
  notation: 'compact',
  compactDisplay: 'short',
});

export function CashFlowChart(props: CashFlowChartProps): JSX.Element {
  const cumulative: number[] = [];
  let running = 0;
  for (const value of props.flow) {
    running += value;
    cumulative.push(running);
  }

  const maximum = Math.max(...cumulative, 0);
  const minimum = Math.min(...cumulative, 0);
  const span = maximum - minimum || 1;
  const plotHeight = HEIGHT - TOP - BOTTOM;
  const stepX = (WIDTH - LEFT - 16) / Math.max(1, cumulative.length - 1);

  const x = (index: number): number => LEFT + index * stepX;
  const y = (value: number): number => TOP + ((maximum - value) / span) * plotHeight;
  const zeroY = y(0);

  const path = cumulative
    .map((v, i) => `${i === 0 ? 'M' : 'L'} ${x(i)} ${y(v)}`)
    .join(' ');
  const last = cumulative.at(-1) ?? 0;

  return (
    <figure className="chart">
      <figcaption className="chart__title">Kumulierter Zahlungsstrom</figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="chart__svg"
        role="img"
        aria-label={
          `Der kumulierte Zahlungsstrom erreicht nach ${props.paybackYear === null ? 'mehr als 25' : formatDecimal(props.paybackYear)} ` +
          `Jahren die Nulllinie und endet bei ${euro.format(last)} Euro. Werte in der Tabelle darunter.`
        }
      >
        {[maximum, 0, minimum].map((value) => (
          <g key={value}>
            <line
              x1={LEFT}
              y1={y(value)}
              x2={WIDTH - 16}
              y2={y(value)}
              className="chart__grid"
              strokeDasharray={value === 0 ? undefined : '2 3'}
            />
            <text x={LEFT - 8} y={y(value) + 4} textAnchor="end" className="chart__label">
              {euro.format(value)} €
            </text>
          </g>
        ))}

        {props.events.map((event) => (
          <g key={event.label}>
            <line
              x1={x(event.year)}
              y1={TOP}
              x2={x(event.year)}
              y2={TOP + plotHeight}
              className="chart__grid"
              strokeDasharray="3 3"
            />
            <text x={x(event.year) + 4} y={TOP + 10} className="chart__label">
              {event.label}
            </text>
          </g>
        ))}

        {/* Fläche unterhalb der Nulllinie: solange sie sichtbar ist, ist das Geld weg. */}
        <path
          d={`${path} L ${x(cumulative.length - 1)} ${zeroY} L ${x(0)} ${zeroY} Z`}
          fill="var(--flow-generation)"
          opacity="0.12"
        />
        <path d={path} fill="none" stroke="var(--flow-generation)" strokeWidth="2" />

        {props.paybackYear !== null ? (
          <g>
            <circle cx={x(props.paybackYear)} cy={zeroY} r="4" fill="var(--accent)" />
            <text
              x={x(props.paybackYear) + 8}
              y={zeroY - 8}
              className="chart__label"
              fill="var(--accent)"
            >
              Break-even nach {formatDecimal(props.paybackYear)} Jahren
            </text>
          </g>
        ) : null}

        {[0, 5, 10, 15, 20, 25]
          .filter((year) => year < cumulative.length)
          .map((year) => (
            <text
              key={year}
              x={x(year)}
              y={HEIGHT - 10}
              textAnchor="middle"
              className="chart__label"
            >
              {year}
            </text>
          ))}
        <text x={WIDTH - 16} y={HEIGHT - 10} textAnchor="end" className="chart__label">
          Betriebsjahr
        </text>
      </svg>

      <details className="chart__details">
        <summary>Werte als Tabelle</summary>
        <table className="chart__table">
          <thead>
            <tr>
              <th scope="col">Jahr</th>
              <th scope="col">Zahlungsstrom</th>
              <th scope="col">kumuliert</th>
            </tr>
          </thead>
          <tbody>
            {cumulative.map((value, index) => (
              <tr key={`jahr-${index === 0 ? 'invest' : index}`}>
                <th scope="row">{index === 0 ? 'Investition' : index}</th>
                <td>{euro.format(props.flow[index] ?? 0)} €</td>
                <td>{euro.format(value)} €</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
