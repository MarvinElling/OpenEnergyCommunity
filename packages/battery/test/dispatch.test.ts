import { kW, kWh, ratio } from '@oec/units';
import { describe, expect, it } from 'vitest';
import {
  type BatterySpec,
  checkEnergyBalance,
  dispatch,
  NO_BATTERY,
  summarise,
} from '../src/dispatch.ts';

const battery = (capacity: number, efficiency = 0.9): BatterySpec => ({
  usableCapacityKWh: kWh(capacity),
  maxChargeKW: kW(capacity / 2),
  maxDischargeKW: kW(capacity / 2),
  roundTripEfficiency: ratio(efficiency),
});

/** Wiederholbarer Pseudozufall — Determinismus ist Pflicht, siehe simulation-engine. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function randomSeries(n: number, scale: number, seed: number): Float32Array {
  const random = seeded(seed);
  const series = new Float32Array(n);
  for (let i = 0; i < n; i++) series[i] = random() * scale;
  return series;
}

describe('Energieerhaltung', () => {
  /*
   * Der wichtigste Test dieses Pakets. Er prüft nicht ein Ergebnis, sondern eine
   * Invariante — und zwar an Eingaben, die niemand von Hand ausgesucht hat.
   */
  it('gilt in jedem Zeitschritt, für beliebige Erzeugung und Verbrauch', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const generation = randomSeries(2000, 6, seed);
      const consumption = randomSeries(2000, 4, seed + 500);
      for (const spec of [NO_BATTERY, battery(5), battery(20, 0.8), battery(100, 1)]) {
        const flows = dispatch(generation, consumption, spec);
        const violations = checkEnergyBalance(flows, spec);
        expect(
          violations.slice(0, 3),
          `Seed ${seed}, Kapazität ${spec.usableCapacityKWh}`,
        ).toEqual([]);
      }
    }
  });

  it('gilt auch mit Einspeisebegrenzung', () => {
    const generation = randomSeries(2000, 10, 42);
    const consumption = randomSeries(2000, 2, 99);
    const spec = battery(10);
    const flows = dispatch(generation, consumption, spec, { exportLimitKW: kW(3) });
    expect(checkEnergyBalance(flows, spec)).toEqual([]);
    expect(summarise(flows, spec).curtailmentKWh).toBeGreaterThan(0);
  });

  it('hält den Ladestand innerhalb der Kapazität', () => {
    const spec = battery(7);
    const flows = dispatch(randomSeries(3000, 8, 7), randomSeries(3000, 3, 8), spec);
    for (const soc of flows.stateOfCharge) {
      expect(soc).toBeGreaterThanOrEqual(-1e-6);
      expect(soc).toBeLessThanOrEqual(spec.usableCapacityKWh + 1e-6);
    }
  });
});

describe('dispatch ohne Speicher', () => {
  it('nutzt nur den zeitgleichen Anteil', () => {
    const generation = Float32Array.from([0, 5, 5, 0]);
    const consumption = Float32Array.from([2, 2, 8, 1]);
    const flows = dispatch(generation, consumption);
    expect([...flows.directUse]).toEqual([0, 2, 5, 0]);
    expect([...flows.gridExport]).toEqual([0, 3, 0, 0]);
    expect([...flows.gridImport]).toEqual([2, 0, 3, 1]);
  });

  it('lädt und entlädt nichts', () => {
    const flows = dispatch(randomSeries(500, 5, 3), randomSeries(500, 5, 4));
    expect(summarise(flows).batteryChargeKWh).toBe(0);
    expect(summarise(flows).batteryDischargeKWh).toBe(0);
  });
});

