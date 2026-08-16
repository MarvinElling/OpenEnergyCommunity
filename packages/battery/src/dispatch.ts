/**
 * Energieflüsse über ein Jahr, mit und ohne Speicher.
 *
 * Die Betriebsweise ist **Eigenverbrauchsoptimierung**: Überschuss lädt den Speicher,
 * Unterdeckung entlädt ihn. Das ist die in Deutschland übliche Fahrweise und die
 * Grundlage jeder Wirtschaftlichkeitsrechnung ohne Direktvermarktung.
 *
 * ## Energieerhaltung
 *
 * In jedem Zeitschritt muss gelten:
 *
 *     Erzeugung  = Direktverbrauch + Speicherladung  + Einspeisung + Abregelung
 *     Verbrauch  = Direktverbrauch + Speicherentladung + Netzbezug
 *
 * Das wird nicht nur behauptet, sondern in `checkEnergyBalance` geprüft. Es ist das
 * wirksamste Einzelwerkzeug gegen Fehler im Dispatch — siehe
 * .claude/skills/simulation-engine/SKILL.md
 *
 * ## Nicht abgebildet
 *
 * Standby-Verbrauch des Speichers, Alterung, Temperaturabhängigkeit, Wirkungsgradkennlinie
 * über der Leistung, netzdienliche oder preisgeführte Fahrweisen.
 */

import { type KW, type KWh, kW, kWh, type Ratio, ratio } from '@oec/units';

export interface BatterySpec {
  /** Nutzbare Kapazität. Nicht die Bruttokapazität. */
  readonly usableCapacityKWh: KWh;
  /** Höchste Ladeleistung. */
  readonly maxChargeKW: KW;
  /** Höchste Entladeleistung. */
  readonly maxDischargeKW: KW;
  /**
   * Wirkungsgrad für einen vollen Zyklus (Laden und Entladen zusammen).
   * Marktübliche Lithium-Heimspeicher liegen bei 0,88 bis 0,92 einschließlich
   * Wechselrichter.
   */
  readonly roundTripEfficiency: Ratio;
}

export const NO_BATTERY: BatterySpec = {
  usableCapacityKWh: kWh(0),
  maxChargeKW: kW(0),
  maxDischargeKW: kW(0),
  roundTripEfficiency: ratio(1),
};

export interface DispatchOptions {
  /**
   * Obergrenze der Einspeiseleistung in kW. Was darüber anfällt, wird abgeregelt.
   * Bildet die Zusage des Netzbetreibers ab — in der Praxis häufiger die bindende
   * Restriktion als die Dachfläche.
   */
  readonly exportLimitKW?: KW | undefined;
}

export interface EnergyFlows {
  /** Stundenwerte in kWh. */
  readonly generation: Float32Array;
  readonly consumption: Float32Array;
  readonly directUse: Float32Array;
  readonly batteryCharge: Float32Array;
  readonly batteryDischarge: Float32Array;
  readonly gridExport: Float32Array;
  readonly gridImport: Float32Array;
  readonly curtailment: Float32Array;
  /** Ladestand am Ende jeder Stunde, kWh. */
  readonly stateOfCharge: Float32Array;
}

export interface EnergySummary {
  readonly generationKWh: KWh;
  readonly consumptionKWh: KWh;
  readonly directUseKWh: KWh;
  readonly batteryChargeKWh: KWh;
  readonly batteryDischargeKWh: KWh;
  readonly gridExportKWh: KWh;
  readonly gridImportKWh: KWh;
  readonly curtailmentKWh: KWh;
  /** Anteil der Erzeugung, der selbst genutzt wird. */
  readonly selfConsumptionRatio: Ratio;
  /** Anteil des Verbrauchs, der aus eigener Erzeugung gedeckt wird. */
  readonly selfSufficiencyRatio: Ratio;
  /** Vollzyklen des Speichers im Jahr. */
  readonly fullCycles: number;
}

/**
 * Rechnet die Energieflüsse über den gesamten Zeitraum.
 *
 * `generation` und `consumption` müssen gleich lang sein und in kWh je Stunde vorliegen.
 */
