/**
 * Gemeinschaftliche Gebäudeversorgung nach § 42b EnWG.
 *
 * Ein Liefermodell, kein Vergütungsmodell. Das Gesetz nennt keinen ct/kWh-Wert; die
 * Gegenleistung wird zwischen Anlagenbetreiber und teilnehmenden Letztverbrauchern nach
 * § 42b Absatz 2 Nummer 2 frei vereinbart. Der Mieterstromzuschlag ist nach Absatz 1
 * Satz 2 ausdrücklich **ausgeschlossen** — für den direkt gelieferten Strom gibt es
 * keine EEG-Zahlung.
 *
 * Deshalb passt die `RuleSet`-Struktur (Tarife, Degressionen, Anpassungen) hier nicht.
 * Der Datensatz trägt nur den rechtlichen Rahmen und die strukturellen Voraussetzungen,
 * die aus dem Gesetzestext folgen.
 */

import raw from '../data/enwg-42b.json' with { type: 'json' };
import {
  basisOf,
  type LegalBasis,
  loadSupplyFramework,
  type SupplyFramework,
} from './schema.ts';

export const ENWG_42B: SupplyFramework = loadSupplyFramework(raw);

export const enwg42bBasis = (): LegalBasis => basisOf(ENWG_42B);
