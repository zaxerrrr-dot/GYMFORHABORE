/* "Ulubione trenerów" (Habcore Gym kl30, local patch 0032, gymv2/trainer-favs.js): the gym's one list
   of exercises trainers give clients. The rules (once per workout/plan, take-out hidden 30 days, add
   by hand), the first fill from what is already there, and the routes end to end against the real
   server.js in a child: trainers only, leading a client too, filled by a write while leading, by a
   live workout's ops and by a group workout; a client's own workouts never count. */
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-tfav-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), pw: { h: pwHash, set: new Date().toISOString() }, ...extra });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({ users: [user('ADM', 'Owner', { admin: true, owner: true }), user('TR1', 'Tomasz'), user('CLI', 'Sylwester'), user('OUT', 'Obcy'), user('CL2', 'Anna')], creds: [], subs: [], invites: [] }));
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
  h.gym = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'gymv2.json'), 'utf8'));
  h.logOf = uid => { try { return fs.readFileSync(path.join(dataDir, 'gymv2-log', uid + '.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)); } catch { return []; } };
  // The gym: Tomasz a trainer, Sylwester a client (joined with the code, as on the live server).
  const admin = { sid: mint('ADM') }, tr = { sid: mint('TR1') }, cli = { sid: mint('CLI') };
  await h.req('POST', '/api/gymv2/trainer', { jar: admin, body: { id: 'TR1', trainer: true } });
  const code = (await h.req('POST', '/api/gymv2/code', { jar: tr, body: {} })).body.code.code;
  const st = (await h.req('GET', '/api/gymv2/status', { jar: cli })).body;
  assert.equal((await h.req('POST', '/api/gymv2/join', { jar: cli, body: { code, consent: { v: st.consent.v, hash: st.consent.hash } } })).status, 200);
  const cl2 = { sid: mint('CL2') }, out = { sid: mint('OUT') };
  assert.equal((await h.req('POST', '/api/gymv2/join', { jar: cl2, body: { code, consent: { v: st.consent.v, hash: st.consent.hash } } })).status, 200);
  Object.assign(h, { admin, tr, cli, cl2, out });
  return h;
}



import { createTrainerFavs, backfill, addedExercises, HIDE_DAYS } from '../gymv2/trainer-favs.js';
import { flatten, diffFlat, render } from '../gymv2/live-core.js';
const DAY = 86400000;
const tmpFile = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tfav-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return path.join(d, 'f.json'); };
const W = (id, ids, extra = {}) => ({ id, d: '2026-11-20', entries: ids.map(x => ({ id: x, sets: [] })), ...extra });
const R = (id, ids) => ({ id, name: 'Plan ' + id, ex: ids.map(x => ({ id: x })) });

test('rules: once per (client, workout/plan); counts, last use, most used first', t => {
  let now = 1000 * DAY;
  const f = createTrainerFavs({ file: tmpFile(t), now: () => now });
  assert.equal(f.record('C1', 'w:a', ['100', '200', '100']), 2);
  assert.equal(f.record('C1', 'w:a', ['100']), 0, 'the same workout again: not counted twice');
  now += DAY;
  assert.equal(f.record('C2', 'w:a', ['100']), 1, 'another client: counts');
  assert.equal(f.record('C1', 'r:p', ['200', '300'], { skip: new Set(['300']) }), 1, "the client's own exercise never counts");
  assert.deepEqual(f.items().map(x => [x.id, x.n]), [['100', 2], ['200', 2]]);
  assert.equal(f.items()[0].last, now);
  // Nothing about the clients in the file.
  assert.ok(!/C1|C2|w:a|r:p/.test(JSON.stringify(f.doc())), 'no client or workout id stored in the clear');
});

test('rules: taken out stays out for 30 days unless added by hand; then it comes back from 1', t => {
  let now = 2000 * DAY;
  const f = createTrainerFavs({ file: tmpFile(t), now: () => now });
  f.record('C1', 'w:1', ['100', '200']);
  f.set('100', false);
  assert.deepEqual(f.items().map(x => x.id), ['200']);
  now += 5 * DAY;
  f.record('C1', 'w:2', ['100']);
  assert.deepEqual(f.items().map(x => x.id), ['200'], 'used again within 30 days: still out');
  now += HIDE_DAYS * DAY;
  assert.deepEqual(f.items().map(x => x.id), ['200'], 'the hiding ran out but nobody used it since: not back by itself');
  f.record('C2', 'w:3', ['100']);
  assert.deepEqual(f.items().map(x => [x.id, x.n]).sort(), [['100', 1], ['200', 1]]);
  // Out, then added by hand at once: back, kept even at 0.
  f.set('200', false);
  assert.ok(!f.items().some(x => x.id === '200'));
  f.set('200', true, 'TR1');
  const it = f.items().find(x => x.id === '200');
  assert.equal(it.pin, true);
  assert.equal(it.n, 0);
  // Added by hand without any use: on the list.
  f.set('999', true);
  assert.ok(f.items().some(x => x.id === '999' && x.n === 0 && x.pin));
  // Bad ids are refused.
  assert.equal(f.set('__proto__', true), null);
  assert.equal(f.set('a b', true), null);
  // A store read back from its file sees the same, and is not "fresh" (no second first fill).
  const g = createTrainerFavs({ file: f.file, now: () => now });
  assert.equal(g.isFresh(), false);
  assert.deepEqual(g.items(), f.items());
});

test('what a write added: new workouts and plans whole, existing ones only their new exercises, the running one', () => {
  const cur = { workouts: [W('w1', ['1', '2'])], routines: [R('r1', ['5'])], active: { id: 'A', entries: [{ id: '7' }] } };
  const next = { workouts: [W('w1', ['1', '2', '3']), W('w2', ['4'])], routines: [R('r1', ['5', '6']), R('r2', ['8'])], active: { id: 'A', entries: [{ id: '7' }, { id: '9' }] } };
  assert.deepEqual(addedExercises(cur, next), [{ cid: 'w:w1', ids: ['3'] }, { cid: 'w:w2', ids: ['4'] }, { cid: 'r:r1', ids: ['6'] }, { cid: 'r:r2', ids: ['8'] }, { cid: 'w:A', ids: ['9'] }]);
  assert.deepEqual(addedExercises(next, next), []);
});

test('first fill: workouts a trainer led, what a trainer wrote while leading, plans of trainer sessions', t => {
  const f = createTrainerFavs({ file: tmpFile(t) });
  const clients = [{
    uid: 'C1',
    state: {
      customEx: [{ id: 'own1', name: 'Mine' }],
      workouts: [W('a', ['100', '200'], { led: { kind: 'trainer', id: 'TR1' } }), W('b', ['300'], {}), W('c', ['400', 'own1'], { name: 'Trening z trenerem' }), W('d', ['500']), W('e', ['600'], { led: { kind: 'buddy', id: 'X' } })],
      routines: [R('p1', ['700']), R('p2', ['800']), R('p3', ['900'])],
      sessions: [{ id: 's1', rid: 'p2', by: { id: 'TR1', role: 'trainer' }, at: 5 }, { id: 's2', rid: 'p3', by: { id: 'C1', role: 'client' } }]
    },
    log: [
      { ev: 'write', at: 10, by: { id: 'TR1' }, changes: { workouts: { added: [{ id: 'd' }] }, routines: { changed: [{ id: 'p1' }] } } },
      { ev: 'write', at: 11, by: { id: 'NOT' }, changes: { workouts: { added: [{ id: 'b' }] } } }
    ]
  }];
  const r = backfill(f, clients, { isTrainerId: id => id === 'TR1' });
  assert.deepEqual(f.items().map(x => x.id).sort(), ['100', '200', '400', '500', '700', '800']);
  assert.equal(r.items, 6);
  assert.equal(f.isFresh(), false);
  assert.equal(f.doc().backfill.items, 6);
});

const opsFor = (prev, next, dev, t = Date.now()) => diffFlat(prev ? flatten(prev) : {}, flatten(next), t, dev);

test('routes: trainers only (own account and leading); filled by a write while leading, live ops, a group workout; never by the client', async t => {
  const h = await startServer(t);
  // Nobody but staff.
  assert.equal((await h.req('GET', '/api/gymv2/trainer-favs', { jar: h.cli })).status, 403);
  assert.equal((await h.req('GET', '/api/gymv2/trainer-favs', { jar: h.out })).status, 403);
  assert.equal((await h.req('GET', '/api/gymv2/trainer-favs', {})).status, 401);
  let r = await h.req('GET', '/api/gymv2/trainer-favs', { jar: h.tr });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.items, []);
  // The client's own workout: nothing.
  r = await h.req('PUT', '/api/data', { jar: h.cli, body: { state: { unit: 'kg', routines: [R('own', ['111'])], workouts: [W('cw', ['112'])] }, baseRev: 0, stamped: true } });
  assert.equal(r.status, 200);
  assert.deepEqual((await h.req('GET', '/api/gymv2/trainer-favs', { jar: h.tr })).body.items, []);
  // Leading Sylwester, the trainer adds a plan and an exercise to the client's workout.
  assert.equal((await h.req('POST', '/api/gymv2/act', { jar: h.tr, body: { id: 'CLI' } })).status, 200);
  let data = (await h.req('GET', '/api/data', { jar: h.tr })).body;
  const st = data.state;
  st.routines.push(R('tp', ['201', '202']));
  st.workouts[0].entries.push({ id: '203', sets: [] });
  r = await h.req('PUT', '/api/data', { jar: h.tr, body: { state: st, baseRev: data.rev ?? data.state._rev, stamped: false } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // ... and sees the list while leading.
  r = await h.req('GET', '/api/gymv2/trainer-favs', { jar: h.tr });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.items.map(x => x.id).sort(), ['201', '202', '203']);
  // A live workout: the client starts it, the trainer adds a row; the client's own row does not count.
  const A = { id: 'w-live-1', d: '2026-11-30', start: Date.now(), name: 'Push', entries: [{ lid: 'eA', id: '301', sets: [{ sid: 's1', w: 10, r: 5 }] }] };
  r = await h.req('POST', '/api/live/ops', { jar: h.cli, body: { wid: A.id, dev: 'phone1', ops: opsFor(null, A, 'phone1'), since: -1 } });
  assert.equal(r.status, 200);
  const el = (await h.req('GET', '/api/live', { jar: h.tr })).body.live.el;
  const Tr = render(el, A.id);
  const C = JSON.parse(JSON.stringify(Tr));
  C.entries.push({ lid: 'eT', id: '302', sets: [{ sid: 't1', w: 20, r: 8 }] });
  r = await h.req('POST', '/api/live/ops', { jar: h.tr, body: { wid: A.id, dev: 'web1', ops: opsFor(Tr, C, 'web1'), since: 0 } });
  assert.equal(r.status, 200);
  assert.equal(r.body.exAdded, undefined, 'nothing extra in the answer');
  let ids = (await h.req('GET', '/api/gymv2/trainer-favs', { jar: h.tr })).body.items.map(x => x.id);
  assert.ok(ids.includes('302') && !ids.includes('301'), ids.join());
  // The same workout saved by the phone afterwards: not again (once per workout).
  // Group workout saved by the trainer for Anna (CL2), from the trainer's own account.
  await h.req('POST', '/api/gymv2/act/end', { jar: h.tr, body: {} });
  r = await h.req('POST', '/api/gymv2/group/save', { jar: h.tr, body: { id: 'CL2', workout: W('g1', ['302', '401']) } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let items = (await h.req('GET', '/api/gymv2/trainer-favs', { jar: h.tr })).body.items;
  assert.equal(items[0].id, '302');
  assert.equal(items[0].n, 2);
  assert.ok(items.some(x => x.id === '401'));
  // By hand: out and in; the client may not.
  assert.equal((await h.req('POST', '/api/gymv2/trainer-favs', { jar: h.cli, body: { id: '401', on: false } })).status, 403);
  assert.equal((await h.req('POST', '/api/gymv2/trainer-favs', { jar: h.tr, body: { id: '401' } })).status, 400);
  r = await h.req('POST', '/api/gymv2/trainer-favs', { jar: h.tr, body: { id: '401', on: false } });
  assert.equal(r.status, 200);
  assert.ok(!r.body.items.some(x => x.id === '401'));
  r = await h.req('POST', '/api/gymv2/trainer-favs', { jar: h.admin, body: { id: '999', on: true } });
  assert.equal(r.status, 200);
  assert.ok(r.body.items.some(x => x.id === '999' && x.pin));
  // The file holds exercises only.
  const text = fs.readFileSync(path.join(h.dataDir, 'gymv2-trainer-favs.json'), 'utf8');
  assert.ok(!/CLI|CL2|Sylwester|Anna|w-live-1|tp\b/.test(text), 'no client data in the file');
});

test('first fill on a server with history: runs once, on the first read', async t => {
  const h = await startServer(t);
  // A workout a trainer led, already in the client's document (before kl30).
  const put = await h.req('PUT', '/api/data', { jar: h.cli, body: { state: { unit: 'kg', routines: [], workouts: [W('old', ['501', '502'], { led: { kind: 'group', id: 'TR1', name: 'Tomasz' } })] }, baseRev: 0, stamped: true } });
  assert.equal(put.status, 200);
  // The server never had the file: the gym's first read fills it, once.
  assert.ok(!fs.existsSync(path.join(h.dataDir, 'gymv2-trainer-favs.json')));
  const r = await h.req('GET', '/api/gymv2/trainer-favs', { jar: h.tr });
  assert.deepEqual(r.body.items.map(x => x.id).sort(), ['501', '502']);
  assert.ok(/trainer favs: first fill/.test(h.log));
  await h.req('GET', '/api/gymv2/trainer-favs', { jar: h.tr });
  assert.equal(h.log.match(/trainer favs: first fill/g).length, 1);
});
