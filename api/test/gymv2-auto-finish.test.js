/* Auto finish of a trainer's workout (Habcore Gym kl30.2, local patch 0034, gymv2/auto-finish.js):
   the sweep on a simulated clock (who counts as led, idle = no op, end at the last change, empty ones
   only closed, the note), and end to end on the real server.js with COACH_AUTO_FINISH_MIN set to a
   couple of seconds: saved once into the client's document, the channel ended for every device, a
   late phone finish refused as ended, the client's own workout never touched. */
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-auto-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), pw: { h: pwHash, set: new Date().toISOString() }, ...extra });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({ users: [user('ADM', 'Owner', { admin: true, owner: true }), user('TR1', 'Tomasz'), user('CLI', 'Sylwester'), user('OUT', 'Obcy'), user('CL2', 'Anna')], creds: [], subs: [], invites: [] }));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN, RP_ID: 'localhost', PASSWORD_LOGIN: '1', TRUST_PROXY: '1', INVITE_ONLY: '1', ADMIN_UIDS: '', GYM_V2: 'on', GYM_MERGE: 'on', GYM_LIVE: 'on', COACH_AUTO_FINISH_MIN: '0', ...env }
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



import { createLive } from '../gymv2/live.js';
import { sweepIdle, autoFinished, autoNoteText } from '../gymv2/auto-finish.js';
import { flatten, diffFlat } from '../gymv2/live-core.js';
const MIN = 60e3;
const opsFor = (prev, next, dev, t) => diffFlat(prev ? flatten(prev) : {}, flatten(next), t, dev);
const workout = (id, sets) => ({ id, d: '2026-11-30', start: 1000 * MIN, name: 'Push', routineIds: [], cur: 0, workoutView: 'cards',
  entries: [{ lid: 'eA', id: '0025', target: { mode: 'reps' }, sets: sets.map((done, i) => ({ sid: 's' + i, w: 60, r: 8, done, ...(done ? { at: 1000 * MIN + i * MIN } : {}), planSec: 5 })) },
    { lid: 'eB', id: '0047', sets: [{ sid: 'x1', w: 10, r: 10, done: false }] }] });

test('sweep on a simulated clock: led and idle only; saved at the last change with a note; empty ones closed', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let clock = 1000 * MIN;
  const live = createLive({ dataDir: dir, now: () => clock });
  const TR = { id: 'TR1', name: 'Tomasz' };
  // A: a trainer leading the client started it, two sets done. B: the client's own (no trainer). C: led, nothing done.
  live.push('CA', { wid: 'wA', ops: opsFor(null, workout('wA', [true, true]), 'web1', clock), dev: 'web1', actor: TR });
  live.push('CB', { wid: 'wB', ops: opsFor(null, workout('wB', [true]), 'ph1', clock), dev: 'ph1', actor: null });
  live.push('CC', { wid: 'wC', ops: opsFor(null, workout('wC', [false]), 'web2', clock), dev: 'web2', actor: TR });
  const lastChange = clock;
  const saved = [];
  const run = () => sweepIdle({ live, idleMin: 45, save: (uid, w) => { saved.push([uid, w]); return 'saved' }, langOf: () => 'pl', now: () => clock });
  clock += 44 * MIN;
  // A device only polling (no change) does not count as activity.
  live.seen('CA', 'ph9', null);
  assert.deepEqual(run(), [], '44 min: nothing yet');
  clock += 2 * MIN;
  const did = run();
  assert.deepEqual(did.map(x => [x.uid, x.how]).sort(), [['CA', 'saved'], ['CC', 'discarded']]);
  assert.equal(saved.length, 1);
  const [uid, w] = saved[0];
  assert.equal(uid, 'CA');
  assert.equal(w.end, lastChange, 'ends at the last change, not 45 min later');
  assert.deepEqual(w.entries.map(e => e.id), ['0025'], 'an exercise with no set done is dropped');
  assert.equal(w.entries[0].sets[0].planSec, undefined, 'live bookkeeping removed');
  assert.equal(w.vol, 960);
  assert.equal(w.led.kind, 'trainer');
  assert.equal(w.cur, undefined);
  assert.equal(w.notes.at(-1).text, 'Zakończony automatycznie po 45 min bez aktywności.');
  assert.equal(w.autoEnd.idleMin, 45);
  // The channels: ended for every device, via auto; the client's own untouched.
  assert.equal(live._load('CA').ended.via, 'auto');
  assert.equal(live._load('CA').ended.how, 'saved');
  assert.equal(live._load('CC').ended.how, 'discarded');
  assert.equal(live._load('CB').ended, null);
  // A late change from the phone: refused as ended (no second copy).
  assert.throws(() => live.push('CA', { wid: 'wA', ops: [{ k: 's:s0', f: 'w', v: 70, t: clock, d: 'ph1' }], dev: 'ph1', actor: null }), e => e.code === 'ended');
  // Once only.
  clock += 60 * MIN;
  assert.deepEqual(run(), []);
  assert.equal(autoNoteText('en', 45), 'Finished automatically after 45 min without activity.');
});

