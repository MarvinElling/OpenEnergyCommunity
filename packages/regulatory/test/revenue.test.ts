import { kWh, kWp } from '@oec/units';
import { describe, expect, it } from 'vitest';
import {
  type AnnualFlows,
  annualRevenue,
  compareModels,
  type DirectSupply,
  electricityTax,
  STROMSTG,
} from '../src/revenue.ts';

const IB = '2026-08-01';
const flows: AnnualFlows = {
  generation: kWh(109_000),
  selfUsed: kWh(41_000),
  exported: kWh(68_000),
};
const supply: DirectSupply = { priceCtPerKWh: 22, spatialProximity: true };

describe('Stromsteuer nach StromStG', () => {
  it('nennt Satz und Fundstelle', () => {
    const record = STROMSTG.steuern[0];
    expect(record?.ct_pro_kwh).toBeCloseTo(2.05, 9);
    expect(record?.fundstelle).toMatch(/StromStG § 3/);
    expect(record?.befreiung?.fundstelle).toMatch(/§ 9 Absatz 1 Nummer 3/);
  });

  it('befreit die Direktlieferung im räumlichen Zusammenhang', () => {
    const result = electricityTax(kWp(101.6), supply);
    expect(result.exempt).toBe(true);
    expect(result.ctPerKWh).toBe(0);
    expect(result.reason).toMatch(/§ 9 Absatz 1 Nummer 3/);
  });

  it('besteuert ohne räumlichen Zusammenhang', () => {
    const result = electricityTax(kWp(101.6), { ...supply, spatialProximity: false });
    expect(result.exempt).toBe(false);
    expect(result.ctPerKWh).toBeCloseTo(2.05, 9);
  });

  it('besteuert Anlagen über zwei Megawatt', () => {
    const result = electricityTax(kWp(2500), supply);
    expect(result.exempt).toBe(false);
    expect(result.reason).toMatch(/2000 kW/);
  });

  it('führt die Fundstelle im Ergebnis mit', () => {
    expect(electricityTax(kWp(100), supply).rechtsgrundlagen[0]?.fundstelle).toMatch(
      /StromStG/,
    );
  });
});

describe('annualRevenue', () => {
  it('speist bei Volleinspeisung alles ein und liefert nichts direkt', () => {
    const result = annualRevenue(kWp(101.6), 'volleinspeisung', IB, flows, supply);
    expect(result.directSupply).toBe(0);
    expect(result.feedIn).toBeGreaterThan(0);
    expect(result.total).toBeCloseTo(result.feedIn, 9);
  });

  it('addiert bei Überschusseinspeisung die Direktlieferung', () => {
    const result = annualRevenue(kWp(101.6), 'ueberschusseinspeisung', IB, flows, supply);
    expect(result.directSupply).toBeCloseTo((22 * 41_000) / 100, 6);
    expect(result.total).toBeCloseTo(result.feedIn + result.directSupply, 9);
  });

  it('mindert die Direktlieferung um die Stromsteuer, wenn sie anfällt', () => {
    const befreit = annualRevenue(
      kWp(101.6),
      'ueberschusseinspeisung',
      IB,
      flows,
      supply,
    );
    const steuerpflichtig = annualRevenue(
      kWp(101.6),
      'ueberschusseinspeisung',
      IB,
      flows,
      {
        ...supply,
        spatialProximity: false,
      },
    );
    expect(steuerpflichtig.directSupply).toBeCloseTo(
      befreit.directSupply - (2.05 * 41_000) / 100,
      6,
    );
  });

  it('führt alle angewandten Normen und die Lücken mit', () => {
    const result = annualRevenue(kWp(101.6), 'ueberschusseinspeisung', IB, flows, supply);
    const stellen = result.rechtsgrundlagen.map((b) => b.fundstelle).join(' | ');
    expect(stellen).toMatch(/EEG 2023 § 48/);
    expect(stellen).toMatch(/StromStG § 3/);
    expect(result.nichtEnthalten.join(' ')).toMatch(/Netzentgelte/);
    expect(result.nichtEnthalten.join(' ')).toMatch(/Umsatzsteuer/);
  });

  it('weist einen negativen Lieferpreis zurück', () => {
    expect(() =>
      annualRevenue(kWp(100), 'ueberschusseinspeisung', IB, flows, {
        ...supply,
        priceCtPerKWh: -1,
      }),
    ).toThrow(RangeError);
  });
});

describe('compareModels', () => {
  it('rechnet beide belegten Modelle, nicht mehr', () => {
    const results = compareModels(kWp(101.6), IB, flows, supply);
    expect(results.map((r) => r.model)).toEqual([
      'ueberschusseinspeisung',
      'volleinspeisung',
    ]);
  });

  /*
   * Die eigentliche Produktfrage. Bei einem hohen Lieferpreis trägt der Eigenverbrauch
   * mehr als die erhöhte Einspeisevergütung — bei einem niedrigen kippt es. Dass der
   * Vergleich überhaupt kippen kann, ist der Grund für dieses Werkzeug.
   */
  it('kippt zwischen den Modellen, wenn sich der Lieferpreis ändert', () => {
    const gewinner = (preis: number): string => {
      const [ueber, voll] = compareModels(kWp(101.6), IB, flows, {
        priceCtPerKWh: preis,
        spatialProximity: true,
      });
      if (ueber === undefined || voll === undefined) throw new Error('fehlt');
      return ueber.total > voll.total ? 'ueberschuss' : 'voll';
    };
    expect(gewinner(30)).toBe('ueberschuss');
    expect(gewinner(5)).toBe('voll');
  });
});
