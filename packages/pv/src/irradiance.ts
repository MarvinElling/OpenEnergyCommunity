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

import {
  type Cosine,
  cosine,
  type Deg,
  type Ratio,
  ratio,
  type WPerM2,
  wPerM2,
} from '@oec/units';

const RAD = Math.PI / 180;

/** Solarkonstante, W/m². WMO-Wert. */
export const SOLAR_CONSTANT: WPerM2 = wPerM2(1367);

/** Übliche Albedo für Wiesen, Äcker und bebautes Umland. */
export const DEFAULT_ALBEDO: Ratio = ratio(0.2);

export interface SurfaceOrientation {
  readonly tiltDeg: Deg;
  /** Azimut der Flächennormalen. Bei horizontaler Fläche beliebig. */
  readonly azimuthDeg: Deg;
}

export interface PoaIrradiance {
  /** Direktanteil in der Modulebene. */
  readonly beam: WPerM2;
  /** Diffusanteil aus dem Himmel. */
  readonly skyDiffuse: WPerM2;
  /** Vom Boden reflektierter Anteil. */
  readonly groundReflected: WPerM2;
  /** Summe vor Reflexionsverlusten. */
  readonly total: WPerM2;
}

/**
 * Kosinus des Einfallswinkels zwischen Sonnenstrahl und Flächennormale.
 * Negative Werte bedeuten: die Sonne steht hinter der Fläche.
 */
export function cosAngleOfIncidence(
  solarElevationDeg: Deg,
  solarAzimuthDeg: Deg,
  surface: SurfaceOrientation,
): Cosine {
  const zenith = (90 - solarElevationDeg) * RAD;
  const tilt = surface.tiltDeg * RAD;
  const deltaAzimuth = (solarAzimuthDeg - surface.azimuthDeg) * RAD;
  return cosine(
    Math.cos(zenith) * Math.cos(tilt) +
      Math.sin(zenith) * Math.sin(tilt) * Math.cos(deltaAzimuth),
  );
}

/**
 * Extraterrestrische Bestrahlungsstärke senkrecht zur Sonne, W/m².
 * Schwankt über das Jahr um ±3,3% durch die Exzentrizität der Erdbahn.
 */
export function extraterrestrialNormal(dayOfYear: number): WPerM2 {
  return wPerM2(SOLAR_CONSTANT * (1 + 0.033 * Math.cos((2 * Math.PI * dayOfYear) / 365)));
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
  solarElevationDeg: Deg,
  solarAzimuthDeg: Deg,
  surface: SurfaceOrientation,
  dayOfYear: number,
  albedo: Ratio = DEFAULT_ALBEDO,
): PoaIrradiance {
  const zero: PoaIrradiance = {
    beam: wPerM2(0),
    skyDiffuse: wPerM2(0),
    groundReflected: wPerM2(0),
    total: wPerM2(0),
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
    dhi * (anisotropy * rb + ((1 - anisotropy) * (1 + Math.cos(tilt))) / 2);
  const groundReflected = ghi * albedo * ((1 - Math.cos(tilt)) / 2);

  return {
    beam: wPerM2(beam),
    skyDiffuse: wPerM2(skyDiffuse),
    groundReflected: wPerM2(groundReflected),
    total: wPerM2(beam + skyDiffuse + groundReflected),
  };
}

/**
 * Reflexionsverluste am Modulglas nach Martin & Ruiz (2001).
 *
 * Liefert den Anteil der Einstrahlung, der die Zelle erreicht — 1 bei senkrechtem
 * Einfall, gegen 0 bei streifendem. `ar` ist der Winkelverlust-Parameter; 0,16 ist der
 * Standardwert für Glas ohne Antireflexbeschichtung.
 */
export function incidenceAngleModifier(cosAoi: Cosine, ar = 0.16): Ratio {
  if (cosAoi <= 0) return ratio(0);
  const denominator = 1 - Math.exp(-1 / ar);
  const iam = (1 - Math.exp(-cosAoi / ar)) / denominator;
  return ratio(Math.max(0, Math.min(1, iam)));
}