test('a change by either side moves the clock: the trainer adding, the client ticking', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let clock = 2000 * MIN;
  const live = createLive({ dataDir: dir, now: () => clock });
  const A = workout('wA', [true, false]);
  live.push('CA', { wid: 'wA', ops: opsFor(null, A, 'ph1', clock), dev: 'ph1', actor: null });
  live.push('CA', { wid: 'wA', ops: opsFor(A, { ...A, name: 'Push + trener' }, 'web1', clock), dev: 'web1', actor: { id: 'TR1', name: 'T' } });
  clock += 40 * MIN;
  const B = JSON.parse(JSON.stringify(A)); B.name = 'Push + trener'; B.entries[0].sets[1].done = true; B.entries[0].sets[1].at = clock;
  live.push('CA', { wid: 'wA', ops: opsFor({ ...A, name: 'Push + trener' }, B, 'ph1', clock), dev: 'ph1', actor: null });
  clock += 40 * MIN;
  const run = () => sweepIdle({ live, idleMin: 45, save: () => 'saved', now: () => clock });
  assert.deepEqual(run(), [], 'the client ticked 40 min ago');
  clock += 6 * MIN;
  assert.equal(run()[0].how, 'saved');
  assert.equal(live._load('CA').ended.endAt, 2000 * MIN + 40 * MIN);
});

test('a channel already over (no change for 4 h, e.g. from before the update) is left alone', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let clock = 3000 * MIN;
  const live = createLive({ dataDir: dir, now: () => clock });
  live.push('CA', { wid: 'wA', ops: opsFor(null, workout('wA', [true]), 'web1', clock), dev: 'web1', actor: { id: 'TR1', name: 'T' } });
  clock += 5 * 60 * MIN;
  assert.deepEqual(sweepIdle({ live, idleMin: 45, save: () => 'saved', now: () => clock }), []);
  assert.equal(live._load('CA').ended, null);
});

test('off: 0 minutes does nothing', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const live = createLive({ dataDir: dir });
  assert.deepEqual(sweepIdle({ live, idleMin: 0, save: () => 'saved' }), []);
});

