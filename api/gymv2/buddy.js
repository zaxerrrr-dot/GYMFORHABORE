// "Trening z kumplem" (local patch 0025, Habcore Gym): two people of the gym train the same
// exercises together, each logging their own weights into their own account.
//
// Built on the live channel (gymv2/live.js, patch 0006), not next to it: each of the two keeps their
// running workout on their OWN live channel, exactly as a client's phone does with a trainer (their
// other devices and the watch follow it as before). This module only adds
//   - the pairing: a session { host, guest } with an invitation (to a person, or a code / link
//     to show on the phone), accepted or declined;
//   - a read of the OTHER person's live channel, cut down to what training together needs
//     (PEER_FIELDS: the exercises, their order, the sets and their numbers; never notes, heart
//     rate, the gym, media). The guest's app follows the host's exercises from it
//     (frontend/src/lib/buddy-core.js), and both see what the other did ("Kasia: 80 kg × 8").
// Nobody writes into the other's account or channel.
//
// One file: DATA_DIR/buddy.json { v, sessions: [...] } with
//   { id, code, host: {id,name}, inv: [{ id, name, at, st }], guest: {id,name,at} | null,
//     st: 'open' | 'on' | 'ended', at, upd, left: { at } | null, ended: { at, how, by } | null }
// `st` open = waiting for a buddy, on = the two train, ended = over (kept KEEP_MS for the answer).
// An invitation `st`: pending | declined | taken (someone else joined first) | over.
//
// Rules: only people of the gym (members, trainers, admins), never while a trainer leads a client.
// An invitation to a person needs the Community (gymv2/social.js) on both sides - the same
// consent and visibility that let one see the other there, and no block between them. A code
// (shown on the host's phone, 6 characters, CODE_TTL_MS) is for anyone of the gym standing next to
// them. One session per person at a time; a host may invite several people and the first who
// accepts trains with them (the others' invitations turn "taken").
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createWindow } from '../rate-limit.js';

export const CODE_TTL_MS = 2 * 3600 * 1000;
export const STALE_MS = 4 * 3600 * 1000;      // a session no one touched for this long is over
export const KEEP_MS = 30 * 60 * 1000;        // an ended session still answers "ended" this long
export const INVITES_MAX = 5;
export const WAIT_MAX_S = 25;
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// What a peer may see of the other's running workout (live-core.js elements).
export const PEER_FIELDS = {
  h: new Set(['name', 'start']),
  e: new Set(['id', '_p', 'bud', 'budEx', 'budSwap', 'sg']),
  s: new Set(['_e', '_p', 'w', 'r', 'done', 'phase', 'warmup', 'type', 'sides', 'sec', 'dist', 'dur', 'time'])
};
const fieldsOf = k => (k === 'h' ? PEER_FIELDS.h : k.startsWith('e:') ? PEER_FIELDS.e : PEER_FIELDS.s);
const str = v => (typeof v === 'string' ? v : '');
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const who = u => ({ id: u.id, name: String(u.name || '').slice(0, 40) });

/** A live element store cut down to PEER_FIELDS (a copy). */
export function peerEl(el) {
  const out = {};
  for (const k of Object.keys(el || {})) {
    const e = el[k]; if (!isObj(e)) continue;
    const keep = fieldsOf(k), f = {};
    for (const n of Object.keys(e.f || {})) if (keep.has(n)) f[n] = e.f[n];
    out[k] = { f, x: e.x || null };
  }
  return out;
}
/** A live answer (live.answer) cut down to PEER_FIELDS: no devices, nobody's names, only the fields. */
export function peerAnswer(a) {
  const l = a?.live;
  if (!l) return { live: null };
  const base = { wid: l.wid, seq: l.seq, ended: l.ended ? { at: l.ended.at, how: l.ended.how } : null, v: l.v };
  if (l.el) return { live: { ...base, el: peerEl(l.el), startedAt: l.startedAt, updatedAt: l.updatedAt } };
  const ops = (l.ops || []).filter(o => o.x === 1 || fieldsOf(o.k).has(o.f));
  return { live: { ...base, ops } };
}

