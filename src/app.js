/**
 * Oberflaeche des Matura-Rechners. Die gesamte Rechenlogik liegt in calc.js,
 * die Regeln in rules.js.
 */
import { RULES } from './rules.js';
import { parseAverage, evaluate, whatDoINeed, worstCase, examGradeOptions, isValidHalves } from './calc.js';
import { emptyRaw, rawToValues, encodeShare, decodeShare, hasAnyGrade, sameRaw } from './share.js';

const STORAGE_KEY = 'matura-rechner:v1';
const TABS = ['noten', 'brauche', 'worst'];
const PM = RULES.passMark * 2;
const SUBJ = Object.fromEntries(RULES.subjects.map((s) => [s.id, s]));
const EXAMS = RULES.subjects.filter((s) => s.exam);
const OTHERS = RULES.subjects.filter((s) => !s.exam);

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/* ------------------------------------------------------------------ */
/* Formatierung                                                         */
/* ------------------------------------------------------------------ */

function num(x, minOneDecimal) {
  let s = (Math.round(x * 1000) / 1000).toFixed(3).replace(/0+$/, '');
  if (s.endsWith('.')) s = s.slice(0, -1);
  if (minOneDecimal && !s.includes('.')) s += '.0';
  return s;
}
/** Note aus Halben, z.B. 9 -> "4.5", 8 -> "4.0" */
const fG = (h) => num(h / 2, true);
/** Note aus Halben, kurz: 8 -> "4" */
const fGs = (h) => num(h / 2, false);
/** Pruefungsschnitt aus S (Halbe-Summe) */
const fP = (S) => num(S / 4, true);
/** Fachschnitt aus Achteln */
const fF = (f8) => num(f8 / 8, true);
/** Punkte aus Halben */
const fPts = (h) => num(h / 2, false);
const signed = (h) => (h > 0 ? `+${fPts(h)}` : h < 0 ? `−${fPts(-h)}` : '±0');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const label = (id) => esc(SUBJ[id].label);
const plural = (n, one, many) => (n === 1 ? one : many);
const gradeClass = (h) => (h == null ? '' : h < PM ? 'is-bad' : h > PM ? 'is-good' : 'is-neutral');

/* ------------------------------------------------------------------ */
/* Zustand + Speicher                                                   */
/* ------------------------------------------------------------------ */

function defaultState() {
  return { name: '', raw: emptyRaw(), useEntered: false, tab: 'noten' };
}

function normalizeState(s) {
  const st = defaultState();
  if (typeof s?.name === 'string') st.name = s.name.slice(0, 60);
  st.useEntered = !!s?.useEntered;
  if (TABS.includes(s?.tab)) st.tab = s.tab;
  for (const subj of RULES.subjects) {
    const r = s?.raw?.[subj.id] ?? {};
    if (subj.exam) {
      st.raw[subj.id] = {
        e: typeof r.e === 'string' ? r.e.slice(0, 12) : '',
        s: isValidHalves(r.s) ? r.s : null,
        m: isValidHalves(r.m) ? r.m : null,
      };
    } else {
      st.raw[subj.id] = { z: typeof r.z === 'string' ? r.z.slice(0, 12) : '' };
    }
  }
  return st;
}

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (s && s.v === 1) return normalizeState(s);
  } catch { /* privater Modus o.ae. */ }
  return defaultState();
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, ...state }));
  } catch { /* Speicher voll / gesperrt: App funktioniert trotzdem */ }
}

let state = loadState();

/* ------------------------------------------------------------------ */
/* Aufbau der Eingabefelder (einmalig)                                  */
/* ------------------------------------------------------------------ */

const GRADE_OPTIONS = examGradeOptions();

function subjectTitle(subj) {
  return `<span class="abbr">${esc(subj.label)}</span>${subj.name ? ` <span class="subj-name">${esc(subj.name)}</span>` : ''}`;
}

function stepperHtml(subj, kind) {
  const id = `${subj.id}-${kind}`;
  const word = kind === 's' ? 'schriftlich' : 'mündlich';
  const opts = GRADE_OPTIONS.map((h) => `<option value="${h}">${fGs(h)}</option>`).join('');
  return `
    <div class="exam-field">
      <label class="field-label" for="${id}">${word}</label>
      <div class="stepper" data-id="${subj.id}" data-kind="${kind}">
        <button type="button" class="step" data-step="-1" aria-label="${esc(subj.label)} ${word}: eine halbe Note tiefer">−</button>
        <select id="${id}" class="grade-select" data-id="${subj.id}" data-kind="${kind}">
          <option value="">–</option>${opts}
        </select>
        <button type="button" class="step" data-step="1" aria-label="${esc(subj.label)} ${word}: eine halbe Note höher">+</button>
      </div>
    </div>`;
}

