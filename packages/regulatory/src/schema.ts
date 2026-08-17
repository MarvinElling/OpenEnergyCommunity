/**
 * Regelwerk als Daten — mit erzwungenem Herkunftsnachweis.
 *
 * Das deutsche Energierecht ändert sich mehrmals jährlich. Ein Werkzeug, das Sätze im
 * Code trägt, ist ab Veröffentlichung veraltet und liefert falsche Ergebnisse, ohne dass
 * es jemand merkt. Deshalb liegen alle Rechtsparameter in versionierten JSON-Dateien.
 *
 * ## Der Kern dieses Moduls
 *
 * Das Schema macht einen **unbelegten Wert unbenutzbar**. Ohne Fundstelle, Quell-URL,
 * Abrufdatum und Gültigkeitsbeginn wird ein Datensatz nicht geladen — er fällt beim
 * Einlesen durch, statt still in eine Rechnung zu geraten. Wer eine Zahl aus dem
 * Gedächtnis einträgt, muss sie belegen oder es bleiben lassen.
 *
 * Siehe .claude/skills/energierecht/SKILL.md
 */

import { z } from 'zod';

/** ISO-Datum, streng: nur JJJJ-MM-TT. */
const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum muss im Format JJJJ-MM-TT vorliegen');

/**
 * Herkunft eines jeden Rechtsparameters.
 *
 * Alle vier Felder sind Pflicht. Eine Quell-URL ohne Fundstelle wäre nicht nachprüfbar,
 * ein Abrufdatum ohne Gültigkeitsbeginn ließe offen, für welche Anlagen der Wert gilt.
 */
export const ProvenanceSchema = z.object({
  /** Genaue Norm, etwa "EEG 2023 § 48 Absatz 2". */
  fundstelle: z.string().min(8),
  /** Abrufbare Adresse der Primärquelle. */
  quelle_url: z.string().url(),
  /** Wann der Wert dort nachgelesen wurde. */
  abgerufen_am: IsoDate,
  /** Ab wann der Wert gilt — bei EEG-Sätzen das Inbetriebnahmedatum. */
  gueltig_ab: IsoDate,
  gueltig_bis: IsoDate.nullable().default(null),
  /** Freitext für Vorbehalte, Auffälligkeiten und offene Prüfungen. */
  anmerkung: z.string().default(''),
});

export type Provenance = z.infer<typeof ProvenanceSchema>;

/** Eine Vergütungsstufe: gilt bis einschließlich dieser installierten Leistung. */
export const TariffTierSchema = z.object({
  bis_kw: z.number().finite().positive(),
  ct_pro_kwh: z.number().finite().nonnegative(),
});

export type TariffTier = z.infer<typeof TariffTierSchema>;

export const TariffSchema = ProvenanceSchema.extend({
  id: z.string().min(3),
  bezeichnung: z.string().min(3),
  /**
   * Aufsteigend nach Leistung. Der anzulegende Wert einer Anlage ergibt sich anteilig
   * über die Stufen — siehe `weightedTariff`.
   */
  stufen: z.array(TariffTierSchema).min(1),
});

export type Tariff = z.infer<typeof TariffSchema>;

/** Degressionsregel: wiederkehrende prozentuale Absenkung ab einem Stichtag. */
export const DegressionSchema = ProvenanceSchema.extend({
  id: z.string().min(3),
  bezeichnung: z.string().min(3),
  /** Erster Absenkungstermin. */
  beginn: IsoDate,
  /** Abstand zwischen zwei Absenkungen. */
  intervall_monate: z.number().int().positive(),
  /** Absenkung je Termin als Anteil, 0,01 entspricht einem Prozent. */
  schritt_anteil: z.number().finite().positive().max(1),
  /** Nachkommastellen, auf die der angewandte Wert gerundet wird. */
  rundung_stellen: z.number().int().min(0).max(6),
  /**
   * Ob die Folgeabsenkung vom ungerundeten Wert ausgeht. Das EEG schreibt das
   * ausdrücklich vor; wer stattdessen den gerundeten Wert fortschreibt, driftet ab.
   */
  auf_ungerundetem_wert: z.boolean(),
});

export type Degression = z.infer<typeof DegressionSchema>;

/** Fester Abschlag oder Zuschlag in ct/kWh. */
export const AdjustmentSchema = ProvenanceSchema.extend({
  id: z.string().min(3),
  bezeichnung: z.string().min(3),
  ct_pro_kwh: z.number().finite(),
});

export type Adjustment = z.infer<typeof AdjustmentSchema>;

/**
 * Befreiungstatbestand einer Abgabe.
 *
 * Die Bedingungen stehen als Daten, geprüft wird im Code — sie hängen an Anlagendaten,
 * die das Regelwerk nicht kennt.
 */
export const ExemptionSchema = z.object({
  fundstelle: z.string().min(8),
  max_leistung_kw: z.number().finite().positive(),
  erfordert_raeumlichen_zusammenhang: z.boolean(),
  anmerkung: z.string().default(''),
});

export type Exemption = z.infer<typeof ExemptionSchema>;

export const TaxSchema = ProvenanceSchema.extend({
  id: z.string().min(3),
  bezeichnung: z.string().min(3),
  ct_pro_kwh: z.number().finite().nonnegative(),
  befreiung: ExemptionSchema.nullable().default(null),
});

