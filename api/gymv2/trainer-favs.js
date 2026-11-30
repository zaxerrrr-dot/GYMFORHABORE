// Habcore Gym (kl30, local patch 0032): "Ulubione trenerów" - one list of exercises for the whole
// gym, shared by every trainer and seen only by trainers.
//
// It fills itself: every exercise a trainer gives a client (a plan or a workout written while
// leading the client, a live workout's ops from a trainer, a group workout) counts once per client
// workout or plan it lands in. A trainer can also add one by hand (it then stays, even at 0) or
// take one out: an exercise taken out is not counted again for HIDE_DAYS, unless a trainer adds it
// back by hand sooner; after that the next use brings it back from 1.
//
// Privacy: the list holds exercise ids, counts and times only. To count an exercise once per
// workout or plan, `seen` keeps a short hash of (client, workout/plan, exercise) and the time,
// pruned after SEEN_DAYS - no client id, name or workout is stored in the clear.
//
// State: DATA_DIR/gymv2-trainer-favs.json (temp-then-rename, a .bak beside it).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const HIDE_DAYS = 30;
export const SEEN_DAYS = 180;
export const SEEN_MAX = 50000;
export const ITEMS_MAX = 3000;
const DAY = 86400000;
const EX_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const list = v => (Array.isArray(v) ? v : []);
const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
export const exOk = id => typeof id === 'string' && EX_RE.test(id) && id !== '__proto__' && id !== 'constructor' && id !== 'prototype';