function avgInputHtml(subj, kind, labelText) {
  const id = `${subj.id}-${kind}`;
  return `
    <div class="avg-field">
      <label class="field-label" for="${id}">${labelText}</label>
      <div class="avg-input">
        <input id="${id}" class="text-input avg" type="text" inputmode="decimal" autocomplete="off"
               maxlength="12" placeholder="z.B. 4.5" data-id="${subj.id}" data-kind="${kind}"
               aria-describedby="${id}-err ${id}-round">
        <span class="rounded" id="${id}-round" aria-live="off"></span>
      </div>
      <p class="field-error" id="${id}-err"></p>
    </div>`;
}

function buildInputs() {
  $('#exam-list').innerHTML = EXAMS.map((subj) => `
    <article class="card subject-card" data-subject="${subj.id}" aria-labelledby="${subj.id}-title">
      <header class="subject-head">
        <h3 id="${subj.id}-title" class="subject-title">${subjectTitle(subj)}</h3>
        <div class="grade-badge" data-out="badge" aria-label="Maturanote">–</div>
      </header>
      ${avgInputHtml(subj, 'e', 'Erfahrungsnote')}
      <div class="exam-row">
        ${stepperHtml(subj, 's')}
        ${stepperHtml(subj, 'm')}
      </div>
      <dl class="derived">
        <div><dt>Prüfungsschnitt</dt><dd data-out="p">–</dd></div>
        <div><dt>Fachschnitt</dt><dd data-out="f">–</dd></div>
        <div><dt>Punkte</dt><dd data-out="pts">–</dd></div>
      </dl>
      <div data-out="round"></div>
    </article>`).join('');

  $('#other-list').innerHTML = OTHERS.map((subj) => `
    <div class="other-row" data-subject="${subj.id}">
      <div class="other-title">${subjectTitle(subj)}</div>
      ${avgInputHtml(subj, 'z', `Zeugnisnote ${esc(subj.label)}`)}
      <div class="other-out">
        <span class="pts" data-out="pts"></span>
      </div>
    </div>`).join('');
}

/** Schreibt den Zustand in die Eingabefelder (beim Start / nach Import / Reset). */
function fillInputs() {
  $('#name-input').value = state.name;
  for (const subj of RULES.subjects) {
    const r = state.raw[subj.id];
    if (subj.exam) {
      $(`#${subj.id}-e`).value = r.e;
      $(`#${subj.id}-s`).value = r.s ?? '';
      $(`#${subj.id}-m`).value = r.m ?? '';
    } else {
      $(`#${subj.id}-z`).value = r.z;
    }
  }
  $('#use-entered').checked = state.useEntered;
}

/* ------------------------------------------------------------------ */
/* Darstellung                                                         */
/* ------------------------------------------------------------------ */

function renderAvgField(id, kind, rawStr) {
  const input = $(`#${id}-${kind}`);
  const err = $(`#${id}-${kind}-err`);
  const out = $(`#${id}-${kind}-round`);
  const p = parseAverage(rawStr);
  if (p.empty) {
    input.removeAttribute('aria-invalid');
    err.textContent = '';
    out.textContent = '';
    out.className = 'rounded';
  } else if (!p.ok) {
    input.setAttribute('aria-invalid', 'true');
    err.textContent = p.error;
    out.textContent = '';
    out.className = 'rounded';
  } else {
    input.removeAttribute('aria-invalid');
    err.textContent = '';
    out.textContent = `→ ${fG(p.halves)}`;
    out.className = `rounded ${gradeClass(p.halves)}`;
    out.title = 'Auf die nächste halbe Note gerundet (x.25 und x.75 werden aufgerundet)';
  }
}

function roundInfoHtml(s) {
  if (!s.tie) return '';
  const up = s.dir > 0;
  const lower = fG(Math.floor(s.f8 / 4)), upper = fG(Math.floor(s.f8 / 4) + 1);
  return `
    <details class="round-info">
      <summary><span aria-hidden="true">${up ? '↑' : '↓'}</span> ${fF(s.f8)} wurde ${up ? 'aufgerundet' : 'abgerundet'} – warum?</summary>
      <p>Der Fachschnitt ${fF(s.f8)} liegt genau zwischen ${lower} und ${upper}. In diesem Fall wird
      <strong>in Richtung Maturaprüfung</strong> gerundet: Dein Prüfungsschnitt (${fP(s.S)}) ist
      ${up ? 'höher' : 'tiefer'} als die Erfahrungsnote (${fG(s.eH)}), also wird
      ${up ? `auf ${upper} aufgerundet` : `auf ${lower} abgerundet`}.</p>
    </details>`;
}

