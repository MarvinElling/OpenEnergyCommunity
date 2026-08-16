/**
 * Energieflussdiagramm.
 *
 * Beantwortet die Frage „Was passiert mit dem Strom?" — und zeigt dabei
 * Eigenverbrauchsquote und Autarkiegrad **gleichzeitig**, die zwei Kennzahlen, die in
 * Genossenschaftsdiskussionen ständig verwechselt werden:
 *
 *   Eigenverbrauchsquote = selbst genutzt / **erzeugt**   (linke Säule)
 *   Autarkiegrad         = selbst genutzt / **verbraucht** (rechte Säule)
 *
 * Beide Säulen sind mit demselben Maßstab gezeichnet, kWh je Bildpunkt. Ihre
 * unterschiedliche Höhe ist damit selbst eine Aussage: Eine Anlage, die mehr erzeugt als
 * das Gebäude verbraucht, sieht man sofort.
 *
 * Farben aus der Energiefluss-Semantik in styles.css, projektweit bindend.
 * Siehe .claude/skills/ergebnis-visualisierung/SKILL.md
 */

import type { JSX } from 'react';
import { formatEnergy, formatPercent } from '../format.ts';

export interface EnergyFlowProps {
  readonly generationKWh: number;
  readonly consumptionKWh: number;
  readonly directUseKWh: number;
  readonly batteryChargeKWh: number;
  readonly batteryDischargeKWh: number;
  readonly gridExportKWh: number;
  readonly gridImportKWh: number;
  readonly curtailmentKWh: number;
  readonly selfConsumptionRatio: number;
  readonly selfSufficiencyRatio: number;
}

interface Band {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly colour: string;
  y: number;
  height: number;
}

const WIDTH = 620;
const HEIGHT = 260;
const COLUMN_WIDTH = 26;
const TOP = 34;
const BOTTOM = 22;

function stack(bands: Band[], total: number, scale: number): void {
  let y = TOP;
  for (const band of bands) {
    band.height = band.value * scale;
    band.y = y;
    y += band.height;
  }
  void total;
}

/** Bezier-Band zwischen zwei senkrechten Kanten. */
function ribbon(
  x1: number,
  y1: number,
  h1: number,
  x2: number,
  y2: number,
  h2: number,
): string {
  const c = (x1 + x2) / 2;
  return [
    `M ${x1} ${y1}`,
    `C ${c} ${y1} ${c} ${y2} ${x2} ${y2}`,
    `L ${x2} ${y2 + h2}`,
    `C ${c} ${y2 + h2} ${c} ${y1 + h1} ${x1} ${y1 + h1}`,
    'Z',
  ].join(' ');
}

