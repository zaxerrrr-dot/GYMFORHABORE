/* "Trening z kumplem" (Habcore Gym kl23, gymv2/buddy.js): two people of the gym on their own live channels,
   paired by an invitation or a code; each reads the other's workout cut down. Real server.js in a child. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../password.js';
import { boundPort } from './helpers.mjs';
import { peerAnswer, peerEl, buddyPush, PEER_FIELDS } from '../gymv2/buddy.js';
import { flatten, diffFlat, render, applyOps } from '../gymv2/live-core.js';

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = crypto.randomBytes(32).toString('hex');
const ORIGIN = 'http://localhost:8080';
let pwHash;
before(async () => { pwHash = await hashPassword('correct horse battery staple'); });
const mint = (uid, sv = 0) => {
  const payload = `${uid}:${Date.now() + 86400000}:${sv}:c`;
  return payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
};
async function startServer(t, { env = {} } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-buddy-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  const user = (id, name, extra = {}) => ({ id, name, created: '2026-10-01T10:00:00.000Z', pw: { h: pwHash, set: new Date().toISOString() }, ...extra });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({ users: [user('ADM', 'Owner', { admin: true, owner: true }), user('TR1', 'Tomasz'), user('CLI', 'Sylwester'), user('OUT', 'Obcy'), user('CL2', 'Anna'), user('CL3', 'Bartek'), user('CL4', 'Celina')], creds: [], subs: [], invites: [] }));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN, RP_ID: 'localhost', PASSWORD_LOGIN: '1', TRUST_PROXY: '1', INVITE_ONLY: '1', ADMIN_UIDS: '', GYM_V2: 'on', GYM_MERGE: 'on', GYM_LIVE: 'on', ...env }
  });
  const h = { log: '', dataDir };
  child.stdout.on('data', d => h.log += d);
  child.stderr.on('data', d => h.log += d);
  t.after(() => { child.kill('SIGKILL'); fs.rmSync(dataDir, { recursive: true, force: true }); });
  h.api = `http://127.0.0.1:${await boundPort(child, () => h.log)}`;
  h.req = async (method, p, { body, jar = {}, headers = {} } = {}) => {
    const cookie = [jar.sid ? 'gymsid=' + jar.sid : null, jar.act ? 'gymact=' + jar.act : null].filter(Boolean).join('; ');
    const r = await fetch(`${h.api}${p}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    for (const c of r.headers.getSetCookie()) {
      const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1);
      if (k === 'gymsid') jar.sid = v || undefined;
      if (k === 'gymact') jar.act = v || undefined;
    }
    let b = null; try { b = await r.json(); } catch { /* none */ }
    return { status: r.status, body: b };
  };
  h.social = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'social.json'), 'utf8'));
  const J = id => ({ sid: mint(id) });
  Object.assign(h, { admin: J('ADM'), tr: J('TR1'), cli: J('CLI'), cl2: J('CL2'), cl3: J('CL3'), cl4: J('CL4'), out: J('OUT') });
  await h.req('POST', '/api/gymv2/trainer', { jar: h.admin, body: { id: 'TR1', trainer: true } });
  const code = (await h.req('POST', '/api/gymv2/code', { jar: h.tr, body: {} })).body.code.code;
  const st = (await h.req('GET', '/api/gymv2/status', { jar: h.cli })).body;
  for (const j of [h.cli, h.cl2, h.cl3, h.cl4]) assert.equal((await h.req('POST', '/api/gymv2/join', { jar: j, body: { code, consent: { v: st.consent.v, hash: st.consent.hash } } })).status, 200);
  // Sync: the whole document, on top of whatever revision the server has.
  h.put = async (jar, change) => {
    const cur = (await h.req('GET', '/api/data', { jar })).body;
    const state = cur?.state || { workouts: [], routines: [], unit: 'kg' };
    change(state);
    const r = await h.req('PUT', '/api/data', { jar, body: { state, ...(cur?.rev != null ? { baseRev: cur.rev } : {}) } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  };
  h.join = async (jar, scope = 'new') => {
    const m = (await h.req('GET', '/api/social/me', { jar })).body;
    const r = await h.req('POST', '/api/social/consent', { jar, body: { hash: m.consent.hash, agree: true, scope } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  };
  h.wall = async (jar, q = '') => (await h.req('GET', '/api/social/wall' + q, { jar })).body;
  h.live = async (jar, A, prev = {}, since = null) => {
    const next = flatten(A); const ops = diffFlat(prev, next, Date.now(), jar.dev || 'dev1');
    const r = await h.req('POST', '/api/live/ops', { jar, body: { wid: String(A.id), ops, dev: jar.dev || 'dev1', ...(since != null ? { since } : {}) } });
    return { r, flat: next };
  };
  h.buddy = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'buddy.json'), 'utf8'));
  return h;
}