function renderSubjects(ev) {
  for (const s of ev.subjects) {
    const row = $(`[data-subject="${s.id}"]`);
    const r = state.raw[s.id];
    if (s.exam) {
      renderAvgField(s.id, 'e', r.e);
      const badge = $('[data-out="badge"]', row);
      badge.textContent = s.g == null ? '–' : fG(s.g);
      badge.className = `grade-badge ${gradeClass(s.g)}`;
      badge.setAttribute('aria-label', s.g == null ? 'Maturanote noch offen' : `Maturanote ${fG(s.g)}`);
      $('[data-out="p"]', row).textContent = s.S == null ? '–' : fP(s.S);
      $('[data-out="f"]', row).textContent = s.f8 == null ? '–' : fF(s.f8);
      const pts = $('[data-out="pts"]', row);
      pts.textContent = s.pointsH == null ? '–' : signed(s.pointsH);
      pts.className = gradeClass(s.g);
      $('[data-out="round"]', row).innerHTML = s.g == null ? '' : roundInfoHtml(s);
    } else {
      renderAvgField(s.id, 'z', r.z);
      const pts = $('[data-out="pts"]', row);
      pts.textContent = s.pointsH == null ? '' : signed(s.pointsH);
      pts.className = `pts ${gradeClass(s.g)}`;
    }
  }
}

function reserveText(h) {
  // Halbe -> "1.5 Pluspunkte" / "1 Pluspunkt"
  return `${fPts(h)} ${h === 2 ? 'Pluspunkt' : 'Pluspunkte'}`;
}

function verdictReason(j) {
  if (j.passed) return '';
  if (!j.compOk && !j.countOk) return 'Kompensation nicht erfüllt <em>und</em> zu viele Noten unter 4.';
  if (!j.compOk) return `Kompensation nicht erfüllt: Du hast ${fPts(j.plusH)} Pluspunkte, brauchst aber ${fPts(RULES.compensationFactor * j.minusH)} (${RULES.compensationFactor} × ${fPts(j.minusH)} Mangelpunkte).`;
  return `Zu viele Noten unter 4: ${j.below} statt höchstens ${RULES.maxBelowPassMark}.`;
}

function statsHtml(j) {
  return `
    <dl class="stats">
      <div><dt>Pluspunkte</dt><dd>${fPts(j.plusH)}</dd></div>
      <div><dt>Mangelpunkte</dt><dd>${fPts(j.minusH)}</dd></div>
      <div><dt>Noten unter 4</dt><dd>${j.below} <span class="muted">/ max. ${RULES.maxBelowPassMark}</span></dd></div>
      <div><dt>Durchschnitt</dt><dd>${num(j.sumH / 2 / j.count, true)}</dd></div>
    </dl>`;
}

function renderResult(ev) {
  const card = $('#result-card');
  const bar = $('#status-bar');
  const who = state.name.trim() ? `<p class="result-for">Resultat für ${esc(state.name.trim())}</p>` : '';
  if (!ev.complete) {
    const n = ev.missing;
    const total = RULES.subjects.reduce((a, s) => a + (s.exam ? 3 : 1), 0);
    const pct = Math.round(((total - n) / total) * 100);
    const need = whatDoINeed(rawToValues(state.raw));
    card.className = 'card result-card is-pending';
    card.innerHTML = `${who}
      <p class="verdict">Noch ${n} ${plural(n, 'Note fehlt', 'Noten fehlen')}</p>
      <div class="progress" role="progressbar" aria-label="Eingegebene Noten" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${total - n}"><span style="width:${pct}%"></span></div>
      <p class="muted">${total - n} von ${total} Noten eingegeben.</p>
      ${need.status === 'ok' ? `<p>Dir fehlen nur noch Prüfungsnoten. <button type="button" class="link-btn" data-goto="brauche">Was brauchst du darin mindestens?</button></p>` : ''}`;
    bar.className = 'status-bar is-pending';
    bar.innerHTML = `<span>Noch ${n} ${plural(n, 'Note fehlt', 'Noten fehlen')}</span><span class="status-more">Details</span>`;
    return;
  }
  const j = ev.result;
  const ok = j.passed;
  card.className = `card result-card ${ok ? 'is-ok' : 'is-bad'}`;
  const reserve = j.reserveH >= 0 ? `Reserve: <strong>${reserveText(j.reserveH)}</strong>` : (-j.reserveH === 2 ? 'Es fehlt <strong>1 Pluspunkt</strong>' : `Es fehlen <strong>${fPts(-j.reserveH)} Pluspunkte</strong>`);
  const belowTxt = j.belowLeft > 0
    ? `Noch <strong>${j.belowLeft} ${plural(j.belowLeft, 'Note', 'Noten')} unter 4</strong> erlaubt`
    : j.belowLeft === 0 ? '<strong>Keine weitere Note unter 4</strong> erlaubt'
      : `<strong>${-j.belowLeft} ${plural(-j.belowLeft, 'Note', 'Noten')} zu viel</strong> unter 4`;
  card.innerHTML = `${who}
    <p class="verdict"><span class="verdict-icon" aria-hidden="true">${ok ? '✓' : '!'}</span>${ok ? 'Bestehensnormen erfüllt' : 'Matura gefährdet!'}</p>
    ${ok ? '' : `<p class="reason">${verdictReason(j)}</p>`}
    <ul class="buffer">
      <li class="${j.compOk ? 'is-ok' : 'is-bad'}">${reserve}</li>
      <li class="${j.countOk ? 'is-ok' : 'is-bad'}">${belowTxt}</li>
    </ul>
    ${statsHtml(j)}
    <p class="muted small">Bestanden, wenn Pluspunkte ≥ ${RULES.compensationFactor} × Mangelpunkte und höchstens ${RULES.maxBelowPassMark} Noten unter 4.</p>`;
  bar.className = `status-bar ${ok ? 'is-ok' : 'is-bad'}`;
  bar.innerHTML = `<span><span aria-hidden="true">${ok ? '✓' : '!'}</span> ${ok ? 'Bestehensnormen erfüllt' : 'Matura gefährdet!'}</span><span class="status-more">${j.reserveH >= 0 ? `+${fPts(j.reserveH)} Reserve` : `−${fPts(-j.reserveH)} Pluspunkte`}</span>`;
}