describe('dispatch mit Speicher', () => {
  it('verschiebt Überschuss in die Unterdeckung', () => {
    // Stunde 0: 10 kWh Überschuss, Stunde 1: 10 kWh Bedarf.
    const generation = Float32Array.from([10, 0]);
    const consumption = Float32Array.from([0, 10]);
    const spec: BatterySpec = {
      usableCapacityKWh: kWh(10),
      maxChargeKW: kW(10),
      maxDischargeKW: kW(10),
      roundTripEfficiency: ratio(1),
    };
    const flows = dispatch(generation, consumption, spec);
    expect(flows.batteryCharge[0]).toBeCloseTo(10, 6);
    expect(flows.batteryDischarge[1]).toBeCloseTo(10, 6);
    expect(flows.gridImport[1]).toBeCloseTo(0, 6);
  });

  it('verliert beim Zyklus genau den Wirkungsgrad', () => {
    const generation = Float32Array.from([10, 0]);
    const consumption = Float32Array.from([0, 100]);
    const spec: BatterySpec = {
      usableCapacityKWh: kWh(100),
      maxChargeKW: kW(100),
      maxDischargeKW: kW(100),
      roundTripEfficiency: ratio(0.81),
    };
    const flows = dispatch(generation, consumption, spec);
    // 10 kWh hinein, 0,81 × 10 = 8,1 kWh wieder heraus.
    expect(flows.batteryDischarge[1]).toBeCloseTo(8.1, 5);
  });

  it('achtet die Ladeleistungsgrenze', () => {
    const generation = Float32Array.from([10]);
    const consumption = Float32Array.from([0]);
    const spec: BatterySpec = {
      usableCapacityKWh: kWh(100),
      maxChargeKW: kW(3),
      maxDischargeKW: kW(3),
      roundTripEfficiency: ratio(1),
    };
    const flows = dispatch(generation, consumption, spec);
    expect(flows.batteryCharge[0]).toBeCloseTo(3, 6);
    expect(flows.gridExport[0]).toBeCloseTo(7, 6);
  });

  it('steigert die Eigenverbrauchsquote monoton mit der Kapazität', () => {
    const generation = randomSeries(4000, 6, 11);
    const consumption = randomSeries(4000, 3, 12);
    let previous = -1;
    for (const capacity of [0, 2, 5, 10, 30]) {
      const spec = battery(capacity);
      const ratio = summarise(
        dispatch(generation, consumption, spec),
        spec,
      ).selfConsumptionRatio;
      expect(ratio, `Kapazität ${capacity}`).toBeGreaterThanOrEqual(previous);
      previous = ratio;
    }
  });

  it('bringt bei einer Anlage ohne Überschuss gar nichts', () => {
    const generation = Float32Array.from([1, 1, 1]);
    const consumption = Float32Array.from([5, 5, 5]);
    const spec = battery(20);
    const sum = summarise(dispatch(generation, consumption, spec), spec);
    expect(sum.batteryChargeKWh).toBe(0);
    expect(sum.fullCycles).toBe(0);
  });
});

describe('summarise', () => {
  it('rechnet die Kennzahlen aus den Flüssen', () => {
    const generation = Float32Array.from([10, 0]);
    const consumption = Float32Array.from([4, 4]);
    const spec: BatterySpec = {
      usableCapacityKWh: kWh(10),
      maxChargeKW: kW(10),
      maxDischargeKW: kW(10),
      roundTripEfficiency: ratio(1),
    };
    const sum = summarise(dispatch(generation, consumption, spec), spec);
    expect(sum.generationKWh).toBe(10);
    expect(sum.consumptionKWh).toBe(8);
    // 4 direkt, 4 über den Speicher, 2 gehen ins Netz.
    expect(sum.selfConsumptionRatio).toBeCloseTo(0.8, 6);
    expect(sum.selfSufficiencyRatio).toBeCloseTo(1, 6);
  });

  it('meldet ohne Erzeugung keine Quoten statt einer Division durch null', () => {
    const sum = summarise(dispatch(new Float32Array(10), new Float32Array(10)));
    expect(sum.selfConsumptionRatio).toBe(0);
    expect(sum.selfSufficiencyRatio).toBe(0);
  });
});

describe('ungültige Eingaben', () => {
  it('weist unterschiedlich lange Reihen zurück', () => {
    expect(() => dispatch(new Float32Array(5), new Float32Array(6))).toThrow(
      /unterschiedliche Länge/,
    );
  });

  it('weist einen unmöglichen Wirkungsgrad zurück', () => {
    expect(() =>
      dispatch(new Float32Array(2), new Float32Array(2), battery(5, 1.2)),
    ).toThrow(RangeError);
  });
});
