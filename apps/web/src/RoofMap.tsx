/**
 * Kartenansicht der Dachflächen.
 *
 * Bewusst **ohne Luftbild-Grundkarte**: die Lizenzfrage für Kachelbilder ist offen
 * (siehe .claude/skills/rechtliches/SKILL.md), und die Dachflächen selbst sind der
 * Inhalt. Eine Grundkarte lässt sich später als zusätzliche Quelle einhängen, ohne dass
 * sich an dieser Komponente etwas ändert.
 *
 * Die Quelle ist derzeit GeoJSON. Der Wechsel auf PMTiles ist ein Quellentausch, kein
 * Umbau — deshalb schon jetzt MapLibre und nicht eine eigene SVG-Zeichnung.
 */

import maplibregl, { type DataDrivenPropertyValueSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { JSX } from 'react';
import { useEffect, useRef } from 'react';
import { type RoofFeature, useStore } from './state.ts';

const SOURCE = 'dachflaechen';
const FILL_LAYER = 'dachflaechen-fill';
const LINE_LAYER = 'dachflaechen-line';
const MODULE_SOURCE = 'module';
const MODULE_LAYER = 'module-fill';

const cssVar = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

interface Palette {
  readonly best: string;
  readonly good: string;
  readonly fair: string;
  readonly poor: string;
  readonly background: string;
  readonly line: string;
  readonly accent: string;
  readonly moduleFill: string;
  readonly moduleStroke: string;
}

const readPalette = (): Palette => ({
  best: cssVar('--aspect-best') || '#d97706',
  good: cssVar('--aspect-good') || '#ca8a04',
  fair: cssVar('--aspect-fair') || '#78716c',
  poor: cssVar('--aspect-poor') || '#57534e',
  background: cssVar('--map-bg') || '#f5f5f4',
  line: cssVar('--map-line') || '#d6d3d1',
  accent: cssVar('--accent') || '#4f46e5',
  moduleFill: cssVar('--module-fill') || '#1e293b',
  moduleStroke: cssVar('--module-stroke') || '#64748b',
});

const fillColour = (p: Palette): DataDrivenPropertyValueSpecification<string> => [
  'match',
  ['get', 'eignung'],
  'best',
  p.best,
  'good',
  p.good,
  'fair',
  p.fair,
  'poor',
  p.poor,
  p.fair,
];

function boundsOf(planes: readonly RoofFeature[]): maplibregl.LngLatBounds | null {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const plane of planes) {
    for (const ring of plane.geometry.coordinates) {
      for (const [lon, lat] of ring) {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }
  }
  if (!Number.isFinite(minLon)) return null;
  return new maplibregl.LngLatBounds([minLon, minLat], [maxLon, maxLat]);
}

export function RoofMap(): JSX.Element {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  /** Erster Ausschnitt ohne Animation — springen statt fliegen beim Laden. */
  const positioned = useRef(false);

  const planes = useStore((s) => s.planes);
  const selected = useStore((s) => s.selected);
  const focused = useStore((s) => s.focused);
  const packing = useStore((s) => s.packing);
  const toggle = useStore((s) => s.toggle);

  // Karte einmalig aufbauen. Der Stil enthält keine externe Quelle.
  useEffect(() => {
    if (container.current === null || map.current !== null) return;
    const palette = readPalette();

    const instance = new maplibregl.Map({
      container: container.current,
      style: {
        version: 8,
        sources: {},
        layers: [
          {
            id: 'hintergrund',
            type: 'background',
            paint: { 'background-color': palette.background },
          },
        ],
      },
      center: [11.5, 48.8],
      zoom: 6,
      attributionControl: false,
    });
    instance.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      'top-right',
    );
    instance.on('load', () => {
      ready.current = true;
    });
    map.current = instance;

    return () => {
      instance.remove();
      map.current = null;
      ready.current = false;
      positioned.current = false;
    };
  }, []);

  // Daten einhängen und Ausschnitt setzen.
  useEffect(() => {
    const instance = map.current;
    if (instance === null || planes.length === 0) return;

    const apply = (): void => {
      const palette = readPalette();
      const data = { type: 'FeatureCollection' as const, features: planes };

      const existing = instance.getSource(SOURCE);
      if (existing === undefined) {
        instance.addSource(SOURCE, {
          type: 'geojson',
          data,
          // Die Flächenkennung wird zur Feature-ID, damit feature-state ohne
          // eigene Zuordnungstabelle funktioniert.
          promoteId: 'flaeche',
        });
        instance.addLayer({
          id: FILL_LAYER,
          type: 'fill',
          source: SOURCE,
          paint: {
            'fill-color': fillColour(palette),
            'fill-opacity': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              0.95,
              0.6,
            ],
          },
        });
        instance.addLayer({
          id: LINE_LAYER,
          type: 'line',
          source: SOURCE,
          paint: {
            'line-color': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              palette.accent,
              palette.line,
            ],
            'line-width': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              2,
              0.7,
            ],
          },
        });

        instance.on('click', FILL_LAYER, (event) => {
          const id = event.features?.[0]?.id;
          if (typeof id === 'string') toggle(id);
        });
        instance.on('mouseenter', FILL_LAYER, () => {
          instance.getCanvas().style.cursor = 'pointer';
        });
        instance.on('mouseleave', FILL_LAYER, () => {
          instance.getCanvas().style.cursor = '';
        });
      } else if (existing instanceof maplibregl.GeoJSONSource) {
        existing.setData(data);
      }
    };

    if (ready.current) apply();
    else instance.once('load', apply);
  }, [planes, toggle]);

  /*
   * Ausschnitt setzen.
   *
   * Der Blick über die ganze Kachel taugt nur zur Übersicht: In ländlichen Lagen
   * verteilen sich wenige Gebäude über Quadratkilometer und werden zu Punkten — genau
   * das, was die ux-patterns-Skill ausschließt. Deshalb zeigt die Karte auf die
   * angewählte Fläche. `focused === null` bedeutet Übersicht.
   *
   * Klicks in der Karte setzen den Fokus bewusst NICHT, sonst springt der Ausschnitt
   * bei jeder Mehrfachauswahl.
   */
  useEffect(() => {
    const instance = map.current;
    if (instance === null || planes.length === 0) return;

    // Auf das ganze Gebäude zeigen, nicht auf die einzelne Ebene: eine Dachhälfte
    // allein füllt den Ausschnitt und verliert jeden Zusammenhang.
    const building = planes.find((p) => p.properties.flaeche === focused)?.properties
      .gebaeude;
    const target =
      focused === null || building === undefined
        ? planes
        : planes.filter((p) => p.properties.gebaeude === building);
    const bounds = boundsOf(target);
    if (bounds === null) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    instance.fitBounds(bounds, {
      padding: focused === null ? 48 : 160,
      maxZoom: focused === null ? 17 : 19,
      duration: positioned.current && !reduced ? 600 : 0,
    });
    positioned.current = true;
  }, [focused, planes]);

  /*
   * Verlegte Module der ausgewählten Flächen.
   *
   * Nur die Auswahl, nicht alle: die Kachel enthält über 4000 Module, und was nicht
   * gebaut werden soll, muss auch nicht gezeichnet werden.
   */
  useEffect(() => {
    const instance = map.current;
    if (instance === null) return;

    const chosen = new Set(selected);
    const features = Object.values(packing)
      .filter((result) => chosen.has(result.id))
      .flatMap((result) =>
        result.modules.map((ring) => ({
          type: 'Feature' as const,
          geometry: { type: 'Polygon' as const, coordinates: [ring] },
          properties: {},
        })),
      );
    const data = { type: 'FeatureCollection' as const, features };

    const add = (): void => {
      const palette = readPalette();
      const existing = instance.getSource(MODULE_SOURCE);
      if (existing === undefined) {
        instance.addSource(MODULE_SOURCE, { type: 'geojson', data });
        instance.addLayer({
          id: MODULE_LAYER,
          type: 'fill',
          source: MODULE_SOURCE,
          paint: {
            'fill-color': palette.moduleFill,
            'fill-opacity': 0.85,
            'fill-outline-color': palette.moduleStroke,
          },
        });
      } else if (existing instanceof maplibregl.GeoJSONSource) {
        existing.setData(data);
      }
    };

    if (ready.current) add();
    else instance.once('load', add);
  }, [packing, selected]);

  // Auswahl in die Karte spiegeln.
  useEffect(() => {
    const instance = map.current;
    if (instance === null || instance.getSource(SOURCE) === undefined) return;
    const chosen = new Set(selected);
    for (const plane of planes) {
      const id = plane.properties.flaeche;
      instance.setFeatureState({ source: SOURCE, id }, { selected: chosen.has(id) });
    }
  }, [selected, planes]);

  return <div className="map__canvas" ref={container} role="presentation" />;
}