test('end to end: the server finishes a led workout by itself, once, into the client’s history', async t => {
  const h = await startServer(t, { env: { COACH_AUTO_FINISH_MIN: '0.04' } });   // 2.4 s
  assert.equal((await h.req('GET', '/api/config', { jar: h.tr })).body.gymv2.autoFinishMin, 0.04);
  assert.equal((await h.req('POST', '/api/gymv2/act', { jar: h.tr, body: { id: 'CLI' } })).status, 200);
  const now = Date.now();
  const A = { id: 'w-auto-1', d: new Date(now).toISOString().slice(0, 10), start: now - 30 * MIN, name: 'Nogi', routineIds: [],
    entries: [{ lid: 'eA', id: '0025', sets: [{ sid: 's1', w: 80, r: 5, done: true, at: now - MIN }, { sid: 's2', w: 80, r: 5, done: false }] }] };
  let r = await h.req('POST', '/api/live/ops', { jar: h.tr, body: { wid: A.id, dev: 'web1', ops: opsFor(null, A, 'web1', Date.now()), since: -1 } });
  assert.equal(r.status, 200);
  const changedAt = r.body.live.updatedAt;
  // The client's own workout, no trainer: never finished by the server.
  r = await h.req('POST', '/api/live/ops', { jar: h.cl2, body: { wid: 'w-own', dev: 'ph2', ops: opsFor(null, { ...A, id: 'w-own' }, 'ph2', Date.now()), since: -1 } });
  assert.equal(r.status, 200);
  await new Promise(res => setTimeout(res, 5000));
  r = await h.req('GET', `/api/live?wid=${A.id}&dev=ph1`, { jar: h.cli });
  assert.equal(r.body.live.ended.via, 'auto');
  assert.equal(r.body.live.ended.how, 'saved');
  const S = (await h.req('GET', '/api/data', { jar: h.cli })).body.state;
  const saved = S.workouts.filter(w => w.id === A.id);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].end, changedAt, 'ends at the last change');
  assert.equal(saved[0].entries[0].sets.filter(s => s.done).length, 1);
  assert.equal(saved[0].led.id, 'TR1');
  assert.match(saved[0].notes.at(-1).text, /automatycznie|automatically/);
  // The phone finishing it late: told it ended; its own write of the same id stays one copy.
  r = await h.req('POST', '/api/live/end', { jar: h.cli, body: { wid: A.id, how: 'saved', dev: 'ph1' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.ended.via, 'auto');
  const d = (await h.req('GET', '/api/data', { jar: h.cli })).body;
  const mine = { ...saved[0], entries: saved[0].entries, notes: saved[0].notes };
  await h.req('PUT', '/api/data', { jar: h.cli, body: { state: { ...d.state, workouts: [...d.state.workouts.filter(w => w.id !== A.id), mine] }, baseRev: d.rev } });
  assert.equal((await h.req('GET', '/api/data', { jar: h.cli })).body.state.workouts.filter(w => w.id === A.id).length, 1);
  // Anna's own workout is still live.
  r = await h.req('GET', '/api/live?wid=w-own&dev=ph2', { jar: h.cl2 });
  assert.equal(r.body.live.ended, null);
  assert.ok(h.logOf('CLI').some(x => x.ev === 'live-auto-saved'));
});

test('kl30.6 (0039): "Zastąp" over the route: the running workout is saved by the server, a late change from its phone is told it ended', async t => {
  const h = await startServer(t);
  const now = Date.now();
  const A = { id: 'w-phone', d: new Date(now).toISOString().slice(0, 10), start: now - 10 * MIN, name: 'Klient', routineIds: [],
    entries: [{ lid: 'eA', id: '0025', sets: [{ sid: 's1', w: 40, r: 8, done: true, at: now - MIN }] }] };
  assert.equal((await h.req('POST', '/api/live/ops', { jar: h.cli, body: { wid: A.id, dev: 'ph1', ops: opsFor(null, A, 'ph1', Date.now()), since: -1 } })).status, 200);
  assert.equal((await h.req('POST', '/api/gymv2/act', { jar: h.tr, body: { id: 'CLI' } })).status, 200);
  let r = await h.req('POST', '/api/live/end', { jar: h.tr, body: { wid: A.id, how: 'replaced', dev: 'web1' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.ended.how, 'saved');
  const B = { ...A, id: 'w-trainer', entries: [{ lid: 'eB', id: '0828', sets: [{ sid: 't1', w: 10, r: 10, done: false }] }] };
  assert.equal((await h.req('POST', '/api/live/ops', { jar: h.tr, body: { wid: B.id, dev: 'web1', ops: opsFor(null, B, 'web1', Date.now()), since: -1 } })).status, 200);
  const S = (await h.req('GET', '/api/data', { jar: h.cli })).body.state;
  const w = S.workouts.find(x => x.id === A.id);
  assert.ok(w && /trening na żywo|live workout/.test(w.notes.at(-1).text));
  r = await h.req('GET', `/api/live?wid=${A.id}&dev=ph1`, { jar: h.cli });
  assert.equal(r.body.live.wid, A.id);
  assert.equal(r.body.live.ended.via, 'replaced');
  r = await h.req('POST', '/api/live/ops', { jar: h.cli, body: { wid: A.id, dev: 'ph1', ops: [{ k: 's:s1', f: 'w', v: 45, t: Date.now(), d: 'ph1' }] } });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'ended');
  assert.equal(h.logOf('CLI').filter(x => x.ev === 'live-replaced').length, 1);
});
