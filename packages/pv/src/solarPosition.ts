/**
 * Sonnenstand.
 *
 * Verfahren nach Michalsky, "The Astronomical Almanac's algorithm for approximate solar
 * position (1950–2050)", Solar Energy 40 (1988), mit der Korrektur von Spencer (1989).
 * Angegebene Genauigkeit 0,01° — für die Ertragsrechnung um Größenordnungen mehr als
 * nötig, aber billig genug, um sie mitzunehmen.
 *
 * Gegen pvlib (SPA nach Reda & Andreas) gemessen, siehe test/solarPosition.test.ts.
 *
 * Winkelkonvention wie im gesamten Projekt: Azimut 0° = Nord, 90° = Ost, im
 * Uhrzeigersinn. Höhenwinkel 0° = Horizont. Beides in Grad.
 */

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export interface SolarPosition {
  /** Höhenwinkel über dem Horizont. Negativ, wenn die Sonne unter dem Horizont steht. */
  readonly elevation: number;
  /** Azimut, 0° = Nord, im Uhrzeigersinn. */
  readonly azimuth: number;
  /** Zenitwinkel = 90° − Höhenwinkel. */
  readonly zenith: number;
}

/**
 * Julianisches Datum aus UTC.
 * Gültig für gregorianische Daten, was für 1950–2050 genügt.
 */
export function julianDay(
  year: number,
  month: number,
  day: number,
  hourUtc: number,
): number {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const a = Math.floor(y / 100);
  const b = 2 - a + Math.floor(a / 4);
  return (
    Math.floor(365.25 * (y + 4716)) +
    Math.floor(30.6001 * (m + 1)) +
    day +
    b -
    1524.5 +
    hourUtc / 24
  );
}

const mod360 = (value: number): number => ((value % 360) + 360) % 360;

/** Sonnenstand für einen Zeitpunkt in UTC und einen Ort. */
export function solarPosition(
  jd: number,
  latitudeDeg: number,
  longitudeDeg: number,
): SolarPosition {
  const n = jd - 2451545.0;

  // Ekliptikale Koordinaten der Sonne.
  const meanLongitude = mod360(280.46 + 0.9856474 * n);
  const meanAnomaly = mod360(357.528 + 0.9856003 * n) * RAD;
  const eclipticLongitude =
    (meanLongitude +
      1.915 * Math.sin(meanAnomaly) +
      0.02 * Math.sin(2 * meanAnomaly)) *
    RAD;
  const obliquity = (23.439 - 0.0000004 * n) * RAD;

  // Äquatoriale Koordinaten.
  const rightAscension = Math.atan2(
    Math.cos(obliquity) * Math.sin(eclipticLongitude),
    Math.cos(eclipticLongitude),
  );
  const declination = Math.asin(
    Math.sin(obliquity) * Math.sin(eclipticLongitude),
  );

  // Stundenwinkel über die mittlere Sternzeit von Greenwich.
  const hoursUtc = (jd + 0.5 - Math.floor(jd + 0.5)) * 24;
  const gmst = (6.697375 + 0.0657098242 * n + hoursUtc) % 24;
  const lmst = ((gmst + longitudeDeg / 15) % 24 + 24) % 24;
  let hourAngle = lmst * 15 * RAD - rightAscension;
  if (hourAngle < -Math.PI) hourAngle += 2 * Math.PI;
  if (hourAngle > Math.PI) hourAngle -= 2 * Math.PI;

  const lat = latitudeDeg * RAD;
  const sinElevation =
    Math.sin(lat) * Math.sin(declination) +
    Math.cos(lat) * Math.cos(declination) * Math.cos(hourAngle);
  const elevation = Math.asin(Math.max(-1, Math.min(1, sinElevation)));

  // Azimut aus Nord im Uhrzeigersinn.
  const azimuth = Math.atan2(
    -Math.sin(hourAngle) * Math.cos(declination),
    Math.sin(declination) * Math.cos(lat) -
      Math.cos(declination) * Math.sin(lat) * Math.cos(hourAngle),
  );

  return {
    elevation: elevation * DEG,
    azimuth: mod360(azimuth * DEG),
    zenith: 90 - elevation * DEG,
  };
}

/**
 * Sonnenstand für die Stunde `index` eines meteorologischen Referenzjahrs.
 *
 * Ein Referenzjahr setzt sich aus Monaten verschiedener realer Jahre zusammen; ein
 * durchgehendes Kalenderjahr gibt es nicht. Für den Sonnenstand wird deshalb ein
 * Bezugsjahr ohne Schalttag angenommen — der Fehler in der Deklination liegt dadurch
 * unter 0,2° und damit weit unter der Unsicherheit der Einstrahlungsdaten.
 *
 * Der Zeitstempel bezeichnet die **Mitte** der Stunde: PVGIS gibt Stundenmittelwerte
 * aus, und der Sonnenstand am Stundenanfang wäre für flache Sonnenstände deutlich
 * daneben.
 */
export function solarPositionForHour(
  hourIndex: number,
  latitudeDeg: number,
  longitudeDeg: number,
  referenceYear = 2019,
): SolarPosition {
  const jdYearStart = julianDay(referenceYear, 1, 1, 0);
  return solarPosition(
    jdYearStart + (hourIndex + 0.5) / 24,
    latitudeDeg,
    longitudeDeg,
  );
}