/* ---------------- Was brauche ich? ---------------- */

function missingBaseHtml(ids) {
  const names = ids.map((id) => `<li>${label(id)}${SUBJ[id].exam ? ' (Erfahrungsnote)' : ''}</li>`).join('');
  return `
    <div class="card notice">
      <p><strong>Zuerst brauche ich alle Erfahrungsnoten und die Noten ohne Prüfung.</strong> Es ${ids.length === 1 ? 'fehlt' : 'fehlen'} noch:</p>
      <ul class="chips">${names}</ul>
      <button type="button" class="btn btn-primary" data-goto="noten" data-focus="${ids[0]}">Noten eintragen</button>
    </div>`;
}

function needSubjectText(it) {
  const L = `<strong>${label(it.id)}</strong>`;
  if (it.free === 2) {
    if (it.always) return `In ${L} bestehst du sicher, sogar mit einer 1 schriftlich und mündlich.`;
    if (it.never) return `In ${L} reicht es nicht, selbst mit einer 6 schriftlich und mündlich.`;
    return `Mit den restlichen Noten wie eingegeben brauchst du in ${L} mindestens einen <strong>Prüfungsschnitt von ${fP(it.minS)}</strong> zum Bestehen, z.B. schriftlich ${fGs(it.split.s)} und mündlich ${fGs(it.split.m)} (Maturanote ${fG(it.grade.g)}).`;
  }
  const have = it.s != null ? `schriftlich ${fGs(it.s)}` : `mündlich ${fGs(it.m)}`;
  const need = it.s != null ? 'mündlich' : 'schriftlich';
  if (it.always) return `In ${L} hast du ${have}. ${need[0].toUpperCase() + need.slice(1)} reicht sogar eine 1.`;
  if (it.never) return `In ${L} hast du ${have}. Selbst mit einer 6 ${need} reicht es nicht.`;
  return `Mit den restlichen Noten wie eingegeben brauchst du in ${L} ${need} mindestens eine <strong>${fGs(it.minOpenH)}</strong> zum Bestehen (du hast ${have}, Maturanote dann ${fG(it.grade.g)}).`;
}

function renderNeed(values) {
  const out = $('#need-out');
  const r = whatDoINeed(values);
  if (r.status === 'incomplete') { out.innerHTML = missingBaseHtml(r.missingBase); return; }
  if (r.status === 'noOpen') {
    out.innerHTML = `<div class="card notice"><p>Du hast schon alle Prüfungsnoten eingetragen. Dein Resultat siehst du bei den Noten.</p>
      <button type="button" class="btn" data-goto="noten">Zum Resultat</button></div>`;
    return;
  }
  const u = r.uniform;
  const open = r.freeSlots;
  let overall;
  if (u.always) {
    overall = `<p class="big-answer is-ok">Du bestehst sicher.</p><p>Sogar mit lauter 1en in den ${open} offenen ${plural(open, 'Prüfung', 'Prüfungen')} reicht es.</p>`;
  } else if (u.never) {
    overall = `<p class="big-answer is-bad">Bestehen ist nicht mehr möglich.</p><p>Selbst mit lauter 6en in den ${open} offenen ${plural(open, 'Prüfung', 'Prüfungen')} reicht es nicht. ${verdictReason(u.judge)}</p>`;
  } else {
    overall = `<p class="big-answer">Mindestens eine <strong>${fGs(u.minH)}</strong></p>
      <p>${open === 1 ? 'In der offenen Prüfung' : `Wenn alle ${open} offenen Prüfungen gleich ausfallen,`} brauchst du mindestens eine ${fGs(u.minH)}.
      ${open === 1 ? `Mit einer ${fGs(u.minH - 1)}` : `Bei ${fGs(u.minH - 1)} überall`} wärst du gefährdet.</p>`;
  }
  const others = r.perSubject.some((x) => x.othersAssumed)
    ? '<p class="muted small">Annahme pro Fach: In den anderen offenen Prüfungen schreibst du genau deine Erfahrungsnote.</p>'
    : '';
  out.innerHTML = `
    <div class="card">
      <h3 class="card-title">Alle offenen Prüfungen gleich</h3>
      ${overall}
    </div>
    <div class="card">
      <h3 class="card-title">Pro Fach</h3>
      ${others}
      <ul class="need-list">
        ${r.perSubject.map((it) => `<li class="${it.never ? 'is-bad' : it.always ? 'is-ok' : ''}">${needSubjectText(it)}</li>`).join('')}
      </ul>
    </div>`;
}