const T0 = Date.now();
const hostWorkout = () => ({
  id: 'w-host-1', d: new Date(T0).toISOString().slice(0, 10), start: T0 - 60000, routineIds: ['r1'], name: 'Push A', bw: 82, cur: 0, note: 'host secret note', gym: { id: 'g1', name: 'Habcore' },
  entries: [
    { lid: 'eA', id: '0025', rid: 'r1', note: 'entry note', sets: [{ sid: 's1', w: 80, r: 8, done: true, hr: { avg: 120 }, note: 'set note' }, { sid: 's2', w: 80, r: 8, done: false }] },
    { lid: 'eB', id: '0030', sets: [{ sid: 's3', w: 20, r: 12, done: false }] }
  ]
});

test('pure: the peer cut keeps the exercises and the numbers, never notes, heart rate or the gym', () => {
  const el = {}; applyOps(el, diffFlat({}, flatten(hostWorkout()), 1000, 'd1'));
  const cut = peerEl(el);
  const A = render(cut, 'w');
  assert.equal(A.name, 'Push A');
  assert.equal(A.note, undefined); assert.equal(A.gym, undefined); assert.equal(A.bw, undefined);
  assert.deepEqual(A.entries.map(e => e.id), ['0025', '0030']);
  assert.equal(A.entries[0].note, undefined); assert.equal(A.entries[0].rid, undefined);
  assert.deepEqual(A.entries[0].sets.map(s => [s.w, s.r, !!s.done, s.hr, s.note]), [[80, 8, true, undefined, undefined], [80, 8, false, undefined, undefined]]);
  const ops = peerAnswer({ live: { wid: 'w', seq: 3, ops: [{ k: 'h', f: 'note', v: 'x', t: 1, d: 'a', s: 1 }, { k: 's:s1', f: 'w', v: 85, t: 2, d: 'a', s: 2 }, { k: 'e:eB', x: 1, t: 3, d: 'a', s: 3 }] } }).live.ops;
  assert.deepEqual(ops.map(o => o.s), [2, 3]);
  assert.ok(PEER_FIELDS.e.has('bud') && !PEER_FIELDS.s.has('note'));
  assert.match(buddyPush('pl', 'invite', 'Kasia', 'Push A').body, /Kasia zaprasza cię do wspólnego treningu: Push A/);
  assert.match(buddyPush('en', 'finished', 'Kasia').body, /finished/);
});