/** The push texts. */
export function buddyPush(lang, kind, name, plan = '') {
  const pl = String(lang || '').startsWith('pl');
  const T = pl ? {
    invite: ['Trening z kumplem', `${name} zaprasza cię do wspólnego treningu${plan ? ': ' + plan : ''}.`],
    accepted: ['Trening z kumplem', `${name} dołącza do twojego treningu.`],
    declined: ['Trening z kumplem', `${name} nie dołączy tym razem.`],
    left: ['Trening z kumplem', `${name} opuszcza wspólny trening.`],
    finished: ['Trening z kumplem', `${name} kończy trening. Zakończ go u siebie, kiedy skończysz.`]
  } : {
    invite: ['Train with a buddy', `${name} invites you to train together${plan ? ': ' + plan : ''}.`],
    accepted: ['Train with a buddy', `${name} is joining your workout.`],
    declined: ['Train with a buddy', `${name} will not join this time.`],
    left: ['Train with a buddy', `${name} left the workout together.`],
    finished: ['Train with a buddy', `${name} finished the workout. Finish yours when you are done.`]
  };
  const [title, body] = T[kind] || T.invite;
  return { title, body, tag: 'buddy-' + kind, url: '#/kumpel' };
}

export function createBuddyStore({ file, now = () => Date.now() }) {
  let doc = null;
  const empty = () => ({ v: 1, sessions: [] });
  function get() {
    if (doc) return doc;
    try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { doc = null; }
    if (!isObj(doc) || !Array.isArray(doc.sessions)) doc = empty();
    return doc;
  }
  function save() {
    const d = get();
    const cut = now() - KEEP_MS;
    d.sessions = d.sessions.filter(s => s.st !== 'ended' || (s.ended?.at || 0) > cut);
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(d), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  return { get, save };
}

/**
 * deps: live (createLive), users(), isStaff(u), isMember(u), social (socialRoutes' helpers or null),
 *       readStateCached(uid), sendPush(uid, msg), langOf(uid), json, readBody, me(req,res), now.
 */
export function buddyRoutes({ file, live, users, isStaff, isMember, social = null, readStateCached = () => null, sendPush = null, langOf = () => 'en', json, readBody, me, now = () => Date.now() }) {
  const store = createBuddyStore({ file, now });
  const D = () => store.get();
  const userById = id => users().find(u => u.id === id) || null;
  const inGym = u => !!u && !u.disabled && (isStaff(u) || isMember(u));
  const fresh = s => s.st !== 'ended' && now() - (s.upd || 0) < STALE_MS;
  const waiters = new Map();   // session id -> Set<fn>
  const wake = id => { for (const fn of [...(waiters.get(id) || [])]) { try { fn(); } catch { /* next */ } } };
  const waitOn = (id, fn) => { if (!waiters.has(id)) waiters.set(id, new Set()); waiters.get(id).add(fn); return () => { const s = waiters.get(id); if (s) { s.delete(fn); if (!s.size) waiters.delete(id); } }; };
  const touch = s => { s.upd = now(); store.save(); wake(s.id); };
  function endSession(s, how, by) {
    if (s.st === 'ended') return;
    s.st = 'ended'; s.ended = { at: now(), how, by: by || null }; s.code = null;
    for (const i of s.inv) if (i.st === 'pending') i.st = 'over';
    touch(s);
  }
  // Stale sessions end (no one touched them for STALE_MS).
  function sweep() {
    let dirty = false;
    for (const s of D().sessions) if (s.st !== 'ended' && !fresh(s)) { s.st = 'ended'; s.ended = { at: now(), how: 'stale', by: null }; s.code = null; dirty = true; wake(s.id); }
    if (dirty) store.save();
  }
  const timer = setInterval(() => { try { sweep(); } catch (e) { console.error('buddy sweep', e.message); } }, 300000);
  timer.unref?.();

  /** The session `uid` takes part in right now (host, or a guest who has not left), or null. */
  function sessionOf(uid) {
    return D().sessions.find(s => fresh(s) && (s.host.id === uid || (s.guest?.id === uid && !s.left))) || null;
  }
  const inSession = uid => !!sessionOf(uid);
  const roleIn = (s, uid) => (s.host.id === uid ? 'host' : s.guest?.id === uid ? 'guest' : null);
  const partnerOf = (s, uid) => (roleIn(s, uid) === 'host' ? (s.guest && !s.left ? s.guest : null) : s.host);
  const planOf = uid => { try { const l = live?.liveOf(uid); return l ? { name: l.name, exercises: l.exercises } : null; } catch { return null; } };

  function view(s, uid) {
    const role = roleIn(s, uid);
    const partner = role === 'host' ? (s.guest ? who(s.guest) : null) : who(s.host);
    return {
      id: s.id, role, st: s.st, at: s.at, host: who(s.host), guest: s.guest ? who(s.guest) : null, partner,
      left: s.left ? { at: s.left.at, how: s.left.how || 'left' } : null, ended: s.ended || null,
      ...(role === 'host' ? {
        code: s.st === 'open' && s.code && now() - s.codeAt < CODE_TTL_MS ? s.code : null,
        codeUntil: s.code ? s.codeAt + CODE_TTL_MS : null,
        invited: s.inv.map(i => ({ id: i.id, name: i.name, at: i.at, st: i.st }))
      } : {}),
      peerUnit: partner ? (readStateCached(partner.id)?.unit === 'lb' ? 'lb' : 'kg') : null
    };
  }
  function invitesFor(uid) {
    return D().sessions.filter(s => fresh(s) && s.st === 'open' && s.host.id !== uid && s.inv.some(i => i.id === uid && i.st === 'pending'))
      .filter(s => { const h = userById(s.host.id); return h && inGym(h); })
      .map(s => ({ id: s.id, host: who(s.host), at: s.inv.find(i => i.id === uid).at, plan: planOf(s.host.id) }));
  }

  const newCode = () => { let c = ''; const b = crypto.randomBytes(6); for (let i = 0; i < 6; i++) c += CODE_ABC[b[i] % CODE_ABC.length]; return c; };
  const push = (to, kind, from, plan) => {
    if (!sendPush) return;
    try { sendPush(to, buddyPush(langOf(to), kind, from.name, plan)); } catch (e) { console.error('buddy push', e.message); }
  };
  // May `a` ask `b` by name (the Community's own test: both in it, `b` listed for `a`, no block)?
  const canAsk = (a, b) => !!social && social.listed(a, b) && social.listed(b, a) && social.consented(a.id);
  const blocked = (a, b) => !!social && social.blockedPair(a.id, b.id);

  const LIM = { invite: createWindow({ max: 30, windowMs: 3600000 }), code: createWindow({ max: 20, windowMs: 600000 }), read: createWindow({ max: 400, windowMs: 60000 }) };
  const lt = setInterval(() => { for (const l of Object.values(LIM)) l.sweep(); }, 300000); lt.unref?.();
  const limited = (res, name, uid) => { const w = LIM[name].take(uid); if (!w) return false; json(res, 429, { error: 'slow down', code: 'rate-limited', retryAfter: w }, { 'Retry-After': String(w) }); return true; };

  // Who may use it: a person of the gym in their own account (never while leading a client).
  function person(req, res) {
    const m = me(req, res); if (!m) return null;
    if (m.acting) { json(res, 403, { error: 'not while leading a client', code: 'acting-forbidden' }); return null; }
    if (!inGym(m.self)) { json(res, 403, { error: 'for people of the gym', code: 'not-member' }); return null; }
    if (!live) { json(res, 403, { error: 'live training is off', code: 'live-off' }); return null; }
    return m.self;
  }
  const find = id => D().sessions.find(s => s.id === str(id)) || null;
  const q = req => new URL(req.url, 'http://x').searchParams;

  const routes = {
    'GET /api/buddy/me': async (req, res) => {
      const u = person(req, res); if (!u) return;
      const s = sessionOf(u.id) || D().sessions.find(x => x.st === 'ended' && (x.host.id === u.id || x.guest?.id === u.id) && now() - x.ended.at < KEEP_MS && x.id === str(q(req).get('id'))) || null;
      json(res, 200, { session: s ? view(s, u.id) : null, invites: invitesFor(u.id), social: !!social && social.consented(u.id) });
    },
    // The host opens a session (or gets the one open): a code to show, invitations to send.
    'POST /api/buddy/start': async (req, res) => {
      const u = person(req, res); if (!u) return;
      let s = sessionOf(u.id);
      if (s && roleIn(s, u.id) === 'guest') return json(res, 409, { error: 'you are a buddy in another workout', code: 'in-session', session: view(s, u.id) });
      // A guest who left: the host trains on alone; a new invitation is a new session.
      if (s && s.left) { endSession(s, 'left', who(u)); s = null; }
      if (!s) {
        s = { id: 'b' + crypto.randomBytes(9).toString('base64url'), code: newCode(), codeAt: now(), host: who(u), inv: [], guest: null, st: 'open', at: now(), upd: now(), left: null, ended: null };
        D().sessions.push(s);
      } else if (s.st === 'open' && (!s.code || now() - s.codeAt >= CODE_TTL_MS)) { s.code = newCode(); s.codeAt = now(); }
      touch(s);
      json(res, 200, { session: view(s, u.id) });
    },
    'POST /api/buddy/invite': async (req, res) => {
      const u = person(req, res); if (!u) return;
      const body = await readBody(req);
      const s = sessionOf(u.id);
      if (!s || roleIn(s, u.id) !== 'host') return json(res, 409, { error: 'start a workout with a buddy first', code: 'no-session' });
      if (s.st !== 'open') return json(res, 409, { error: 'your buddy is already here', code: 'full' });
      const o = userById(str(body.id));
      if (!o || o.id === u.id || !inGym(o)) return json(res, 404, { error: 'no such person in the gym', code: 'not-member' });
      if (blocked(u, o) || !canAsk(u, o)) return json(res, 403, { error: 'invite them with the code', code: 'not-visible' });
      if (limited(res, 'invite', u.id)) return;
      let i = s.inv.find(x => x.id === o.id);
      if (!i && s.inv.filter(x => x.st === 'pending').length >= INVITES_MAX) return json(res, 409, { error: 'too many invitations', code: 'too-many' });
      if (!i) { i = { id: o.id, name: who(o).name, at: now(), st: 'pending' }; s.inv.push(i); }
      else { i.st = 'pending'; i.at = now(); }
      touch(s);
      push(o.id, 'invite', u, planOf(u.id)?.name || '');
      json(res, 200, { session: view(s, u.id) });
    },
    // What a code (or an invitation) is: who, and what they train.
    'GET /api/buddy/code': async (req, res) => {
      const u = person(req, res); if (!u) return;
      if (limited(res, 'code', u.id)) return;
      const c = str(q(req).get('c')).toUpperCase().replace(/[^A-Z0-9]/g, '');
      const s = D().sessions.find(x => fresh(x) && x.st === 'open' && x.code === c && now() - x.codeAt < CODE_TTL_MS);
      if (!s || s.host.id === u.id) return json(res, 404, { error: 'no such code', code: 'bad-code' });
      const h = userById(s.host.id);
      if (!h || !inGym(h) || blocked(u, h)) return json(res, 404, { error: 'no such code', code: 'bad-code' });
      json(res, 200, { invite: { id: s.id, host: who(s.host), plan: planOf(s.host.id), code: c } });
    },
    'POST /api/buddy/accept': async (req, res) => {
      const u = person(req, res); if (!u) return;
      const body = await readBody(req);
      const c = str(body.code).toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (c && limited(res, 'code', u.id)) return;
      const s = c ? D().sessions.find(x => fresh(x) && x.code === c && now() - x.codeAt < CODE_TTL_MS) : find(body.id);
      const invited = s && s.inv.find(i => i.id === u.id);
      if (!s || !fresh(s) || (!c && !invited) || s.host.id === u.id) return json(res, 404, { error: 'no such invitation', code: c ? 'bad-code' : 'no-invite' });
      if (s.st !== 'open' || s.guest) { if (invited && invited.st === 'pending') { invited.st = 'taken'; store.save(); } return json(res, 409, { error: 'someone else joined first', code: 'taken' }); }
      const h = userById(s.host.id);
      if (!h || !inGym(h) || blocked(u, h)) return json(res, 404, { error: 'no such invitation', code: 'no-invite' });
      const mine = sessionOf(u.id);
      if (mine && mine.id !== s.id) {
        // An own session nobody joined yet is given up for this one; a real one is not.
        if (roleIn(mine, u.id) === 'host' && mine.st === 'open') endSession(mine, 'cancelled', who(u));
        else return json(res, 409, { error: 'leave your other workout with a buddy first', code: 'in-session', session: view(mine, u.id) });
      }
      s.guest = { ...who(u), at: now() }; s.st = 'on'; s.code = null;
      for (const i of s.inv) if (i.st === 'pending') i.st = i.id === u.id ? 'accepted' : 'taken';
      if (!invited) s.inv.push({ id: u.id, name: who(u).name, at: now(), st: 'accepted' });
      touch(s);
      push(s.host.id, 'accepted', u);
      json(res, 200, { session: view(s, u.id), peer: peerAnswer(live.answer(s.host.id, null, null)) });
    },
    'POST /api/buddy/decline': async (req, res) => {
      const u = person(req, res); if (!u) return;
      const body = await readBody(req);
      const s = find(body.id);
      const i = s && s.inv.find(x => x.id === u.id && x.st === 'pending');
      if (!i) return json(res, 404, { error: 'no such invitation', code: 'no-invite' });
      i.st = 'declined';
      touch(s);
      push(s.host.id, 'declined', u);
      json(res, 200, { ok: true });
    },
    // Either of the two leaves (`how`: left | finished | discarded). The host leaving ends it.
    'POST /api/buddy/leave': async (req, res) => {
      const u = person(req, res); if (!u) return;
      const body = await readBody(req);
      const s = find(body.id);
      const role = s && roleIn(s, u.id);
      if (!role) return json(res, 404, { error: 'no such session', code: 'no-session' });
      const how = ['left', 'finished', 'discarded'].includes(str(body.how)) ? str(body.how) : 'left';
      if (role === 'host') {
        const had = s.guest && !s.left && s.st === 'on';
        endSession(s, how, who(u));
        if (had) push(s.guest.id, how === 'finished' ? 'finished' : 'left', u);
      } else if (!s.left && s.st !== 'ended') {
        s.left = { at: now(), how };
        touch(s);
        push(s.host.id, 'left', u);
      }
      json(res, 200, { session: view(s, u.id) });
    },
    // The other one's running workout (cut down), long-polled: ?id=&wid=&since=&wait=
    'GET /api/buddy/peer': async (req, res) => {
      const u = person(req, res); if (!u) return;
      if (limited(res, 'read', u.id)) return;
      const p = q(req);
      const s = find(p.get('id'));
      const role = s && roleIn(s, u.id);
      if (!role) return json(res, 404, { error: 'no such session', code: 'no-session' });
      // Two people polling keep it going (in memory; written with the next change).
      if (s.st !== 'ended' && fresh(s) && (role === 'host' || !s.left)) s.upd = now();
      const other = role === 'host' ? (s.guest && !s.left ? s.guest.id : null) : s.host.id;
      const wid = str(p.get('wid')), since = p.has('since') ? Number(p.get('since')) : null;
      const waitS = Math.max(0, Math.min(WAIT_MAX_S, Number(p.get('wait')) || 0));
      const mark = () => JSON.stringify([s.st, s.guest?.id || '', s.left?.at || 0, s.inv.map(i => i.st).join()]);
      const m0 = str(p.get('m'));
      const answer = () => {
        const a = other ? peerAnswer(live.answer(other, wid, Number.isInteger(since) ? since : null)) : { live: null };
        return { session: view(s, u.id), peer: a, m: mark(), now: now() };
      };
      const first = answer();
      const nothing = a => a.m === m0 && (!a.peer.live ? !wid : a.peer.live.wid === wid && a.peer.live.ops && !a.peer.live.ops.length);
      if (!waitS || !nothing(first)) return json(res, 200, first);
      let done = false; const offs = [];
      const finish = () => { if (done) return; done = true; offs.forEach(f => f()); clearTimeout(tm); if (!res.writableEnded && !res.destroyed) json(res, 200, answer()); };
      offs.push(waitOn(s.id, finish));
      if (other) offs.push(live.wait(other, finish));
      const tm = setTimeout(finish, waitS * 1000);
      req.on('close', () => { if (!done) { done = true; offs.forEach(f => f()); clearTimeout(tm); } });
    },
    // People one may invite by name: the Community's (followed first), searchable.
    'GET /api/buddy/people': async (req, res) => {
      const u = person(req, res); if (!u) return;
      if (!social || !social.consented(u.id)) return json(res, 200, { people: [], social: false });
      const fold = x => String(x || '').toLocaleLowerCase('pl').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');
      const qq = fold(str(q(req).get('q')).slice(0, 40)).trim();
      const busy = new Set(D().sessions.filter(s => fresh(s) && s.st === 'on').flatMap(s => [s.host.id, s.left ? '' : s.guest?.id]));
      let pool = users().filter(o => o.id !== u.id && inGym(o) && canAsk(u, o));
      if (qq) pool = pool.filter(o => fold(o.name).includes(qq));
      const people = pool.map(o => ({ ...social.face(o), following: social.follows(u.id, o.id), followsMe: social.follows(o.id, u.id), ...(busy.has(o.id) ? { busy: true } : {}) }))
        .sort((a, b) => (Number(b.following) - Number(a.following)) || (Number(b.followsMe) - Number(a.followsMe)) || fold(a.name).localeCompare(fold(b.name)));
      json(res, 200, { people: people.slice(0, 100), total: people.length, social: true });
    }
  };

  return {
    routes, store, inSession, sessionOf, sweep,
    /** A person left the gym or deleted the account: their sessions end, their invitations go. */
    removeUser(uid) {
      let dirty = false;
      for (const s of D().sessions) {
        if (s.host.id === uid || s.guest?.id === uid) { if (s.st !== 'ended') { s.st = 'ended'; s.ended = { at: now(), how: 'gone', by: null }; s.code = null; wake(s.id); } dirty = true; }
        const n = s.inv.length; s.inv = s.inv.filter(i => i.id !== uid); if (s.inv.length !== n) dirty = true;
      }
      D().sessions = D().sessions.filter(s => s.host.id !== uid && s.guest?.id !== uid);
      if (dirty) store.save();
    },
    exportOf(uid) {
      return D().sessions.filter(s => s.host.id === uid || s.guest?.id === uid).map(s => ({ id: s.id, at: s.at, role: roleIn(s, uid), with: (partnerOf(s, uid) || {}).name || null, st: s.st }));
    }
  };
}