export function EnergyFlow(props: EnergyFlowProps): JSX.Element {
  const leftTotal = props.generationKWh;
  const rightTotal = props.consumptionKWh;
  const maximum = Math.max(leftTotal, rightTotal, 1);
  const scale = (HEIGHT - TOP - BOTTOM) / maximum;

  const left: Band[] = [
    {
      key: 'direkt',
      label: 'Direktverbrauch',
      value: props.directUseKWh,
      colour: 'var(--flow-selfuse)',
      y: 0,
      height: 0,
    },
    {
      key: 'laden',
      label: 'Speicher',
      value: props.batteryChargeKWh,
      colour: 'var(--flow-storage)',
      y: 0,
      height: 0,
    },
    {
      key: 'einsp',
      label: 'Einspeisung',
      value: props.gridExportKWh,
      colour: 'var(--flow-export)',
      y: 0,
      height: 0,
    },
    {
      key: 'abreg',
      label: 'Abregelung',
      value: props.curtailmentKWh,
      colour: 'var(--flow-curtail)',
      y: 0,
      height: 0,
    },
  ].filter((b) => b.value > 0);

  const right: Band[] = [
    {
      key: 'direkt',
      label: 'Direktverbrauch',
      value: props.directUseKWh,
      colour: 'var(--flow-selfuse)',
      y: 0,
      height: 0,
    },
    {
      key: 'entladen',
      label: 'aus Speicher',
      value: props.batteryDischargeKWh,
      colour: 'var(--flow-storage)',
      y: 0,
      height: 0,
    },
    {
      key: 'bezug',
      label: 'Netzbezug',
      value: props.gridImportKWh,
      colour: 'var(--flow-import)',
      y: 0,
      height: 0,
    },
  ].filter((b) => b.value > 0);

  stack(left, leftTotal, scale);
  stack(right, rightTotal, scale);

  const leftX = 120;
  const rightX = WIDTH - 120 - COLUMN_WIDTH;
  const find = (bands: Band[], key: string): Band | undefined =>
    bands.find((b) => b.key === key);

  const links: { path: string; colour: string; title: string }[] = [];
  const ld = find(left, 'direkt');
  const rd = find(right, 'direkt');
  if (ld !== undefined && rd !== undefined) {
    links.push({
      path: ribbon(leftX + COLUMN_WIDTH, ld.y, ld.height, rightX, rd.y, rd.height),
      colour: 'var(--flow-selfuse)',
      title: `Direktverbrauch ${formatEnergy(ld.value)}`,
    });
  }
  const lc = find(left, 'laden');
  const rdis = find(right, 'entladen');
  if (lc !== undefined && rdis !== undefined) {
    links.push({
      path: ribbon(leftX + COLUMN_WIDTH, lc.y, lc.height, rightX, rdis.y, rdis.height),
      colour: 'var(--flow-storage)',
      title:
        `Über den Speicher ${formatEnergy(lc.value)} hinein, ` +
        `${formatEnergy(rdis.value)} heraus`,
    });
  }

  return (
    <figure className="chart">
      <figcaption className="chart__title">Was passiert mit dem Strom?</figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="chart__svg"
        role="img"
        aria-label={
          `Von ${formatEnergy(props.generationKWh)} Erzeugung werden ` +
          `${formatPercent(props.selfConsumptionRatio)} selbst genutzt. ` +
          `Sie decken ${formatPercent(props.selfSufficiencyRatio)} des Verbrauchs von ` +
          `${formatEnergy(props.consumptionKWh)}.`
        }
      >
        {links.map((link) => (
          <path key={link.colour} d={link.path} fill={link.colour} opacity="0.28">
            <title>{link.title}</title>
          </path>
        ))}

        {left.map((band) => (
          <g key={`l-${band.key}`}>
            <rect
              x={leftX}
              y={band.y}
              width={COLUMN_WIDTH}
              height={band.height}
              fill={band.colour}
            >
              <title>{`${band.label}: ${formatEnergy(band.value)}`}</title>
            </rect>
            {band.height > 13 ? (
              <text
                x={leftX - 8}
                y={band.y + band.height / 2 + 4}
                textAnchor="end"
                className="chart__label"
              >
                {band.label} {formatEnergy(band.value)}
              </text>
            ) : null}
          </g>
        ))}

        {right.map((band) => (
          <g key={`r-${band.key}`}>
            <rect
              x={rightX}
              y={band.y}
              width={COLUMN_WIDTH}
              height={band.height}
              fill={band.colour}
            >
              <title>{`${band.label}: ${formatEnergy(band.value)}`}</title>
            </rect>
            {band.height > 13 ? (
              <text
                x={rightX + COLUMN_WIDTH + 8}
                y={band.y + band.height / 2 + 4}
                className="chart__label"
              >
                {band.label} {formatEnergy(band.value)}
              </text>
            ) : null}
          </g>
        ))}

        <text
          x={leftX + COLUMN_WIDTH / 2}
          y={20}
          textAnchor="middle"
          className="chart__heading"
        >
          Erzeugung
        </text>
        <text
          x={leftX + COLUMN_WIDTH / 2}
          y={TOP + leftTotal * scale + 16}
          textAnchor="middle"
          className="chart__label"
        >
          {formatEnergy(leftTotal)}
        </text>
        <text
          x={rightX + COLUMN_WIDTH / 2}
          y={20}
          textAnchor="middle"
          className="chart__heading"
        >
          Verbrauch
        </text>
        <text
          x={rightX + COLUMN_WIDTH / 2}
          y={TOP + rightTotal * scale + 16}
          textAnchor="middle"
          className="chart__label"
        >
          {formatEnergy(rightTotal)}
        </text>
      </svg>

      <table className="chart__table">
        <caption>Energieflüsse im Jahr</caption>
        <tbody>
          <tr>
            <th scope="row">Eigenverbrauchsquote</th>
            <td>{formatPercent(props.selfConsumptionRatio)}</td>
            <td>der Erzeugung</td>
          </tr>
          <tr>
            <th scope="row">Autarkiegrad</th>
            <td>{formatPercent(props.selfSufficiencyRatio)}</td>
            <td>des Verbrauchs</td>
          </tr>
          <tr>
            <th scope="row">Einspeisung</th>
            <td>{formatEnergy(props.gridExportKWh)}</td>
            <td>ins Netz</td>
          </tr>
          <tr>
            <th scope="row">Netzbezug</th>
            <td>{formatEnergy(props.gridImportKWh)}</td>
            <td>aus dem Netz</td>
          </tr>
          {props.curtailmentKWh > 0 ? (
            <tr>
              <th scope="row">Abregelung</th>
              <td>{formatEnergy(props.curtailmentKWh)}</td>
              <td>Einspeisegrenze</td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </figure>
  );
}