/* ---------------- Worst Case ---------------- */

function marginText(it) {
  const q = it.marginQ;
  const E = fG(it.eH);
  if (q > 0) return `${num(q / 4, false)} unter deiner Erfahrungsnote (${E})`;
  if (q === 0) return `genau deine Erfahrungsnote (${E})`;
  return `${num(-q / 4, false)} über deiner Erfahrungsnote (${E})`;
}

function renderWorst(values) {
  const out = $('#worst-out');
  const w = worstCase(values, RULES, { useEntered: state.useEntered });
  if (w.status === 'incomplete') { out.innerHTML = missingBaseHtml(w.missingBase); return; }
  if (w.status === 'noFree') {
    out.innerHTML = `<div class="card notice"><p>Alle Prüfungsnoten sind eingetragen, es gibt nichts mehr zu variieren.
      Schalte «Bereits eingetragene Prüfungsnoten berücksichtigen» aus, um alle Prüfungen durchzuspielen.</p></div>`;
    return;
  }
  const n = w.freeSlots;
  const allWord = state.useEntered ? `in allen ${n} offenen ${plural(n, 'Prüfung', 'Prüfungen')}` : `in allen ${n} Prüfungen (schriftlich + mündlich)`;

  if (w.status === 'never') {
    const j = w.extremes.atMax;
    const reasons = [];
    if (!j.countOk) {
      reasons.push(`<li><strong>Zu viele Noten unter 4:</strong> Selbst mit lauter 6en hast du ${j.below} Noten unter 4
        (${w.belowEvenAtMax.map((b) => `${label(b.id)} ${fG(b.g)}`).join(', ')}). Erlaubt sind höchstens ${RULES.maxBelowPassMark}.</li>`);
    }
    if (!j.compOk) {
      reasons.push(`<li><strong>Kompensation nicht erfüllt:</strong> Mit lauter 6en hättest du ${fPts(j.plusH)} Pluspunkte,
        bräuchtest aber ${fPts(RULES.compensationFactor * j.minusH)} (${RULES.compensationFactor} × ${fPts(j.minusH)} Mangelpunkte).</li>`);
    }
    out.innerHTML = `<div class="card verdict-card is-bad">
      <p class="big-answer is-bad">Selbst mit lauter 6en bestehst du nicht.</p>
      <p>Daran liegt es:</p><ul class="reasons">${reasons.join('')}</ul></div>`;
    return;
  }

  if (w.status === 'always') {
    out.innerHTML = `<div class="card verdict-card is-ok">
      <p class="big-answer is-ok">Du bestehst in jedem Fall.</p>
      <p>Sogar mit lauter 1en ${allWord} sind die Bestehensnormen erfüllt.</p></div>`;
    return;
  }

  // 1. Einheitlich
  const u = w.uniform;
  const uniformHtml = `
    <div class="card">
      <h3 class="card-title"><span class="step-no">1</span> Überall die gleiche Note</h3>
      <p class="big-answer">Bis <strong>${fGs(u.minH)}</strong> darfst du runter</p>
      <p>Wenn du ${allWord} die gleiche Note schreibst, darfst du bis ${fGs(u.minH)} runter und bestehst noch.
      Bei ${fGs(u.minH - 1)} überall wärst du gefährdet.</p>
    </div>`;

  // 2. Pro Fach
  const rank = w.ranking;
  const topKey = rank[0].rankKey, bottomKey = rank[rank.length - 1].rankKey;
  const spread = rank.length > 1 && topKey > bottomKey;
  let place = 0;
  const items = rank.map((it, i) => {
    // gleicher Spielraum = gleicher Rang
    if (i === 0 || it.rankKey !== rank[i - 1].rankKey) place = i + 1;
    let tag = '';
    if (spread && it.rankKey === topKey) tag = '<span class="tag is-ok">Hier hast du am meisten Spielraum</span>';
    else if (spread && it.rankKey === bottomKey) tag = '<span class="tag is-bad">Hier darfst du dir am wenigsten leisten</span>';
    let body;
    if (it.never) body = `Selbst mit 6 und 6 reicht es nicht, wenn du sonst deine Erfahrungsnoten schreibst.`;
    else if (it.always) body = `Sogar mit ${it.free === 2 ? '1 und 1' : 'einer 1'} bestehst du noch (Prüfungsschnitt ${fP(it.minS)}).`;
    else body = `Tiefster Prüfungsschnitt: <strong>${fP(it.minS)}</strong>, z.B. schriftlich ${fGs(it.split.s)} / mündlich ${fGs(it.split.m)}
      → Maturanote ${fG(it.grade.g)}. Das ist ${marginText(it)}.`;
    return `<li class="rank-item ${it.never ? 'is-bad' : ''}">
        <div class="rank-head"><span class="rank-no" aria-label="Rang ${place}">${place}</span><strong>${label(it.id)}</strong>${tag}</div>
        <p>${body}</p></li>`;
  }).join('');
  const normalWarn = w.normalPasses ? '' : `<p class="warn">Achtung: Selbst wenn du überall genau deine Erfahrungsnote schreibst, bestehst du nicht.
    In mindestens einem Fach musst du also besser als deine Erfahrungsnote sein.</p>`;
  const allAlways = rank.every((it) => it.always);
  const summary = allAlways
    ? '<p class="big-answer is-ok">Viel Luft</p><p>In jedem Fach einzeln dürftest du sogar zwei 1er schreiben, solange die anderen Prüfungen wie deine Erfahrungsnote ausfallen.</p>'
    : !spread && rank.length > 1 && !rank[0].never
      ? '<p>In allen Fächern hast du gleich viel Spielraum.</p>'
      : '';
  const perSubjectHtml = `
    <div class="card">
      <h3 class="card-title"><span class="step-no">2</span> Pro Fach, der Rest «normal»</h3>
      <p>Wie tief darfst du in einem Fach fallen, wenn du in den anderen Prüfungsfächern genau deine Erfahrungsnote schreibst?</p>
      ${normalWarn}${summary}
      <ol class="rank-list">${items}</ol>
    </div>`;

  // 3. Absolut
  const a = w.absolute;
  const rows = a.rows.map((r) => {
    const sub = SUBJ[r.id];
    const fixedS = state.useEntered && state.raw[r.id].s != null;
    const fixedM = state.useEntered && state.raw[r.id].m != null;
    const tie = r.tie ? ` <span class="tie" title="Fachschnitt ${fF(r.f8)} Richtung Prüfung ${r.dir > 0 ? 'aufgerundet' : 'abgerundet'}">${r.dir > 0 ? '↑' : '↓'}</span>` : '';
    return `<tr>
      <th scope="row">${esc(sub.label)}</th>
      <td>${fG(r.eH)}</td>
      <td class="${fixedS ? 'fixed' : ''}">${fGs(r.s)}${fixedS ? '*' : ''}</td>
      <td class="${fixedM ? 'fixed' : ''}">${fGs(r.m)}${fixedM ? '*' : ''}</td>
      <td>${fP(r.S)}</td>
      <td><span class="grade-pill ${gradeClass(r.g)}">${fG(r.g)}</span>${tie}</td>
    </tr>`;
  }).join('');
  const sumLabel = state.useEntered
    ? `Summe der ${n} offenen Prüfungsnoten: <strong>${fPts(a.costH)}</strong> (Schnitt ${num(a.costH / 2 / n, true)})`
    : `Summe aller ${n} Prüfungsnoten: <strong>${fPts(a.totalH)}</strong> (Schnitt ${num(a.totalH / 2 / n, true)})`;
  const combos = a.combos > 1
    ? `Es gibt <strong>${a.combos} gleich schlechte Kombinationen</strong> der Prüfungsschnitte. Dazu kannst du schriftlich und mündlich jeweils anders aufteilen, solange die Summe gleich bleibt. Hier ein möglichst ausgeglichenes Beispiel.`
    : 'Diese Kombination der Prüfungsschnitte ist die einzige mit dieser Summe. Schriftlich und mündlich kannst du aber anders aufteilen, solange die Summe gleich bleibt.';
  const aj = a.judge;
  const absoluteHtml = `
    <div class="card">
      <h3 class="card-title"><span class="step-no">3</span> Absoluter Worst Case</h3>
      <p>Die schlechteste Gesamtleistung in den Prüfungen, mit der du gerade noch bestehst. ${sumLabel}.</p>
      <div class="table-wrap">
        <table class="wc-table">
          <caption class="sr-only">Beispielkombination für den absoluten Worst Case</caption>
          <thead><tr><th scope="col">Fach</th><th scope="col">Erf.</th><th scope="col">schr.</th><th scope="col">mündl.</th><th scope="col">Ø Prüf.</th><th scope="col">Matura</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${state.useEntered && a.rows.some((r) => state.raw[r.id].s != null || state.raw[r.id].m != null) ? '<p class="muted small">* bereits eingetragen</p>' : ''}
      <p>Damit hättest du ${fPts(aj.plusH)} Pluspunkte, ${fPts(aj.minusH)} Mangelpunkte und ${aj.below} ${plural(aj.below, 'Note', 'Noten')} unter 4: <strong>knapp bestanden</strong>.
      Eine halbe Note weniger in irgendeiner ${state.useEntered ? 'offenen ' : ''}Prüfung, und es reicht nicht mehr.</p>
      <p class="muted small">${combos}</p>
    </div>`;

  out.innerHTML = uniformHtml + perSubjectHtml + absoluteHtml;
}