/** The exercise ids of a workout's entries or a plan's exercises, in order, once each. */
export function exIdsOf(x) {
  const out = [];
  for (const e of [...list(x?.entries), ...list(x?.ex)]) {
    const id = e && typeof e === 'object' ? String(e.id ?? '') : '';
    if (exOk(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** Ids of the client's own exercises (S.customEx): nobody else can use them, so they never count. */
export const customIdsOf = S => new Set(list(S?.customEx).filter(isMap).map(e => String(e.id)));

/**
 * What a write added, workout by workout and plan by plan: [{ cid, ids }] where `cid` is
 * 'w:<id>' or 'r:<id>' and `ids` the exercises that were not in that workout / plan before
 * (all of them for a new one).
 */
export function addedExercises(cur, next) {
  const out = [];
  for (const [k, p] of [['workouts', 'w:'], ['routines', 'r:']]) {
    const old = new Map(list(cur?.[k]).filter(x => isMap(x) && x.id != null).map(x => [String(x.id), new Set(exIdsOf(x))]));
    for (const x of list(next?.[k])) {
      if (!isMap(x) || x.id == null || x.deleted) continue;
      const had = old.get(String(x.id)) || new Set();
      const ids = exIdsOf(x).filter(id => !had.has(id));
      if (ids.length) out.push({ cid: p + String(x.id), ids });
    }
  }
  // The running workout (S.active) of a trainer leading the client in the app.
  if (isMap(next?.active) && next.active.id != null) {
    const had = isMap(cur?.active) && String(cur.active.id) === String(next.active.id) ? new Set(exIdsOf(cur.active)) : new Set();
    const ids = exIdsOf(next.active).filter(id => !had.has(id));
    if (ids.length) out.push({ cid: 'w:' + String(next.active.id), ids });
  }
  return out;
}

export function createTrainerFavs({ file, now = () => Date.now() }) {
  const empty = () => ({ v: 1, items: {}, seen: {}, backfill: null });
  let doc = null;
  let fresh = false;
  function load() {
    for (const f of [file, file + '.bak']) {
      try {
        const d = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (isMap(d)) return Object.assign(empty(), d, { items: isMap(d.items) ? d.items : {}, seen: isMap(d.seen) ? d.seen : {} });
      } catch (e) { if (e.code !== 'ENOENT' && f === file) console.error('trainer favs unreadable, trying .bak:', e.message); }
    }
    return null;
  }
  function save() {
    const text = JSON.stringify(doc);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    for (const f of [file, file + '.bak']) {
      const tmp = f + '.tmp';
      fs.writeFileSync(tmp, text, { mode: 0o600 });
      fs.renameSync(tmp, f);
    }
  }
  doc = load();
  if (!doc) { doc = empty(); fresh = true; }
  // Object.create(null) semantics without the prototype: own keys only.
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const hidden = (it, t) => !!it?.off && t < it.off + HIDE_DAYS * DAY;
  const seenKey = (uid, cid, ex) => crypto.createHash('sha256').update(`tf1|${uid}|${cid}|${ex}`).digest('base64url').slice(0, 22);

  function prune(t) {
    const keys = Object.keys(doc.seen);
    const old = t - SEEN_DAYS * DAY;
    for (const k of keys) if (!(doc.seen[k] > old)) delete doc.seen[k];
    const left = Object.keys(doc.seen);
    if (left.length > SEEN_MAX) left.sort((a, b) => doc.seen[a] - doc.seen[b]).slice(0, left.length - SEEN_MAX).forEach(k => delete doc.seen[k]);
    const items = Object.keys(doc.items);
    if (items.length > ITEMS_MAX) {
      items.filter(k => !doc.items[k].pin).sort((a, b) => (doc.items[a].n - doc.items[b].n) || (doc.items[a].last - doc.items[b].last))
        .slice(0, items.length - ITEMS_MAX).forEach(k => delete doc.items[k]);
    }
  }

  /**
   * Exercises a trainer gave client `uid` in workout / plan `cid`: each counts once per (client,
   * cid). `skip` = the client's own exercise ids. Returns how many counted. Saves unless `noSave`.
   */
  function record(uid, cid, ids, { t = now(), skip = null, noSave = false } = {}) {
    if (!uid || !cid) return 0;
    let n = 0;
    for (const ex of list(ids)) {
      if (!exOk(ex) || (skip && skip.has(ex))) continue;
      const k = seenKey(uid, cid, ex);
      if (own(doc.seen, k)) continue;
      doc.seen[k] = t;
      const it = own(doc.items, ex) ? doc.items[ex] : null;
      if (it && hidden(it, now())) continue;               // taken out: not counted for HIDE_DAYS
      if (!it) doc.items[ex] = { n: 0, first: t, last: t };
      const x = doc.items[ex];
      if (x.off) { delete x.off; x.n = 0; x.first = t; }   // the hiding ran out: back from 1
      x.n = (Number(x.n) || 0) + 1;
      if (!(x.last >= t)) x.last = t;
      n++;
    }
    if (n || ids?.length) { prune(now()); if (!noSave) save(); }
    return n;
  }

  /** By hand: on = add (stays even at 0, comes back at once), off = take out (hidden HIDE_DAYS). */
  function set(ex, on, by = null) {
    if (!exOk(ex)) return null;
    const t = now();
    const it = own(doc.items, ex) ? doc.items[ex] : null;
    if (on) {
      const x = it || (doc.items[ex] = { n: 0, first: t, last: t });
      delete x.off;
      x.pin = t;
      if (by) x.pinBy = String(by).slice(0, 40);
    } else {
      if (!it) doc.items[ex] = { n: 0, first: t, last: t };
      const x = doc.items[ex];
      x.off = t; x.n = 0; delete x.pin; delete x.pinBy;
    }
    save();
    return view(ex);
  }

  function view(ex) {
    const x = doc.items[ex];
    return x ? { id: ex, n: Number(x.n) || 0, last: Number(x.last) || 0, pin: !!x.pin } : null;
  }
  /** The list: shown items (not taken out; used at least once or added by hand). */
  function items() {
    const t = now();
    const out = [];
    for (const ex of Object.keys(doc.items)) {
      const x = doc.items[ex];
      if (x.off && (hidden(x, t) || !(x.n > 0))) continue;
      if (!(x.n > 0) && !x.pin) continue;
      out.push(view(ex));
    }
    return out.sort((a, b) => (b.n - a.n) || (b.last - a.last) || a.id.localeCompare(b.id));
  }

  return { file, record, set, items, save, isFresh: () => fresh, doc: () => doc, setBackfill: info => { doc.backfill = info; save(); fresh = false; } };
}

/**
 * The first fill, from what trainers already gave clients (run once, when the file is new):
 *  - workouts a trainer led (w.led kind trainer/group/live/joint, the old fixed group name, a
 *    joined workout's merge record);
 *  - workouts and plans a trainer wrote while leading the client (the client's gymv2 log);
 *  - plans a trainer planned sessions with (S.sessions by a trainer).
 * `clients` = [{ uid, state, log }] (log = the client's gymv2 log records, any order).
 */
export function backfill(favs, clients, { isTrainerId = () => true } = {}) {
  let counted = 0, sources = 0;
  const LED = new Set(['trainer', 'group', 'live', 'joint']);
  for (const { uid, state: S, log } of clients) {
    if (!uid || !isMap(S)) continue;
    const skip = customIdsOf(S);
    const wById = new Map(list(S.workouts).filter(isMap).map(w => [String(w.id), w]));
    const rById = new Map(list(S.routines).filter(isMap).map(r => [String(r.id), r]));
    const tOf = w => Number(w.end) || Number(w.start) || Date.parse(String(w.d || '') + 'T12:00:00Z') || Date.now();
    for (const w of wById.values()) {
      const byTrainer = (isMap(w.led) && LED.has(w.led.kind)) || w.name === 'Trening z trenerem' || w.name === 'Workout with trainer' || isMap(w.gymMerge);
      if (!byTrainer || w.deleted) continue;
      sources++;
      counted += favs.record(uid, 'w:' + w.id, exIdsOf(w), { t: tOf(w), skip, noSave: true });
    }
    for (const r of list(log)) {
      if (!isMap(r) || r.ev !== 'write' || !isMap(r.changes) || !r.by?.id || !isTrainerId(String(r.by.id))) continue;
      const t = Number(r.at) || Date.now();
      for (const [k, p, by] of [['workouts', 'w:', wById], ['routines', 'r:', rById]]) {
        const c = r.changes[k];
        if (!isMap(c)) continue;
        for (const x of [...list(c.added), ...list(c.changed)]) {
          const it = by.get(String(x?.id));
          if (!it || it.deleted) continue;
          sources++;
          counted += favs.record(uid, p + it.id, exIdsOf(it), { t, skip, noSave: true });
        }
      }
    }
    for (const s of list(S.sessions)) {
      if (!isMap(s) || s.cx || !s.rid) continue;
      const trainerMade = (s.by?.role === 'trainer') || (s.tr?.id && isTrainerId(String(s.tr.id)));
      const r = rById.get(String(s.rid));
      if (!trainerMade || !r || r.deleted) continue;
      sources++;
      counted += favs.record(uid, 'r:' + r.id, exIdsOf(r), { t: Number(s.at) || Date.now(), skip, noSave: true });
    }
  }
  favs.setBackfill({ at: Date.now(), counted, sources, items: favs.items().length });
  return { counted, sources, items: favs.items().length };
}
