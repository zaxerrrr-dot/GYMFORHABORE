// Habcore Gym (kl20, local patch 0022): "Społeczność", the gym's own community. People of the one gym
// on this server who said yes to it see each other's public workouts on a wall, follow each other,
// like and comment, and have a public profile with a few numbers.
//
// Privacy first (training data is health data, GDPR art. 9):
//  - off until a person gives a consent of its own (versioned text, hash, time; withdrawn any time);
//  - nobody outside the gym, nobody without the consent, sees or does anything here;
//  - a workout is public only when its owner's rules say so: `w.vis` on the workout itself
//    ('gym' | 'me', written by the owner's app, so it syncs and exports with the workout), else the
//    default that was in force when the workout ended (`defLog`), and never a workout from before
//    the consent unless the person chose to show those too;
//  - the trainer/client notes of a workout (kl14), set notes, photos, videos, heart rate, calories
//    and body weight never leave the document here; the Body module only as "body" switched on;
//  - blocking hides two people from each other; staff (trainers, admins) hide or delete comments
//    and can suspend a person; three reports from different people hide a comment until staff look.
//
// State: DATA_DIR/social.json (temp-then-rename, a .bak beside it). The workouts themselves stay in
// each person's own document and are read through the server's state cache.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createWindow } from '../rate-limit.js';
import { streakWalk } from '../coach/core/streak.js';
import { workoutVolume, workoutSets } from '../trainers/projections.js';

export const COMMENT_MAX = 500;
export const REPORT_NOTE_MAX = 300;
export const WALL_PAGE = 20;
export const ACTS_MAX = 100;
export const AUTO_HIDE_REPORTS = 3;
export const REPORT_REASONS = ['spam', 'offensive', 'harassment', 'personal', 'other'];
export const SHOW_KEYS = ['workouts', 'volume', 'records', 'streak', 'body', 'kcal'];
// kcal (kl25): off until the person switches it on - the consent text and the policy say calories are not shown.
export const SHOW_DEFAULT = { workouts: true, volume: true, records: true, streak: true, body: false, kcal: false };

export const SOCIAL_CONSENT = {
  v: 1,
  pl: 'Dołączając do Społeczności, zgadzasz się, żeby inni członkowie siłowni Habcore, którzy też do niej dołączyli (klienci, trenerzy i administrator), widzieli twoje imię, zdjęcie profilowe i treningi, które oznaczysz jako publiczne: nazwę, datę, czas trwania, ćwiczenia, serie, obciążenia, objętość i rekordy, a także twoje statystyki, polubienia i komentarze. To dane o twojej aktywności fizycznej, czyli dane dotyczące zdrowia. Nie pokazujemy notatek do treningów, zdjęć, tętna ani danych z modułu „Ciało” (waga, BMI, skład ciała), chyba że osobno je włączysz. Zgoda jest dobrowolna i nie wpływa na korzystanie z reszty aplikacji. Możesz ją cofnąć w każdej chwili w ustawieniach Społeczności – twój profil i treningi od razu znikną, a twoje polubienia, komentarze i obserwowania zostaną usunięte.',
  en: 'By joining the Community you agree that other members of the Habcore gym who joined it too (clients, trainers and the administrator) can see your name, profile picture and the workouts you mark as public: name, date, duration, exercises, sets, loads, volume and records, as well as your stats, likes and comments. This is data about your physical activity, which is data concerning health. We do not show workout notes, photos, heart rate or data from the Body module (weight, BMI, body composition) unless you switch it on separately. The consent is voluntary and does not affect the rest of the app. You can withdraw it at any time in the Community settings: your profile and workouts disappear at once, and your likes, comments and follows are deleted.'
};
export const socialConsentHash = () => crypto.createHash('sha256').update(`social|${SOCIAL_CONSENT.v}|${SOCIAL_CONSENT.pl}|${SOCIAL_CONSENT.en}`).digest('hex').slice(0, 32);

const list = v => (Array.isArray(v) ? v : []);
const str = v => (typeof v === 'string' ? v : '');
const num = v => (Number.isFinite(+v) ? +v : 0);
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const newId = p => p + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
const DAY = 86400000;

/* ---------- text ---------- */
/** A comment as it is stored: plain text, no markup, no control or direction characters, cut to `max`. */
export function cleanText(v, max = COMMENT_MAX) {
  return str(v)
    .replace(/<\/?[a-zA-Z!][^>]{0,300}>/g, '')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g, ' ')
    .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n')
    .trim().slice(0, max).trim();
}
// A short list of words nobody needs in a gym's comments (Apple guideline 1.2 asks for a filter).
// Whole words only, Polish letters folded; staff moderation is what really keeps the place civil.
const BAD = ['kurwa', 'kurwy', 'kurwo', 'kurwą', 'chuj', 'chuju', 'chuja', 'huj', 'jebac', 'jebany', 'jebana', 'pierdol', 'pierdole', 'spierdalaj', 'wypierdalaj', 'pizda', 'pizdo', 'cipa', 'pedal', 'pedale', 'ciota', 'cwel', 'szmata', 'dziwka', 'debil', 'debilu',
  'fuck', 'fucking', 'fucker', 'motherfucker', 'shit', 'bitch', 'cunt', 'asshole', 'faggot', 'nigger', 'retard', 'whore', 'slut'];
