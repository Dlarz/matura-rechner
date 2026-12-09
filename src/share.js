/**
 * Kodierung der Noten fuer den Teilen-Link (URL-Hash) und Umwandlung
 * der Roh-Eingaben in das Rechenformat. Ohne DOM, testbar.
 *
 * Roh-Zustand ("raw"), so wie die Oberflaeche ihn speichert:
 *   Pruefungsfach:      { e: "4.37", s: 7|null, m: 8|null }   (s/m in Halben)
 *   Fach ohne Pruefung: { z: "4.5" }
 *
 * Link-Format: #n1=<Wert>,<Wert>,...  (Reihenfolge wie RULES.subjects,
 * Pruefungsfach = 3 Werte e,s,m; sonst 1 Wert; leer = nicht eingegeben).
 * Der Name wird bewusst NICHT kodiert.
 */
import { RULES } from './rules.js';
import { parseAverage, isValidHalves } from './calc.js';

const PREFIX = 'n1=';

/** Leerer Roh-Zustand. */
export function emptyRaw(rules = RULES) {
  const raw = {};
  for (const s of rules.subjects) raw[s.id] = s.exam ? { e: '', s: null, m: null } : { z: '' };
  return raw;
}

/** Roh-Zustand -> Rechenformat (ungueltige Eingaben zaehlen als leer). */
export function rawToValues(raw, rules = RULES) {
  const values = {};
  const half = (str) => {
    const p = parseAverage(str, rules);
    return p.ok ? p.halves : null;
  };
  for (const s of rules.subjects) {
    const r = raw?.[s.id] ?? {};
    if (s.exam) {
      values[s.id] = {
        e: half(r.e),
        s: isValidHalves(r.s, rules) ? r.s : null,
        m: isValidHalves(r.m, rules) ? r.m : null,
      };
    } else {
      values[s.id] = { z: half(r.z) };
    }
  }
  return values;
}

const halvesToStr = (h) => (h == null ? '' : String(h / 2));
const cleanAvg = (str) => String(str ?? '').trim().replace(',', '.').replace(/[^0-9.]/g, '').slice(0, 12);

/** Roh-Zustand -> Hash-String (ohne "#"). */
export function encodeShare(raw, rules = RULES) {
  const parts = [];
  for (const s of rules.subjects) {
    const r = raw?.[s.id] ?? {};
    if (s.exam) parts.push(cleanAvg(r.e), halvesToStr(r.s), halvesToStr(r.m));
    else parts.push(cleanAvg(r.z));
  }
  while (parts.length && parts[parts.length - 1] === '') parts.pop();
  return PREFIX + parts.join(',');
}

/**
 * Hash-String -> Roh-Zustand, oder null, wenn der Hash keine Noten enthaelt
 * bzw. ungueltig ist.
 */
export function decodeShare(hash, rules = RULES) {
  const h = String(hash ?? '').replace(/^#/, '');
  if (!h.startsWith(PREFIX)) return null;
  let parts;
  try {
    parts = decodeURIComponent(h.slice(PREFIX.length)).split(',');
  } catch {
    return null;
  }
  const expected = rules.subjects.reduce((a, s) => a + (s.exam ? 3 : 1), 0);
  if (parts.length > expected) return null;
  while (parts.length < expected) parts.push('');

  const raw = emptyRaw(rules);
  let i = 0;
  const avg = (str) => {
    const c = cleanAvg(str);
    const p = parseAverage(c, rules);
    return p.ok ? c : '';
  };
  const exam = (str) => {
    if (str === '') return null;
    const n = Number(str);
    const hh = n * 2;
    return isValidHalves(hh, rules) ? hh : null;
  };
  for (const s of rules.subjects) {
    if (s.exam) {
      raw[s.id] = { e: avg(parts[i]), s: exam(parts[i + 1]), m: exam(parts[i + 2]) };
      i += 3;
    } else {
      raw[s.id] = { z: avg(parts[i]) };
      i += 1;
    }
  }
  return raw;
}

/** Enthaelt der Roh-Zustand irgendeine Note? */
export function hasAnyGrade(raw, rules = RULES) {
  return rules.subjects.some((s) => {
    const r = raw?.[s.id] ?? {};
    return s.exam ? (cleanAvg(r.e) !== '' || r.s != null || r.m != null) : cleanAvg(r.z) !== '';
  });
}

/** Sind zwei Roh-Zustaende inhaltlich gleich? */
export function sameRaw(a, b, rules = RULES) {
  return encodeShare(a, rules) === encodeShare(b, rules);
}
