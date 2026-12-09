/**
 * Rechenlogik des Matura-Rechners (ohne DOM, testbar mit Node und im Browser).
 *
 * Ganzzahl-Einheiten, damit nie ein Gleitkommafehler die Rundung verfaelscht:
 *   H  = "Halbe"   : Note * 2   (4.5 -> 9)
 *   S  = Pruefungssumme in Halben: schriftlich(H) + muendlich(H)
 *        Pruefungsschnitt = S / 4
 *   F8 = Fachschnitt in Achteln: (Erfahrungsnote + Pruefungsschnitt) / 2 * 8
 *        = 2 * eH + S
 *
 * Eingabeformat "values" (nach Fach-id):
 *   Pruefungsfach:      { e: H|null, s: H|null, m: H|null }
 *   Fach ohne Pruefung: { z: H|null }
 */
import { RULES } from './rules.js';

const FRAC_DIGITS = 10;
const SCALE = 10 ** FRAC_DIGITS;

/* ------------------------------------------------------------------ */
/* Eingabe                                                             */
/* ------------------------------------------------------------------ */

/**
 * Liest einen Notenschnitt (z.B. "4.37", "4,5", "5") exakt als Dezimalzahl
 * und rundet auf die naechste halbe Note (x.25 und x.75 werden aufgerundet).
 * @returns {{empty:true}|{ok:true,halves:number}|{ok:false,error:string}}
 */
export function parseAverage(input, rules = RULES) {
  const str = String(input ?? '').trim().replace(',', '.');
  if (str === '') return { empty: true };
  const m = /^(\d{1,2})(?:\.(\d*))?$/.exec(str) || /^()\.(\d+)$/.exec(str);
  if (!m) return { ok: false, error: 'Bitte eine Zahl eingeben, z.B. 4.5' };
  const intPart = Number(m[1] || '0');
  // Nachkommastellen abschneiden (nie ueber eine .25/.75-Grenze hinweg, da
  // diese mit 2 Stellen exakt darstellbar sind) und als Ganzzahl skalieren.
  const frac = Number(((m[2] || '') + '0'.repeat(FRAC_DIGITS)).slice(0, FRAC_DIGITS));
  const scaled = intPart * SCALE + frac; // Note * 10^10, exakt
  if (scaled < rules.gradeMin * SCALE || scaled > rules.gradeMax * SCALE) {
    return { ok: false, error: `Nur Noten von ${rules.gradeMin} bis ${rules.gradeMax}` };
  }
  // floor(2 * Note + 0.5) mit reiner Ganzzahl-Arithmetik
  const num = 2 * scaled + SCALE / 2;
  const halves = (num - (num % SCALE)) / SCALE;
  return { ok: true, halves };
}

/** Prueft, ob h eine gueltige halbe Note (in Halben) ist. */
export function isValidHalves(h, rules = RULES) {
  return Number.isInteger(h) && h >= rules.gradeMin * 2 && h <= rules.gradeMax * 2;
}

/** Alle moeglichen Pruefungsnoten in Halben (1, 1.5, ... 6 -> 2..12). */
export function examGradeOptions(rules = RULES) {
  const out = [];
  for (let h = rules.gradeMin * 2; h <= rules.gradeMax * 2; h++) out.push(h);
  return out;
}

/* ------------------------------------------------------------------ */
/* Kernformeln                                                         */
/* ------------------------------------------------------------------ */

/**
 * Maturanote eines Pruefungsfachs.
 * @param {number} eH gerundete Erfahrungsnote in Halben
 * @param {number} S  schriftlich + muendlich in Halben
 * @returns {{g:number, f8:number, tie:boolean, dir:-1|0|1}}
 *   g = Maturanote in Halben, f8 = Fachschnitt in Achteln,
 *   tie = Fachschnitt endet auf .25/.75, dir = Rundungsrichtung bei tie
 */
export function examGrade(eH, S) {
  const f8 = 2 * eH + S;
  const base = Math.floor(f8 / 4); // in Halben
  const rem = f8 - base * 4; // 0..3 (Achtel ueber der halben Note)
  if (rem === 0 || rem === 1) return { g: base, f8, tie: false, dir: 0 };
  if (rem === 3) return { g: base + 1, f8, tie: false, dir: 0 };
  // rem === 2: genau .25 / .75 -> Richtung Pruefung runden
  // Pruefungsschnitt (S/4) > Erfahrungsnote (eH/2)  <=>  S > 2*eH
  if (S > 2 * eH) return { g: base + 1, f8, tie: true, dir: 1 };
  return { g: base, f8, tie: true, dir: -1 };
}

