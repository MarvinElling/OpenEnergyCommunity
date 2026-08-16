/**
 * Projektzustand.
 *
 * Vollständig serialisierbar — keine Klasseninstanzen, keine Map/Set, keine Date. Das
 * ist Voraussetzung für die gesamte Persistenz: es gibt keine Anmeldung, ein Projekt
 * lebt als JSON im localStorage, als Exportdatei und als komprimierter URL-Parameter.
 * Siehe .claude/skills/frontend-stack/SKILL.md
 */

import {
  type BatterySpec,
  checkEnergyBalance,
  dispatch,
  type EnergySummary,
  summarise,
} from '@oec/battery';
import {
  type CashFlowResult,
  debtServiceCoverage,
  type IrrResult,
  internalRateOfReturn,
  levelisedCost,
  netPresentValue,
  paybackPeriod,
  projectCashFlow,
} from '@oec/finance';
import { hourlyProfile, type ProfileCode } from '@oec/load';
import { monthOfHour } from '@oec/pv';
import { compareModels, type ModelRevenue, type OperatorModel } from '@oec/regulatory';
import { kW, kWh, kWp, rate, ratio } from '@oec/units';
import { z } from 'zod';
import { create } from 'zustand';
import { type PackRequest, type PackResult, packAll } from './packingClient.ts';

const HOURS_PER_YEAR = 8760;

/**
 * Eingaben zum Verbrauch.
 *
 * Bewusst **ungebrandete** Zahlen: Der Projektzustand geht durch JSON, localStorage und
 * die URL, wo Marken ohnehin verloren gehen. Gebrandet wird an der Rechengrenze in
 * `computeFlows` — dort, wo die Werte geprüft und verwendet werden.
 */
export interface ConsumptionSettings {
  readonly profile: ProfileCode;
  readonly annualKWh: number;
  readonly batteryKWh: number;
  /** Einspeisegrenze in kW; null bedeutet keine Begrenzung. */
  readonly exportLimitKW: number | null;
}

/**
 * Wirtschaftliche Annahmen. Alle Werte sind **Marktschätzungen**, keine Rechtsgrößen —
 * die Vorgaben stammen aus üblichen Größenordnungen für Gewerbeanlagen und sind vom
 * Nutzer zu überschreiben, sobald ein Angebot vorliegt.
 */
export interface EconomicsSettings {
  readonly model: OperatorModel;
  /** Inbetriebnahme, bestimmt Vergütungssatz und Degressionsschritte. */
  readonly commissioning: string;
  /** Verhandelter Lieferpreis an den Dachnutzer, ct/kWh ohne Umsatzsteuer. */
  readonly supplyPriceCt: number;
  /** Räumlicher Zusammenhang — entscheidet über die Stromsteuerbefreiung. */
  readonly spatialProximity: boolean;
  readonly pvCostPerKWp: number;
  readonly equityShare: number;
  readonly equityRate: number;
  readonly loanRate: number;
  readonly loanYears: number;
  readonly discountRate: number;
}

export const DEFAULT_ECONOMICS: EconomicsSettings = {
  model: 'ueberschusseinspeisung',
  commissioning: '2026-08-01',
  supplyPriceCt: 22,
  spatialProximity: true,
  pvCostPerKWp: 900,
  equityShare: 0.4,
  equityRate: 0.025,
  loanRate: 0.04,
  loanYears: 15,
  discountRate: 0.03,
};

export const DEFAULT_CONSUMPTION: ConsumptionSettings = {
  profile: 'G25',
  annualKWh: 80_000,
  batteryKWh: 0,
  exportLimitKW: null,
};

/**
 * Speicherkenngrößen aus der Kapazität ableiten.
 *
 * Lade- und Entladeleistung mit 0,5 C, Zykluswirkungsgrad 0,9 — marktüblich für
 * Lithium-Systeme einschließlich Wechselrichter. Bis der Nutzer eigene Werte eingeben
 * kann, sind das begründete Vorgabewerte, keine versteckten Konstanten.
 */