test('a code: the host opens it, a buddy of the gym joins, each reads the other cut down; outsiders and leading are refused', async t => {
  const h = await startServer(t);
  assert.equal((await h.req('GET', '/api/config', { jar: h.cli })).body.gymv2.buddy, true);
  assert.equal((await h.req('GET', '/api/buddy/me', { jar: h.out })).body.code, 'not-member');
  assert.equal((await h.req('POST', '/api/buddy/start', { jar: h.out, body: {} })).status, 403);
  // Sylwester (a client) trains; his live channel carries the workout as always.
  const A = hostWorkout();
  const up = await h.live(h.cli, A);
  assert.equal(up.r.status, 200);
  const st = await h.req('POST', '/api/buddy/start', { jar: h.cli, body: {} });
  assert.equal(st.status, 200);
  const code = st.body.session.code;
  assert.match(code, /^[A-Z2-9]{6}$/);
  assert.equal(st.body.session.role, 'host');
  // Starting again gives the same session.
  assert.equal((await h.req('POST', '/api/buddy/start', { jar: h.cli, body: {} })).body.session.id, st.body.session.id);
  assert.equal((await h.req('GET', '/api/buddy/code?c=' + code, { jar: h.out })).status, 403);
  const pv = await h.req('GET', '/api/buddy/code?c=' + code.toLowerCase(), { jar: h.cl2 });
  assert.equal(pv.status, 200);
  assert.equal(pv.body.invite.host.name, 'Sylwester');
  assert.deepEqual(pv.body.invite.plan, { name: 'Push A', exercises: 2 });
  assert.equal((await h.req('GET', '/api/buddy/code?c=ZZZZZZ', { jar: h.cl2 })).body.code, 'bad-code');
  const acc = await h.req('POST', '/api/buddy/accept', { jar: h.cl2, body: { code } });
  assert.equal(acc.status, 200, JSON.stringify(acc.body));
  assert.equal(acc.body.session.role, 'guest');
  assert.equal(acc.body.session.partner.name, 'Sylwester');
  const plan = render(acc.body.peer.live.el, 'w');
  assert.deepEqual(plan.entries.map(e => e.lid), ['eA', 'eB']);
  assert.ok(!JSON.stringify(acc.body).includes('secret') && !JSON.stringify(acc.body).includes('set note') && !JSON.stringify(acc.body).includes('Habcore'));
  // The code is used up: a third person cannot join.
  assert.equal((await h.req('POST', '/api/buddy/accept', { jar: h.cl3, body: { code } })).status, 404);
  // The host sees the buddy.
  const hv = (await h.req('GET', '/api/buddy/me', { jar: h.cli })).body.session;
  assert.equal(hv.st, 'on'); assert.equal(hv.partner.name, 'Anna'); assert.equal(hv.code, null);
  // Anna's own workout on her own channel; the host reads it cut down.
  const G = { id: 'w-guest-1', d: A.d, start: Date.now(), name: 'Push A', buddy: { id: hv.id, role: 'guest' }, entries: [{ lid: 'g1', id: '0025', bud: 'eA', budEx: '0025', sets: [{ sid: 'gs1', w: 50, r: 10, done: true, bs: 's1', note: 'anna note' }] }] };
  h.cl2.dev = 'devAnna';
  assert.equal((await h.live(h.cl2, G)).r.status, 200);
  const pr = (await h.req('GET', `/api/buddy/peer?id=${hv.id}`, { jar: h.cli })).body;
  const GA = render(pr.peer.live.el, 'x');
  assert.deepEqual(GA.entries.map(e => [e.bud, e.sets[0].w, e.sets[0].r, e.sets[0].note]), [['eA', 50, 10, undefined]]);
  // Someone not in the session cannot read it.
  assert.equal((await h.req('GET', `/api/buddy/peer?id=${hv.id}`, { jar: h.cl3 })).status, 404);
  // A trainer leading the host cannot use any of it.
  const lead = await h.req('POST', '/api/gymv2/act', { jar: h.tr, body: { id: 'CLI' } });
  if (lead.status === 200) assert.equal((await h.req('GET', '/api/buddy/me', { jar: h.tr })).status, 403);
});

