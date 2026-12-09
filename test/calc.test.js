import { test, eq, ok } from './harness.js';
import { RULES } from '../src/rules.js';
import {
  parseAverage, examGrade, judge, evaluate, whatDoINeed, worstCase, buildModel, absoluteWorstCase,
} from '../src/calc.js';
import { encodeShare, decodeShare, emptyRaw, rawToValues, hasAnyGrade } from '../src/share.js';

/* ---------------- Hilfsfunktionen ---------------- */

const H = (n) => (n == null ? null : Math.round(n * 2));
const ex = (e, s, m) => ({ e: H(e), s: H(s), m: H(m) });
const zz = (n) => ({ z: H(n) });
const EXAM_IDS = RULES.subjects.filter((s) => s.exam).map((s) => s.id);
const OTHER_IDS = RULES.subjects.filter((s) => !s.exam).map((s) => s.id);

function fall1() {
  return {
    DE: ex(4, 3.5, 4), FRIT: ex(3.5, 2.5, 2), MA: ex(4.5, 3, 3.5), SF: ex(5, 3.5, 4), EN: ex(4.5, 4, 4),
    PS: zz(4), GS: zz(5), GG: zz(4.5), PH: zz(4.5), EF: zz(4), BI: zz(4.5), CH: zz(4), MUBG: zz(4.5), MAA: zz(5),
  };
}
const gradeOf = (r, id) => r.subjects.find((s) => s.id === id).g / 2;

/** Unabhaengige Referenz der Maturanote (naechste halbe Note, Gleichstand Richtung Pruefung). */
function refGradeFromSum(E, sumNotes) {
  const E8 = E * 8, P8 = sumNotes * 4, F8 = (E8 + P8) / 2;
  const lower = Math.floor(F8 / 4) * 4;
  const upper = lower === F8 ? F8 : lower + 4;
  const dl = F8 - lower, du = upper - F8;
  if (dl < du) return lower / 8;
  if (du < dl) return upper / 8;
  return P8 > E8 ? upper / 8 : lower / 8;
}
/** Reproduzierbarer Zufall. */
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];

function randomBase(r) {
  const values = {};
  for (const id of EXAM_IDS) values[id] = { e: H(pick(r, [3, 3.5, 4, 4, 4.5, 4.5, 5, 5.5])), s: null, m: null };
  for (const id of OTHER_IDS) values[id] = { z: H(pick(r, [3, 3.5, 4, 4, 4.5, 4.5, 5, 5, 5.5, 6])) };
  return values;
}

/** Werte mit eingesetzten Pruefungsnoten (Noten als Zahlen). */
function withExams(values, examNotes) {
  const out = structuredClone(values);
  EXAM_IDS.forEach((id, i) => {
    out[id].s = H(examNotes[i][0]);
    out[id].m = H(examNotes[i][1]);
  });
  return out;
}
const passes = (values) => {
  const r = evaluate(values);
  ok(r.complete, 'Auswertung unvollstaendig');
  return r.result.passed;
};

/** Langsame Referenz: alle Tupel von Pruefungssummen S (4..24 je Fach). */
function bruteForceAbsolute(values) {
  const Es = EXAM_IDS.map((id) => values[id].e / 2);
  const others = OTHER_IDS.map((id) => values[id].z / 2);
  // Beitrag jedes Fachs je Summe S: [Pluspunkte, Mangelpunkte, unter 4?]
  const contrib = Es.map((E) => {
    const t = [];
    for (let S = 4; S <= 24; S++) {
      const g = refGradeFromSum(E, S / 2);
      t[S] = [Math.max(0, g - 4), Math.max(0, 4 - g), g < 4 ? 1 : 0];
    }
    return t;
  });
  let p0 = 0, m0 = 0, b0 = 0;
  for (const g of others) { if (g < 4) { m0 += 4 - g; b0++; } else p0 += g - 4; }

  // Alle 21^5 Tupel, voll ausgeschrieben (ohne Abkuerzungen)
  let best = Infinity, count = 0;
  for (let a = 4; a <= 24; a++) {
    const A = contrib[0][a];
    for (let b = 4; b <= 24; b++) {
      const B = contrib[1][b];
      for (let c = 4; c <= 24; c++) {
        const C = contrib[2][c];
        for (let d = 4; d <= 24; d++) {
          const D = contrib[3][d];
          for (let e = 4; e <= 24; e++) {
            const E = contrib[4][e];
            const plus = p0 + A[0] + B[0] + C[0] + D[0] + E[0];
            const minus = m0 + A[1] + B[1] + C[1] + D[1] + E[1];
            const below = b0 + A[2] + B[2] + C[2] + D[2] + E[2];
            if (!(plus >= 2 * minus && below <= 4)) continue;
            const sum = a + b + c + d + e;
            if (sum < best) { best = sum; count = 1; } else if (sum === best) count++;
          }
        }
      }
    }
  }
  return best === Infinity ? null : { sumH: best, count };
}

