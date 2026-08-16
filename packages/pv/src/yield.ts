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
  type Celsius,
  celsius,
  cosine,
  type Deg,
  deg,
  type KWhPerKWp,
  type KWhPerM2,
  kWhPerKWp,
  kWhPerM2,
  type Ratio,
  ratio,
} from '@oec/units';
import {
  cosAngleOfIncidence,
  incidenceAngleModifier,
  poaHayDavies,
  type SurfaceOrientation,
} from './irradiance.ts';
import { type SolarSeries, solarPositionForHour } from './solarPosition.ts';
import { HOURS_PER_YEAR, monthOfHour, type TmyData } from './tmy.ts';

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
  readonly stcCellTemperature: Celsius;
}

export const DEFAULT_THERMAL: ModuleThermal = {
  u0: 25.0,
  u1: 6.84,
  powerTempCoefficient: -0.0035,
  stcCellTemperature: celsius(25),
};

export interface SystemLosses {
  /**
   * Pauschale Systemverluste als Faktor (0…1): Wechselrichter, Leitungen, Mismatch,
   * Verschmutzung. 0,14 ist der Vorgabewert von PVGIS und ein üblicher Ansatz.
   */
  readonly total: Ratio;
}

export const DEFAULT_LOSSES: SystemLosses = { total: ratio(0.14) };

export interface YieldResult {
  /** Jahresertrag Wechselstrom. */
  readonly specificYieldKWhPerKWp: KWhPerKWp;
  /** Einstrahlung in der Modulebene im Jahr. */
  readonly poaKWhPerM2: KWhPerM2;
  /** Monatssummen des Ertrags. */
  readonly monthlyKWhPerKWp: readonly KWhPerKWp[];
  /** Stundenwerte, kWh je kWp. Für Eigenverbrauch und Speicher. */
  readonly hourlyKWhPerKWp: Float32Array;
  /** Mittlere Zelltemperatur, gewichtet mit der Einstrahlung. */
  readonly meanCellTemperature: Celsius;
  /**
   * Ertrag ohne Verschattung, kWh je kWp — im selben Durchlauf mitgerechnet.
   *
   * Ohne diesen Wert bräuchte der Verschattungsverlust einen zweiten vollständigen
   * Jahresdurchlauf. Gemessen kostete der genauso viel wie der erste; hier sind es ein
   * paar Rechenschritte je Stunde, weil Sonnenstand und Einstrahlung schon vorliegen.
   */
  readonly unshadedYieldKWhPerKWp: KWhPerKWp;
}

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
    albedo?: Ratio | undefined;
    /** Verschattung je Stunde als Faktor 0…1 auf den Direktanteil. */
    beamShading?: Float32Array | undefined;
    /** Vorberechnete Sonnenstände. Spart bei vielen Flächen desselben Orts viel Zeit. */
    sun?: SolarSeries | undefined;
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
  let unshadedAnnual = 0;

  for (let hour = 0; hour < HOURS_PER_YEAR; hour++) {
    const dayOfYear = Math.floor(hour / 24) + 1;
    const month = monthOfHour(hour);

    // Typisierte Felder können keine Marke tragen; hier wird sie wieder angelegt.
    const fromSeries = options.sun;
    let sunElevation: Deg;
    let sunAzimuth: Deg;
    if (fromSeries === undefined) {
      const position = solarPositionForHour(hour, tmy.lat, tmy.lon);
      sunElevation = position.elevation;
      sunAzimuth = position.azimuth;
    } else {
      sunElevation = deg(fromSeries.elevation[hour] ?? 0);
      sunAzimuth = deg(fromSeries.azimuth[hour] ?? 0);
    }
    const poa = poaHayDavies(
      tmy.ghi[hour] ?? 0,
      tmy.dni[hour] ?? 0,
      tmy.dhi[hour] ?? 0,
      sunElevation,
      sunAzimuth,
      surface,
      dayOfYear,
      options.albedo,
    );

    const shade = options.beamShading?.[hour] ?? 1;
    const beam = poa.beam * shade;
    const poaTotal = beam + poa.skyDiffuse + poa.groundReflected;
    const poaUnshaded = poa.beam + poa.skyDiffuse + poa.groundReflected;
    poaSum += poaTotal;

    if (poaUnshaded <= 0) continue;

    // Reflexionsverluste wirken nur auf den gerichteten Anteil; Diffus- und
    // Bodenlicht treffen aus allen Richtungen und werden pauschal behandelt.
    const cosAoi = cosAngleOfIncidence(sunElevation, sunAzimuth, surface);
    const effective =
      beam * incidenceAngleModifier(cosAoi) +
      (poa.skyDiffuse + poa.groundReflected) *
        incidenceAngleModifier(cosine(Math.cos(Math.PI / 3)));

    // Faiman: die Zelle erwärmt sich proportional zur Einstrahlung, gekühlt vom Wind.
    const cellTemperature =
      (tmy.t2m[hour] ?? 0) +
      poaTotal / (thermal.u0 + thermal.u1 * (tmy.ws10m[hour] ?? 0));

    const temperatureFactor =
      1 + thermal.powerTempCoefficient * (cellTemperature - thermal.stcCellTemperature);

    // Auf 1 kWp normiert: bei 1000 W/m² und Nenntemperatur ergibt sich 1 kW.
    const dc = (effective / 1000) * temperatureFactor;
    const ac = Math.max(0, dc * efficiencyFactor);

    hourly[hour] = ac;
    monthly[month] = (monthly[month] ?? 0) + ac;

    // Unverschatteter Vergleichswert im selben Durchlauf. Die höhere Einstrahlung
    // erwärmt die Zelle stärker, deshalb eine eigene Temperatur statt eines Faktors.
    const unshadedCellTemperature =
      (tmy.t2m[hour] ?? 0) +
      poaUnshaded / (thermal.u0 + thermal.u1 * (tmy.ws10m[hour] ?? 0));
    const unshadedEffective =
      poa.beam * incidenceAngleModifier(cosAoi) +
      (poa.skyDiffuse + poa.groundReflected) *
        incidenceAngleModifier(cosine(Math.cos(Math.PI / 3)));
    unshadedAnnual += Math.max(
      0,
      (unshadedEffective / 1000) *
        (1 +
          thermal.powerTempCoefficient *
            (unshadedCellTemperature - thermal.stcCellTemperature)) *
        efficiencyFactor,
    );

    temperatureWeighted += cellTemperature * poaTotal;
    temperatureWeight += poaTotal;
  }

  let annual = 0;
  for (const value of monthly) annual += value;

  return {
    specificYieldKWhPerKWp: kWhPerKWp(annual),
    poaKWhPerM2: kWhPerM2(poaSum / 1000),
    monthlyKWhPerKWp: monthly.map(kWhPerKWp),
    hourlyKWhPerKWp: hourly,
    meanCellTemperature: celsius(
      temperatureWeight > 0 ? temperatureWeighted / temperatureWeight : 0,
    ),
    unshadedYieldKWhPerKWp: kWhPerKWp(unshadedAnnual),
  };
}