/**
 * Gesamtauswertung ueber Maturanoten (in Halben).
 * Alle Punktwerte ebenfalls in Halben.
 */
export function judge(gradesH, rules = RULES) {
  const pm = rules.passMark * 2;
  let plusH = 0, minusH = 0, below = 0, sumH = 0;
  for (const g of gradesH) {
    sumH += g;
    if (g < pm) { minusH += pm - g; below++; } else plusH += g - pm;
  }
  const compOk = plusH >= rules.compensationFactor * minusH;
  const countOk = below <= rules.maxBelowPassMark;
  return {
    plusH,
    minusH,
    below,
    sumH,
    count: gradesH.length,
    compOk,
    countOk,
    passed: compOk && countOk,
    /** Pluspunkte minus benoetigte Pluspunkte (in Halben, kann negativ sein). */
    reserveH: plusH - rules.compensationFactor * minusH,
    /** Wie viele Noten unter 4 noch erlaubt waeren (negativ = zu viele). */
    belowLeft: rules.maxBelowPassMark - below,
  };
}

/* ------------------------------------------------------------------ */
/* Auswertung der eingegebenen Noten                                    */
/* ------------------------------------------------------------------ */

const examSubjects = (rules) => rules.subjects.filter((s) => s.exam);
const otherSubjects = (rules) => rules.subjects.filter((s) => !s.exam);
const v = (values, id) => values?.[id] ?? {};

/** Wertet alle Eingaben aus (live-Anzeige). */
export function evaluate(values, rules = RULES) {
  let missing = 0;
  const subjects = rules.subjects.map((subj) => {
    const x = v(values, subj.id);
    if (subj.exam) {
      const eH = x.e ?? null, s = x.s ?? null, m = x.m ?? null;
      missing += (eH == null) + (s == null) + (m == null);
      const out = { id: subj.id, exam: true, eH, s, m, S: null, g: null };
      if (s != null && m != null) out.S = s + m;
      if (eH != null && out.S != null) Object.assign(out, examGrade(eH, out.S));
      return out;
    }
    const z = x.z ?? null;
    if (z == null) missing++;
    return { id: subj.id, exam: false, z, g: z };
  });
  const pm = rules.passMark * 2;
  for (const s of subjects) s.pointsH = s.g == null ? null : s.g - pm;
  const complete = missing === 0;
  return {
    subjects,
    missing,
    complete,
    result: complete ? judge(subjects.map((s) => s.g), rules) : null,
  };
}

/* ------------------------------------------------------------------ */
/* Modell fuer Szenarien (Was brauche ich? / Worst Case)                */
/* ------------------------------------------------------------------ */

/**
 * Baut das Szenario-Modell. Erfordert alle Erfahrungs- und Zeugnisnoten.
 * useEntered = true: eingetragene Pruefungsnoten bleiben fix,
 *              false: alle Pruefungsnoten werden variiert.
 */
export function buildModel(values, rules = RULES, { useEntered = true } = {}) {
  const missingBase = [];
  const exams = examSubjects(rules).map((subj) => {
    const x = v(values, subj.id);
    if (x.e == null) missingBase.push(subj.id);
    const s = useEntered ? x.s ?? null : null;
    const m = useEntered ? x.m ?? null : null;
    return {
      id: subj.id,
      eH: x.e ?? null,
      s,
      m,
      fixed: (s ?? 0) + (m ?? 0),
      free: (s == null) + (m == null),
    };
  });
  const others = otherSubjects(rules).map((subj) => {
    const z = v(values, subj.id).z ?? null;
    if (z == null) missingBase.push(subj.id);
    return { id: subj.id, g: z };
  });
  return { exams, others, missingBase, rules, freeSlots: exams.reduce((a, e) => a + e.free, 0) };
}

/** Kleinste / groesste moegliche Pruefungssumme eines Fachs im Modell. */
const minS = (ex, rules) => ex.fixed + ex.free * rules.gradeMin * 2;
const maxS = (ex, rules) => ex.fixed + ex.free * rules.gradeMax * 2;

/** Bewertet ein Tupel von Pruefungssummen (eine pro Pruefungsfach). */
export function judgeS(model, Ss) {
  const grades = model.exams.map((ex, i) => examGrade(ex.eH, Ss[i]).g);
  for (const o of model.others) grades.push(o.g);
  return judge(grades, model.rules);
}