export function batteryFrom(capacityKWh: number): BatterySpec {
  return {
    usableCapacityKWh: kWh(capacityKWh),
    maxChargeKW: kW(capacityKWh * 0.5),
    maxDischargeKW: kW(capacityKWh * 0.5),
    roundTripEfficiency: ratio(0.9),
  };
}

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
  readonly packingStatus: 'ruht' | 'laeuft' | 'fertig' | 'fehler';
  readonly packingProgress: number;

  readonly consumption: ConsumptionSettings;
  setConsumption(patch: Partial<ConsumptionSettings>): void;
  readonly economics: EconomicsSettings;
  setEconomics(patch: Partial<EconomicsSettings>): void;

  toggle(id: string): void;
  focusOn(id: string | null): void;
  runPacking(): Promise<void>;
  selectAll(): void;
  selectSuitable(): void;
  selectBuildingOf(planeId: string): void;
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
  consumption: DEFAULT_CONSUMPTION,
  economics: DEFAULT_ECONOMICS,

  setConsumption(patch: Partial<ConsumptionSettings>): void {
    set({ consumption: { ...get().consumption, ...patch } });
  },

  setEconomics(patch: Partial<EconomicsSettings>): void {
    set({ economics: { ...get().economics, ...patch } });
  },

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
      minHeightM: plane.properties.traufhoehe_m,
      maxHeightM: plane.properties.firsthoehe_m,
      buildingId: plane.properties.gebaeude,
    }));

    try {
      const results = await packAll(requests, (done, total) => {
        set({ packingProgress: done / total });
      });
      const packing: Record<string, PackResult> = {};
      for (const result of results) packing[result.id] = result;
      set({ packing, packingStatus: 'fertig', packingProgress: 1 });
    } catch (cause) {
      // Keine stillen Fallbacks: ohne Einstrahlungsdaten gibt es keinen Ertrag,
      // und ein geschätzter Ersatzwert sähe aus wie ein gerechneter.
      set({
        packingStatus: 'fehler',
        error: cause instanceof Error ? cause.message : String(cause),
      });
    }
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
        .planes.filter(
          (p) => p.properties.eignung === 'best' || p.properties.eignung === 'good',
        )
        .map((p) => p.properties.flaeche),
    });
  },

  /**
   * Wählt die geeigneten Flächen des Gebäudes, zu dem die angegebene Fläche gehört.
   *
   * Das ist der reale Zuschnitt einer Anfrage: Eine Genossenschaft bewertet ein Dach,
   * nicht ein Dorf. Die kachelweite Auswahl bleibt über „Geeignete" erreichbar, taugt
   * aber eher zur Übersicht — Verbrauch und Erzeugung passen dort nicht zusammen.
   */
  selectBuildingOf(planeId: string): void {
    const planes = get().planes;
    const building = planes.find((p) => p.properties.flaeche === planeId)?.properties
      .gebaeude;
    if (building === undefined) return;
    set({
      selected: planes
        .filter(
          (p) =>
            p.properties.gebaeude === building &&
            (p.properties.eignung === 'best' || p.properties.eignung === 'good'),
        )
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

/**
 * Energieflüsse für die aktuelle Auswahl.
 *
 * Läuft auf dem Hauptthread: Das Aufsummieren der ausgewählten Stundenreihen und der
 * Speicher-Dispatch brauchen zusammen wenige Millisekunden, und der Regler soll
 * unmittelbar reagieren. Die teure Rechnung — Belegung, Verschattung, Ertrag — ist
 * längst im Worker erledigt und hängt nicht von diesen Eingaben ab.
 */
export interface MonthlyBreakdown {
  readonly direct: readonly number[];
  readonly charge: readonly number[];
  readonly exported: readonly number[];
  readonly curtailed: readonly number[];
}

export interface FlowResult {
  readonly summary: EnergySummary;
  readonly monthly: MonthlyBreakdown;
}

export function computeFlows(
  packing: Readonly<Record<string, PackResult>>,
  selected: readonly string[],
  consumption: ConsumptionSettings,
): FlowResult | null {
  const chosen = selected
    .map((id) => packing[id])
    .filter((r): r is PackResult => r !== undefined);
  if (chosen.length === 0) return null;

  const generation = new Float32Array(HOURS_PER_YEAR);
  for (const result of chosen) {
    for (let h = 0; h < HOURS_PER_YEAR; h++) {
      generation[h] = (generation[h] ?? 0) + (result.hourlyKWh[h] ?? 0);
    }
  }

  const load = hourlyProfile(consumption.profile, kWh(consumption.annualKWh), {
    bavaria: true,
  });
  const battery = batteryFrom(consumption.batteryKWh);
  const flows = dispatch(generation, load, battery, {
    exportLimitKW:
      consumption.exportLimitKW === null ? undefined : kW(consumption.exportLimitKW),
  });

  // Die Energieerhaltung wird auch zur Laufzeit geprüft. Eine Verletzung wäre ein
  // Modellfehler und darf nicht als plausibles Ergebnis durchgehen.
  const violations = checkEnergyBalance(flows, battery);
  if (violations.length > 0) {
    throw new Error(
      `Energiebilanz verletzt in Stunde ${violations[0]?.step} (${violations[0]?.side})`,
    );
  }

  // Monatssummen der Erzeugungsseite. Sie summieren sich je Monat zur Erzeugung —
  // dieselbe Aufteilung wie im Energieflussdiagramm, damit beide dasselbe erzählen.
  const direct = new Array<number>(12).fill(0);
  const charge = new Array<number>(12).fill(0);
  const exported = new Array<number>(12).fill(0);
  const curtailed = new Array<number>(12).fill(0);
  for (let h = 0; h < HOURS_PER_YEAR; h++) {
    const m = monthOfHour(h);
    direct[m] = (direct[m] ?? 0) + (flows.directUse[h] ?? 0);
    charge[m] = (charge[m] ?? 0) + (flows.batteryCharge[h] ?? 0);
    exported[m] = (exported[m] ?? 0) + (flows.gridExport[h] ?? 0);
    curtailed[m] = (curtailed[m] ?? 0) + (flows.curtailment[h] ?? 0);
  }

  return {
    summary: summarise(flows, battery),
    monthly: { direct, charge, exported, curtailed },
  };
}

export interface EconomicsResult {
  readonly revenue: ModelRevenue;
  readonly cashFlow: CashFlowResult;
  readonly totalCapitalIrr: IrrResult;
  readonly equityIrr: IrrResult;
  readonly npv: number;
  readonly payback: number | null;
  readonly lcoeCt: number;
  readonly dscrMin: number;
  readonly dscrMinYear: number;
  /** Was die Rechnung nicht enthält. Gehört sichtbar an die Ausgabe. */
  readonly nichtEnthalten: readonly string[];
}

/**
 * Wirtschaftlichkeit für die aktuelle Auswahl.
 *
 * Läuft auf dem Hauptthread: 25 Jahreszeilen und eine Nullstellensuche kosten
 * Bruchteile einer Millisekunde. Die teuren Schritte — Belegung, Verschattung, Ertrag —
 * sind längst erledigt.
 *
 * ⚠️ Die Kostenannahmen sind Marktschätzungen, keine Rechtsgrößen. Nur EEG-Vergütung
 * und Stromsteuer stammen aus belegten Primärquellen.
 */
export function computeEconomics(
  capacityKWp: number,
  flows: { generationKWh: number; selfUsedKWh: number; exportedKWh: number },
  settings: EconomicsSettings,
): EconomicsResult | null {
  if (capacityKWp <= 0 || flows.generationKWh <= 0) return null;

  const [revenue] = compareModels(
    kWp(capacityKWp),
    settings.commissioning,
    {
      generation: kWh(flows.generationKWh),
      selfUsed: kWh(flows.selfUsedKWh),
      exported: kWh(flows.exportedKWh),
    },
    {
      priceCtPerKWh: settings.supplyPriceCt,
      spatialProximity: settings.spatialProximity,
    },
  ).filter((r) => r.model === settings.model);
  if (revenue === undefined) return null;

  const capex = capacityKWp * settings.pvCostPerKWp + 6000 + 3000;
  const cashFlow = projectCashFlow({
    capacity: kWp(capacityKWp),
    batteryKWh: kWh(0),
    years: 25,
    generationFirstYear: kWh(flows.generationKWh),
    degradationRate: rate(0.005),
    revenue: {
      feedInFirstYear: revenue.feedIn,
      directSupplyFirstYear: revenue.directSupply,
      supplyEscalationRate: rate(0.02),
      feedInYears: 20,
      postSupportCtPerKWh: 0,
      exportedFirstYearKWh: flows.exportedKWh,
    },
    costs: {
      pvPerKWp: settings.pvCostPerKWp,
      batteryPerKWh: 0,
      gridConnection: 6000,
      planning: 3000,
    },
    opex: {
      fixedPerYear: 1200,
      perKWpPerYear: 8,
      roofRentPerYear: 1500,
      escalationRate: rate(0.02),
    },
    replacements: [{ year: 15, amount: 12_000, label: 'Wechselrichtertausch' }],
    financing: [
      {
        label: 'Genossenschaftsanteile',
        amount: capex * settings.equityShare,
        interestRate: rate(settings.equityRate),
        termYears: 25,
        repayment: 'keine',
      },
      {
        label: 'Bankdarlehen',
        amount: capex * (1 - settings.equityShare),
        interestRate: rate(settings.loanRate),
        termYears: settings.loanYears,
        repayment: 'annuitaet',
      },
    ],
  });

  // Ersatzinvestitionen bleiben im Nenner: Die Aussage lautet dann, ob der Kapitaldienst
  // im Tauschjahr aus dem laufenden Cashflow zu bestreiten ist. Siehe @oec/finance.
  const dscr = debtServiceCoverage(
    cashFlow.rows.map((r) => r.ebitda - r.replacement),
    cashFlow.rows.map((r) => r.debtService),
  );

  return {
    revenue,
    cashFlow,
    totalCapitalIrr: internalRateOfReturn(cashFlow.totalCapitalFlow),
    equityIrr: internalRateOfReturn(cashFlow.equityFlow),
    npv: netPresentValue(cashFlow.totalCapitalFlow, settings.discountRate),
    payback: paybackPeriod(cashFlow.totalCapitalFlow),
    lcoeCt:
      levelisedCost(
        cashFlow.costSeries,
        cashFlow.generationSeries,
        settings.discountRate,
      ) * 100,
    dscrMin: dscr.minimum,
    dscrMinYear: dscr.minimumYear,
    nichtEnthalten: revenue.nichtEnthalten,
  };
}
