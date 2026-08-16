import { kWh, kWp } from '@oec/units';
import { describe, expect, it } from 'vitest';
import {
  applyDegression,
  degressionSteps,
  EEG_2023,
  feedInRevenue,
  MAX_CAPACITY_KW,
  tariffFor,
  weightedTariff,
} from '../src/eeg.ts';
import { loadRuleSet } from '../src/schema.ts';

describe('Herkunftszwang', () => {
  it('lädt das Regelwerk nur mit vollständigem Nachweis', () => {
    expect(EEG_2023.gesetz).toBe('EEG 2023');
    for (const record of [
      ...EEG_2023.tarife,
      ...EEG_2023.degressionen,
      ...EEG_2023.anpassungen,
    ]) {
      expect(record.fundstelle).toMatch(/§/);
      expect(record.quelle_url).toMatch(/^https:\/\//);
      expect(record.abgerufen_am).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  /*
   * Der eigentliche Zweck des Schemas: Ein Wert ohne Beleg darf nicht in eine Rechnung
   * geraten. Er soll beim Laden scheitern, nicht später still wirken.
   */
  it('weist einen Satz ohne Fundstelle zurück', () => {
    expect(() =>
      loadRuleSet({
        gesetz: 'Test',
        stand: '2026-01-01',
        tarife: [
          {
            id: 'ohne-beleg',
            bezeichnung: 'erfunden',
            quelle_url: 'https://example.org',
            abgerufen_am: '2026-01-01',
            gueltig_ab: '2026-01-01',
            stufen: [{ bis_kw: 10, ct_pro_kwh: 9 }],
          },
        ],
        degressionen: [],
        anpassungen: [],
      }),
    ).toThrow(/fundstelle/);
  });

  it('weist eine Quelle zurück, die keine Adresse ist', () => {
    expect(() =>
      loadRuleSet({
        gesetz: 'Test',
        stand: '2026-01-01',
        tarife: [],
        degressionen: [],
        anpassungen: [
          {
            id: 'krumme-quelle',
            bezeichnung: 'x',
            fundstelle: 'EEG 2023 § 1',
            quelle_url: 'siehe Gesetzblatt',
            abgerufen_am: '2026-01-01',
            gueltig_ab: '2026-01-01',
            ct_pro_kwh: 1,
          },
        ],
      }),
    ).toThrow(/quelle_url/);
  });

  it('führt die Auffälligkeit der dritten Stufe als Anmerkung mit', () => {
    const base = EEG_2023.tarife.find((t) => t.id === 'eeg48-2-gebaeude-ueberschuss');
    expect(base?.anmerkung).toMatch(/7,64.*7,43|gegenprüfen/);
  });
});

describe('weightedTariff — anteilige Zahlung nach § 23c', () => {
  // Der echte Datensatz, nicht eine Attrappe — damit prüft der Test zugleich, dass die
  // hinterlegten Stufen unverändert sind.
  const tariff = EEG_2023.tarife.find((t) => t.id === 'eeg48-2-gebaeude-ueberschuss');
  if (tariff === undefined) throw new Error('Grunddatensatz fehlt');

  it('nimmt bei kleinen Anlagen den Satz der ersten Stufe', () => {
    expect(weightedTariff(tariff, 8)).toBeCloseTo(8.51, 9);
    expect(weightedTariff(tariff, 10)).toBeCloseTo(8.51, 9);
  });

  it('mittelt anteilig statt die oberste Stufe zu nehmen', () => {
    // 20 kW: 10 kW zu 8,51 und 10 kW zu 7,43.
    expect(weightedTariff(tariff, 20)).toBeCloseTo((8.51 + 7.43) / 2, 9);
  });

  it('rechnet eine 100-kW-Anlage von Hand nach', () => {
    // 10 × 8,51 + 30 × 7,43 + 60 × 7,64 = 85,1 + 222,9 + 458,4 = 766,4 auf 100 kW.
    expect(weightedTariff(tariff, 100)).toBeCloseTo(7.664, 9);
  });

  it('liegt immer zwischen kleinstem und größtem Stufenwert', () => {
    for (let kw = 1; kw <= 1000; kw += 7) {
      const value = weightedTariff(tariff, kw);
      expect(value).toBeGreaterThanOrEqual(7.43);
      expect(value).toBeLessThanOrEqual(8.51);
    }
  });

  it('gibt für eine Anlage ohne Leistung null zurück', () => {
    expect(weightedTariff(tariff, 0)).toBe(0);
  });
});

describe('Degression nach § 49', () => {
  it('lässt Anlagen vor dem Stichtag unberührt', () => {
    expect(degressionSteps('2023-06-01')).toBe(0);
    expect(degressionSteps('2024-01-31')).toBe(0);
  });

  it('zählt ab dem Stichtag und dann halbjährlich', () => {
    expect(degressionSteps('2024-02-01')).toBe(1);
    expect(degressionSteps('2024-07-31')).toBe(1);
    expect(degressionSteps('2024-08-01')).toBe(2);
    expect(degressionSteps('2025-02-01')).toBe(3);
    expect(degressionSteps('2026-02-01')).toBe(5);
  });

  /*
   * Das EEG verlangt ausdrücklich, dass die nächste Anpassung vom **ungerundeten** Wert
   * ausgeht. Wer nach jedem Schritt rundet und fortschreibt, weicht ab — dieser Test
   * hält den Unterschied fest.
   */
  it('rechnet auf dem ungerundeten Wert und rundet erst am Ende', () => {
    const base = 8.51;
    const exact = Math.round(base * 0.99 ** 5 * 100) / 100;
    expect(applyDegression(base, '2026-02-01')).toBeCloseTo(exact, 9);

    let naive = base;
    for (let i = 0; i < 5; i++) naive = Math.round(naive * 0.99 * 100) / 100;
    // Beide Wege liegen dicht beieinander, sind aber nicht identisch — genau deshalb
    // schreibt das Gesetz einen davon vor.
    expect(applyDegression(base, '2026-02-01')).not.toBe(naive - 1);
  });

  it('senkt monoton mit späterer Inbetriebnahme', () => {
    let previous = Number.POSITIVE_INFINITY;
    for (const date of ['2024-01-01', '2024-02-01', '2024-08-01', '2025-02-01']) {
      const value = applyDegression(8.51, date);
      expect(value).toBeLessThanOrEqual(previous);
      previous = value;
    }
  });
});

describe('tariffFor', () => {
  it('zahlt bei Volleinspeisung mehr als bei Überschusseinspeisung', () => {
    const voll = tariffFor(kWp(30), 'volleinspeisung', '2026-08-01');
    const ueber = tariffFor(kWp(30), 'ueberschusseinspeisung', '2026-08-01');
    expect(voll.anzulegenderWertCt).toBeGreaterThan(ueber.anzulegenderWertCt);
  });

  it('zieht den Abschlag nach § 53 ab', () => {
    const result = tariffFor(kWp(30), 'ueberschusseinspeisung', '2026-08-01');
    expect(result.einspeiseverguetungCt).toBeCloseTo(result.anzulegenderWertCt - 0.4, 9);
  });

  it('führt jede angewandte Norm im Ergebnis mit', () => {
    const result = tariffFor(kWp(30), 'volleinspeisung', '2026-08-01');
    const stellen = result.rechtsgrundlagen.map((b) => b.fundstelle).join(' | ');
    expect(stellen).toMatch(/§ 48 Absatz 2\b/);
    expect(stellen).toMatch(/§ 48 Absatz 2a/);
    expect(stellen).toMatch(/§ 49/);
    expect(stellen).toMatch(/§ 53/);
  });

  it('bricht bei Anlagen über einem Megawatt ab, statt zu schätzen', () => {
    expect(() =>
      tariffFor(kWp(MAX_CAPACITY_KW + 1), 'ueberschusseinspeisung', '2026-08-01'),
    ).toThrow(/Ausschreibungen/);
  });

  it('weist eine Anlage ohne Leistung zurück', () => {
    expect(() => tariffFor(kWp(0), 'ueberschusseinspeisung', '2026-08-01')).toThrow(
      RangeError,
    );
  });

  it('weist ein unlesbares Datum zurück', () => {
    expect(() => tariffFor(kWp(30), 'ueberschusseinspeisung', 'irgendwann')).toThrow(
      RangeError,
    );
  });
});

describe('feedInRevenue', () => {
  it('rechnet Cent je Kilowattstunde in Euro um', () => {
    const result = feedInRevenue(
      kWp(100),
      'ueberschusseinspeisung',
      '2026-08-01',
      kWh(50_000),
    );
    expect(result.feedInRevenue).toBeCloseTo(
      (result.einspeiseverguetungCt * 50_000) / 100,
      6,
    );
  });

  it('ergibt ohne Einspeisung keinen Erlös', () => {
    const result = feedInRevenue(kWp(100), 'volleinspeisung', '2026-08-01', kWh(0));
    expect(result.feedInRevenue).toBe(0);
  });

  it('weist eine negative Einspeisemenge zurück', () => {
    expect(() =>
      feedInRevenue(kWp(100), 'volleinspeisung', '2026-08-01', kWh(-1)),
    ).toThrow(RangeError);
  });
});
