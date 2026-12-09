/**
 * Zentrale Regeln des Matura-Rechners.
 *
 * Alles, was sich mit einem neuen Reglement (z.B. MAR 2023) aendern koennte,
 * steht hier an EINER Stelle. Das Rechenmodul (calc.js) und die Oberflaeche
 * lesen nur aus diesem Objekt.
 */
export const RULES = Object.freeze({
  id: 'LU-MAR95',
  title: 'Kanton Luzern (MAR 1995)',

  /** Genuegende Note (Grenze fuer Plus-/Mangelpunkte). */
  passMark: 4,

  /** Pluspunkte muessen mindestens compensationFactor x Mangelpunkte betragen. */
  compensationFactor: 2,

  /** Hoechstens so viele Maturanoten duerfen unter passMark liegen. */
  maxBelowPassMark: 4,

  /** Notenskala. */
  gradeMin: 1,
  gradeMax: 6,

  /**
   * Faecherliste (Reihenfolge = Anzeige und Reihenfolge im Teilen-Link).
   * exam: true  -> Erfahrungsnote + schriftliche + muendliche Pruefung
   * exam: false -> nur Zeugnisnote
   * name: ausgeschriebener Name (optional, null = nur Kuerzel anzeigen)
   */
  subjects: Object.freeze([
    { id: 'DE', label: 'DE', name: 'Deutsch', exam: true },
    { id: 'FRIT', label: 'FR/IT', name: 'Französisch / Italienisch', exam: true },
    { id: 'MA', label: 'MA', name: 'Mathematik', exam: true },
    { id: 'SF', label: 'SF', name: 'Schwerpunktfach', exam: true },
    { id: 'EN', label: 'EN bzw. EF', name: 'Englisch bzw. Ergänzungsfach', exam: true },

    { id: 'PS', label: 'PS', name: 'Physik', exam: false },
    { id: 'GS', label: 'GS', name: 'Geschichte', exam: false },
    { id: 'GG', label: 'GG', name: 'Geografie', exam: false },
    { id: 'PH', label: 'PH', name: 'Philosophie', exam: false },
    { id: 'EF', label: 'EF bzw. EN', name: 'Ergänzungsfach bzw. Englisch', exam: false },
    { id: 'BI', label: 'BI', name: 'Biologie', exam: false },
    { id: 'CH', label: 'CH', name: 'Chemie', exam: false },
    { id: 'MUBG', label: 'MU/BG', name: 'Musik / Bildnerisches Gestalten', exam: false },
    { id: 'MAA', label: 'Maturaarbeit', name: null, exam: false },
  ].map(Object.freeze)),
});
