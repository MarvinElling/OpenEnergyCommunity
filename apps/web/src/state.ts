/**
 * Projektzustand.
 *
 * Vollständig serialisierbar — keine Klasseninstanzen, keine Map/Set, keine Date. Das
 * ist Voraussetzung für die gesamte Persistenz: es gibt keine Anmeldung, ein Projekt
 * lebt als JSON im localStorage, als Exportdatei und als komprimierter URL-Parameter.
 * Siehe .claude/skills/frontend-stack/SKILL.md
 */

import { z } from 'zod';
import { create } from 'zustand';
import { packAll, type PackRequest, type PackResult } from './packingClient.ts';

/**
 * Geladene Kacheldaten sind nicht vertrauenswürdig — ein geteilter Link oder eine
 * fremde Datei kann hier alles einschleusen. Schema-Prüfung vor jeder Verwendung,
 * keine Teilübernahme bei Fehlern.
 */
const AspectSchema = z.enum(['best', 'good', 'fair', 'poor']);

const PropertiesSchema = z.object({
  gebaeude: z.string().max(200),
  flaeche: z.string().max(200),
  dachform: z.string().max(100).nullable(),
  neigung_grad: z.number().finite().min(0).max(90),
  azimut_grad: z.number().finite().min(0).max(360).nullable(),
  ausrichtung: z.string().max(20),
  eignung: AspectSchema,
  flaeche_m2: z.number().finite().positive().max(1_000_000),
  grundriss_m2: z.number().finite().nonnegative(),
  traufhoehe_m: z.number().finite(),
  firsthoehe_m: z.number().finite(),
  grundrissaktualitaet: z.string().max(40).nullable(),
  gemeindeschluessel: z.string().max(40).nullable(),
});

const FeatureSchema = z.object({
  type: z.literal('Feature'),
  geometry: z.object({
    type: z.literal('Polygon'),
    coordinates: z.array(z.array(z.tuple([z.number().finite(), z.number().finite()]))),
  }),
  properties: PropertiesSchema,
});

/** Obergrenze gegen Denial-of-Service durch eine überdimensionierte Datei. */
const MAX_FEATURES = 200_000;

const CollectionSchema = z.object({
  type: z.literal('FeatureCollection'),
  attribution: z.string().max(500).optional(),
  features: z.array(FeatureSchema).max(MAX_FEATURES),
});

export type RoofFeature = z.infer<typeof FeatureSchema>;
export type AspectRating = z.infer<typeof AspectSchema>;

export type Status = 'laden' | 'bereit' | 'fehler';

interface AppState {
  readonly status: Status;
  readonly error: string | null;
  readonly planes: readonly RoofFeature[];
  /** Array statt Set, damit der Zustand serialisierbar bleibt. */
  readonly selected: readonly string[];
  /** Fläche, auf die die Karte zeigen soll. Nicht Teil der Auswahl. */
  readonly focused: string | null;
  readonly attribution: string;

  /*
   * Zwischenspeicher der Modulbelegung, **kein Projektzustand**: vollständig aus
   * `planes` ableitbar, nur teuer zu rechnen. Wird beim Laden neuer Kacheldaten
   * verworfen und niemals exportiert oder in die URL geschrieben.
   */
  readonly packing: Readonly<Record<string, PackResult>>;
  readonly packingStatus: 'ruht' | 'laeuft' | 'fertig';
  readonly packingProgress: number;

  toggle(id: string): void;
  focusOn(id: string | null): void;
  runPacking(): Promise<void>;
  selectAll(): void;
  selectSuitable(): void;
  clearSelection(): void;
  load(url: string): Promise<void>;
}

export const useStore = create<AppState>()((set, get) => ({
  status: 'laden',
  error: null,
  planes: [],
  selected: [],
  focused: null,
  attribution: '',
  packing: {},
  packingStatus: 'ruht',
  packingProgress: 0,

  focusOn(id: string | null): void {
    set({ focused: id });
  },

  async runPacking(): Promise<void> {
    const planes = get().planes;
    if (planes.length === 0 || get().packingStatus === 'laeuft') return;
    set({ packingStatus: 'laeuft', packingProgress: 0 });

    const requests: PackRequest[] = planes.map((plane) => ({
      id: plane.properties.flaeche,
      ring: plane.geometry.coordinates[0] ?? [],
      tiltDeg: plane.properties.neigung_grad,
      azimuthDeg: plane.properties.azimut_grad,
    }));

    const results = await packAll(requests, (done, total) => {
      set({ packingProgress: done / total });
    });

    const packing: Record<string, PackResult> = {};
    for (const result of results) packing[result.id] = result;
    set({ packing, packingStatus: 'fertig', packingProgress: 1 });
  },

  toggle(id: string): void {
    const selected = get().selected;
    set({
      selected: selected.includes(id)
        ? selected.filter((s) => s !== id)
        : [...selected, id],
    });
  },

  selectAll(): void {
    set({ selected: get().planes.map((p) => p.properties.flaeche) });
  },

  selectSuitable(): void {
    set({
      selected: get()
        .planes.filter((p) => p.properties.eignung === 'best' || p.properties.eignung === 'good')
        .map((p) => p.properties.flaeche),
    });
  },

  clearSelection(): void {
    set({ selected: [] });
  },

  async load(url: string): Promise<void> {
    set({ status: 'laden', error: null });
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Kacheldaten nicht erreichbar (HTTP ${response.status})`);
      }
      const parsed = CollectionSchema.safeParse(await response.json());
      if (!parsed.success) {
        // Keine Teilübernahme und kein Reparaturversuch — siehe Sicherheits-Skill.
        throw new Error(
          `Kacheldaten entsprechen nicht dem erwarteten Aufbau: ${parsed.error.issues[0]?.message ?? 'unbekannt'}`,
        );
      }
      set({
        status: 'bereit',
        planes: parsed.data.features,
        attribution: parsed.data.attribution ?? '',
        selected: [],
        focused: null,
        // Zwischenspeicher verwerfen — er gehört zu den alten Daten.
        packing: {},
        packingStatus: 'ruht',
        packingProgress: 0,
      });
    } catch (cause) {
      set({
        status: 'fehler',
        error: cause instanceof Error ? cause.message : String(cause),
      });
    }
  },
}));