/* ---------------- Fall 1 - 4 ---------------- */

test('Fall 1: Maturanoten pro Pruefungsfach', () => {
  const r = evaluate(fall1());
  eq(gradeOf(r, 'DE'), 4);
  eq(gradeOf(r, 'FRIT'), 3);
  eq(gradeOf(r, 'MA'), 4);
  eq(gradeOf(r, 'SF'), 4.5);
  eq(gradeOf(r, 'EN'), 4);
  const en = r.subjects.find((s) => s.id === 'EN');
  eq(en.f8 / 8, 4.25, 'EN Fachschnitt');
  eq([en.tie, en.dir], [true, -1], 'EN Richtung Pruefung abgerundet');
});

test('Fall 1: Gesamt bestanden', () => {
  const r = evaluate(fall1());
  eq(r.complete, true);
  eq(r.result.minusH / 2, 1, 'Mangelpunkte');
  eq(r.result.plusH / 2, 4.5, 'Pluspunkte');
  eq(r.result.below, 1, 'Noten unter 4');
  eq(r.result.sumH / 2 / 14, 4.25, 'Schnitt');
  eq(r.result.passed, true);
  eq(r.result.reserveH / 2, 2.5, 'Reserve');
  eq(r.result.belowLeft, 3);
});

test('Fall 2: PS 3 und CH 3.5 -> gefaehrdet', () => {
  const v = fall1();
  v.PS = zz(3);
  v.CH = zz(3.5);
  const r = evaluate(v).result;
  eq(r.minusH / 2, 2.5, 'Mangelpunkte');
  eq(r.plusH / 2, 4.5, 'Pluspunkte');
  eq(r.compOk, false);
  eq(r.countOk, true);
  eq(r.passed, false);
});

test('Fall 3: Aufrunden Richtung Pruefung (4 / 4.5 / 4.5 -> 4.5)', () => {
  const g = examGrade(H(4), H(4.5) + H(4.5));
  eq(g.f8 / 8, 4.25);
  eq(g.g / 2, 4.5);
  eq([g.tie, g.dir], [true, 1]);
});

test('Fall 4: Rohschnitt runden', () => {
  eq(parseAverage('4.37').halves / 2, 4.5);
  eq(parseAverage('4.24').halves / 2, 4);
  eq(parseAverage('4.25').halves / 2, 4.5);
  eq(parseAverage('4.75').halves / 2, 5);
  eq(parseAverage('4.74').halves / 2, 4.5);
  eq(parseAverage('4,5').halves / 2, 4.5, 'Komma als Dezimaltrennzeichen');
  eq(parseAverage('4.2499999999999999').halves / 2, 4, 'viele Nachkommastellen');
  eq(parseAverage('1').halves / 2, 1);
  eq(parseAverage('6').halves / 2, 6);
  eq(parseAverage('5.75').halves / 2, 6);
});

test('Eingabe-Validierung', () => {
  eq(parseAverage('').empty, true);
  eq(parseAverage('   ').empty, true);
  eq(parseAverage('0.9').ok, false);
  eq(parseAverage('6.01').ok, false);
  eq(parseAverage('7').ok, false);
  eq(parseAverage('abc').ok, false);
  eq(parseAverage('-4').ok, false);
  eq(parseAverage('4.5.1').ok, false);
});

