/**
 * Ertragsrechnung: aus Einstrahlung wird Strom.
 *
 * Kette je Stunde:
 *   Einstrahlung in Modulebene  →  Reflexionsverluste  →  Modultemperatur
 *   →  Gleichstromleistung  →  Systemverluste  →  Wechselstrom
 *
 * ## Modellwahl und Quellen
 *
 * - Modultemperatur: **Faiman (2008)**, windabhängig. Auch von PVGIS verwendet.
 * - Temperaturgang der Leistung: linear mit dem Temperaturkoeffizienten des Moduls.
 * - Reflexion: Martin & Ruiz, siehe `irradiance.ts`.
 *
 * ## Was diese Rechnung nicht enthält
 *
 * Verschmutzung, Schnee, Alterung über das erste Jahr hinaus, Ausfallzeiten,
 * Verschattung durch Nachbargebäude und Bewuchs, Spektraleinflüsse, Schwachlichtverhalten
 * unterhalb des linearen Bereichs. Der pauschale Systemverlust deckt davon einen Teil ab,
 * ersetzt aber keine Einzelbetrachtung.
 */

import {
  cosAngleOfIncidence,
  incidenceAngleModifier,
  poaHayDavies,
  type SurfaceOrientation,
} from './irradiance.ts';
import { solarPositionForHour } from './solarPosition.ts';
import { HOURS_PER_YEAR, type TmyData } from './tmy.ts';

export interface ModuleThermal {
  /**
   * Wärmeübergang bei Windstille, W/(m²·K). Faiman-Parameter U0.
   * 25,0 entspricht freier Aufständerung mit Hinterlüftung.
   */
  readonly u0: number;
  /** Windabhängiger Anteil, W·s/(m³·K). Faiman-Parameter U1. */
  readonly u1: number;
  /** Relative Leistungsänderung je Kelvin, typisch −0,0035 für kristallines Silizium. */
  readonly powerTempCoefficient: number;
  /** Nennbedingungen: Zelltemperatur, bei der die Nennleistung gilt. */
  readonly stcCellTemperature: number;
}

export const DEFAULT_THERMAL: ModuleThermal = {
  u0: 25.0,
  u1: 6.84,
  powerTempCoefficient: -0.0035,
  stcCellTemperature: 25,
};

export interface SystemLosses {
  /**
   * Pauschale Systemverluste als Faktor (0…1): Wechselrichter, Leitungen, Mismatch,
   * Verschmutzung. 0,14 ist der Vorgabewert von PVGIS und ein üblicher Ansatz.
   */
  readonly total: number;
}

export const DEFAULT_LOSSES: SystemLosses = { total: 0.14 };

export interface YieldResult {
  /** Jahresertrag Wechselstrom, kWh je installiertem kWp. */
  readonly specificYieldKWhPerKWp: number;
  /** Einstrahlung in der Modulebene, kWh/m² im Jahr. */
  readonly poaKWhPerM2: number;
  /** Monatssummen des Ertrags, kWh je kWp. */
  readonly monthlyKWhPerKWp: readonly number[];
  /** Stundenwerte, kWh je kWp. Für Eigenverbrauch und Speicher. */
  readonly hourlyKWhPerKWp: Float32Array;
  /** Mittlere Zelltemperatur, gewichtet mit der Einstrahlung. */
  readonly meanCellTemperature: number;
}

/** Tage je Monat im Bezugsjahr ohne Schalttag. */
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

/**
 * Rechnet ein volles Jahr für eine Dachfläche.
 *
 * Das Ergebnis ist auf 1 kWp normiert — die Anlagengröße geht erst danach ein. Damit
 * lässt sich dieselbe Rechnung für jede Modulzahl derselben Fläche wiederverwenden.
 */
export function simulateYear(
  tmy: TmyData,
  surface: SurfaceOrientation,
  options: {
    thermal?: ModuleThermal;
    losses?: SystemLosses;
    albedo?: number;
    /** Verschattung je Stunde als Faktor 0…1 auf den Direktanteil. */
    beamShading?: Float32Array | undefined;
  } = {},
): YieldResult {
  const thermal = options.thermal ?? DEFAULT_THERMAL;
  const losses = options.losses ?? DEFAULT_LOSSES;
  const efficiencyFactor = 1 - losses.total;

  const hourly = new Float32Array(HOURS_PER_YEAR);
  const monthly = new Array<number>(12).fill(0);

  let poaSum = 0;
  let temperatureWeighted = 0;
  let temperatureWeight = 0;

  let month = 0;
  let dayInMonth = 0;

  for (let hour = 0; hour < HOURS_PER_YEAR; hour++) {
    const dayOfYear = Math.floor(hour / 24) + 1;
    if (hour > 0 && hour % 24 === 0) {
      dayInMonth += 1;
      if (dayInMonth >= (DAYS_IN_MONTH[month] ?? 31)) {
        dayInMonth = 0;
        month = Math.min(11, month + 1);
      }
    }

    const sun = solarPositionForHour(hour, tmy.lat, tmy.lon);
    const poa = poaHayDavies(
      tmy.ghi[hour] ?? 0,
      tmy.dni[hour] ?? 0,
      tmy.dhi[hour] ?? 0,
      sun.elevation,
      sun.azimuth,
      surface,
      dayOfYear,
      options.albedo,
    );

    const shade = options.beamShading?.[hour] ?? 1;
    const beam = poa.beam * shade;
    const poaTotal = beam + poa.skyDiffuse + poa.groundReflected;
    poaSum += poaTotal;

    if (poaTotal <= 0) continue;

    // Reflexionsverluste wirken nur auf den gerichteten Anteil; Diffus- und
    // Bodenlicht treffen aus allen Richtungen und werden pauschal behandelt.
    const cosAoi = cosAngleOfIncidence(sun.elevation, sun.azimuth, surface);
    const effective =
      beam * incidenceAngleModifier(cosAoi) +
      (poa.skyDiffuse + poa.groundReflected) * incidenceAngleModifier(Math.cos(Math.PI / 3));

    // Faiman: die Zelle erwärmt sich proportional zur Einstrahlung, gekühlt vom Wind.
    const cellTemperature =
      (tmy.t2m[hour] ?? 0) +
      poaTotal / (thermal.u0 + thermal.u1 * (tmy.ws10m[hour] ?? 0));

    const temperatureFactor =
      1 +
      thermal.powerTempCoefficient * (cellTemperature - thermal.stcCellTemperature);

    // Auf 1 kWp normiert: bei 1000 W/m² und Nenntemperatur ergibt sich 1 kW.
    const dc = (effective / 1000) * temperatureFactor;
    const ac = Math.max(0, dc * efficiencyFactor);

    hourly[hour] = ac;
    monthly[month] = (monthly[month] ?? 0) + ac;

    temperatureWeighted += cellTemperature * poaTotal;
    temperatureWeight += poaTotal;
  }

  let annual = 0;
  for (const value of monthly) annual += value;

  return {
    specificYieldKWhPerKWp: annual,
    poaKWhPerM2: poaSum / 1000,
    monthlyKWhPerKWp: monthly,
    hourlyKWhPerKWp: hourly,
    meanCellTemperature:
      temperatureWeight > 0 ? temperatureWeighted / temperatureWeight : 0,
  };
}
