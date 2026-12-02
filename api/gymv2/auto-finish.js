// Habcore Gym (kl30.2, local patch 0034): a workout a trainer took part in (started it, leads it
// as the client, trains the client live or in a group) with no change for COACH_AUTO_FINISH_MIN
// minutes (45 by default, 0 = off) is finished by the server, whether or not any phone or page is
// open: saved into the client's document like a Finish (history, Passa, stats), ending at the last
// change - not 45 minutes later - with a note in its thread. One with no set done is only closed.
// The live channel ends with { how, via: 'auto' }: every device on it drops its copy (gym-live.js
// handleEnded) and a phone that finishes it later is told it has ended, so there is never a second
// copy; a phone that saved it offline writes the same id, which the sync keeps once.
//
// The server has no frontend code, so the saved shape is built here the way lib/finish-workout.js
// buildCompletedWorkout does it for what matters to history and stats: logged rows only (live-session
// bookkeeping removed), entries without a set done dropped, topW, volume. Records the app works out
// at its own Finish (the PR badges of that workout) are not computed here; records read from history
// are.
import crypto from 'node:crypto';
import { LOCAL_FIELDS } from './live-core.js';

const list = v => (Array.isArray(v) ? v : []);
const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const sideSet = s => isMap(s?.sides) && isMap(s.sides.L) && isMap(s.sides.R);
export const setDone = s => !!s && (sideSet(s) ? !!(s.sides.L.done || s.sides.R.done) : !!s.done);
const warm = s => s?.phase === 'warmup' || s?.warmup === true;

const COPY = {
  pl: 'Zakończony automatycznie po {0} min bez aktywności.',
  en: 'Finished automatically after {0} min without activity.'
};
const REPLACED = { pl: 'Zakończony, gdy {0} zaczął nowy trening na żywo.', en: 'Finished when {0} started a new live workout.' };
export const replacedNoteText = (lang, name) => (String(lang || '').toLowerCase().startsWith('pl') ? REPLACED.pl : REPLACED.en).replace('{0}', String(name || '').slice(0, 40) || '?');

/**
 * kl30.6 (0039): the running workout `wid` of `uid` ends because someone started another one in its
 * place ("Zastąp"): saved like an auto finish (at its last change) when a set was done, else dropped.
 * Returns 'saved' | 'discarded' | null (no such running workout).
 */
export function replaceRunning({ live, uid, wid, by, save, langOf = () => 'pl', now = Date.now }) {
  const d = live._load(uid);
  if (!d || d.wid !== wid || d.ended) return null;
  const A = live.render(d);
  const end = num(d.updatedAt) || now();
  if (!anyDone(A)) { live.endAuto(uid, wid, 'discarded', { via: 'replaced', endAt: end }); return 'discarded'; }
  const t = trainerOf(d);
  const w = autoFinished(A, { end, led: t ? { kind: d.by ? 'trainer' : 'live', id: t.id, name: t.name } : null, note: replacedNoteText(langOf(uid), by?.name), idleMin: 0, at: now() });
  delete w.autoEnd;
  save(uid, w);
  live.endAuto(uid, wid, 'saved', { via: 'replaced', endAt: end });
  return 'saved';
}
export const autoNoteText = (lang, min) => (String(lang || '').toLowerCase().startsWith('pl') ? COPY.pl : COPY.en).replace('{0}', String(Math.round(min * 10) / 10));

function row(s) {
  const { planSec, weightOrigin, restSec, ...r } = s;
  if (sideSet(r)) r.sides = { ...r.sides, L: (({ weightOrigin: _a, ...k }) => k)(r.sides.L), R: (({ weightOrigin: _b, ...k }) => k)(r.sides.R) };
  return r;
}
const best = sets => sets.filter(s => setDone(s) && !warm(s)).reduce((m, s) => Math.max(m, sideSet(s) ? Math.max(num(s.sides.L.w), num(s.sides.R.w)) : num(s.w)), 0);
export function volumeOf(w) {
  let v = 0;
  for (const e of list(w?.entries)) for (const s of list(e.sets)) {
    if (warm(s)) continue;
    if (sideSet(s)) { for (const k of ['L', 'R']) if (s.sides[k].done) v += num(s.sides[k].w) * num(s.sides[k].r); }
    else if (s.done) v += num(s.w) * num(s.r);
  }
  return Math.round(v * 100) / 100;
}

/** Whether running workout `A` has any set done. */
export const anyDone = A => list(A?.entries).some(e => list(e?.sets).some(setDone));

/**
 * The finished workout from running workout `A` (live-core render), ending at `end`.
 * `led` = { kind, id, name } of the trainer; `note` = the thread note's text.
 */