test('Normale Rundung des Fachschnitts (4.125 -> 4.0, 4.375 -> 4.5)', () => {
  // E 4, Pruefungsschnitt 4.25 -> Fachschnitt 4.125
  eq(examGrade(H(4), H(4) + H(4.5)).g / 2, 4);
  // E 4.5, Pruefungsschnitt 4.25 -> Fachschnitt 4.375
  eq(examGrade(H(4.5), H(4) + H(4.5)).g / 2, 4.5);
  // .75 mit Pruefung tiefer: E 5, P 4.5 -> 4.75 -> abrunden auf 4.5
  eq(examGrade(H(5), H(4.5) + H(4.5)).g / 2, 4.5);
});

test('examGrade stimmt mit Referenz ueberein und ist monoton in S', () => {
  for (let eH = 2; eH <= 12; eH++) {
    let prev = -1;
    for (let S = 4; S <= 24; S++) {
      const g = examGrade(eH, S).g / 2;
      eq(g, refGradeFromSum(eH / 2, S / 2), `E=${eH / 2} S=${S}`);
      ok(g >= prev, 'nicht monoton');
      prev = g;
    }
  }
});

test('Unvollstaendige Eingaben: fehlende Noten werden gezaehlt', () => {
  const v = fall1();
  v.MA = ex(4.5, null, null);
  v.PS = { z: null };
  const r = evaluate(v);
  eq(r.missing, 3);
  eq(r.complete, false);
  eq(r.result, null);
});

test('judge: zu viele Noten unter 4 trotz genuegender Kompensation', () => {
  const r = judge([7, 7, 7, 7, 7, 12, 12, 12, 12, 12, 12, 12, 12, 12]);
  eq(r.below, 5);
  eq(r.compOk, true);
  eq(r.countOk, false);
  eq(r.passed, false);
});

/* ---------------- Was brauche ich? ---------------- */

test('Was brauche ich: Gesamtschwelle und Fach-Minimum sind scharf', () => {
  const v = fall1();
  v.MA = ex(4.5, null, null);
  v.SF = ex(5, 3.5, null);
  const r = whatDoINeed(v);
  eq(r.status, 'ok');
  eq(r.freeSlots, 3);

  // Gesamt: alle offenen = x besteht, x - 0.5 nicht
  const x = r.uniform.minH / 2;
  const fill = (n) => { const w = structuredClone(v); w.MA.s = H(n); w.MA.m = H(n); w.SF.m = H(n); return w; };
  ok(passes(fill(x)), 'Schwelle besteht nicht');
  if (x > 1) ok(!passes(fill(x - 0.5)), 'Schwelle nicht scharf');

  // Pro Fach: andere offene Pruefungen = Erfahrungsnote
  for (const item of r.perSubject) {
    if (item.minS == null) continue;
    const w = structuredClone(v);
    if (item.id !== 'MA') { w.MA.s = w.MA.e; w.MA.m = w.MA.e; }
    if (item.id !== 'SF') w.SF.m = w.SF.e;
    w[item.id].s = item.split.s;
    w[item.id].m = item.split.m;
    ok(passes(w), `${item.id}: Minimum besteht nicht`);
    if (!item.always) {
      if (item.free === 1) w[item.id].m -= 1; else if (w[item.id].s > w[item.id].m) w[item.id].s -= 1; else w[item.id].m -= 1;
      ok(!passes(w), `${item.id}: Minimum nicht scharf`);
    }
  }
});

test('Was brauche ich: fehlende Grundnoten und keine offenen Pruefungen', () => {
  const v = fall1();
  v.GS = { z: null };
  eq(whatDoINeed(v).status, 'incomplete');
  eq(whatDoINeed(v).missingBase, ['GS']);
  eq(whatDoINeed(fall1()).status, 'noOpen');
});

/* ---------------- Worst Case (Fall 5) ---------------- */

