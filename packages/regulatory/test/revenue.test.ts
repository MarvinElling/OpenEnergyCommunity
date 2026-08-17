import { kWh, kWp } from '@oec/units';
import { describe, expect, it } from 'vitest';
import { ENWG_42B } from '../src/enwg.ts';
import {
  EEG_MIETERSTROM,
  MAX_MIETERSTROM_KAPAZITAET_KW,
  mieterstromZuschlag,
} from '../src/mieterstrom.ts';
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
  it('rechnet alle vier Betreibermodelle in fester Reihenfolge', () => {
    const results = compareModels(kWp(101.6), IB, flows, supply);
    expect(results.map((r) => r.model)).toEqual([
      'volleinspeisung',
      'ueberschusseinspeisung',
      'gemeinschaftliche_gebaeudeversorgung',
      'mieterstrom',
    ]);
  });

  /*
   * Die eigentliche Produktfrage. Bei einem hohen Lieferpreis trägt der Eigenverbrauch
   * mehr als die erhöhte Einspeisevergütung — bei einem niedrigen kippt es. Dass der
   * Vergleich überhaupt kippen kann, ist der Grund für dieses Werkzeug.
   */
  it('kippt zwischen Über- und Volleinspeisung, wenn sich der Lieferpreis ändert', () => {
    const gewinner = (preis: number): 'ueberschuss' | 'voll' => {
      const results = compareModels(kWp(101.6), IB, flows, {
        priceCtPerKWh: preis,
        spatialProximity: true,
      });
      const voll = results.find((r) => r.model === 'volleinspeisung');
      const ueber = results.find((r) => r.model === 'ueberschusseinspeisung');
      if (voll === undefined || ueber === undefined) throw new Error('fehlt');
      return ueber.total > voll.total ? 'ueberschuss' : 'voll';
    };
    expect(gewinner(30)).toBe('ueberschuss');
    expect(gewinner(5)).toBe('voll');
  });
});

describe('Mieterstromzuschlag nach § 21 EEG', () => {
  it('lädt die Werte nur mit vollständigem Herkunftsnachweis', () => {
    const tariff = EEG_MIETERSTROM.tarife[0];
    expect(tariff?.fundstelle).toMatch(/§ 48a/);
    expect(tariff?.fundstelle).toMatch(/§ 21 Absatz 3/);
    expect(tariff?.quelle_url).toMatch(/^https:\/\//);
    expect(tariff?.gueltig_bis).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('mittelt den Zuschlag anteilig über die Leistungsstufen', () => {
    // 20 kW: 10 kW zu 2,51 und 10 kW zu 2,33.
    const result = mieterstromZuschlag(kWp(20), IB);
    expect(result.zuschlagCtPerKWh).toBeCloseTo((2.51 + 2.33) / 2, 9);
  });

  it('lehnt Anlagen über der obersten Stufe ab, statt zu schätzen', () => {
    expect(() => mieterstromZuschlag(kWp(MAX_MIETERSTROM_KAPAZITAET_KW + 1), IB)).toThrow(
      /kein Mieterstromzuschlag bestimmt/,
    );
  });

  it('lehnt Inbetriebnahmen außerhalb des BNetzA-Fensters ab', () => {
    expect(() => mieterstromZuschlag(kWp(30), '2024-01-01')).toThrow(
      /vor dem Gültigkeitsbeginn/,
    );
    expect(() => mieterstromZuschlag(kWp(30), '2028-06-01')).toThrow(
      /nach dem Gültigkeitsende/,
    );
  });

  it('führt den Zuschlag in der Modellrechnung als eigenen Erlös', () => {
    const result = annualRevenue(kWp(30), 'mieterstrom', IB, flows, supply);
    // Bei 30 kW: 10 kW zu 2,51 und 20 kW zu 2,33 → gewichteter Mittelwert.
    const erwarteterZuschlagCt = (10 * 2.51 + 20 * 2.33) / 30;
    expect(result.zuschlag).toBeCloseTo((erwarteterZuschlagCt * 41_000) / 100, 6);
    expect(result.mieterstrom?.rechtsgrundlagen[0]?.fundstelle).toMatch(/§ 48a/);
  });

  it('liegt bei sonst gleichen Eingaben über der reinen Überschusseinspeisung', () => {
    const mieter = annualRevenue(kWp(30), 'mieterstrom', IB, flows, supply);
    const ueber = annualRevenue(kWp(30), 'ueberschusseinspeisung', IB, flows, supply);
    expect(mieter.total).toBeGreaterThan(ueber.total);
    expect(mieter.total).toBeCloseTo(ueber.total + mieter.zuschlag, 6);
  });
});

describe('Gemeinschaftliche Gebäudeversorgung nach § 42b EnWG', () => {
  it('lädt den Rahmen nur mit vollständigem Herkunftsnachweis', () => {
    expect(ENWG_42B.fundstelle).toMatch(/EnWG § 42b/);
    expect(ENWG_42B.quelle_url).toMatch(/enwg_2005/);
    expect(ENWG_42B.eeg_zuschlag).toBe('keine');
    expect(ENWG_42B.mess_intervall_min).toBe(15);
    expect(ENWG_42B.durchleitung_durch_netz_zulaessig).toBe(false);
  });

  it('erlöst genauso viel wie klassische Überschusseinspeisung', () => {
    // § 42b EnWG schließt § 21 Abs. 3 EEG aus, kennt also keinen Zuschlag. Die
    // Ersparnis liegt auf der Kostenseite (weniger Lieferantenpflichten), die hier
    // nicht abgebildet ist.
    const gemein = annualRevenue(
      kWp(101.6),
      'gemeinschaftliche_gebaeudeversorgung',
      IB,
      flows,
      supply,
    );
    const ueber = annualRevenue(kWp(101.6), 'ueberschusseinspeisung', IB, flows, supply);
    expect(gemein.total).toBeCloseTo(ueber.total, 6);
    expect(gemein.zuschlag).toBe(0);
  });

  it('führt § 42b EnWG als Rechtsgrundlage im Ergebnis mit', () => {
    const result = annualRevenue(
      kWp(101.6),
      'gemeinschaftliche_gebaeudeversorgung',
      IB,
      flows,
      supply,
    );
    const stellen = result.rechtsgrundlagen.map((b) => b.fundstelle).join(' | ');
    expect(stellen).toMatch(/EnWG § 42b/);
  });

  it('nennt den Reststrom-Bezugsvertrag in nichtEnthalten', () => {
    const result = annualRevenue(
      kWp(101.6),
      'gemeinschaftliche_gebaeudeversorgung',
      IB,
      flows,
      supply,
    );
    expect(result.nichtEnthalten.join(' ')).toMatch(/Reststrom-Bezugsvertrag/);
  });
});