export function autoFinished(A, { end, led = null, note = '', idleMin = 45, at = Date.now() }) {
  const w = {};
  for (const k of Object.keys(A || {})) if (k !== 'entries' && k !== 'cur' && !LOCAL_FIELDS.has(k)) w[k] = A[k];
  w.id = String(A.id);
  // kl32: the day it was trained, when the channel never carried one (a device that sent no "d"):
  // without it the workout is on no day (Home's week, the calendars). The gym's clock.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(w.d || ''))) {
    const t = num(A.start) || end;
    try { w.d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t)); } catch { w.d = new Date(t).toISOString().slice(0, 10); }
  }
  w.end = Math.max(num(A.start) || end, end);
  const routineIds = [].concat(A.routineIds ?? (A.routineId ? [A.routineId] : []));
  w.routineIds = routineIds;
  w.routineId = routineIds[0] ?? null;
  w.entries = list(A.entries).map(e => {
    const out = { id: e.id, sets: list(e.sets).map(row), topW: best(list(e.sets)) || null, target: e.target || null };
    for (const k of ['rid', 'planned', 'sg', 'brand', 'muscleSnapshot']) if (e[k]) out[k] = e[k];
    if (e.noProg === true) out.noProg = true;
    const n = String(e.note || '').trim();
    if (n) { out.note = n; if (e.notePin) out.notePin = true; }
    return out;
  }).filter(e => e.sets.some(setDone));
  // A superset tag nobody shares any more (cleanupSg).
  const sgCount = {};
  for (const e of w.entries) if (e.sg) sgCount[e.sg] = (sgCount[e.sg] || 0) + 1;
  for (const e of w.entries) if (e.sg && sgCount[e.sg] < 2) delete e.sg;
  w.vol = volumeOf(w);
  if (led && !w.led) w.led = led;
  w.autoEnd = { at, idleMin };
  const notes = list(w.notes).filter(isMap);
  if (!notes.length && String(w.note || '').trim()) notes.push({ id: 'n0', text: String(w.note).trim(), at: num(w.start) || at, by: null });
  notes.push({ id: 'nauto' + crypto.randomBytes(3).toString('hex'), text: note, at, by: { id: 'system', name: 'Habcore Gym', role: 'system' } });
  w.notes = notes;
  return w;
}

/** The trainer of a channel: who started it, else the trainer's device heard of last. */
export function trainerOf(d) {
  if (d?.by?.id) return { id: String(d.by.id), name: String(d.by.name || '') };
  let t = null;
  for (const v of Object.values(d?.devs || {})) if (v?.actor && (!t || v.at > t.at)) t = { at: v.at, id: String(v.actor.id), name: String(v.actor.name || '') };
  return t ? { id: t.id, name: t.name } : null;
}

/**
 * One pass: every led channel idle for `idleMin` minutes is finished. `save(uid, w)` writes the
 * workout into the client's document ('saved' | 'exists'); `langOf(uid)`; `log(uid, rec)`.
 * Returns what it did: [{ uid, wid, how }].
 */
export function sweepIdle({ live, idleMin, save, langOf = () => 'pl', log = () => {}, after = () => {}, now = Date.now }) {
  if (!live || !(idleMin > 0)) return [];
  const out = [];
  for (const { uid, d } of live.idleLed(idleMin * 60000)) {
    try {
      const A = live.render(d);
      const end = num(d.updatedAt) || now();
      if (!anyDone(A)) {
        if (live.endAuto(uid, d.wid, 'discarded', { idleMin, endAt: end })) { out.push({ uid, wid: d.wid, how: 'discarded' }); log(uid, { ev: 'live-auto-discarded', wid: d.wid, idleMin }); }
        continue;
      }
      const t = trainerOf(d);
      const led = t ? { kind: d.by ? 'trainer' : 'live', id: t.id, name: t.name } : null;
      const w = autoFinished(A, { end, led, note: autoNoteText(langOf(uid), idleMin), idleMin, at: now() });
      const r = save(uid, w);
      if (live.endAuto(uid, d.wid, 'saved', { idleMin, endAt: end })) {
        out.push({ uid, wid: d.wid, how: r === 'exists' ? 'exists' : 'saved' });
        log(uid, { ev: 'live-auto-saved', wid: d.wid, idleMin, end, sets: w.entries.reduce((n, e) => n + e.sets.filter(setDone).length, 0), wrote: r });
        after(uid, w, r);
      }
    } catch (e) { console.error('gymv2 auto finish', uid, e.message); }
  }
  return out;
}