function checkWorstCase(values, label) {
  const w = worstCase(values);
  if (w.status === 'never') {
    ok(!passes(withExams(values, EXAM_IDS.map(() => [6, 6]))), `${label}: 'never' aber 6en bestehen`);
    eq(bruteForceAbsolute(values), null, `${label}: Referenz findet Loesung`);
    return w;
  }
  if (w.status === 'always') {
    ok(passes(withExams(values, EXAM_IDS.map(() => [1, 1]))), `${label}: 'always' aber 1en bestehen nicht`);
    return w;
  }
  // 1. Einheitlich: x besteht, x - 0.5 nicht
  const x = w.uniform.minH / 2;
  ok(passes(withExams(values, EXAM_IDS.map(() => [x, x]))), `${label}: einheitlich ${x} besteht nicht`);
  ok(!passes(withExams(values, EXAM_IDS.map(() => [x - 0.5, x - 0.5]))), `${label}: einheitlich ${x - 0.5} besteht`);

  // 2. Pro Fach: Rest = Erfahrungsnote
  for (const item of w.perSubject) {
    const notes = EXAM_IDS.map((id) => [values[id].e / 2, values[id].e / 2]);
    const i = EXAM_IDS.indexOf(item.id);
    if (item.minS == null) {
      notes[i] = [6, 6];
      ok(!passes(withExams(values, notes)), `${label}/${item.id}: 'nie' aber 6/6 besteht`);
      continue;
    }
    notes[i] = [item.split.s / 2, item.split.m / 2];
    ok(passes(withExams(values, notes)), `${label}/${item.id}: Minimum besteht nicht`);
    if (item.minS > 4) {
      const S = item.minS - 1;
      notes[i] = [Math.ceil(S / 2) / 2, Math.floor(S / 2) / 2];
      ok(!passes(withExams(values, notes)), `${label}/${item.id}: Summe ${S} besteht noch`);
    }
  }

  // 3. Absolut: Beispiel besteht, Summe - 0.5 besteht nie (Referenz)
  const a = w.absolute;
  ok(passes(withExams(values, a.rows.map((r) => [r.s / 2, r.m / 2]))), `${label}: absolutes Beispiel besteht nicht`);
  return w;
}

test('Worst Case: Fall 1 (Pruefungsnoten ignoriert)', () => {
  const w = checkWorstCase(fall1(), 'Fall 1');
  eq(w.status, 'ok');
  const ref = bruteForceAbsolute(fall1());
  eq(w.absolute.totalH, ref.sumH, 'tiefste Summe');
  eq(w.absolute.combos, ref.count, 'Anzahl gleich schlechter Kombinationen');
  // Rangliste absteigend nach Spielraum
  for (let i = 1; i < w.ranking.length; i++) ok(w.ranking[i - 1].rankKey >= w.ranking[i].rankKey, 'Rangliste falsch sortiert');
});

test('Worst Case: "besteht in jedem Fall" und "nie bestanden"', () => {
  // Ohne eingetragene Pruefungen ist "immer bestanden" unmoeglich:
  // (6 + 1) / 2 = 3.5 -> fuenf Noten unter 4.
  const good = {};
  for (const id of EXAM_IDS) good[id] = ex(6, null, null);
  for (const id of OTHER_IDS) good[id] = zz(6);
  eq(checkWorstCase(good, 'gut').status, 'ok');
  // Mit eingetragenen Noten (nur EN offen) aber schon:
  for (const id of EXAM_IDS) good[id] = ex(6, 6, 6);
  good.EN = ex(6, null, null);
  const wg = worstCase(good, RULES, { useEntered: true });
  eq(wg.status, 'always');
  eq(wg.freeSlots, 2);
  ok(passes({ ...good, EN: ex(6, 1, 1) }), 'mit 1/1 in EN muss bestanden sein');

  const bad = fall1();
  ['PS', 'GS', 'GG', 'PH', 'BI'].forEach((id) => { bad[id] = zz(3.5); });
  const w = checkWorstCase(bad, 'schlecht');
  eq(w.status, 'never');
  ok(w.belowEvenAtMax.length >= 5, 'Ursache (Noten unter 4) fehlt');
  eq(w.extremes.atMax.countOk, false);
});