export type Tax = z.infer<typeof TaxSchema>;

export const TaxSetSchema = z.object({
  gesetz: z.string().min(3),
  stand: IsoDate,
  steuern: z.array(TaxSchema).min(1),
});

export type TaxSet = z.infer<typeof TaxSetSchema>;

export function loadTaxSet(raw: unknown): TaxSet {
  const parsed = TaxSetSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new Error(
      `Steuerregelwerk nicht verwendbar: ${first?.path.join('.')} — ${first?.message}`,
    );
  }
  return parsed.data;
}

export const RuleSetSchema = z.object({
  gesetz: z.string().min(3),
  stand: IsoDate,
  tarife: z.array(TariffSchema),
  degressionen: z.array(DegressionSchema),
  anpassungen: z.array(AdjustmentSchema),
});

export type RuleSet = z.infer<typeof RuleSetSchema>;

/**
 * Rechtlicher Rahmen eines Liefermodells ohne Tarif.
 *
 * Manche Modelle kennen keine gesetzlich bestimmten ct/kWh, sondern nur strukturelle
 * Voraussetzungen: räumliche Nähe, keine Netzdurchleitung, Messkonzept, Speicher. Der
 * Preis der Lieferung wird zwischen Anlagenbetreiber und Letztverbraucher verhandelt.
 *
 * Ein Beispiel ist die gemeinschaftliche Gebäudeversorgung nach § 42b EnWG: der
 * Mieterstromzuschlag ist dort ausdrücklich ausgeschlossen (§ 42b Absatz 1 Satz 2), und
 * das Gesetz regelt die Voraussetzungen, nicht die Vergütung.
 *
 * Die Struktur bleibt bewusst schlank. Rechtsparameter, die als reiner Text nur wenig
 * bringen, werden auf `beschraenkungen` als Klartext geführt — sie erscheinen im
 * Ergebnis, aber die Rechnung hängt nicht von ihrer maschinellen Auswertung ab.
 */
export const SupplyFrameworkSchema = ProvenanceSchema.extend({
  id: z.string().min(3),
  bezeichnung: z.string().min(3),
  /**
   * Höchste zulässige installierte Leistung in kW; `null`, wenn das Gesetz keine
   * Obergrenze nennt. Praktisch bindet dann meist eine andere Norm — die wird gesondert
   * angewandt und nicht hier vermischt.
   */
  max_leistung_kw: z.number().finite().positive().nullable().default(null),
  /** Räumlicher Bezug zwischen Anlage und Abnehmer, so wie er im Gesetz steht. */
  raum: z.enum(['selbes_gebaeude', 'gleiches_quartier', 'raeumlicher_zusammenhang']),
  /** Ob die Lieferung ein öffentliches Netz durchlaufen darf. */
  durchleitung_durch_netz_zulaessig: z.boolean(),
  /** Vorgeschriebenes Messintervall in Minuten. */
  mess_intervall_min: z.number().int().positive(),
  /** Ob ein Speicher zwischen Erzeugung und Lieferung zulässig ist. */
  speicher_zulaessig: z.boolean(),
  /**
   * Ob und welcher EEG-Zuschlag auf die Direktlieferung greift.
   *
   * `keine` bedeutet: kein Zuschlag, nur der verhandelte Lieferpreis. Bei
   * `mieterstromzuschlag` wird zusätzlich zum Lieferpreis der Zuschlag nach § 21 EEG
   * gezahlt.
   */
  eeg_zuschlag: z.enum(['keine', 'mieterstromzuschlag']),
  /** Weitere Beschränkungen als Klartext, damit sie im Ergebnis sichtbar bleiben. */
  beschraenkungen: z.array(z.string().min(3)).default([]),
});

export type SupplyFramework = z.infer<typeof SupplyFrameworkSchema>;

export function loadSupplyFramework(raw: unknown): SupplyFramework {
  const parsed = SupplyFrameworkSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new Error(
      `Liefermodell nicht verwendbar: ${first?.path.join('.')} — ${first?.message}`,
    );
  }
  return parsed.data;
}

/**
 * Lädt ein Regelwerk und weist es zurück, wenn ein Datensatz seine Herkunft nicht belegt.
 *
 * Kein Reparaturversuch, keine Teilübernahme: Ein unvollständiger Datensatz macht das
 * ganze Regelwerk unbrauchbar, weil sonst unklar bliebe, welche Rechnung auf welcher
 * Grundlage steht.
 */
export function loadRuleSet(raw: unknown): RuleSet {
  const parsed = RuleSetSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new Error(
      `Regelwerk nicht verwendbar: ${first?.path.join('.')} — ${first?.message}`,
    );
  }
  return parsed.data;
}

/**
 * Was eine Rechnung an Rechtsgrundlagen verwendet hat.
 *
 * Gehört an jedes Ergebnis, das von Regulatorik abhängt. Damit ist jede Zahl
 * reproduzierbar und zitierbar — der eigentliche Grund, dieses Werkzeug quelloffen zu
 * bauen.
 */
export interface LegalBasis {
  readonly fundstelle: string;
  readonly quelle_url: string;
  readonly abgerufen_am: string;
}

export const basisOf = (record: Provenance): LegalBasis => ({
  fundstelle: record.fundstelle,
  quelle_url: record.quelle_url,
  abgerufen_am: record.abgerufen_am,
});