test('live: the long poll wakes on a change of the other, a reconnect gets only what it missed, the end reaches the buddy', async t => {
  const h = await startServer(t);
  const A = hostWorkout();
  let up = await h.live(h.cli, A);
  const s = (await h.req('POST', '/api/buddy/start', { jar: h.cli, body: {} })).body.session;
  const acc = await h.req('POST', '/api/buddy/accept', { jar: h.cl2, body: { code: s.code } });
  const seq = acc.body.peer.live.seq;
  const m = (await h.req('GET', `/api/buddy/peer?id=${s.id}&wid=${A.id}&since=${seq}`, { jar: h.cl2 })).body.m;
  // Anna waits; Sylwester adds an exercise a moment later.
  const t0 = Date.now();
  const wait = h.req('GET', `/api/buddy/peer?id=${s.id}&wid=${A.id}&since=${seq}&wait=10&m=${encodeURIComponent(m)}`, { jar: h.cl2 });
  await new Promise(r => setTimeout(r, 300));
  const A2 = hostWorkout(); A2.entries.splice(1, 0, { lid: 'eC', id: '0040', sets: [{ sid: 's9', w: 30, r: 10, done: false }] });
  up = await h.live(h.cli, A2, up.flat);
  const got = await wait;
  assert.ok(Date.now() - t0 < 5000, 'woken by the change');
  assert.ok(got.body.peer.live.ops.some(o => o.k === 'e:eC'));
  // Offline for a while: a reconnect with an old seq gets only the ops after it; an unknown one the whole store.
  const back = (await h.req('GET', `/api/buddy/peer?id=${s.id}&wid=${A.id}&since=${seq}`, { jar: h.cl2 })).body.peer.live;
  assert.ok(back.ops && !back.el);
  const whole = (await h.req('GET', `/api/buddy/peer?id=${s.id}&wid=other&since=3`, { jar: h.cl2 })).body.peer.live;
  assert.ok(whole.el && !whole.ops);
  // The host finishes: the buddy hears of it (long poll woken by the session).
  const w2 = h.req('GET', `/api/buddy/peer?id=${s.id}&wid=${A.id}&since=${got.body.peer.live.seq}&wait=10&m=${encodeURIComponent(got.body.m)}`, { jar: h.cl2 });
  await new Promise(r => setTimeout(r, 200));
  assert.equal((await h.req('POST', '/api/buddy/leave', { jar: h.cli, body: { id: s.id, how: 'finished' } })).status, 200);
  const end = await w2;
  assert.equal(end.body.session.st, 'ended');
  assert.equal(end.body.session.ended.how, 'finished');
  // Ended: the host can open a new one, Anna is free again.
  assert.equal((await h.req('GET', '/api/buddy/me', { jar: h.cl2 })).body.session, null);
  assert.notEqual((await h.req('POST', '/api/buddy/start', { jar: h.cli, body: {} })).body.session.id, s.id);
});