/** Alle offenen Pruefungen bekommen die Note xH. */
const uniformS = (model, xH) => model.exams.map((ex) => ex.fixed + ex.free * xH);

/** Offene Pruefungen bekommen die Erfahrungsnote. */
const normalS = (model) => model.exams.map((ex) => ex.fixed + ex.free * ex.eH);

/** Beispiel-Aufteilung einer Pruefungssumme S auf schriftlich/muendlich. */
export function splitS(ex, S) {
  if (ex.free === 0) return { s: ex.s, m: ex.m };
  if (ex.free === 1) {
    const rest = S - ex.fixed;
    return ex.s == null ? { s: rest, m: ex.m } : { s: ex.s, m: rest };
  }
  return { s: Math.ceil(S / 2), m: Math.floor(S / 2) };
}

/** Tiefste einheitliche Note fuer alle offenen Pruefungen. */
function uniformThreshold(model) {
  const { rules } = model;
  const lo = rules.gradeMin * 2, hi = rules.gradeMax * 2;
  for (let x = lo; x <= hi; x++) {
    if (judgeS(model, uniformS(model, x)).passed) {
      return {
        minH: x,
        always: x === lo,
        judge: judgeS(model, uniformS(model, x)),
        below: x > lo ? { xH: x - 1, judge: judgeS(model, uniformS(model, x - 1)) } : null,
      };
    }
  }
  return { minH: null, never: true, judge: judgeS(model, uniformS(model, hi)) };
}

/**
 * Tiefste Pruefungssumme fuer Fach i, waehrend die anderen Faecher die
 * Summen aus baseSs haben.
 */
function minSForSubject(model, i, baseSs) {
  const ex = model.exams[i];
  const Ss = baseSs.slice();
  const lo = minS(ex, model.rules), hi = maxS(ex, model.rules);
  for (let S = lo; S <= hi; S++) {
    Ss[i] = S;
    if (judgeS(model, Ss).passed) return { S, always: S === lo };
  }
  return { S: null, never: true };
}

/* ------------------------------------------------------------------ */
/* "Was brauche ich?"                                                  */
/* ------------------------------------------------------------------ */

/**
 * Fuer noch leere Pruefungsnoten: was braucht man mindestens?
 * Annahme pro Fach: andere offene Pruefungen = Erfahrungsnote.
 */
export function whatDoINeed(values, rules = RULES) {
  const model = buildModel(values, rules, { useEntered: true });
  if (model.missingBase.length) return { status: 'incomplete', missingBase: model.missingBase };
  if (model.freeSlots === 0) return { status: 'noOpen' };

  const uniform = uniformThreshold(model);
  const base = normalS(model);
  const openSubjects = model.exams.filter((e) => e.free > 0).length;
  const perSubject = [];
  model.exams.forEach((ex, i) => {
    if (ex.free === 0) return;
    const r = minSForSubject(model, i, base);
    const item = {
      id: ex.id,
      eH: ex.eH,
      free: ex.free,
      s: ex.s,
      m: ex.m,
      othersAssumed: openSubjects > 1,
      minS: r.S,
      always: !!r.always,
      never: !!r.never,
    };
    if (r.S != null) {
      item.split = splitS(ex, r.S);
      item.grade = examGrade(ex.eH, r.S);
      if (ex.free === 1) item.minOpenH = r.S - ex.fixed;
    }
    perSubject.push(item);
  });
  return { status: 'ok', freeSlots: model.freeSlots, uniform, perSubject };
}

/* ------------------------------------------------------------------ */
/* Worst Case                                                          */
/* ------------------------------------------------------------------ */

/**
 * Absoluter Worst Case: Kombination mit der tiefsten Summe der offenen
 * Pruefungsnoten, bei der man noch besteht.
 *
 * Da nur S = schriftlich + muendlich zaehlt und die Maturanote monoton in S
 * ist, genuegt es, pro Fach fuer jede erreichbare Maturanote die kleinste
 * Summe S zu kennen und ueber diese (wenigen) Kombinationen zu suchen.
 */
