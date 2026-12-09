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
const TOTAL_FIELDS = RULES.subjects.reduce((a, s) => a + (s.exam ? 3 : 1), 0);
const MAXB = RULES.maxBelowPassMark;
const FACTOR = RULES.compensationFactor;

const $ = (sel, root = document) => root.querySelector(sel);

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
const signed = (h) => (h > 0 ? `+${fPts(h)}` : h < 0 ? `−${fPts(-h)}` : '0');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/* Wahl EN/EF: welches Fach hat die Maturapruefung? (nur Beschriftung) */
const CHOICE = RULES.examChoice ?? null;
const CHOICE_KEYS = CHOICE ? CHOICE.options.map((o) => o.key) : [];
/** Anzeige-Infos (label, name) eines Fachs, abhaengig von der EN/EF-Wahl. */
function subjInfo(id) {
  const base = SUBJ[id];
  if (!CHOICE || (id !== CHOICE.examId && id !== CHOICE.otherId)) return base;
  const chosen = CHOICE.options.find((o) => o.key === state.examChoice) ?? CHOICE.options[0];
  const other = CHOICE.options.find((o) => o !== chosen);
  const pick = id === CHOICE.examId ? chosen : other;
  return { ...base, label: pick.label, name: pick.name };
}
const label = (id) => esc(subjInfo(id).label);
const plural = (n, one, many) => (n === 1 ? one : many);
const gradeClass = (h) => (h == null ? '' : h < PM ? 'is-bad' : h > PM ? 'is-good' : 'is-neutral');
/** "1 Pluspunkt", "1.5 Pluspunkte" (aus Halben) */
const plusWord = (h) => `${fPts(h)} ${h === 2 ? 'Pluspunkt' : 'Pluspunkte'}`;
const minusWord = (h) => `${fPts(h)} ${h === 2 ? 'Mangelpunkt' : 'Mangelpunkte'}`;
/** Prozent-Position einer Note (1..6) auf der Skala */
const pos = (note) => Math.max(0, Math.min(100, ((note - RULES.gradeMin) / (RULES.gradeMax - RULES.gradeMin)) * 100));

/* ------------------------------------------------------------------ */
/* Zustand + Speicher                                                   */
/* ------------------------------------------------------------------ */

function defaultState() {
  return { name: '', raw: emptyRaw(), useEntered: false, tab: 'noten', introHidden: false, examChoice: CHOICE?.default ?? null };
}