test('invitations by name need the Community on both sides and no block; two at once: the first to accept trains', async t => {
  const h = await startServer(t);
  await h.live(h.cli, hostWorkout());
  const s = (await h.req('POST', '/api/buddy/start', { jar: h.cli, body: {} })).body.session;
  assert.equal((await h.req('POST', '/api/buddy/invite', { jar: h.cli, body: { id: 'CL2' } })).body.code, 'not-visible');
  assert.equal((await h.req('GET', '/api/buddy/people', { jar: h.cli })).body.social, false);
  await h.join(h.cli); await h.join(h.cl2);
  assert.equal((await h.req('POST', '/api/buddy/invite', { jar: h.cli, body: { id: 'CL3' } })).body.code, 'not-visible', 'Bartek is not in the Community');
  await h.join(h.cl3);
  await h.req('POST', '/api/social/follow', { jar: h.cli, body: { id: 'CL3' } });
  const ppl = (await h.req('GET', '/api/buddy/people', { jar: h.cli })).body.people;
  assert.equal(ppl[0].name, 'Bartek', 'followed first');
  assert.ok(ppl.some(p => p.name === 'Anna') && !ppl.some(p => p.name === 'Sylwester' || p.name === 'Obcy'));
  assert.deepEqual((await h.req('GET', '/api/buddy/people?q=ann', { jar: h.cli })).body.people.map(p => p.name), ['Anna']);
  assert.equal((await h.req('POST', '/api/buddy/invite', { jar: h.cli, body: { id: 'CL2' } })).status, 200);
  assert.equal((await h.req('POST', '/api/buddy/invite', { jar: h.cli, body: { id: 'CL3' } })).status, 200);
  const inv = (await h.req('GET', '/api/buddy/me', { jar: h.cl2 })).body.invites;
  assert.equal(inv.length, 1); assert.equal(inv[0].host.name, 'Sylwester'); assert.equal(inv[0].plan.name, 'Push A');
  // Bartek also hosts and invites Anna: she has two invitations at once.
  await h.live(h.cl3, { ...hostWorkout(), id: 'w-bartek' });
  // (Bartek accepting Sylwester's first would end his own open session; he declines instead.)
  assert.equal((await h.req('POST', '/api/buddy/decline', { jar: h.cl3, body: { id: s.id } })).status, 200);
  const sb = (await h.req('POST', '/api/buddy/start', { jar: h.cl3, body: {} })).body.session;
  assert.equal((await h.req('POST', '/api/buddy/invite', { jar: h.cl3, body: { id: 'CL2' } })).status, 200);
  assert.equal((await h.req('GET', '/api/buddy/me', { jar: h.cl2 })).body.invites.length, 2);
  assert.equal((await h.req('POST', '/api/buddy/accept', { jar: h.cl2, body: { id: s.id } })).status, 200);
  // The second one: refused while she trains with Sylwester.
  const second = await h.req('POST', '/api/buddy/accept', { jar: h.cl2, body: { id: sb.id } });
  assert.equal(second.status, 409); assert.equal(second.body.code, 'in-session');
  // Sylwester's session is full: inviting more is refused.
  assert.equal((await h.req('POST', '/api/buddy/invite', { jar: h.cli, body: { id: 'CL4' } })).body.code, 'full');
  const hv = (await h.req('GET', '/api/buddy/me', { jar: h.cli })).body.session;
  assert.deepEqual(hv.invited.map(i => [i.name, i.st]), [['Anna', 'accepted'], ['Bartek', 'declined']]);
  // Anna leaves: Sylwester trains on alone; she is free and can now take Bartek's.
  assert.equal((await h.req('POST', '/api/buddy/leave', { jar: h.cl2, body: { id: s.id } })).body.session.left.how, 'left');
  assert.ok((await h.req('GET', '/api/buddy/me', { jar: h.cli })).body.session.left);
  assert.equal((await h.req('POST', '/api/buddy/accept', { jar: h.cl2, body: { id: sb.id } })).status, 200);
  // A block: Celina blocks Sylwester; he cannot invite her, she cannot use his code.
  await h.join(h.cl4);
  await h.req('POST', '/api/social/block', { jar: h.cl4, body: { id: 'CLI' } });
  const s2 = (await h.req('POST', '/api/buddy/start', { jar: h.cli, body: {} })).body.session;
  assert.notEqual(s2.id, s.id, 'a guest who left: a new session');
  assert.equal((await h.req('POST', '/api/buddy/invite', { jar: h.cli, body: { id: 'CL4' } })).body.code, 'not-visible');
  assert.equal((await h.req('POST', '/api/buddy/accept', { jar: h.cl4, body: { code: s2.code } })).status, 404);
  assert.equal((await h.req('GET', '/api/buddy/code?c=' + s2.code, { jar: h.cl4 })).status, 404);
});

test('a trainer trains with a buddy on their own channel only while the session lasts; deleting the account ends it', async t => {
  const h = await startServer(t);
  const A = { ...hostWorkout(), id: 'w-trainer' };
  h.tr.dev = 'devTr';
  assert.equal((await h.live(h.tr, A)).r.status, 403, 'a trainer has no own channel by default');
  const s = (await h.req('POST', '/api/buddy/start', { jar: h.tr, body: {} })).body.session;
  assert.equal((await h.live(h.tr, A)).r.status, 200);
  assert.equal((await h.req('POST', '/api/buddy/accept', { jar: h.cli, body: { code: s.code } })).status, 200);
  const pr = (await h.req('GET', `/api/buddy/peer?id=${s.id}`, { jar: h.cli })).body;
  assert.equal(render(pr.peer.live.el, 'x').entries.length, 2);
  // Sylwester deletes his account: the session ends for Tomasz.
  const del = await h.req('POST', '/api/account/delete', { jar: h.cli, body: { name: 'Sylwester', current: 'correct horse battery staple' } });
  assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.equal((await h.req('GET', '/api/buddy/me', { jar: h.tr })).body.session, null);
  assert.ok(!JSON.stringify(h.buddy()).includes('CLI'));
});