const fold = s => str(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');
const BAD_SET = new Set(BAD.map(fold));
/** True when the text has a word of the list. */
export function badWord(text) {
  return fold(text).split(/[^a-z0-9]+/).some(w => w && (BAD_SET.has(w) || BAD_SET.has(w.replace(/(.)\1+/g, '$1'))));
}

/* ---------- the store ---------- */
const emptyDoc = () => ({ v: 1, users: {}, follows: [], blocks: [], likes: {}, comments: [], reports: [], bans: {}, acts: {} });
export function createSocialStore({ file }) {
  function load() {
    for (const f of [file, file + '.bak']) {
      try {
        const d = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (isObj(d)) { const e = emptyDoc(); for (const k of Object.keys(e)) if (typeof d[k] !== typeof e[k] || Array.isArray(d[k]) !== Array.isArray(e[k])) d[k] = e[k]; return d; }
      } catch (e) { if (e.code !== 'ENOENT' && f === file) console.error('social.json unreadable, trying .bak:', e.message); }
    }
    return null;
  }
  let doc = load() || emptyDoc();
  function save() {
    const text = JSON.stringify(doc);
    for (const f of [file, file + '.bak']) {
      const tmp = f + '.tmp';
      fs.writeFileSync(tmp, text, { mode: 0o600 });
      fs.renameSync(tmp, f);
    }
  }
  return { get: () => doc, save };
}

/* ---------- a person's rules ---------- */
/** The default visibility in force at time `ts`: the last change at or before it, 'me' before the first. */
export function defAt(u, ts) {
  let out = 'me';
  for (const e of list(u?.defLog)) { if (num(e.at) <= ts) out = e.def === 'gym' ? 'gym' : 'me'; else break; }
  return out;
}
export const workoutAt = w => num(w?.end) || num(w?.start) || (/^\d{4}-\d{2}-\d{2}$/.test(str(w?.d)) ? Date.parse(w.d + 'T12:00:00Z') : 0);
/** 'gym' or 'me' for one workout of `u` (social.json users[uid]). */
export function visOf(u, w) {
  if (w?.vis === 'gym' || w?.vis === 'me') return w.vis;
  return defAt(u, workoutAt(w));
}
const showOf = u => ({ ...SHOW_DEFAULT, ...(isObj(u?.show) ? Object.fromEntries(SHOW_KEYS.filter(k => typeof u.show[k] === 'boolean').map(k => [k, u.show[k]])) : {}) });

/* ---------- a workout as others may see it ---------- */
const SET_DROP = new Set(['note', 'media', 'video', 'videos', 'hr', 'kcal', 'photo', 'photos', 'at', 'sid']);
const LOAD_KEYS = new Set(['w', 'topW', 'weight', 'e1rm', 'load']);
function cleanSet(s, noLoad, depth = 0) {
  if (!isObj(s) || depth > 3) return null;
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (SET_DROP.has(k) || (noLoad && LOAD_KEYS.has(k))) continue;
    if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') { if (v.length <= 24) out[k] = v; }
    else if (Array.isArray(v)) { if (v.length <= 20) { const a = v.map(x => (isObj(x) ? cleanSet(x, noLoad, depth + 1) : typeof x === 'number' ? x : null)).filter(x => x !== null); if (a.length) out[k] = a; } }
    else if (isObj(v)) { const o = cleanSet(v, noLoad, depth + 1); if (o) out[k] = o; }
  }
  return out;
}
/** What leaves the owner's document: the sets and what names them. No notes, media, pulse, body weight. */
export function publicWorkout(w, { volume = true, records = true } = {}) {
  const noLoad = !volume;
  const entries = list(w?.entries).filter(e => isObj(e) && e.id != null).slice(0, 60).map(e => {
    const o = { id: String(e.id).slice(0, 80), sets: list(e.sets).slice(0, 60).map(s => cleanSet(s, noLoad)).filter(Boolean) };
    if (isObj(e.target)) { const t = cleanSet(e.target, noLoad); if (t) o.target = t; }
    if (e.sg && typeof e.sg !== 'object') o.sg = String(e.sg).slice(0, 24);
    if (isObj(e.muscleSnapshot)) { const m = cleanSet(e.muscleSnapshot, false); if (m) o.muscleSnapshot = m; }
    return o;
  });
  const led = isObj(w?.led) && ['trainer', 'group', 'live', 'joint', 'buddy'].includes(w.led.kind) ? { kind: w.led.kind, name: str(w.led.name).slice(0, 40) } : null;
  return {
    id: String(w.id), d: str(w.d).slice(0, 10), start: num(w.start) || null, end: num(w.end) || null,
    name: str(w.name).slice(0, 80), entries,
    prs: records ? list(w.prs).filter(x => typeof x === 'string').slice(0, 60) : [],
    ...(led ? { led } : {}),
  };
}
const volOf = w => { const v = Number(w?.vol); return Number.isFinite(v) && v >= 0 ? Math.round(v) : workoutVolume(w); };
const isWarm = s => s?.phase === 'warmup' || (s?.phase == null && s?.warmup === true);
function repsOf(w) {
  let n = 0;
  for (const e of list(w?.entries)) for (const s of list(e?.sets)) {
    if (!isObj(s) || isWarm(s)) continue;
    if (isObj(s.sides)) { for (const k of ['L', 'R']) if (s.sides[k]?.done) n += num(s.sides[k].r); } else if (s.done) n += num(s.r);
  }
  return n;
}
/** The numbers of a card, counted on the server so a card and the gym's totals agree. */
export function factsOf(w, { volume = true, records = true, kcal = false } = {}) {
  const ms = num(w?.end) > num(w?.start) && num(w?.start) > 0 ? num(w.end) - num(w.start) : 0;
  // kl25: calories only when the person chose to show them (measured, else the estimate saved at Finish).
  const measured = Math.round(num(w?.kcal ?? w?.calories)), est = Math.round(num(w?.kcalEst));
  const k = kcal ? (measured > 0 && measured < 5000 ? { kcal: measured } : est > 0 && est < 5000 ? { kcal: est, kcalEst: true } : {}) : {};
  return {
    ms, vol: volume ? volOf(w) : null, sets: workoutSets(w), reps: repsOf(w),
    exercises: list(w?.entries).filter(isObj).length, prs: records ? list(w?.prs).length : 0, ...k,
  };
}