/* ---------------- Gesamt ---------------- */

function renderAll() {
  const values = rawToValues(state.raw);
  const ev = evaluate(values);
  renderSubjects(ev);
  renderResult(ev);
  renderNeed(values);
  renderWorst(values);
}

let saveTimer = 0;
function changed() {
  renderAll();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveState, 150);
}

/* ------------------------------------------------------------------ */
/* Tabs                                                                */
/* ------------------------------------------------------------------ */

function setTab(tab, { focus = false, scroll = true } = {}) {
  if (!TABS.includes(tab)) tab = 'noten';
  state.tab = tab;
  for (const t of TABS) {
    const btn = $(`#tab-${t}`);
    const active = t === tab;
    btn.setAttribute('aria-selected', String(active));
    btn.tabIndex = active ? 0 : -1;
    $(`#panel-${t}`).hidden = !active;
  }
  document.body.dataset.tab = tab;
  if (focus) $(`#tab-${tab}`).focus();
  if (scroll) window.scrollTo({ top: 0 });
  saveState();
}

/* ------------------------------------------------------------------ */
/* Dialog + Toast                                                       */
/* ------------------------------------------------------------------ */

function confirmDialog({ title, text, ok = 'OK', cancel = 'Abbrechen', danger = false, extra = '' }) {
  const dlg = $('#dlg');
  $('#dlg-title').textContent = title;
  $('#dlg-text').textContent = text;
  $('#dlg-extra').innerHTML = extra;
  $('#dlg-ok').textContent = ok;
  $('#dlg-ok').className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
  $('#dlg-cancel').textContent = cancel;
  $('#dlg-cancel').hidden = cancel === null;
  if (typeof dlg.showModal !== 'function') return Promise.resolve(window.confirm(`${title}\n\n${text}`));
  return new Promise((resolve) => {
    const okBtn = $('#dlg-ok'), cancelBtn = $('#dlg-cancel');
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      dlg.removeEventListener('cancel', onCancel);
      dlg.removeEventListener('close', onClose);
      if (dlg.open) dlg.close();
      resolve(result);
    };
    // Direkt auf Klicks reagieren (das close-Ereignis kommt nicht in allen Browsern zuverlaessig)
    const onOk = (e) => { e.preventDefault(); finish(true); };
    const onCancel = (e) => { e.preventDefault(); finish(false); };
    const onClose = () => finish(false);
    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    dlg.addEventListener('cancel', onCancel);
    dlg.addEventListener('close', onClose);
    dlg.showModal();
  });
}