test('Worst Case: Zufallsfaelle gegen Brute-Force-Referenz', () => {
  const r = rng(20261209);
  let checked = 0, tries = 0;
  while (checked < 6 && tries < 500) {
    tries++;
    const values = randomBase(r);
    const w = checkWorstCase(values, `Zufall ${tries}`);
    if (w.status !== 'ok') continue;
    const ref = bruteForceAbsolute(values);
    eq(w.absolute.totalH, ref.sumH, `Zufall ${tries}: tiefste Summe`);
    eq(w.absolute.combos, ref.count, `Zufall ${tries}: Anzahl Kombinationen`);
    checked++;
  }
  eq(checked, 6, 'zu wenige interessante Zufallsfaelle');
});

test('Worst Case mit eingetragenen Noten: Referenz ueber einzelne Noten', () => {
  const r = rng(42);
  const notes = [];
  for (let h = 2; h <= 12; h++) notes.push(h / 2);
  let checked = 0, tries = 0;
  while (checked < 4 && tries < 500) {
    tries++;
    const values = randomBase(r);
    // DE, FR/IT, MA fix eingetragen; SF und EN offen
    for (const id of ['DE', 'FRIT', 'MA']) { values[id].s = H(pick(r, notes)); values[id].m = H(pick(r, notes)); }
    const w = worstCase(values, RULES, { useEntered: true });
    if (w.status !== 'ok') continue;

    // Referenz: alle 11^4 Einzelnoten fuer SF (s,m) und EN (s,m)
    let best = Infinity;
    for (const a of notes) for (const b of notes) for (const c of notes) for (const d of notes) {
      if (a + b + c + d >= best) continue;
      const vv = structuredClone(values);
      vv.SF.s = H(a); vv.SF.m = H(b); vv.EN.s = H(c); vv.EN.m = H(d);
      if (passes(vv)) best = a + b + c + d;
    }
    eq(w.absolute.costH / 2, best, `Fall ${tries}: tiefste Summe der offenen Noten`);
    // naechstkleinere Summe besteht nie
    const model = buildModel(values, RULES, { useEntered: true });
    eq(absoluteWorstCase(model).costH, w.absolute.costH);
    // eingetragene Noten bleiben fix
    for (const id of ['DE', 'FRIT', 'MA']) {
      const row = w.absolute.rows.find((x) => x.id === id);
      eq([row.s, row.m], [values[id].s, values[id].m], `${id} fix`);
    }
    checked++;
  }
  eq(checked, 4, 'zu wenige interessante Zufallsfaelle');
});

/* ---------------- Teilen ---------------- */

test('Teilen-Link: Hin- und Rueckweg, ohne Name', () => {
  const raw = emptyRaw();
  raw.DE = { e: '4.37', s: 7, m: 8 };
  raw.PS = { z: '5' };
  raw.MAA = { z: '4,5' };
  const hash = encodeShare(raw);
  ok(!/name/i.test(hash), 'Name im Link');
  const back = decodeShare('#' + hash);
  eq(back.DE, { e: '4.37', s: 7, m: 8 });
  eq(back.PS, { z: '5' });
  eq(back.MAA, { z: '4.5' });
  eq(back.FRIT, { e: '', s: null, m: null });
  eq(rawToValues(back).DE, { e: 9, s: 7, m: 8 });
});

test('Teilen-Link: ungueltige Werte werden verworfen', () => {
  eq(decodeShare('#foo'), null);
  eq(decodeShare(''), null);
  eq(decodeShare('#n1=%E0%A4%A'), null);
  const back = decodeShare('#n1=9,7,3.5,4,0.5,6.5');
  eq(back.DE, { e: '', s: null, m: 7 });
  eq(back.FRIT, { e: '4', s: null, m: null });
  eq(hasAnyGrade(back), true);
  eq(hasAnyGrade(emptyRaw()), false);
});