/* ---------- days ---------- */
const warsawDay = (t = Date.now()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
const dayMs = iso => Date.parse(iso + 'T12:00:00Z');
const isoOf = t => new Date(t).toISOString().slice(0, 10);
const mondayOf = iso => isoOf(dayMs(iso) - ((new Date(dayMs(iso)).getUTCDay() + 6) % 7) * DAY);

/* ---------- pushes ---------- */
const COPY = {
  pl: { follow: '{0} obserwuje cię w Społeczności', like: '{0} lubi twój trening', comment: '{0}: nowy komentarz do twojego treningu', reply: '{0} odpowiada na twój komentarz' },
  en: { follow: '{0} follows you in the Community', like: '{0} likes your workout', comment: '{0} commented on your workout', reply: '{0} replied to your comment' },
};
const fill = (s, ...a) => a.reduce((t, v, i) => t.split('{' + i + '}').join(String(v)), s);
export function socialPush(lang, kind, name, { wname = '', text = '', owner = '', wid = '' } = {}) {
  const c = String(lang || '').toLowerCase().startsWith('pl') ? COPY.pl : COPY.en;
  const title = fill(c[kind] || c.like, str(name).slice(0, 40) || '?');
  const body = kind === 'follow' ? '' : (wname ? str(wname).slice(0, 40) : '') + (text ? (wname ? ': ' : '') + str(text).replace(/\s+/g, ' ').slice(0, 120) : '');
  const url = kind === 'follow' ? '#/spolecznosc?p=' + encodeURIComponent(owner) : '#/spolecznosc?o=' + encodeURIComponent(owner) + '&w=' + encodeURIComponent(wid);
  return { title, body, tag: 'soc-' + kind + '-' + String(wid || owner).slice(0, 40), url };
}

/* ---------- routes ---------- */
export function socialRoutes({
  file, json, readBody, me, users, isStaff, isMember, isAdmin, isTrainer, readStateCached, audit = () => {},
  sendPush = null, langOf = () => 'en', avatarFile = null, sendFile = null, now = Date.now,
}) {
  const store = createSocialStore({ file });
  const D = () => store.get();
  const userById = id => users().find(u => u.id === id) || null;
  const inGym = u => !!u && !u.disabled && (isStaff(u) || isMember(u));
  const rec = uid => (isObj(D().users[uid]) ? D().users[uid] : null);
  const consented = uid => { const r = rec(uid); return !!(r && isObj(r.consent) && r.consent.hash === socialConsentHash()); };
  const banned = uid => isObj(D().bans[uid]);
  const blockedPair = (a, b) => D().blocks.some(x => (x.a === a && x.b === b) || (x.a === b && x.b === a));
  const follows = (a, b) => D().follows.some(x => x.a === a && x.b === b);
  const roleOf = u => (isAdmin(u) || isTrainer(u) ? 'trainer' : 'member');

  // Listed: the viewer may know this person is in the Community (name, picture, follow button).
  const listed = (viewer, o) => !!o && inGym(o) && consented(o.id) && (viewer.id === o.id || (!banned(o.id) && !blockedPair(viewer.id, o.id)));
  // Seen: the viewer may open the profile and its public workouts.
  const canSee = (viewer, o) => listed(viewer, o) && (viewer.id === o.id || rec(o.id).vis !== 'following' || follows(o.id, viewer.id));

  /* derived per document: the workouts sorted newest first (kept while the state cache keeps the object) */
  const derived = new WeakMap();
  function workoutsOf(uid) {
    const S = readStateCached(uid);
    if (!isObj(S)) return { S: null, ws: [], byId: new Map() };
    let d = derived.get(S);
    if (!d) {
      const ws = list(S.workouts).filter(w => isObj(w) && w.id != null && list(w.entries).length > 0 && workoutAt(w) > 0)
        .map(w => ({ w, id: String(w.id), at: workoutAt(w) })).sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
      d = { S, ws, byId: new Map(ws.map(x => [x.id, x])) };
      derived.set(S, d);
    }
    return d;
  }
  const publicOf = uid => { const u = rec(uid); if (!u || showOf(u).workouts === false) return []; return workoutsOf(uid).ws.filter(x => visOf(u, x.w) === 'gym'); };
  // One workout the viewer may see, or null.
  function seenWorkout(viewer, oid, wid) {
    const o = userById(oid);
    if (!o || !canSee(viewer, o)) return null;
    const u = rec(oid);
    const x = workoutsOf(oid).byId.get(String(wid));
    if (!x || showOf(u).workouts === false || visOf(u, x.w) !== 'gym') return null;
    return { o, u, x };
  }

  /* people */
  function face(u) {
    const S = readStateCached(u.id);
    const a = isObj(S?.avatar) ? S.avatar : null;
    const av = a && isObj(a.m) && typeof a.m.hash === 'string' ? { h: a.m.hash.slice(0, 12) } : a && typeof a.preset === 'string' ? { preset: a.preset.slice(0, 24) } : null;
    return { id: u.id, name: str(u.name).slice(0, 40), ...(av ? { av } : {}), ...(roleOf(u) === 'trainer' ? { trainer: true } : {}) };
  }
  const faceOf = (viewer, uid) => { const u = userById(uid); return u && listed(viewer, u) ? face(u) : null; };

  /* likes and comments */
  const keyOf = (oid, wid) => oid + '|' + wid;
  const likersOf = (viewer, key) => Object.keys(isObj(D().likes[key]) ? D().likes[key] : {}).filter(id => { const u = userById(id); return u && listed(viewer, u); });
  const commentShown = (viewer, c) => !c.hid && (() => { const u = userById(c.by); return !!u && listed(viewer, u); })();
  const commentsOf = (viewer, oid, wid) => D().comments.filter(c => c.o === oid && c.w === wid && commentShown(viewer, c));
  function card(viewer, o, u, x) {
    const sh = showOf(u);
    const key = keyOf(o.id, x.id);
    const likers = likersOf(viewer, key);
    return {
      key, o: face(o), at: x.at, w: publicWorkout(x.w, sh), facts: factsOf(x.w, sh), unit: workoutsOf(o.id).S?.unit === 'lb' ? 'lb' : 'kg',
      likes: likers.length, liked: likers.includes(viewer.id), comments: commentsOf(viewer, o.id, x.id).length,
      ...(viewer.id === o.id ? { mine: true } : {}),
    };
  }
  function namesFor(cards) {
    // Own exercises are named in their owner's document; the catalogue's ids the app knows itself.
    const out = {};
    for (const c of cards) {
      const S = readStateCached(c.o.id);
      const custom = new Map(list(S?.customEx).filter(e => isObj(e) && e.id != null).map(e => [String(e.id), e]));
      for (const e of c.w.entries) {
        const ce = custom.get(e.id);
        if (ce && !out[e.id]) out[e.id] = { name: str(ce.name).slice(0, 80), ...(Array.isArray(ce.primary) ? { primary: ce.primary.slice(0, 8) } : {}), ...(Array.isArray(ce.secondary) ? { secondary: ce.secondary.slice(0, 8) } : {}), ...(typeof ce.muscles === 'string' || Array.isArray(ce.muscles) ? { muscles: ce.muscles } : {}) };
      }
    }
    return out;
  }

  /* activity (the in-app list) and pushes */
  const wants = (uid, kind) => { const r = readStateCached(uid)?.reminder?.social; return !(isObj(r) && r[kind] === false); };
  const pushed = new Set();
  function notify(toId, kind, from, extra = {}) {
    if (toId === from.id) return;
    const to = userById(toId);
    if (!to || !consented(toId) || blockedPair(toId, from.id)) return;
    const acts = Array.isArray(D().acts[toId]) ? D().acts[toId] : (D().acts[toId] = []);
    // One line per person and thing: a like taken back and given again is not a second line.
    const same = a => a.t === kind && a.from === from.id && (a.w || '') === (extra.wid || '') && (kind !== 'comment' && kind !== 'reply');
    if (acts.some(same)) return;
    acts.push({ id: newId('a'), t: kind, from: from.id, at: now(), ...(extra.wid ? { o: extra.owner, w: extra.wid } : {}), ...(extra.cid ? { c: extra.cid } : {}) });
    if (acts.length > ACTS_MAX) acts.splice(0, acts.length - ACTS_MAX);
    if (!sendPush || !wants(toId, kind)) return;
    const once = kind + '|' + from.id + '|' + toId + '|' + (extra.cid || extra.wid || '');
    if (pushed.has(once)) return;
    pushed.add(once); if (pushed.size > 5000) pushed.clear();
    try { sendPush(toId, socialPush(langOf(toId), kind, from.name, { wname: extra.wname, text: extra.text, owner: extra.owner || from.id, wid: extra.wid })); } catch (e) { console.error('social push', e.message); }
  }

  /* removal */
  // Everything a person put into the Community, and everything others put under their workouts.
  function purge(uid, { keepLog = false } = {}) {
    const d = D();
    const before = JSON.stringify([d.users[uid] || null, d.follows.length, d.blocks.length, d.comments.length, Object.keys(d.likes).length, d.reports.length]);
    d.follows = d.follows.filter(x => x.a !== uid && x.b !== uid);
    if (!keepLog) d.blocks = d.blocks.filter(x => x.a !== uid && x.b !== uid);
    const gone = new Set(d.comments.filter(c => c.by === uid || c.o === uid).map(c => c.id));
    d.comments = d.comments.filter(c => !gone.has(c.id));
    for (const k of Object.keys(d.likes)) {
      if (k.startsWith(uid + '|')) { delete d.likes[k]; continue; }
      if (isObj(d.likes[k]) && uid in d.likes[k]) { delete d.likes[k][uid]; if (!Object.keys(d.likes[k]).length) delete d.likes[k]; }
    }
    d.reports = d.reports.filter(r => r.by !== uid && r.o !== uid && !(r.c && gone.has(r.c)));
    delete d.acts[uid];
    for (const k of Object.keys(d.acts)) d.acts[k] = list(d.acts[k]).filter(a => a.from !== uid && a.o !== uid);
    if (keepLog && isObj(d.users[uid])) d.users[uid] = { log: list(d.users[uid].log).slice(-40) };
    else { delete d.users[uid]; delete d.bans[uid]; }
    return before !== JSON.stringify([d.users[uid] || null, d.follows.length, d.blocks.length, d.comments.length, Object.keys(d.likes).length, d.reports.length]);
  }
  // People who left the gym or the server take their Community data with them.
  function sweep() {
    let dirty = false;
    const d = D();
    const ids = new Set([...Object.keys(d.users), ...Object.keys(d.bans), ...Object.keys(d.acts), ...d.follows.flatMap(x => [x.a, x.b]), ...d.blocks.flatMap(x => [x.a, x.b])]);
    for (const id of ids) { const u = userById(id); if (!u || !inGym(u)) dirty = purge(id) || dirty; }
    if (dirty) store.save();
  }
  try { sweep(); } catch (e) { console.error('social sweep', e.message); }
  setInterval(() => { try { sweep(); } catch (e) { console.error('social sweep', e.message); } }, 600000).unref();

  /* limits: per person */
  const LIM = {
    like: createWindow({ max: 60, windowMs: 60000 }),
    comment: createWindow({ max: 8, windowMs: 60000 }),
    commentDay: createWindow({ max: 150, windowMs: DAY }),
    follow: createWindow({ max: 40, windowMs: 60000 }),
    report: createWindow({ max: 10, windowMs: 3600000 }),
    read: createWindow({ max: 240, windowMs: 60000 }),
  };
  setInterval(() => { for (const l of Object.values(LIM)) l.sweep(); }, 300000).unref();
  const limited = (res, name, uid) => {
    const wait = LIM[name].take(uid);
    if (!wait) return false;
    json(res, 429, { error: 'slow down', code: 'rate-limited', retryAfter: wait }, { 'Retry-After': String(wait) });
    return true;
  };

  /* who is asking */
  // `need`: 'member' (of the gym), 'consent' (joined the Community), 'write' (joined and not suspended).
  function who(req, res, need = 'consent') {
    const m = me(req, res); if (!m) return null;
    if (m.acting) { json(res, 403, { error: 'not while leading a client', code: 'acting-forbidden' }); return null; }
    const u = m.self;
    if (!inGym(u)) { json(res, 403, { error: 'members of the gym only', code: 'not-member' }); return null; }
    if (need !== 'member' && !consented(u.id)) { json(res, 403, { error: 'join the Community first', code: 'no-consent' }); return null; }
    if (need === 'write' && banned(u.id)) { json(res, 403, { error: 'suspended in the Community', code: 'suspended' }); return null; }
    if (limited(res, 'read', u.id)) return null;
    return u;
  }
  const settingsOut = u => ({ vis: u.vis === 'following' ? 'following' : 'all', show: showOf(u), def: defAt(u, now()), defLog: list(u.defLog).map(e => ({ at: num(e.at), def: e.def === 'gym' ? 'gym' : 'me' })) });
  const counts = uid => ({ followers: D().follows.filter(x => x.b === uid && consented(x.a) && !banned(x.a)).length, followingCount: D().follows.filter(x => x.a === uid && consented(x.b) && !banned(x.b)).length });
  const unseen = uid => { const s = num(rec(uid)?.seen); const u = userById(uid); return list(D().acts[uid]).filter(a => a.at > s && faceOf(u, a.from) && (!a.w || seenWorkout(u, a.o, a.w))).length; };
  const today = () => warsawDay(now());

  /* a profile's numbers, from the public workouts only (Passa: the app's own walk) */
  function statsOf(o) {
    const u = rec(o.id), sh = showOf(u);
    const pub = publicOf(o.id);
    const month = today().slice(0, 7);
    const out = { workouts: pub.length, month: pub.filter(x => str(x.w.d).slice(0, 7) === month).length };
    if (sh.volume) out.volume = pub.reduce((n, x) => n + volOf(x.w), 0);
    if (sh.streak) { try { const s = streakWalk(workoutsOf(o.id).S || {}, today()); out.streak = num(s.current); out.best = num(s.best); } catch { /* an unreadable history has no streak */ } }
    const count = new Map(), top = new Map();
    for (const x of pub) for (const e of list(x.w.entries)) {
      if (!isObj(e) || e.id == null) continue;
      const id = String(e.id);
      count.set(id, (count.get(id) || 0) + 1);
      for (const s of list(e.sets)) {
        if (!isObj(s) || isWarm(s)) continue;
        const rows = isObj(s.sides) ? ['L', 'R'].map(k => s.sides[k]).filter(r => r?.done) : s.done ? [s] : [];
        for (const r of rows) { const w = num(r.w), reps = num(r.r); const t = top.get(id); if (w > 0 && reps > 0 && (!t || w > t.w || (w === t.w && reps > t.r))) top.set(id, { w, r: reps, d: str(x.w.d).slice(0, 10) }); }
      }
    }
    const fav = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5);
    out.fav = fav.slice(0, 3).map(([id, n]) => ({ id, n }));
    if (sh.records && sh.volume) out.records = fav.filter(([id]) => top.has(id)).map(([id]) => ({ id, ...top.get(id) }));
    if (sh.body) {
      const S = workoutsOf(o.id).S;
      const bw = list(S?.bodyweight).filter(e => isObj(e) && num(e.w) > 0 && typeof e.d === 'string').sort((a, b) => (a.d < b.d ? -1 : 1)).at(-1);
      if (bw) out.body = { w: num(bw.w), d: bw.d.slice(0, 10), unit: S.unit === 'lb' ? 'lb' : 'kg' };
    }
    out.unit = workoutsOf(o.id).S?.unit === 'lb' ? 'lb' : 'kg';
    return out;
  }
  const customNames = (uid, ids) => { const S = readStateCached(uid); const m = new Map(list(S?.customEx).filter(e => isObj(e) && e.id != null).map(e => [String(e.id), str(e.name).slice(0, 80)])); return Object.fromEntries(ids.filter(id => m.has(id)).map(id => [id, { name: m.get(id) }])); };

  const page = (items, before, n) => {
    let from = 0;
    if (before) { const i = before.indexOf(':'); const at = num(before.slice(0, i)), key = before.slice(i + 1); from = items.findIndex(x => x.at < at || (x.at === at && x.key < key)); if (from < 0) from = items.length; }
    const out = items.slice(from, from + n);
    return { out, next: from + n < items.length && out.length ? out.at(-1).at + ':' + out.at(-1).key : null };
  };
  const cardsFor = (viewer, picked) => picked.map(x => card(viewer, x.o, rec(x.o.id), x.x));

  const routes = {};
  routes['GET /api/social/me'] = async (req, res) => {
    const u = who(req, res, 'member'); if (!u) return;
    const r = rec(u.id);
    const joined = users().filter(x => inGym(x) && consented(x.id) && !banned(x.id)).length;
    if (!consented(u.id)) return json(res, 200, { joined: false, consent: { v: SOCIAL_CONSENT.v, hash: socialConsentHash(), pl: SOCIAL_CONSENT.pl, en: SOCIAL_CONSENT.en }, people: joined, staff: isStaff(u) });
    json(res, 200, { joined: true, me: face(u), consent: { v: r.consent.v, at: r.consent.at }, settings: settingsOut(r), suspended: banned(u.id), staff: isStaff(u), unseen: unseen(u.id), ...counts(u.id), people: joined,
      reports: isStaff(u) ? D().reports.filter(x => !x.done).length : 0 });
  };
  // Joining: the consent as it was shown (its hash), and which workouts go public: 'all' (also the
  // ones so far), 'new' (from now on) or 'none' (each one by hand).
  routes['POST /api/social/consent'] = async (req, res) => {
    const u = who(req, res, 'member'); if (!u) return;
    const body = await readBody(req);
    if (str(body.hash) !== socialConsentHash() || body.agree !== true) return json(res, 400, { error: 'the consent text changed, read it again', code: 'bad-consent' });
    const scope = ['all', 'new', 'none'].includes(body.scope) ? body.scope : 'new';
    const t = now();
    const old = rec(u.id) || {};
    const next = { ...old, consent: { v: SOCIAL_CONSENT.v, hash: socialConsentHash(), at: t, lang: str(body.lang).slice(0, 8) || langOf(u.id) }, joined: t,
      log: [...list(old.log), { ev: 'consent', v: SOCIAL_CONSENT.v, hash: socialConsentHash(), at: t, scope }].slice(-40) };
    if (!consented(u.id)) { next.vis = 'all'; next.show = { ...SHOW_DEFAULT }; next.defLog = scope === 'none' ? [] : [{ at: scope === 'all' ? 0 : t, def: 'gym' }]; next.seen = t; }
    D().users[u.id] = next;
    store.save();
    audit(req, 'social.consent', { user: u, msg: 'v' + SOCIAL_CONSENT.v + ' ' + scope });
    json(res, 200, { ok: true, settings: settingsOut(next) });
  };
  routes['POST /api/social/withdraw'] = async (req, res) => {
    const u = who(req, res, 'member'); if (!u) return;
    await readBody(req);
    const r = rec(u.id);
    if (r) r.log = [...list(r.log), { ev: 'withdraw', at: now() }];
    const wasBanned = D().bans[u.id];
    purge(u.id, { keepLog: true });
    // A suspension outlives leaving and joining again.
    if (wasBanned) D().bans[u.id] = wasBanned;
    store.save();
    audit(req, 'social.withdraw', { user: u });
    json(res, 200, { ok: true });
  };
  routes['POST /api/social/settings'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    const body = await readBody(req);
    const r = rec(u.id);
    if (body.vis === 'all' || body.vis === 'following') r.vis = body.vis;
    if (isObj(body.show)) r.show = { ...showOf(r), ...Object.fromEntries(SHOW_KEYS.filter(k => typeof body.show[k] === 'boolean').map(k => [k, body.show[k]])) };
    if ((body.def === 'gym' || body.def === 'me') && body.def !== defAt(r, now())) r.defLog = [...list(r.defLog), { at: now(), def: body.def }].slice(-60);
    store.save();
    json(res, 200, { ok: true, settings: settingsOut(r) });
  };

  routes['GET /api/social/wall'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    const p = new URL(req.url, 'http://x').searchParams;
    const following = p.get('scope') === 'following';
    const n = Math.max(1, Math.min(40, Math.floor(num(p.get('n')) || WALL_PAGE)));
    const items = [];
    for (const o of users()) {
      if (!canSee(u, o)) continue;
      if (following && o.id !== u.id && !follows(u.id, o.id)) continue;
      for (const x of publicOf(o.id)) items.push({ at: x.at, key: keyOf(o.id, x.id), o, x });
    }
    items.sort((a, b) => b.at - a.at || (a.key < b.key ? 1 : -1));
    const { out, next } = page(items, str(p.get('before')), n);
    const cards = cardsFor(u, out);
    json(res, 200, { cards, next, total: items.length, names: namesFor(cards) });
  };
  routes['GET /api/social/workout'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    const p = new URL(req.url, 'http://x').searchParams;
    const s = seenWorkout(u, str(p.get('id')), str(p.get('wid')));
    if (!s) return json(res, 404, { error: 'no such workout', code: 'no-workout' });
    const c = card(u, s.o, s.u, s.x);
    const staff = isStaff(u);
    const comments = commentsOf(u, s.o.id, s.x.id).sort((a, b) => a.at - b.at).map(x => ({
      id: x.id, by: face(userById(x.by)), text: x.text, at: x.at, ...(x.re ? { re: x.re } : {}),
      mine: x.by === u.id, canDelete: x.by === u.id || s.o.id === u.id || staff,
    }));
    json(res, 200, { card: c, comments, names: namesFor([c]), canComment: !banned(u.id) });
  };
  routes['GET /api/social/likes'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    const p = new URL(req.url, 'http://x').searchParams;
    const s = seenWorkout(u, str(p.get('id')), str(p.get('wid')));
    if (!s) return json(res, 404, { error: 'no such workout', code: 'no-workout' });
    json(res, 200, { people: likersOf(u, keyOf(s.o.id, s.x.id)).map(id => face(userById(id))) });
  };
  routes['POST /api/social/like'] = async (req, res) => {
    const u = who(req, res, 'write'); if (!u) return;
    const body = await readBody(req);
    if (limited(res, 'like', u.id)) return;
    const s = seenWorkout(u, str(body.id), str(body.wid));
    if (!s) return json(res, 404, { error: 'no such workout', code: 'no-workout' });
    const key = keyOf(s.o.id, s.x.id);
    const likes = D().likes;
    if (body.on === false) { if (isObj(likes[key])) { delete likes[key][u.id]; if (!Object.keys(likes[key]).length) delete likes[key]; } }
    else {
      if (!isObj(likes[key])) likes[key] = {};
      if (!likes[key][u.id]) { likes[key][u.id] = now(); notify(s.o.id, 'like', u, { owner: s.o.id, wid: s.x.id, wname: s.x.w.name }); }
    }
    store.save();
    const likers = likersOf(u, key);
    json(res, 200, { ok: true, likes: likers.length, liked: likers.includes(u.id) });
  };
  routes['POST /api/social/comment'] = async (req, res) => {
    const u = who(req, res, 'write'); if (!u) return;
    const body = await readBody(req);
    if (limited(res, 'comment', u.id) || limited(res, 'commentDay', u.id)) return;
    const s = seenWorkout(u, str(body.id), str(body.wid));
    if (!s) return json(res, 404, { error: 'no such workout', code: 'no-workout' });
    if (str(body.text).length > COMMENT_MAX * 4) return json(res, 400, { error: 'too long', code: 'too-long' });
    const text = cleanText(body.text);
    if (!text) return json(res, 400, { error: 'write something', code: 'empty' });
    if (badWord(text)) return json(res, 400, { error: 'please keep it civil', code: 'bad-words' });
    const parent = str(body.re) ? D().comments.find(c => c.id === body.re && c.o === s.o.id && c.w === s.x.id && commentShown(u, c)) : null;
    if (str(body.re) && !parent) return json(res, 404, { error: 'that comment is gone', code: 'no-comment' });
    const c = { id: newId('c'), o: s.o.id, w: s.x.id, by: u.id, text, at: now(), ...(parent ? { re: parent.id } : {}) };
    D().comments.push(c);
    if (parent && parent.by !== s.o.id) notify(parent.by, 'reply', u, { owner: s.o.id, wid: s.x.id, wname: s.x.w.name, text, cid: c.id });
    notify(s.o.id, parent && parent.by === s.o.id ? 'reply' : 'comment', u, { owner: s.o.id, wid: s.x.id, wname: s.x.w.name, text, cid: c.id });
    store.save();
    json(res, 200, { ok: true, comment: { id: c.id, by: face(u), text, at: c.at, ...(c.re ? { re: c.re } : {}), mine: true, canDelete: true }, comments: commentsOf(u, s.o.id, s.x.id).length });
  };
  // A comment goes when its author, the owner of the workout it is under, or staff say so.
  routes['POST /api/social/comment/delete'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    const body = await readBody(req);
    const c = D().comments.find(x => x.id === str(body.cid));
    if (!c) return json(res, 404, { error: 'that comment is gone', code: 'no-comment' });
    const staff = isStaff(u);
    if (c.by !== u.id && c.o !== u.id && !staff) return json(res, 403, { error: 'not yours to delete', code: 'not-yours' });
    D().comments = D().comments.filter(x => x.id !== c.id);
    for (const x of D().comments) if (x.re === c.id) delete x.re;
    for (const r of D().reports) if (r.c === c.id && !r.done) r.done = { by: u.id, at: now(), act: 'deleted' };
    for (const k of Object.keys(D().acts)) D().acts[k] = list(D().acts[k]).filter(a => a.c !== c.id);
    store.save();
    if (c.by !== u.id) audit(req, 'social.comment.delete', { user: u, target: userById(c.by) || undefined, msg: staff && c.o !== u.id ? 'staff' : 'owner' });
    json(res, 200, { ok: true });
  };

  routes['GET /api/social/people'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    const p = new URL(req.url, 'http://x').searchParams;
    const q = fold(str(p.get('q')).slice(0, 40)).trim();
    const kind = str(p.get('kind')), of = str(p.get('id')) || u.id;
    let pool = users().filter(o => listed(u, o));
    if (kind === 'followers' || kind === 'following') {
      const target = userById(of);
      if (!target || !canSee(u, target)) return json(res, 404, { error: 'no such profile', code: 'no-profile' });
      const ids = new Set(D().follows.filter(x => (kind === 'followers' ? x.b === of : x.a === of)).map(x => (kind === 'followers' ? x.a : x.b)));
      pool = pool.filter(o => ids.has(o.id));
    }
    if (q) pool = pool.filter(o => fold(o.name).includes(q));
    const people = pool.map(o => ({ ...face(o), following: follows(u.id, o.id), followsMe: follows(o.id, u.id), ...(o.id === u.id ? { me: true } : {}) }))
      .sort((a, b) => fold(a.name).localeCompare(fold(b.name)));
    json(res, 200, { people: people.slice(0, 200), total: people.length });
  };
  routes['GET /api/social/profile'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    const p = new URL(req.url, 'http://x').searchParams;
    const o = userById(str(p.get('id')) || u.id);
    if (!o || !listed(u, o)) return json(res, 404, { error: 'no such profile', code: 'no-profile' });
    const base = { who: face(o), since: str(o.created).slice(0, 10) || null, ...counts(o.id), following: follows(u.id, o.id), followsMe: follows(o.id, u.id), me: o.id === u.id,
      blocked: D().blocks.some(x => x.a === u.id && x.b === o.id) };
    if (!canSee(u, o)) return json(res, 200, { ...base, locked: true });
    const n = Math.max(1, Math.min(40, Math.floor(num(p.get('n')) || WALL_PAGE)));
    const items = publicOf(o.id).map(x => ({ at: x.at, key: keyOf(o.id, x.id), o, x }));
    const { out, next } = page(items, str(p.get('before')), n);
    const cards = cardsFor(u, out);
    const stats = str(p.get('before')) ? null : statsOf(o);
    const ids = stats ? [...new Set([...list(stats.fav).map(x => x.id), ...list(stats.records).map(x => x.id)])] : [];
    json(res, 200, { ...base, ...(stats ? { stats } : {}), cards, next, names: { ...customNames(o.id, ids), ...namesFor(cards) } });
  };
  routes['POST /api/social/follow'] = async (req, res) => {
    const u = who(req, res, 'write'); if (!u) return;
    const body = await readBody(req);
    if (limited(res, 'follow', u.id)) return;
    const o = userById(str(body.id));
    if (!o || o.id === u.id || !listed(u, o)) return json(res, 404, { error: 'no such profile', code: 'no-profile' });
    const d = D();
    if (body.on === false) d.follows = d.follows.filter(x => !(x.a === u.id && x.b === o.id));
    else if (!follows(u.id, o.id)) { d.follows.push({ a: u.id, b: o.id, at: now() }); notify(o.id, 'follow', u, { owner: u.id }); }
    store.save();
    json(res, 200, { ok: true, following: follows(u.id, o.id), ...counts(o.id) });
  };
  // Blocking: neither sees the other here, and what joined them (follows) ends.
  routes['POST /api/social/block'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    const body = await readBody(req);
    const o = userById(str(body.id));
    if (!o || o.id === u.id || !inGym(o)) return json(res, 404, { error: 'no such profile', code: 'no-profile' });
    const d = D();
    if (body.on === false) d.blocks = d.blocks.filter(x => !(x.a === u.id && x.b === o.id));
    else if (!d.blocks.some(x => x.a === u.id && x.b === o.id)) {
      d.blocks.push({ a: u.id, b: o.id, at: now() });
      d.follows = d.follows.filter(x => !((x.a === u.id && x.b === o.id) || (x.a === o.id && x.b === u.id)));
      d.acts[u.id] = list(d.acts[u.id]).filter(a => a.from !== o.id);
      d.acts[o.id] = list(d.acts[o.id]).filter(a => a.from !== u.id);
    }
    store.save();
    json(res, 200, { ok: true, blocked: d.blocks.some(x => x.a === u.id && x.b === o.id) });
  };
  routes['GET /api/social/blocks'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    json(res, 200, { people: D().blocks.filter(x => x.a === u.id).map(x => { const o = userById(x.b); return o ? { id: o.id, name: str(o.name).slice(0, 40), at: x.at } : null; }).filter(Boolean) });
  };

  routes['GET /api/social/activity'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    const seen = num(rec(u.id).seen);
    const items = list(D().acts[u.id]).slice().reverse().map(a => {
      const from = faceOf(u, a.from); if (!from) return null;
      // A workout that is no longer public (or whose owner is out of sight) is not named or linked.
      const x = a.w ? seenWorkout(u, a.o, a.w) : null;
      if (a.w && !x) return null;
      const c = a.c ? D().comments.find(k => k.id === a.c && !k.hid) : null;
      if (a.c && !c) return null;
      return { id: a.id, t: a.t, from, at: a.at, fresh: a.at > seen, ...(x ? { o: a.o, w: a.w, wname: str(x.x.w.name).slice(0, 80) } : {}), ...(c ? { text: c.text.slice(0, 140) } : {}) };
    }).filter(Boolean);
    json(res, 200, { items });
  };
  routes['POST /api/social/activity/seen'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    await readBody(req);
    rec(u.id).seen = now();
    store.save();
    json(res, 200, { ok: true });
  };

  // The gym's week: totals of the public workouts, who trained most often, the longest streaks.
  // No ranking by load: in a small gym that compares bodies, not effort.
  routes['GET /api/social/gym'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    const from = mondayOf(today()), to = isoOf(dayMs(from) + 6 * DAY);
    let workouts = 0, volume = 0, ms = 0;
    const most = [], streaks = [];
    const people = users().filter(o => canSee(u, o));
    for (const o of people) {
      const r = rec(o.id), sh = showOf(r);
      const wk = publicOf(o.id).filter(x => str(x.w.d) >= from && str(x.w.d) <= to);
      workouts += wk.length;
      const kg = workoutsOf(o.id).S?.unit === 'lb' ? 0.45359237 : 1;
      for (const x of wk) { if (sh.volume) volume += volOf(x.w) * kg; ms += factsOf(x.w).ms; }
      if (wk.length) most.push({ who: face(o), n: wk.length });
      if (sh.streak) { try { const s = num(streakWalk(workoutsOf(o.id).S || {}, today()).current); if (s > 0) streaks.push({ who: face(o), n: s }); } catch { /* none */ } }
    }
    const order = (a, b) => b.n - a.n || fold(a.who.name).localeCompare(fold(b.who.name));
    json(res, 200, { from, to, people: people.length, active: most.length, workouts, volume: Math.round(volume), ms, most: most.sort(order).slice(0, 5), streaks: streaks.sort(order).slice(0, 5) });
  };

  routes['GET /api/social/avatar'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    const o = userById(str(new URL(req.url, 'http://x').searchParams.get('id')));
    const hash = o && listed(u, o) ? readStateCached(o.id)?.avatar?.m?.hash : null;
    const f = typeof hash === 'string' && avatarFile ? avatarFile(o.id, hash) : null;
    if (!f || !sendFile || !/^image\//.test(str(f.mime))) return json(res, 404, { error: 'no picture', code: 'no-avatar' });
    await sendFile(res, f, hash);
  };

  /* reports and moderation */
  routes['POST /api/social/report'] = async (req, res) => {
    const u = who(req, res); if (!u) return;
    const body = await readBody(req);
    if (limited(res, 'report', u.id)) return;
    const kind = ['comment', 'profile', 'workout'].includes(body.kind) ? body.kind : null;
    const reason = REPORT_REASONS.includes(body.reason) ? body.reason : 'other';
    let r = null;
    if (kind === 'comment') {
      const c = D().comments.find(x => x.id === str(body.cid));
      if (!c || !seenWorkout(u, c.o, c.w)) return json(res, 404, { error: 'that comment is gone', code: 'no-comment' });
      r = { kind, o: c.by, c: c.id, w: c.w, wo: c.o };
    } else if (kind === 'profile') {
      const o = userById(str(body.id));
      if (!o || o.id === u.id || !inGym(o) || !consented(o.id)) return json(res, 404, { error: 'no such profile', code: 'no-profile' });
      r = { kind, o: o.id };
    } else if (kind === 'workout') {
      const s = seenWorkout(u, str(body.id), str(body.wid));
      if (!s) return json(res, 404, { error: 'no such workout', code: 'no-workout' });
      r = { kind, o: s.o.id, w: s.x.id, wo: s.o.id };
    } else return json(res, 400, { error: 'what is reported?', code: 'bad-kind' });
    const d = D();
    const same = x => !x.done && x.by === u.id && x.kind === r.kind && x.o === r.o && (x.c || '') === (r.c || '') && (x.w || '') === (r.w || '');
    if (!d.reports.some(same)) d.reports.push({ id: newId('r'), by: u.id, ...r, reason, note: cleanText(body.note, REPORT_NOTE_MAX), at: now() });
    if (d.reports.length > 2000) d.reports = d.reports.filter(x => !x.done).concat(d.reports.filter(x => x.done).slice(-500)).sort((a, b) => a.at - b.at);
    // Enough different people: out of sight until staff decide.
    if (r.c && new Set(d.reports.filter(x => !x.done && x.c === r.c).map(x => x.by)).size >= AUTO_HIDE_REPORTS) {
      const c = d.comments.find(x => x.id === r.c);
      if (c && !c.hid) c.hid = { by: 'auto', at: now() };
    }
    store.save();
    audit(req, 'social.report', { user: u, target: userById(r.o) || undefined, msg: kind + ' ' + reason });
    // Staff hear about it at once.
    if (sendPush) for (const s of users().filter(x => isStaff(x) && x.id !== u.id && consented(x.id))) { try { sendPush(s.id, { title: String(langOf(s.id)).startsWith('pl') ? 'Społeczność: nowe zgłoszenie' : 'Community: a new report', body: '', tag: 'soc-report', url: '#/spolecznosc?mod=1' }); } catch { /* fine */ } }
    json(res, 200, { ok: true });
  };
  function staff(req, res) {
    const u = who(req, res, 'member'); if (!u) return null;
    if (!isStaff(u)) { json(res, 403, { error: 'trainers only', code: 'not-trainer' }); return null; }
    return u;
  }
  const plain = id => { const o = userById(id); return o ? { id: o.id, name: str(o.name).slice(0, 40) } : { id, name: '' }; };
  routes['GET /api/social/mod'] = async (req, res) => {
    const u = staff(req, res); if (!u) return;
    const d = D();
    const reports = d.reports.slice().sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || b.at - a.at).slice(0, 200).map(r => {
      const c = r.c ? d.comments.find(x => x.id === r.c) : null;
      return { id: r.id, kind: r.kind, reason: r.reason, note: r.note || '', at: r.at, by: plain(r.by), about: plain(r.o),
        ...(r.c ? { cid: r.c, text: c ? c.text : null, hidden: !!c?.hid } : {}), ...(r.w ? { w: r.w, wo: r.wo } : {}), ...(r.done ? { done: { act: r.done.act, at: r.done.at, by: plain(r.done.by).name } } : {}) };
    });
    const hidden = d.comments.filter(c => c.hid).map(c => ({ id: c.id, text: c.text, at: c.at, by: plain(c.by), hid: { at: c.hid.at, by: c.hid.by === 'auto' ? 'auto' : plain(c.hid.by).name } }));
    const bans = Object.entries(d.bans).map(([id, b]) => ({ ...plain(id), at: b.at, why: b.why || '', by: plain(b.by).name }));
    json(res, 200, { reports, hidden, bans, open: d.reports.filter(r => !r.done).length });
  };
  routes['POST /api/social/mod'] = async (req, res) => {
    const u = staff(req, res); if (!u) return;
    const body = await readBody(req);
    const d = D();
    const op = str(body.op), t = now();
    const closeFor = (pred, act) => { for (const r of d.reports) if (!r.done && pred(r)) r.done = { by: u.id, at: t, act }; };
    if (op === 'hide' || op === 'unhide' || op === 'delete') {
      const c = d.comments.find(x => x.id === str(body.cid));
      if (!c) return json(res, 404, { error: 'that comment is gone', code: 'no-comment' });
      if (op === 'hide') { c.hid = { by: u.id, at: t }; closeFor(r => r.c === c.id, 'hidden'); }
      else if (op === 'unhide') { delete c.hid; closeFor(r => r.c === c.id, 'kept'); }
      else { d.comments = d.comments.filter(x => x.id !== c.id); for (const x of d.comments) if (x.re === c.id) delete x.re; closeFor(r => r.c === c.id, 'deleted'); }
      audit(req, 'social.mod.' + op, { user: u, target: userById(c.by) || undefined });
    } else if (op === 'ban' || op === 'unban') {
      const o = userById(str(body.id));
      if (!o || o.id === u.id) return json(res, 404, { error: 'no such profile', code: 'no-profile' });
      if (isAdmin(o) && !isAdmin(u)) return json(res, 403, { error: 'not an administrator', code: 'not-admin' });
      if (op === 'ban') { d.bans[o.id] = { by: u.id, at: t, why: cleanText(body.why, 200) }; closeFor(r => r.o === o.id, 'suspended'); }
      else delete d.bans[o.id];
      audit(req, 'social.mod.' + op, { user: u, target: o, msg: cleanText(body.why, 200) });
    } else if (op === 'dismiss') {
      const r = d.reports.find(x => x.id === str(body.rid) && !x.done);
      if (!r) return json(res, 404, { error: 'no such report', code: 'no-report' });
      r.done = { by: u.id, at: t, act: 'dismissed' };
    } else return json(res, 400, { error: 'unknown action', code: 'bad-op' });
    store.save();
    json(res, 200, { ok: true });
  };

  // Everything of one's own that lives here, for the person's data export.
  function exportOf(uid) {
    const d = D();
    const name = id => userById(id)?.name || null;
    return {
      about: 'Habcore Gym – Społeczność', at: new Date(now()).toISOString(), profile: d.users[uid] || null,
      following: d.follows.filter(x => x.a === uid).map(x => ({ id: x.b, name: name(x.b), at: x.at })),
      followers: d.follows.filter(x => x.b === uid).map(x => ({ id: x.a, name: name(x.a), at: x.at })),
      blocked: d.blocks.filter(x => x.a === uid).map(x => ({ id: x.b, name: name(x.b), at: x.at })),
      likes: Object.entries(d.likes).filter(([, v]) => isObj(v) && v[uid]).map(([k, v]) => ({ owner: k.split('|')[0], workout: k.split('|').slice(1).join('|'), at: v[uid] })),
      likesReceived: Object.entries(d.likes).filter(([k]) => k.startsWith(uid + '|')).map(([k, v]) => ({ workout: k.split('|').slice(1).join('|'), n: Object.keys(v).length })),
      comments: d.comments.filter(c => c.by === uid).map(c => ({ id: c.id, owner: c.o, workout: c.w, text: c.text, at: c.at, ...(c.re ? { re: c.re } : {}), ...(c.hid ? { hidden: true } : {}) })),
      commentsReceived: d.comments.filter(c => c.o === uid && c.by !== uid && !c.hid).map(c => ({ id: c.id, workout: c.w, by: name(c.by), text: c.text, at: c.at })),
      reports: d.reports.filter(r => r.by === uid).map(r => ({ kind: r.kind, reason: r.reason, note: r.note || '', at: r.at })),
      suspended: d.bans[uid] ? { at: d.bans[uid].at } : null,
    };
  }
  routes['GET /api/social/export'] = async (req, res) => {
    const u = who(req, res, 'member'); if (!u) return;
    json(res, 200, exportOf(u.id));
  };

  return {
    routes, store, purge, sweep, exportOf,
    // For "Trening z kumplem" (gymv2/buddy.js): the same tests of who may see whom.
    listed, canSee, consented, blockedPair, follows, face,
    removeUser(uid) { if (purge(uid)) store.save(); },
  };
}