export function absoluteWorstCase(model) {
  const { rules } = model;
  const options = model.exams.map((ex) => {
    const byGrade = new Map();
    for (let S = minS(ex, rules); S <= maxS(ex, rules); S++) {
      const { g } = examGrade(ex.eH, S);
      if (!byGrade.has(g)) byGrade.set(g, S);
    }
    return [...byGrade.values()]; // aufsteigend nach S
  });

  const n = options.length;
  const idx = new Array(n).fill(0);
  const Ss = new Array(n);
  let best = null, bestCost = Infinity, bestBalance = Infinity, count = 0;
  const fixedSum = model.exams.reduce((a, e) => a + e.fixed, 0);

  // Odometer ueber alle Kombinationen (<= ca. 6^5)
  for (;;) {
    let total = 0, sq = 0;
    for (let i = 0; i < n; i++) {
      Ss[i] = options[i][idx[i]];
      total += Ss[i];
      sq += Ss[i] * Ss[i];
    }
    const cost = total - fixedSum;
    if (cost <= bestCost && judgeS(model, Ss).passed) {
      if (cost < bestCost) {
        bestCost = cost; best = Ss.slice(); bestBalance = sq; count = 1;
      } else {
        count++;
        // bei Gleichstand: ausgeglichenste Kombination als Beispiel
        if (sq < bestBalance) { best = Ss.slice(); bestBalance = sq; }
      }
    }
    let k = 0;
    while (k < n && ++idx[k] >= options[k].length) { idx[k] = 0; k++; }
    if (k === n) break;
  }

  if (!best) return null;
  return {
    costH: bestCost, // Summe der offenen Pruefungsnoten (in Halben)
    totalH: best.reduce((a, b) => a + b, 0), // Summe aller Pruefungsnoten (in Halben)
    Ss: best,
    combos: count,
    judge: judgeS(model, best),
    rows: model.exams.map((ex, i) => ({
      id: ex.id,
      eH: ex.eH,
      S: best[i],
      free: ex.free,
      ...splitS(ex, best[i]),
      ...examGrade(ex.eH, best[i]),
    })),
  };
}

/**
 * Worst-Case-Analyse.
 * @param {object} opts.useEntered eingetragene Pruefungsnoten fix lassen
 */
export function worstCase(values, rules = RULES, { useEntered = false } = {}) {
  const model = buildModel(values, rules, { useEntered });
  if (model.missingBase.length) return { status: 'incomplete', missingBase: model.missingBase };
  if (model.freeSlots === 0) return { status: 'noFree' };

  const lo = rules.gradeMin * 2, hi = rules.gradeMax * 2;
  const atMin = judgeS(model, uniformS(model, lo));
  const atMax = judgeS(model, uniformS(model, hi));
  const extremes = { atMin, atMax };

  if (!atMax.passed) {
    // Auch mit lauter 6en nicht bestanden: Ursachen sammeln
    const fixedBelow = [];
    model.others.forEach((o) => { if (o.g < rules.passMark * 2) fixedBelow.push({ id: o.id, g: o.g }); });
    model.exams.forEach((ex, i) => {
      const g = examGrade(ex.eH, uniformS(model, hi)[i]).g;
      if (g < rules.passMark * 2) fixedBelow.push({ id: ex.id, g });
    });
    return { status: 'never', freeSlots: model.freeSlots, extremes, belowEvenAtMax: fixedBelow };
  }

  const uniform = uniformThreshold(model);
  const base = normalS(model);
  const normalPasses = judgeS(model, base).passed;
  const perSubject = [];
  model.exams.forEach((ex, i) => {
    if (ex.free === 0) return;
    const r = minSForSubject(model, i, base);
    const item = { id: ex.id, eH: ex.eH, free: ex.free, s: ex.s, m: ex.m, minS: r.S, always: !!r.always, never: !!r.never };
    if (r.S != null) {
      item.split = splitS(ex, r.S);
      item.grade = examGrade(ex.eH, r.S);
      // Spielraum in Vierteln: Erfahrungsnote - tiefster Pruefungsschnitt
      item.marginQ = 2 * ex.eH - r.S;
    }
    perSubject.push(item);
  });
  // Rangliste: "sogar 1/1 geht" = unbegrenzter Spielraum, "nie" = keiner.
  // Sortierschluessel als rankKey, damit die UI Gleichstaende erkennt.
  for (const it of perSubject) {
    it.rankKey = it.always ? Infinity : it.never ? -Infinity : it.marginQ;
  }
  const ranking = perSubject.slice().sort((a, b) => {
    if (a.rankKey === b.rankKey) return 0;
    return b.rankKey > a.rankKey ? 1 : -1;
  });

  return {
    status: atMin.passed ? 'always' : 'ok',
    freeSlots: model.freeSlots,
    extremes,
    uniform,
    normalPasses,
    perSubject,
    ranking,
    absolute: atMin.passed ? null : absoluteWorstCase(model),
  };
}
