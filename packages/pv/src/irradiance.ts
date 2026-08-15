/**
 * Einstrahlung auf die geneigte Modulebene.
 *
 * Aus den horizontal gemessenen Größen des Referenzjahrs — Global-, Direkt- und
 * Diffusstrahlung — wird die Einstrahlung in der Modulebene berechnet.
 *
 * ## Modellwahl
 *
 * Diffusanteil nach **Hay & Davies (1980)**: der isotrope Grundanteil wird um einen
 * horizontnahen Zirkumsolaranteil ergänzt, gewichtet mit dem Anisotropie-Index.
 * Gegenüber dem rein isotropen Modell deutlich besser, gegenüber Perez (1990) etwas
 * einfacher und ohne dessen Koeffiziententabelle.
 *
 * Reflexionsverluste am Modulglas nach **Martin & Ruiz (2001)**; PVGIS verwendet
 * dasselbe Modell, was den Vergleich sauber hält.
 *
 * Beide Wahlen sind gegen pvlib und gegen PVGIS gemessen, siehe test/irradiance.test.ts.
 *
 * Winkelkonvention wie im gesamten Projekt: Azimut 0° = Nord, im Uhrzeigersinn.
 */

const RAD = Math.PI / 180;

/** Solarkonstante, W/m². WMO-Wert. */
export const SOLAR_CONSTANT = 1367;

/** Übliche Albedo für Wiesen, Äcker und bebautes Umland. */
export const DEFAULT_ALBEDO = 0.2;

export interface SurfaceOrientation {
  readonly tiltDeg: number;
  /** Azimut der Flächennormalen. Bei horizontaler Fläche beliebig. */
  readonly azimuthDeg: number;
}

export interface PoaIrradiance {
  /** Direktanteil in der Modulebene, W/m². */
  readonly beam: number;
  /** Diffusanteil aus dem Himmel, W/m². */
  readonly skyDiffuse: number;
  /** Vom Boden reflektierter Anteil, W/m². */
  readonly groundReflected: number;
  /** Summe vor Reflexionsverlusten, W/m². */
  readonly total: number;
}

/**
 * Kosinus des Einfallswinkels zwischen Sonnenstrahl und Flächennormale.
 * Negative Werte bedeuten: die Sonne steht hinter der Fläche.
 */
export function cosAngleOfIncidence(
  solarElevationDeg: number,
  solarAzimuthDeg: number,
  surface: SurfaceOrientation,
): number {
  const zenith = (90 - solarElevationDeg) * RAD;
  const tilt = surface.tiltDeg * RAD;
  const deltaAzimuth = (solarAzimuthDeg - surface.azimuthDeg) * RAD;
  return (
    Math.cos(zenith) * Math.cos(tilt) +
    Math.sin(zenith) * Math.sin(tilt) * Math.cos(deltaAzimuth)
  );
}

/**
 * Extraterrestrische Bestrahlungsstärke senkrecht zur Sonne, W/m².
 * Schwankt über das Jahr um ±3,3% durch die Exzentrizität der Erdbahn.
 */
export function extraterrestrialNormal(dayOfYear: number): number {
  return SOLAR_CONSTANT * (1 + 0.033 * Math.cos((2 * Math.PI * dayOfYear) / 365));
}

/**
 * Einstrahlung in der Modulebene nach Hay & Davies.
 *
 * `ghi`, `dni` und `dhi` in W/m², Winkel in Grad.
 */
export function poaHayDavies(
  ghi: number,
  dni: number,
  dhi: number,
  solarElevationDeg: number,
  solarAzimuthDeg: number,
  surface: SurfaceOrientation,
  dayOfYear: number,
  albedo: number = DEFAULT_ALBEDO,
): PoaIrradiance {
  const zero: PoaIrradiance = {
    beam: 0,
    skyDiffuse: 0,
    groundReflected: 0,
    total: 0,
  };
  // Unter dieser Sonnenhöhe wird der Strahlengang so flach, dass die Modelle nicht mehr
  // tragen; der Ertragsbeitrag ist zugleich vernachlässigbar.
  if (solarElevationDeg <= 0 || ghi <= 0) return zero;

  const tilt = surface.tiltDeg * RAD;
  const cosAoi = cosAngleOfIncidence(solarElevationDeg, solarAzimuthDeg, surface);
  const cosZenith = Math.sin(solarElevationDeg * RAD);

  const beam = Math.max(0, dni * cosAoi);

  // Anisotropie-Index: Anteil der Direktstrahlung an der extraterrestrischen.
  // Er steuert, wie viel des Diffuslichts als Zirkumsolaranteil aus Sonnenrichtung
  // kommt statt gleichmäßig aus dem Himmelsgewölbe.
  const anisotropy = Math.min(1, dni / extraterrestrialNormal(dayOfYear));

  // Der Neigungsfaktor wird bei sehr tiefem Sonnenstand instabil und dort begrenzt.
  const rb = cosZenith > 0.02 ? Math.max(0, cosAoi) / cosZenith : 0;

  const skyDiffuse =
    dhi * (anisotropy * rb + (1 - anisotropy) * (1 + Math.cos(tilt)) / 2);
  const groundReflected = ghi * albedo * ((1 - Math.cos(tilt)) / 2);

  return {
    beam,
    skyDiffuse,
    groundReflected,
    total: beam + skyDiffuse + groundReflected,
  };
}

/**
 * Reflexionsverluste am Modulglas nach Martin & Ruiz (2001).
 *
 * Liefert den Anteil der Einstrahlung, der die Zelle erreicht — 1 bei senkrechtem
 * Einfall, gegen 0 bei streifendem. `ar` ist der Winkelverlust-Parameter; 0,16 ist der
 * Standardwert für Glas ohne Antireflexbeschichtung.
 */
export function incidenceAngleModifier(cosAoi: number, ar = 0.16): number {
  if (cosAoi <= 0) return 0;
  const denominator = 1 - Math.exp(-1 / ar);
  const iam =
    (1 - Math.exp(-cosAoi / ar)) / denominator;
  return Math.max(0, Math.min(1, iam));
}