let toastTimer = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
}

/* ------------------------------------------------------------------ */
/* Teilen / Import                                                      */
/* ------------------------------------------------------------------ */

function shareUrl() {
  return `${location.origin}${location.pathname}#${encodeShare(state.raw)}`;
}

async function share() {
  if (!hasAnyGrade(state.raw)) { toast('Trag zuerst ein paar Noten ein.'); return; }
  const url = shareUrl();
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  if (navigator.share && coarse) {
    try {
      await navigator.share({ title: 'Meine Maturanoten', text: 'Matura-Rechner', url });
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link kopiert. Dein Name ist nicht im Link enthalten.');
  } catch {
    await confirmDialog({
      title: 'Link teilen',
      text: 'Kopiere diesen Link (dein Name ist nicht enthalten):',
      extra: `<input class="text-input" readonly value="${esc(url)}" onfocus="this.select()">`,
      ok: 'Fertig',
      cancel: null,
    });
  }
}

function clearHash() {
  history.replaceState(null, '', location.pathname + location.search);
}

async function importFromHash() {
  const incoming = decodeShare(location.hash);
  if (!incoming) return;
  if (hasAnyGrade(state.raw) && !sameRaw(state.raw, incoming)) {
    const yes = await confirmDialog({
      title: 'Noten aus Link laden?',
      text: 'Dieser Link enthält Noten. Sollen deine gespeicherten Noten damit überschrieben werden?',
      ok: 'Überschreiben',
      cancel: 'Meine Noten behalten',
      danger: true,
    });
    clearHash();
    if (!yes) { toast('Deine Noten wurden behalten.'); return; }
  } else {
    clearHash();
  }
  state.raw = incoming;
  fillInputs();
  saveState();
  renderAll();
  setTab('noten');
  toast('Noten aus dem Link geladen.');
}

/* ------------------------------------------------------------------ */
/* Ereignisse                                                          */
/* ------------------------------------------------------------------ */

function stepExam(id, kind, delta) {
  const cur = state.raw[id][kind];
  const min = RULES.gradeMin * 2, max = RULES.gradeMax * 2;
  const next = cur == null ? PM : Math.min(max, Math.max(min, cur + delta));
  state.raw[id][kind] = next;
  $(`#${id}-${kind}`).value = next;
  changed();
}

function bindEvents() {
  $('#name-input').addEventListener('input', (e) => {
    state.name = e.target.value.slice(0, 60);
    changed();
  });

  const main = $('#main');
  main.addEventListener('input', (e) => {
    const el = e.target;
    if (el.classList.contains('avg')) {
      state.raw[el.dataset.id][el.dataset.kind] = el.value;
      changed();
    }
  });
  // Formatfehler erst beim Verlassen hart anzeigen: Komma -> Punkt
  main.addEventListener('change', (e) => {
    const el = e.target;
    if (el.classList.contains('avg')) {
      const v = el.value.trim().replace(',', '.');
      if (v !== el.value) { el.value = v; state.raw[el.dataset.id][el.dataset.kind] = v; changed(); }
    }
    if (el.classList.contains('grade-select')) {
      state.raw[el.dataset.id][el.dataset.kind] = el.value === '' ? null : Number(el.value);
      changed();
    }
    if (el.id === 'use-entered') {
      state.useEntered = el.checked;
      changed();
    }
  });
  main.addEventListener('click', (e) => {
    const step = e.target.closest('.step');
    if (step) {
      const box = step.closest('.stepper');
      stepExam(box.dataset.id, box.dataset.kind, Number(step.dataset.step));
      return;
    }
  });

  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-goto]');
    if (!go) return;
    setTab(go.dataset.goto);
    const f = go.dataset.focus;
    if (f) {
      const target = $(`#${f}-${SUBJ[f].exam ? 'e' : 'z'}`);
      target?.scrollIntoView({ block: 'center' });
      target?.focus({ preventScroll: true });
    } else if (go.dataset.goto === 'noten') {
      $('#result-card').scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  });

  // Tabs inkl. Pfeiltasten
  const tablist = $('.tabs');
  tablist.addEventListener('click', (e) => {
    const b = e.target.closest('[role="tab"]');
    if (b) setTab(b.dataset.tab);
  });
  tablist.addEventListener('keydown', (e) => {
    const i = TABS.indexOf(state.tab);
    let n = null;
    if (e.key === 'ArrowRight') n = (i + 1) % TABS.length;
    if (e.key === 'ArrowLeft') n = (i - 1 + TABS.length) % TABS.length;
    if (e.key === 'Home') n = 0;
    if (e.key === 'End') n = TABS.length - 1;
    if (n != null) { e.preventDefault(); setTab(TABS[n], { focus: true, scroll: false }); }
  });

  $('#status-bar').addEventListener('click', () => {
    $('#result-card').scrollIntoView({ block: 'start', behavior: 'smooth' });
  });

  $('#share-btn').addEventListener('click', share);

  $('#reset-btn').addEventListener('click', async () => {
    const yes = await confirmDialog({
      title: 'Alles zurücksetzen?',
      text: 'Alle Noten und dein Name werden auf diesem Gerät gelöscht. Das kann nicht rückgängig gemacht werden.',
      ok: 'Ja, alles löschen',
      danger: true,
    });
    if (!yes) return;
    state = { ...defaultState(), tab: state.tab };
    fillInputs();
    saveState();
    renderAll();
    toast('Alles zurückgesetzt.');
  });

  window.addEventListener('hashchange', importFromHash);
}

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

function init() {
  $('#rules-note').textContent =
    `Regeln: ${RULES.title}. Bestanden, wenn Pluspunkte ≥ ${RULES.compensationFactor} × Mangelpunkte ` +
    `und höchstens ${RULES.maxBelowPassMark} von ${RULES.subjects.length} Noten unter ${RULES.passMark}. ` +
    `Maturanote in Prüfungsfächern: Mittel aus Erfahrungsnote und Prüfungsschnitt; bei .25/.75 wird Richtung Prüfung gerundet.`;
  buildInputs();
  fillInputs();
  bindEvents();
  setTab(state.tab, { scroll: false });
  renderAll();
  importFromHash();
}

init();