function normalizeState(s) {
  const st = defaultState();
  if (typeof s?.name === 'string') st.name = s.name.slice(0, 60);
  st.useEntered = !!s?.useEntered;
  st.introHidden = !!s?.introHidden;
  if (TABS.includes(s?.tab)) st.tab = s.tab;
  if (CHOICE_KEYS.includes(s?.examChoice)) st.examChoice = s.examChoice;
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

function avgInputHtml(subj, kind, labelText, placeholder) {
  const id = `${subj.id}-${kind}`;
  return `
    <div class="avg-field">
      <label class="field-label" for="${id}">${labelText}</label>
      <input id="${id}" class="text-input avg" type="text" inputmode="decimal" autocomplete="off"
             maxlength="12" placeholder="${placeholder}" data-id="${subj.id}" data-kind="${kind}"
             aria-describedby="${id}-err ${id}-note">
      <p class="field-error" id="${id}-err"></p>
      <p class="field-note" id="${id}-note"></p>
    </div>`;
}

/** Auswahl "Maturapruefung in: Englisch | Ergaenzungsfach" (nur im Wahl-Fach). */
function choiceHtml(subj) {
  if (!CHOICE || subj.id !== CHOICE.examId) return '';
  const btns = CHOICE.options.map((o) => {
    const on = o.key === state.examChoice;
    return `<button type="button" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-choice="${o.key}" id="choice-${o.key}">${esc(o.name)}</button>`;
  }).join('');
  return `
    <div class="choice">
      <span class="field-label" id="choice-label">${esc(CHOICE.question)}</span>
      <div class="seg" role="radiogroup" aria-labelledby="choice-label">${btns}</div>
    </div>`;
}

function buildInputs() {
  // Beschriftung je nach EN/EF-Wahl
  const exams = EXAMS.map((s) => subjInfo(s.id));
  const others = OTHERS.map((s) => subjInfo(s.id));
  $('#exam-list').innerHTML = exams.map((subj) => `
    <article class="card subject-card" data-subject="${subj.id}" aria-labelledby="${subj.id}-title">
      <header class="subject-head">
        <h3 id="${subj.id}-title" class="subject-title">${subjectTitle(subj)}</h3>
        <div class="grade-box">
          <div class="grade-badge" data-out="badge">–</div>
          <span class="grade-caption">Maturanote</span>
        </div>
      </header>
      ${choiceHtml(subj)}
      ${avgInputHtml(subj, 'e', 'Erfahrungsnote', 'z.B. 4.37')}
      <p class="exam-label">Prüfungsnoten</p>
      <div class="exam-row">
        ${stepperHtml(subj, 's')}
        ${stepperHtml(subj, 'm')}
      </div>
      <div data-out="calc"></div>
    </article>`).join('');

  $('#other-list').innerHTML = others.map((subj) => `
    <div class="other-row" data-subject="${subj.id}">
      <div class="other-title">${subjectTitle(subj)}</div>
      ${avgInputHtml(subj, 'z', `Zeugnisnote ${esc(subj.label)}`, '–')}
      <div class="other-out"><span data-out="pts"></span></div>
    </div>`).join('');

  // In den Zeilen "Weitere Faecher" Fehler/Hinweis unter die ganze Zeile verschieben
  for (const row of document.querySelectorAll('.other-row')) {
    const field = row.querySelector('.avg-field');
    row.append(field.querySelector('.field-error'), field.querySelector('.field-note'));
  }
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
  $('#intro').hidden = state.introHidden;
}

/* ------------------------------------------------------------------ */
/* Noten-Tab                                                           */
/* ------------------------------------------------------------------ */

function renderAvgField(id, kind, rawStr) {
  const input = $(`#${id}-${kind}`);
  const err = $(`#${id}-${kind}-err`);
  const note = $(`#${id}-${kind}-note`);
  const p = parseAverage(rawStr);
  if (p.empty || p.ok) {
    input.removeAttribute('aria-invalid');
    err.textContent = '';
  } else {
    input.setAttribute('aria-invalid', 'true');
    err.textContent = p.error;
  }
  // Hinweis nur, wenn wirklich gerundet wurde (z.B. 4.37 -> 4.5)
  const exact = p.ok && Number(String(rawStr).trim().replace(',', '.')) * 2 === p.halves;
  note.innerHTML = p.ok && !exact ? `zählt als <strong>${fG(p.halves)}</strong>` : '';
}

function pointsChip(h, long) {
  if (h == null) return '';
  if (h === 0) return long ? '' : '<span class="chip" title="keine Plus- oder Mangelpunkte">0</span>';
  const cls = h > 0 ? 'is-good' : 'is-bad';
  const text = long ? (h > 0 ? `+${plusWord(h)}` : minusWord(-h)) : signed(h);
  const title = h > 0 ? plusWord(h) : minusWord(-h);
  return `<span class="chip ${cls}" title="${title}">${text}</span>`;
}

function calcHtml(s) {
  if (s.g == null) {
    if (s.eH != null) return '<p class="field-note calc-wait">Die Maturanote erscheint, sobald beide Prüfungsnoten da sind.</p>';
    return '';
  }
  const up = s.dir > 0;
  const lower = fG(Math.floor(s.f8 / 4)), upper = fG(Math.floor(s.f8 / 4) + 1);
  const tieChip = s.tie ? `<span class="chip is-info">${up ? '↑ aufgerundet' : '↓ abgerundet'}</span>` : '';
  const tieNote = s.tie
    ? `<p class="calc-note">${fF(s.f8)} liegt genau zwischen ${lower} und ${upper}. Dann wird <strong>in Richtung Prüfung</strong> gerundet:
       Deine Prüfung (${fP(s.S)}) war ${up ? 'besser' : 'schlechter'} als die Erfahrungsnote (${fG(s.eH)}), also ${up ? `auf ${upper} aufgerundet` : `auf ${lower} abgerundet`}.</p>`
    : '';
  return `
    <details class="calc">
      <summary>So wird gerechnet ${pointsChip(s.pointsH, true)} ${tieChip}</summary>
      <div class="calc-steps">
        <div><span>Prüfung: (${fGs(s.s)} + ${fGs(s.m)}) ÷ 2</span><b>${fP(s.S)}</b></div>
        <div><span>Fach: (${fG(s.eH)} + ${fP(s.S)}) ÷ 2</span><b>${fF(s.f8)}</b></div>
        <div><span>Auf halbe Note gerundet</span><b>${fG(s.g)}</b></div>
      </div>
      ${tieNote}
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
      $('[data-out="calc"]', row).innerHTML = calcHtml(s);
    } else {
      renderAvgField(s.id, 'z', r.z);
      $('[data-out="pts"]', row).innerHTML = pointsChip(s.pointsH, false);
    }
  }
  const done = TOTAL_FIELDS - ev.missing;
  $('#progress-text').textContent = `${done} von ${TOTAL_FIELDS} Noten`;
  $('#progress-fill').style.width = `${Math.round((done / TOTAL_FIELDS) * 100)}%`;
}

function failSentence(j) {
  const parts = [];
  if (!j.compOk) {
    const miss = -j.reserveH;
    parts.push(miss === 2 ? 'Dir fehlt <strong>1 Pluspunkt</strong>.' : `Dir fehlen <strong>${fPts(miss)} Pluspunkte</strong>.`);
  }
  if (!j.countOk) parts.push(`Du hast <strong>${j.below} Noten unter 4</strong>, erlaubt sind höchstens ${MAXB}.`);
  return parts.join(' ');
}

function renderResult(ev) {
  const card = $('#result-card');
  const bar = $('#status-bar');
  const who = state.name.trim() ? `<p class="result-for">Resultat für ${esc(state.name.trim())}</p>` : '';
  if (!ev.complete) {
    const n = ev.missing;
    const need = whatDoINeed(rawToValues(state.raw));
    card.className = 'card result-card is-pending';
    card.innerHTML = `${who}
      <p class="card-kicker">Resultat</p>
      <p class="pending-big">Noch ${n} ${plural(n, 'Note fehlt', 'Noten fehlen')}</p>
      <p class="muted">Sobald alle ${TOTAL_FIELDS} Noten drin sind, siehst du hier, ob es reicht.</p>
      ${need.status === 'ok' ? `<p>Es fehlen nur noch Prüfungsnoten. <button type="button" class="link-btn" data-goto="brauche">Schau, was du darin brauchst →</button></p>` : ''}`;
    bar.className = 'status-bar is-pending';
    bar.innerHTML = `<span>Noch ${n} ${plural(n, 'Note fehlt', 'Noten fehlen')}</span><span class="status-more">${TOTAL_FIELDS - n}/${TOTAL_FIELDS}</span>`;
    return;
  }
  const j = ev.result;
  const ok = j.passed;
  const left = j.belowLeft;
  const leftText = left > 0 ? `Noch ${left} ${plural(left, 'Note', 'Noten')} unter 4 erlaubt.`
    : left === 0 ? 'Keine weitere Note unter 4 erlaubt.' : `${-left} ${plural(-left, 'Note', 'Noten')} zu viel.`;
  const sentence = ok
    ? (j.minusH === 0
      ? `Du hast keine einzige Note unter 4. Reserve: <strong>${plusWord(j.reserveH)}</strong>.`
      : `Deine Pluspunkte gleichen die Mangelpunkte doppelt aus. Reserve: <strong>${plusWord(j.reserveH)}</strong>.`)
    : failSentence(j);
  card.className = `card result-card ${ok ? 'is-ok' : 'is-bad'}`;
  card.innerHTML = `${who}
    <div class="verdict-row">
      <span class="verdict-icon" aria-hidden="true">${ok ? '✓' : '!'}</span>
      <p class="verdict">${ok ? 'Bestehensnormen erfüllt' : 'Matura gefährdet!'}</p>
    </div>
    <p class="verdict-text">${sentence}</p>
    <ul class="rules">
      <li class="${j.compOk ? 'is-ok' : 'is-bad'}">
        <span class="rule-icon" aria-hidden="true">${j.compOk ? '✓' : '✕'}</span>
        <span><span class="rule-title">Mangelpunkte doppelt ausgeglichen</span>
        <span class="rule-detail">${fPts(j.plusH)} Pluspunkte, nötig sind ${fPts(FACTOR * j.minusH)}
        (${FACTOR} × ${minusWord(j.minusH)})</span></span>
      </li>
      <li class="${j.countOk ? 'is-ok' : 'is-bad'}">
        <span class="rule-icon" aria-hidden="true">${j.countOk ? '✓' : '✕'}</span>
        <span><span class="rule-title">Höchstens ${MAXB} Noten unter 4</span>
        <span class="rule-detail">Du hast ${j.below}. ${leftText}</span></span>
      </li>
    </ul>
    <p class="result-meta"><span>Durchschnitt <b>${num(j.sumH / 2 / j.count, true)}</b></span><span>Pluspunkte <b>${fPts(j.plusH)}</b></span><span>Mangelpunkte <b>${fPts(j.minusH)}</b></span></p>
    <details class="explain">
      <summary>Was heisst das?</summary>
      <p>Jede Note <strong>über 4</strong> gibt Pluspunkte (eine 5 = 1 Pluspunkt). Jede Note <strong>unter 4</strong> gibt Mangelpunkte (eine 3.5 = 0.5 Mangelpunkte).</p>
      <p>Bestanden hast du, wenn du mindestens <strong>${FACTOR}-mal so viele Pluspunkte</strong> wie Mangelpunkte hast und <strong>höchstens ${MAXB} Noten unter 4</strong>.</p>
    </details>`;
  bar.className = `status-bar ${ok ? 'is-ok' : 'is-bad'}`;
  bar.innerHTML = `<span><span aria-hidden="true">${ok ? '✓' : '!'}</span> ${ok ? 'Bestehensnormen erfüllt' : 'Matura gefährdet!'}</span><span class="status-more">${j.reserveH >= 0 ? `+${fPts(j.reserveH)} Reserve` : `${fPts(-j.reserveH)} ${-j.reserveH === 2 ? 'Pluspunkt fehlt' : 'Pluspunkte fehlen'}`}</span>`;
}

/* ------------------------------------------------------------------ */
/* Bausteine fuer "Was brauche ich?" und "Worst Case"                   */
/* ------------------------------------------------------------------ */

/** Grosse Notenskala 1..6 mit Markierung bei minH (in Halben). */
function scaleHtml(minH) {
  const p = pos(minH / 2);
  return `
    <div class="scale" aria-hidden="true">
      <div class="scale-bar">
        <span class="scale-good" style="left:${p}%"></span>
        <span class="scale-mark" style="left:${p}%">${fGs(minH)}</span>
      </div>
      <div class="scale-ticks"><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span></div>
      <div class="scale-legend"><span class="legend-good">reicht</span><span class="legend-bad">zu tief</span></div>
    </div>`;
}

/** Kleine Skala: gruen ab Pruefungsschnitt minNote, Strich bei der Erfahrungsnote. */
function miniScaleHtml(minNote, eNote) {
  return `
    <div class="mini-scale" aria-hidden="true">
      <span class="scale-good" style="left:${pos(minNote)}%; position:absolute; top:0; bottom:0; right:0"></span>
      <span class="mini-e" style="left:${pos(eNote)}%"></span>
    </div>`;
}

function missingBaseHtml(ids) {
  const names = ids.map((id) => `<li>${label(id)}${SUBJ[id].exam ? ' · Erfahrungsnote' : ''}</li>`).join('');
  return `
    <div class="card notice">
      <p class="card-title">Zuerst fehlen noch ein paar Noten</p>
      <p class="muted">Dafür brauche ich alle Erfahrungsnoten und alle Noten ohne Prüfung. Es ${ids.length === 1 ? 'fehlt' : 'fehlen'}:</p>
      <ul class="chips">${names}</ul>
      <button type="button" class="btn btn-primary" data-goto="noten" data-focus="${ids[0]}">Noten eintragen</button>
    </div>`;
}

/* ---------------- Was brauche ich? ---------------- */

function needItemHtml(it) {
  const L = label(it.id);
  let value, small, text, cls = '';
  if (it.free === 2) {
    if (it.always) { value = '1'; small = 'reicht sicher'; text = 'Sogar mit 1 und 1 bestehst du.'; cls = 'is-ok'; }
    else if (it.never) { value = '–'; small = 'reicht nicht'; text = 'Selbst mit 6 und 6 reicht es nicht.'; cls = 'is-bad'; }
    else {
      value = `Ø ${fP(it.minS)}`; small = 'mindestens';
      text = `z.B. schriftlich <strong>${fGs(it.split.s)}</strong> und mündlich <strong>${fGs(it.split.m)}</strong> → Maturanote ${fG(it.grade.g)}`;
    }
  } else {
    const have = it.s != null ? `schriftlich ${fGs(it.s)}` : `mündlich ${fGs(it.m)}`;
    const need = it.s != null ? 'mündlich' : 'schriftlich';
    if (it.always) { value = '1'; small = `${need} reicht sicher`; text = `Du hast ${have}. ${need[0].toUpperCase() + need.slice(1)} reicht sogar eine 1.`; cls = 'is-ok'; }
    else if (it.never) { value = '–'; small = 'reicht nicht'; text = `Du hast ${have}. Selbst mit einer 6 ${need} reicht es nicht.`; cls = 'is-bad'; }
    else {
      value = fGs(it.minOpenH); small = `${need} mind.`;
      text = `Du hast ${have} → Maturanote ${fG(it.grade.g)}`;
    }
  }
  return `<li class="subject-item ${cls}">
      <div class="si-head"><span class="si-name">${L}</span><span class="si-value"><small>${small}</small>${value}</span></div>
      <p class="si-text">${text}</p>
    </li>`;
}

function renderNeed(values) {
  const out = $('#need-out');
  const r = whatDoINeed(values);
  if (r.status === 'incomplete') { out.innerHTML = missingBaseHtml(r.missingBase); return; }
  if (r.status === 'noOpen') {
    out.innerHTML = `<div class="card notice"><p class="card-title">Alle Prüfungsnoten sind schon da</p>
      <p class="muted">Dein Resultat siehst du bei den Noten.</p>
      <button type="button" class="btn btn-primary" data-goto="noten">Zum Resultat</button></div>`;
    return;
  }
  const u = r.uniform;
  const open = r.freeSlots;
  const openWord = `${open} offenen ${plural(open, 'Prüfung', 'Prüfungen')}`;
  let overall;
  if (u.always) {
    overall = `<div class="card answer-card verdict-card is-ok">
      <p class="card-kicker">Alle offenen Prüfungen gleich</p>
      <p class="big-answer is-ok">Du bestehst sicher</p>
      <p>Sogar mit lauter 1en in den ${openWord} reicht es.</p></div>`;
  } else if (u.never) {
    overall = `<div class="card answer-card verdict-card is-bad">
      <p class="card-kicker">Alle offenen Prüfungen gleich</p>
      <p class="big-answer is-bad">Es reicht leider nicht mehr</p>
      <p>Selbst mit lauter 6en in den ${openWord} reicht es nicht. ${failSentence(u.judge)}</p></div>`;
  } else {
    overall = `<div class="card answer-card">
      <p class="card-kicker">Alle offenen Prüfungen gleich</p>
      <p class="big-answer">Du brauchst ${open === 1 ? '' : 'überall '}mindestens eine <em>${fGs(u.minH)}</em></p>
      ${scaleHtml(u.minH)}
      <p class="muted">${open === 1 ? `Mit einer ${fGs(u.minH - 1)}` : `Mit ${fGs(u.minH - 1)} in allen ${openWord}`} wärst du gefährdet.</p>
    </div>`;
  }
  const assume = r.perSubject.some((x) => x.othersAssumed)
    ? '<p class="assume">Annahme: In den anderen offenen Prüfungen schreibst du genau deine Erfahrungsnote.</p>'
    : '';
  out.innerHTML = `${overall}
    <div class="card">
      <p class="card-kicker">Pro Fach</p>
      <p>Mit den restlichen Noten wie eingegeben brauchst du mindestens:</p>
      ${assume}
      <ul class="subject-list">${r.perSubject.map(needItemHtml).join('')}</ul>
    </div>`;
}

/* ---------------- Worst Case ---------------- */

function marginText(it) {
  const q = it.marginQ;
  if (q > 0) return `${num(q / 4, false)} unter deiner Erfahrungsnote`;
  if (q === 0) return 'genau deine Erfahrungsnote';
  return `${num(-q / 4, false)} über deiner Erfahrungsnote`;
}

function renderWorst(values) {
  const out = $('#worst-out');
  const w = worstCase(values, RULES, { useEntered: state.useEntered });
  if (w.status === 'incomplete') { out.innerHTML = missingBaseHtml(w.missingBase); return; }
  if (w.status === 'noFree') {
    out.innerHTML = `<div class="card notice"><p class="card-title">Nichts mehr durchzuspielen</p>
      <p class="muted">Alle Prüfungsnoten sind eingetragen. Schalte den Schalter oben aus, um alle Prüfungen durchzuspielen.</p></div>`;
    return;
  }
  const n = w.freeSlots;
  const allWord = state.useEntered ? `allen ${n} offenen ${plural(n, 'Prüfung', 'Prüfungen')}` : `allen ${n} Prüfungen`;

  if (w.status === 'never') {
    const j = w.extremes.atMax;
    const reasons = [];
    if (!j.countOk) {
      reasons.push(`<li><strong>Zu viele Noten unter 4:</strong> Selbst mit lauter 6en hast du ${j.below} Noten unter 4
        (${w.belowEvenAtMax.map((b) => `${label(b.id)} ${fG(b.g)}`).join(', ')}). Erlaubt sind höchstens ${MAXB}.</li>`);
    }
    if (!j.compOk) {
      reasons.push(`<li><strong>Zu wenig Pluspunkte:</strong> Mit lauter 6en hättest du ${fPts(j.plusH)} Pluspunkte,
        bräuchtest aber ${fPts(FACTOR * j.minusH)} (${FACTOR} × ${minusWord(j.minusH)}).</li>`);
    }
    out.innerHTML = `<div class="card answer-card verdict-card is-bad">
      <p class="big-answer is-bad">Selbst mit lauter 6en reicht es nicht</p>
      <p>Daran liegt es:</p><ul class="reasons">${reasons.join('')}</ul></div>`;
    return;
  }

  if (w.status === 'always') {
    out.innerHTML = `<div class="card answer-card verdict-card is-ok">
      <p class="big-answer is-ok">Du bestehst in jedem Fall</p>
      <p>Sogar mit lauter 1en in ${allWord} reicht es.</p></div>`;
    return;
  }

  // 1. Ueberall gleich
  const u = w.uniform;
  const uniformHtml = `
    <div class="card answer-card">
      <p class="card-kicker">1 · Überall die gleiche Note</p>
      <p class="big-answer">Du darfst bis <em>${fGs(u.minH)}</em> runter</p>
      ${scaleHtml(u.minH)}
      <p class="muted">Wenn du in ${allWord} die gleiche Note schreibst, reicht es bis ${fGs(u.minH)}.
      Bei ${fGs(u.minH - 1)} überall wärst du gefährdet.</p>
    </div>`;

  // 2. Pro Fach
  const rank = w.ranking;
  const topKey = rank[0].rankKey, bottomKey = rank[rank.length - 1].rankKey;
  const spread = rank.length > 1 && topKey > bottomKey;
  // Labels nur, wenn genau ein Fach vorne bzw. hinten liegt (sonst wird es unuebersichtlich)
  const single = (key) => rank.filter((x) => x.rankKey === key).length === 1;
  const tagTop = spread && single(topKey), tagBottom = spread && single(bottomKey);
  let place = 0;
  const items = rank.map((it, i) => {
    if (i === 0 || it.rankKey !== rank[i - 1].rankKey) place = i + 1;
    let tag = '';
    if (tagTop && it.rankKey === topKey) tag = '<span class="tag is-ok">am meisten Spielraum</span>';
    else if (tagBottom && it.rankKey === bottomKey) tag = '<span class="tag is-bad">am wenigsten Spielraum</span>';
    const E = it.eH / 2;
    let value, small, text, bar, cls = '';
    if (it.never) {
      value = '–'; small = 'reicht nicht'; cls = 'is-bad'; bar = '';
      text = 'Selbst mit 6 und 6 reicht es nicht, wenn du sonst deine Erfahrungsnoten schreibst.';
    } else if (it.always) {
      value = fP(it.minS); small = 'sogar 1 geht'; cls = 'is-ok';
      text = `Sogar mit ${it.free === 2 ? '1 und 1' : 'einer 1'} reicht es noch.`;
      bar = miniScaleHtml(it.minS / 4, E);
    } else {
      value = `Ø ${fP(it.minS)}`; small = 'tiefstens';
      text = `z.B. ${fGs(it.split.s)} und ${fGs(it.split.m)} → Maturanote ${fG(it.grade.g)}. Das ist ${marginText(it)} (${fG(it.eH)}).`;
      bar = miniScaleHtml(it.minS / 4, E);
    }
    return `<li class="subject-item ${cls}">
        <div class="si-head">
          <span class="si-name"><span class="rank-no" aria-label="Rang ${place}">${place}</span>${label(it.id)} ${tag}</span>
          <span class="si-value"><small>${small}</small>${value}</span>
        </div>
        ${bar}
        <p class="si-text">${text}</p>
      </li>`;
  }).join('');
  const normalWarn = w.normalPasses ? '' : `<p class="warn">Achtung: Selbst wenn du überall genau deine Erfahrungsnote schreibst, reicht es nicht.
    Du musst also irgendwo besser sein als deine Erfahrungsnote.</p>`;
  const allAlways = rank.every((it) => it.always);
  const summary = allAlways
    ? '<p><strong>Viel Luft:</strong> In jedem Fach einzeln dürftest du sogar zwei 1er schreiben.</p>'
    : !spread && rank.length > 1 && !rank[0].never
      ? '<p>In allen Fächern hast du gleich viel Spielraum.</p>'
      : '';
  const perSubjectHtml = `
    <div class="card">
      <p class="card-kicker">2 · Ein Fach geht schief</p>
      <p>Wie tief darfst du in <strong>einem</strong> Fach fallen, wenn du sonst genau deine Erfahrungsnoten schreibst?</p>
      ${normalWarn}${summary}
      <ol class="subject-list">${items}</ol>
      <div class="scale-legend"><span class="legend-good">reicht noch</span><span class="legend-bad">zu tief</span><span class="legend-e">deine Erfahrungsnote</span></div>
    </div>`;

  // 3. Absolut
  const a = w.absolute;
  const rows = a.rows.map((r) => {
    const sub = subjInfo(r.id);
    const fixedS = state.useEntered && state.raw[r.id].s != null;
    const fixedM = state.useEntered && state.raw[r.id].m != null;
    const tie = r.tie ? ` <span class="tie" title="Fachschnitt ${fF(r.f8)} Richtung Prüfung ${r.dir > 0 ? 'aufgerundet' : 'abgerundet'}">${r.dir > 0 ? '↑' : '↓'}</span>` : '';
    return `<tr>
      <th scope="row">${esc(sub.label)}</th>
      <td>${fGs(r.s)}${fixedS ? '*' : ''}</td>
      <td>${fGs(r.m)}${fixedM ? '*' : ''}</td>
      <td><span class="grade-pill ${gradeClass(r.g)}">${fG(r.g)}</span>${tie}</td>
    </tr>`;
  }).join('');
  const avg = state.useEntered ? num(a.costH / 2 / n, true) : num(a.totalH / 2 / n, true);
  const sumText = state.useEntered
    ? `Summe der ${n} offenen Prüfungsnoten: ${fPts(a.costH)}`
    : `Summe aller ${n} Prüfungsnoten: ${fPts(a.totalH)}`;
  const combos = a.combos > 1
    ? `Es gibt ${a.combos} gleich schlechte Kombinationen. Hier siehst du eine möglichst ausgeglichene. Schriftlich und mündlich darfst du auch anders aufteilen, solange die Summe gleich bleibt.`
    : 'Diese Kombination ist die einzige mit dieser Summe. Schriftlich und mündlich darfst du aber anders aufteilen, solange die Summe gleich bleibt.';
  const aj = a.judge;
  const absoluteHtml = `
    <div class="card">
      <p class="card-kicker">3 · Das absolute Minimum</p>
      <p class="big-answer">Im Schnitt <em>${avg}</em> in den Prüfungen</p>
      <p class="muted">${sumText}. Eine halbe Note weniger irgendwo, und es reicht nicht mehr.</p>
      <div class="table-wrap">
        <table class="wc-table">
          <caption class="sr-only">Beispielkombination für den absoluten Worst Case</caption>
          <thead><tr><th scope="col">Fach</th><th scope="col">schriftlich</th><th scope="col">mündlich</th><th scope="col">Maturanote</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${state.useEntered && a.rows.some((r) => state.raw[r.id].s != null || state.raw[r.id].m != null) ? '<p class="muted small">* schon eingetragen</p>' : ''}
      <details class="explain">
        <summary>Gut zu wissen</summary>
        <p>${combos}</p>
        <p>Damit hättest du ${fPts(aj.plusH)} Pluspunkte, ${fPts(aj.minusH)} Mangelpunkte und ${aj.below} ${plural(aj.below, 'Note', 'Noten')} unter 4.</p>
      </details>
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
    toast('Link kopiert. Dein Name ist nicht im Link.');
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
      title: 'Noten aus dem Link laden?',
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
    }
  });

  // EN/EF-Wahl: Beschriftungen neu aufbauen, Noten bleiben
  const pickChoice = (key) => {
    if (!CHOICE_KEYS.includes(key) || key === state.examChoice) return;
    state.examChoice = key;
    buildInputs();
    fillInputs();
    changed();
    $(`#choice-${key}`)?.focus();
  };
  main.addEventListener('click', (e) => {
    const b = e.target.closest('[data-choice]');
    if (b) pickChoice(b.dataset.choice);
  });
  main.addEventListener('keydown', (e) => {
    const b = e.target.closest('[data-choice]');
    if (!b || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const i = CHOICE_KEYS.indexOf(b.dataset.choice);
    const d = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
    pickChoice(CHOICE_KEYS[(i + d + CHOICE_KEYS.length) % CHOICE_KEYS.length]);
  });

  $('#intro-close').addEventListener('click', () => {
    state.introHidden = true;
    $('#intro').hidden = true;
    saveState();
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
      title: 'Alles löschen?',
      text: 'Alle Noten und dein Name werden auf diesem Gerät gelöscht. Das kann nicht rückgängig gemacht werden.',
      ok: 'Ja, alles löschen',
      danger: true,
    });
    if (!yes) return;
    state = { ...defaultState(), tab: state.tab, introHidden: state.introHidden };
    fillInputs();
    saveState();
    renderAll();
    toast('Alles gelöscht.');
  });

  window.addEventListener('hashchange', importFromHash);
}

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

function init() {
  $('#rules-note').textContent =
    `${RULES.title}: Bestanden, wenn Pluspunkte ≥ ${FACTOR} × Mangelpunkte ` +
    `und höchstens ${MAXB} von ${RULES.subjects.length} Noten unter ${RULES.passMark}. ` +
    'Maturanote in Prüfungsfächern = Mittel aus Erfahrungsnote und Prüfungsschnitt (schriftlich + mündlich ÷ 2), ' +
    'gerundet auf halbe Noten; liegt das Mittel genau auf .25 oder .75, wird in Richtung Prüfung gerundet. ' +
    'Erfahrungs- und Zeugnisnoten werden auf halbe Noten gerundet (x.25 und x.75 aufrunden).';
  buildInputs();
  fillInputs();
  bindEvents();
  setTab(state.tab, { scroll: false });
  renderAll();
  importFromHash();
}

init();