export function dispatch(
  generation: Float32Array,
  consumption: Float32Array,
  battery: BatterySpec = NO_BATTERY,
  options: DispatchOptions = {},
): EnergyFlows {
  if (generation.length !== consumption.length) {
    throw new Error(
      `Erzeugung (${generation.length}) und Verbrauch (${consumption.length}) ` +
        'haben unterschiedliche Länge',
    );
  }
  if (battery.roundTripEfficiency <= 0 || battery.roundTripEfficiency > 1) {
    throw new RangeError(
      `Zykluswirkungsgrad muss in (0, 1] liegen: ${battery.roundTripEfficiency}`,
    );
  }

  const steps = generation.length;
  const flows = {
    generation,
    consumption,
    directUse: new Float32Array(steps),
    batteryCharge: new Float32Array(steps),
    batteryDischarge: new Float32Array(steps),
    gridExport: new Float32Array(steps),
    gridImport: new Float32Array(steps),
    curtailment: new Float32Array(steps),
    stateOfCharge: new Float32Array(steps),
  };

  // Der Zykluswirkungsgrad wird symmetrisch auf Laden und Entladen aufgeteilt.
  const oneWay = Math.sqrt(battery.roundTripEfficiency);
  const capacity = Math.max(0, battery.usableCapacityKWh);
  const exportLimit = options.exportLimitKW ?? Number.POSITIVE_INFINITY;

  let soc = 0;

  for (let i = 0; i < steps; i++) {
    const gen = Math.max(0, generation[i] ?? 0);
    const load = Math.max(0, consumption[i] ?? 0);

    const direct = Math.min(gen, load);
    let surplus = gen - direct;
    let deficit = load - direct;

    let charge = 0;
    let discharge = 0;

    if (surplus > 0 && capacity > 0) {
      // Aus der Netzsicht entnommene Energie; im Speicher landet davon `oneWay`.
      charge = Math.min(surplus, battery.maxChargeKW, (capacity - soc) / oneWay);
      charge = Math.max(0, charge);
      soc += charge * oneWay;
      surplus -= charge;
    } else if (deficit > 0 && capacity > 0) {
      // An das Haus abgegebene Energie; dem Speicher wird davon `1/oneWay` entnommen.
      discharge = Math.min(deficit, battery.maxDischargeKW, soc * oneWay);
      discharge = Math.max(0, discharge);
      soc -= discharge / oneWay;
      deficit -= discharge;
    }

    const exported = Math.min(surplus, exportLimit);
    const curtailed = surplus - exported;

    flows.directUse[i] = direct;
    flows.batteryCharge[i] = charge;
    flows.batteryDischarge[i] = discharge;
    flows.gridExport[i] = exported;
    flows.gridImport[i] = deficit;
    flows.curtailment[i] = curtailed;
    flows.stateOfCharge[i] = soc;
  }

  return flows;
}

export function summarise(
  flows: EnergyFlows,
  battery: BatterySpec = NO_BATTERY,
): EnergySummary {
  const total = (series: Float32Array): number => {
    let sum = 0;
    for (const value of series) sum += value;
    return sum;
  };

  const generationKWh = total(flows.generation);
  const consumptionKWh = total(flows.consumption);
  const directUseKWh = total(flows.directUse);
  const batteryDischargeKWh = total(flows.batteryDischarge);
  const selfUsed = directUseKWh + batteryDischargeKWh;

  return {
    generationKWh: kWh(generationKWh),
    consumptionKWh: kWh(consumptionKWh),
    directUseKWh: kWh(directUseKWh),
    batteryChargeKWh: kWh(total(flows.batteryCharge)),
    batteryDischargeKWh: kWh(batteryDischargeKWh),
    gridExportKWh: kWh(total(flows.gridExport)),
    gridImportKWh: kWh(total(flows.gridImport)),
    curtailmentKWh: kWh(total(flows.curtailment)),
    // Durch Rundung kann der Anteil minimal über 1 liegen; der Konstruktor wiese das
    // zurück, deshalb hier begrenzt statt geraten.
    selfConsumptionRatio: ratio(
      generationKWh > 0 ? Math.min(1, selfUsed / generationKWh) : 0,
    ),
    selfSufficiencyRatio: ratio(
      consumptionKWh > 0 ? Math.min(1, selfUsed / consumptionKWh) : 0,
    ),
    fullCycles:
      battery.usableCapacityKWh > 0 ? batteryDischargeKWh / battery.usableCapacityKWh : 0,
  };
}

export interface BalanceViolation {
  readonly step: number;
  readonly side: 'erzeugung' | 'verbrauch' | 'ladestand';
  readonly deviation: number;
}

/**
 * Prüft die Energieerhaltung in jedem Zeitschritt.
 *
 * Verletzungen werden gemeldet, nicht geglättet. Die Toleranz deckt nur die
 * Rundungsfehler einfacher Genauigkeit ab.
 */
export function checkEnergyBalance(
  flows: EnergyFlows,
  battery: BatterySpec = NO_BATTERY,
  tolerance = 1e-4,
): readonly BalanceViolation[] {
  const violations: BalanceViolation[] = [];
  const steps = flows.generation.length;

  for (let i = 0; i < steps; i++) {
    const generation =
      (flows.directUse[i] ?? 0) +
      (flows.batteryCharge[i] ?? 0) +
      (flows.gridExport[i] ?? 0) +
      (flows.curtailment[i] ?? 0);
    const generationDeviation = Math.abs(generation - (flows.generation[i] ?? 0));
    if (generationDeviation > tolerance) {
      violations.push({ step: i, side: 'erzeugung', deviation: generationDeviation });
    }

    const consumption =
      (flows.directUse[i] ?? 0) +
      (flows.batteryDischarge[i] ?? 0) +
      (flows.gridImport[i] ?? 0);
    const consumptionDeviation = Math.abs(consumption - (flows.consumption[i] ?? 0));
    if (consumptionDeviation > tolerance) {
      violations.push({ step: i, side: 'verbrauch', deviation: consumptionDeviation });
    }

    const soc = flows.stateOfCharge[i] ?? 0;
    if (soc < -tolerance || soc > battery.usableCapacityKWh + tolerance) {
      violations.push({ step: i, side: 'ladestand', deviation: soc });
    }
  }

  return violations;
}
