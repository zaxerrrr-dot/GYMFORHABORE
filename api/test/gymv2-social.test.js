/* The gym's Community (Habcore Gym kl20, gymv2/social.js): who may be here at all (members of the gym
   who gave the consent), which workouts are public, follows, likes, comments (and who deletes them),
   blocking, reports and staff moderation, withdrawing the consent, deleting the account, the limits.
   Real server.js in a child, like gymv2-notes.test.js. */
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
import { cleanText, badWord, defAt, visOf, publicWorkout, factsOf, socialPush, socialConsentHash, SOCIAL_CONSENT, COMMENT_MAX } from '../gymv2/social.js';

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = crypto.randomBytes(32).toString('hex');
const ORIGIN = 'http://localhost:8080';
let pwHash;
before(async () => { pwHash = await hashPassword('correct horse battery staple'); });
const mint = (uid, sv = 0) => {
  const payload = `${uid}:${Date.now() + 86400000}:${sv}:c`;
  return payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
};
const W = (id, d, extra = {}) => ({ id, d, start: Date.parse(d + 'T10:00:00Z'), end: Date.parse(d + 'T11:00:00Z'), name: 'Push ' + id, routineIds: [], vol: 640,
  entries: [{ id: '0025', sets: [{ w: 80, r: 8, done: true, note: 'secret set note', media: [{ hash: 'x' }] }], note: 'entry note' }], prs: ['0025'], ...extra });
const NOW = (id, extra = {}) => ({ ...W(id, new Date().toISOString().slice(0, 10)), start: Date.now() - 3600000, end: Date.now() + 2000, ...extra });

async function startServer(t, { env = {} } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-social-'));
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
  return h;
}

test('helpers: text is plain, the word list, the default in force, what leaves a workout, the push', () => {
  assert.equal(cleanText('<b>Brawo</b> <script>alert(1)</script><img src=x onerror=alert(1)> 5 < 6'), 'Brawo alert(1) 5 < 6');
  assert.equal(cleanText('a‮b\u0000c\n\n\n\nd  e'), 'a b c\n\nd e');
  assert.equal(cleanText('x'.repeat(900)).length, COMMENT_MAX);
  assert.equal(cleanText(null), '');
  assert.ok(badWord('Ty KURWA co'));
  assert.ok(badWord('fuuuck this'));
  assert.ok(!badWord('Świetny trening, skurcz łydki minął'));
  const u = { defLog: [{ at: 100, def: 'gym' }, { at: 200, def: 'me' }] };
  assert.deepEqual([50, 100, 150, 200, 999].map(t => defAt(u, t)), ['me', 'gym', 'gym', 'me', 'me']);
  assert.equal(visOf(u, { end: 150 }), 'gym');
  assert.equal(visOf(u, { end: 150, vis: 'me' }), 'me', 'the workout\'s own choice wins');
  assert.equal(visOf(u, { end: 50, vis: 'gym' }), 'gym');
  assert.equal(visOf({}, { end: 50 }), 'me', 'nothing is public by itself');
  const w = W('a', '2026-11-20', { note: 'private', notes: [{ id: 'n1', text: 'trainer talk' }], hr: { avg: 140 }, kcal: 400, bw: 81.5, media: [{ hash: 'y' }], led: { kind: 'trainer', id: 'TR1', name: 'Tomasz' } });
  const p = publicWorkout(w);
  const flat = JSON.stringify(p);
  for (const leak of ['private', 'trainer talk', 'secret set note', 'entry note', '"hr"', 'kcal', '"bw"', '81.5', 'media', 'TR1']) assert.ok(!flat.includes(leak), leak + ' must not leave the document');
  assert.deepEqual(p.entries[0].sets[0], { w: 80, r: 8, done: true });
  assert.deepEqual(p.led, { kind: 'trainer', name: 'Tomasz' });
  const hidden = publicWorkout(w, { volume: false, records: false });
  assert.deepEqual(hidden.entries[0].sets[0], { r: 8, done: true }, 'no loads when the volume is not shown');
  assert.deepEqual(hidden.prs, []);
  assert.deepEqual(factsOf(w), { ms: 3600000, vol: 640, sets: 1, reps: 8, exercises: 1, prs: 1 });
  assert.equal(factsOf(w, { volume: false }).vol, null);
  const push = socialPush('pl', 'comment', 'Anna', { wname: 'Push', text: 'Brawo!', owner: 'CLI', wid: 'w1' });
  assert.equal(push.title, 'Anna: nowy komentarz do twojego treningu');
  assert.equal(push.url, '#/spolecznosc?o=CLI&w=w1');
  assert.match(socialPush('en', 'follow', 'Anna', { owner: 'CL2' }).title, /Anna follows you/);
  assert.equal(socialConsentHash().length, 32);
  assert.match(SOCIAL_CONSENT.pl, /dane dotyczące zdrowia/);
});

test('only members of the gym who gave the consent; nothing is public until then', async t => {
  const h = await startServer(t);
  await h.put(h.cli, s => { s.workouts = [W('old', '2026-11-20', { note: 'Felt strong' })]; });
  assert.equal((await h.req('GET', '/api/social/me')).status, 401);
  assert.equal((await h.req('GET', '/api/social/me', { jar: h.out })).status, 403, 'not in the gym');
  assert.equal((await h.req('GET', '/api/social/me', { jar: h.out })).body.code, 'not-member');
  let r = await h.req('GET', '/api/social/me', { jar: h.cl2 });
  assert.equal(r.status, 200);
  assert.equal(r.body.joined, false);
  assert.equal(r.body.consent.hash, socialConsentHash());
  assert.match(r.body.consent.pl, /Społeczności/);
  for (const p of ['/api/social/wall', '/api/social/people', '/api/social/profile?id=CLI', '/api/social/gym', '/api/social/activity', '/api/social/workout?id=CLI&wid=old'])
    assert.equal((await h.req('GET', p, { jar: h.cl2 })).body.code, 'no-consent', p);
  assert.equal((await h.req('POST', '/api/social/like', { jar: h.cl2, body: { id: 'CLI', wid: 'old' } })).body.code, 'no-consent');
  assert.equal((await h.req('POST', '/api/social/consent', { jar: h.cl2, body: { hash: 'nope', agree: true } })).status, 400);
  assert.equal((await h.req('POST', '/api/social/consent', { jar: h.cl2, body: { hash: socialConsentHash() } })).status, 400, 'no tick, no consent');
  await h.join(h.cl2);
  r = await h.req('GET', '/api/social/me', { jar: h.cl2 });
  assert.equal(r.body.joined, true);
  assert.deepEqual({ ...r.body.settings, defLog: r.body.settings.defLog.map(e => e.def) }, { vis: 'all', show: { workouts: true, volume: true, records: true, streak: true, body: false, kcal: false }, def: 'gym', defLog: ['gym'] });
  const rec = h.social().users.CL2;
  assert.equal(rec.consent.v, 1);
  assert.ok(rec.consent.at > 0 && rec.log[0].ev === 'consent');
  // Sylwester has not joined: Anna sees nothing of his, not even that he exists.
  assert.deepEqual((await h.wall(h.cl2)).cards, []);
  assert.deepEqual((await h.req('GET', '/api/social/people', { jar: h.cl2 })).body.people.map(p => p.name), ['Anna']);
  assert.equal((await h.req('GET', '/api/social/profile?id=CLI', { jar: h.cl2 })).status, 404);
  // He joins for "new workouts only": the one from before the consent stays private.
  await h.join(h.cli, 'new');
  assert.deepEqual((await h.wall(h.cl2)).cards, []);
  await h.put(h.cli, s => { s.workouts.push(NOW('fresh', { note: 'between me and my trainer', notes: [{ id: 'n1', text: 'trainer says hi', at: 1, by: { id: 'TR1', name: 'Tomasz', role: 'trainer' } }] })); });
  let wall = await h.wall(h.cl2);
  assert.deepEqual(wall.cards.map(c => c.w.id), ['fresh']);
  assert.equal(wall.cards[0].o.name, 'Sylwester');
  assert.equal(wall.cards[0].facts.vol, 640);
  assert.ok(!JSON.stringify(wall).includes('trainer says hi') && !JSON.stringify(wall).includes('between me'), 'the trainer/client notes are never public');
  // Per workout: the old one made public, the fresh one "only me and my trainer".
  await h.put(h.cli, s => { s.workouts.find(w => w.id === 'old').vis = 'gym'; s.workouts.find(w => w.id === 'fresh').vis = 'me'; });
  wall = await h.wall(h.cl2);
  assert.deepEqual(wall.cards.map(c => c.w.id), ['old']);
  assert.equal((await h.req('GET', '/api/social/workout?id=CLI&wid=fresh', { jar: h.cl2 })).status, 404);
  assert.equal((await h.req('POST', '/api/social/like', { jar: h.cl2, body: { id: 'CLI', wid: 'fresh' } })).status, 404);
  // "New workouts private by default" from now on; what was public stays as it was.
  assert.equal((await h.req('POST', '/api/social/settings', { jar: h.cli, body: { def: 'me' } })).body.settings.def, 'me');
  await new Promise(r => setTimeout(r, 15));
  await h.put(h.cli, s => { s.workouts.push({ ...NOW('later'), end: Date.now() + 60000 }); });
  assert.deepEqual((await h.wall(h.cl2)).cards.map(c => c.w.id), ['old']);
  // Hiding the loads hides them everywhere; hiding the workouts empties the wall.
  await h.req('POST', '/api/social/settings', { jar: h.cli, body: { show: { volume: false, records: false } } });
  wall = await h.wall(h.cl2);
  assert.equal(wall.cards[0].facts.vol, null);
  assert.equal(wall.cards[0].w.entries[0].sets[0].w, undefined);
  await h.req('POST', '/api/social/settings', { jar: h.cli, body: { show: { workouts: false } } });
  assert.deepEqual((await h.wall(h.cl2)).cards, []);
  // A trainer leading a client is that client for training only: the Community is closed.
  await h.join(h.tr);
  assert.equal((await h.req('POST', '/api/gymv2/act', { jar: h.tr, body: { id: 'CLI' } })).status, 200);
  assert.equal((await h.req('GET', '/api/social/wall', { jar: h.tr })).status, 403);
  await h.req('POST', '/api/gymv2/act/end', { jar: h.tr, body: {} });
  assert.equal((await h.req('GET', '/api/social/wall', { jar: h.tr })).status, 200);
});

test('wall, follows, likes, comments; the owner of a workout deletes any comment under it', async t => {
  const h = await startServer(t);
  for (const j of [h.cli, h.cl2, h.cl3, h.tr]) await h.join(j, 'all');
  await h.put(h.cli, s => { s.workouts = [W('w1', '2026-11-20'), W('w2', '2026-11-25')]; s.customEx = [{ id: 'c1', name: 'Moje ćwiczenie', primary: ['chest'] }]; s.workouts[1].entries.push({ id: 'c1', sets: [{ w: 10, r: 10, done: true }] }); });
  await h.put(h.cl2, s => { s.workouts = Array.from({ length: 30 }, (_, i) => W('a' + i, '2026-10-' + String(i + 1).padStart(2, '0'))); });
  // Pages: newest first, a cursor, no card twice.
  let p1 = await h.wall(h.cl3, '?n=20');
  assert.equal(p1.total, 32);
  assert.deepEqual(p1.cards.slice(0, 2).map(c => c.key), ['CLI|w2', 'CLI|w1']);
  assert.equal(p1.names.c1.name, 'Moje ćwiczenie', 'own exercises are named for the reader');
  const p2 = await h.wall(h.cl3, '?n=20&before=' + encodeURIComponent(p1.next));
  assert.equal(p2.cards.length, 12);
  assert.equal(p2.next, null);
  assert.equal(new Set([...p1.cards, ...p2.cards].map(c => c.key)).size, 32);
  // Follow / unfollow, and the "following" wall.
  assert.deepEqual((await h.wall(h.cl3, '?scope=following')).cards, []);
  let r = await h.req('POST', '/api/social/follow', { jar: h.cl3, body: { id: 'CLI' } });
  assert.deepEqual([r.body.following, r.body.followers], [true, 1]);
  assert.equal((await h.req('POST', '/api/social/follow', { jar: h.cl3, body: { id: 'CL3' } })).status, 404, 'not oneself');
  assert.equal((await h.req('POST', '/api/social/follow', { jar: h.cl3, body: { id: 'OUT' } })).status, 404, 'nobody outside the Community');
  assert.deepEqual((await h.wall(h.cl3, '?scope=following')).cards.map(c => c.key), ['CLI|w2', 'CLI|w1']);
  assert.deepEqual((await h.req('GET', '/api/social/people?kind=followers&id=CLI', { jar: h.cl2 })).body.people.map(p => p.name), ['Bartek']);
  let act = (await h.req('GET', '/api/social/activity', { jar: h.cli })).body.items;
  assert.deepEqual(act.map(a => [a.t, a.from.name, a.fresh]), [['follow', 'Bartek', true]]);
  assert.equal((await h.req('GET', '/api/social/me', { jar: h.cli })).body.unseen, 1);
  await h.req('POST', '/api/social/activity/seen', { jar: h.cli, body: {} });
  assert.equal((await h.req('GET', '/api/social/me', { jar: h.cli })).body.unseen, 0);
  r = await h.req('POST', '/api/social/follow', { jar: h.cl3, body: { id: 'CLI', on: false } });
  assert.deepEqual([r.body.following, r.body.followers], [false, 0]);
  // Likes: a counter, who liked, taking it back.
  r = await h.req('POST', '/api/social/like', { jar: h.cl2, body: { id: 'CLI', wid: 'w2' } });
  assert.deepEqual([r.body.likes, r.body.liked], [1, true]);
  await h.req('POST', '/api/social/like', { jar: h.cl2, body: { id: 'CLI', wid: 'w2' } });
  r = await h.req('POST', '/api/social/like', { jar: h.cl3, body: { id: 'CLI', wid: 'w2' } });
  assert.equal(r.body.likes, 2, 'one like per person');
  assert.deepEqual((await h.req('GET', '/api/social/likes?id=CLI&wid=w2', { jar: h.cli })).body.people.map(p => p.name).sort(), ['Anna', 'Bartek']);
  r = await h.req('POST', '/api/social/like', { jar: h.cl3, body: { id: 'CLI', wid: 'w2', on: false } });
  assert.deepEqual([r.body.likes, r.body.liked], [1, false]);
  assert.equal((await h.req('POST', '/api/social/like', { jar: h.cl3, body: { id: 'CLI', wid: 'nope' } })).status, 404);
  // Comments: plain text only, a reply, the limits of who deletes.
  r = await h.req('POST', '/api/social/comment', { jar: h.cl2, body: { id: 'CLI', wid: 'w2', text: '<img src=x onerror=alert(1)>Brawo <b>Sylwek</b>!' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.comment.text, 'Brawo Sylwek!');
  const c1 = r.body.comment.id;
  assert.equal((await h.req('POST', '/api/social/comment', { jar: h.cl2, body: { id: 'CLI', wid: 'w2', text: '   ' } })).body.code, 'empty');
  assert.equal((await h.req('POST', '/api/social/comment', { jar: h.cl2, body: { id: 'CLI', wid: 'w2', text: 'x'.repeat(5000) } })).body.code, 'too-long');
  assert.equal((await h.req('POST', '/api/social/comment', { jar: h.cl2, body: { id: 'CLI', wid: 'w2', text: 'ty kurwa' } })).body.code, 'bad-words');
  r = await h.req('POST', '/api/social/comment', { jar: h.cl3, body: { id: 'CLI', wid: 'w2', text: 'Też tak myślę', re: c1 } });
  const c2 = r.body.comment.id;
  assert.equal(r.body.comment.re, c1);
  r = await h.req('POST', '/api/social/comment', { jar: h.cli, body: { id: 'CLI', wid: 'w2', text: 'Dzięki!' } });
  const c3 = r.body.comment.id;
  let wk = (await h.req('GET', '/api/social/workout?id=CLI&wid=w2', { jar: h.cl3 })).body;
  assert.deepEqual(wk.comments.map(c => [c.by.name, c.text, c.canDelete]), [['Anna', 'Brawo Sylwek!', false], ['Bartek', 'Też tak myślę', true], ['Sylwester', 'Dzięki!', false]]);
  assert.equal(wk.card.comments, 3);
  act = (await h.req('GET', '/api/social/activity', { jar: h.cl2 })).body.items;
  assert.deepEqual(act.map(a => [a.t, a.from.name]), [['reply', 'Bartek']], 'the author of a comment hears about the reply');
  act = (await h.req('GET', '/api/social/activity', { jar: h.cli })).body.items;
  assert.ok(act.some(a => a.t === 'comment' && a.from.name === 'Anna' && a.text === 'Brawo Sylwek!') && act.some(a => a.t === 'like'));
  assert.equal((await h.req('POST', '/api/social/comment/delete', { jar: h.cl3, body: { cid: c1 } })).status, 403, 'somebody else\'s comment under somebody else\'s workout');
  assert.equal((await h.req('POST', '/api/social/comment/delete', { jar: h.cl3, body: { cid: c2 } })).status, 200, 'one\'s own');
  assert.equal((await h.req('POST', '/api/social/comment/delete', { jar: h.cli, body: { cid: c1 } })).status, 200, 'the owner of the workout deletes any comment under it');
  assert.equal((await h.req('POST', '/api/social/comment/delete', { jar: h.cli, body: { cid: c1 } })).status, 404);
  wk = (await h.req('GET', '/api/social/workout?id=CLI&wid=w2', { jar: h.cl2 })).body;
  assert.deepEqual(wk.comments.map(c => c.id), [c3]);
  // The profile: numbers from the public workouts, the list, the follow state.
  r = await h.req('GET', '/api/social/profile?id=CLI', { jar: h.cl2 });
  assert.equal(r.body.who.name, 'Sylwester');
  assert.equal(r.body.since, '2026-10-01');
  assert.equal(r.body.stats.workouts, 2);
  assert.equal(r.body.stats.volume, 1280);
  assert.deepEqual(r.body.stats.fav[0], { id: '0025', n: 2 });
  assert.deepEqual(r.body.stats.records.find(x => x.id === '0025'), { id: '0025', w: 80, r: 8, d: '2026-11-25' });
  assert.equal(r.body.stats.body, undefined, 'the Body module is never shown unless switched on');
  assert.deepEqual(r.body.cards.map(c => c.w.id), ['w2', 'w1']);
  assert.equal((await h.req('GET', '/api/social/profile?id=TR1', { jar: h.cl2 })).body.who.trainer, true);
  // Body data only after its own switch.
  await h.put(h.cli, s => { s.bodyweight = [{ d: '2026-11-26', w: 82.4 }]; });
  assert.equal((await h.req('GET', '/api/social/profile?id=CLI', { jar: h.cl2 })).body.stats.body, undefined);
  await h.req('POST', '/api/social/settings', { jar: h.cli, body: { show: { body: true } } });
  assert.deepEqual((await h.req('GET', '/api/social/profile?id=CLI', { jar: h.cl2 })).body.stats.body, { w: 82.4, d: '2026-11-26', unit: 'kg' });
  // "Only people I follow": the others see the name and a locked profile, and nothing on the wall.
  await h.req('POST', '/api/social/settings', { jar: h.cli, body: { vis: 'following' } });
  r = await h.req('GET', '/api/social/profile?id=CLI', { jar: h.cl2 });
  assert.deepEqual([r.body.locked, r.body.cards, r.body.stats], [true, undefined, undefined]);
  assert.ok(!(await h.wall(h.cl2, '?n=40')).cards.some(c => c.o.id === 'CLI'));
  await h.req('POST', '/api/social/follow', { jar: h.cli, body: { id: 'CL2' } });
  assert.equal((await h.req('GET', '/api/social/profile?id=CLI', { jar: h.cl2 })).body.cards.length, 2);
  // The gym's week and the export.
  await h.put(h.cl3, s => { s.workouts = [NOW('today')]; });
  r = await h.req('GET', '/api/social/gym', { jar: h.cl3 });
  assert.equal(r.status, 200);
  assert.ok(r.body.workouts >= 1 && r.body.most[0].who.name === 'Bartek' && r.body.people === 3, JSON.stringify(r.body));
  r = await h.req('GET', '/api/social/export', { jar: h.cli });
  assert.equal(r.body.profile.consent.v, 1);
  assert.deepEqual(r.body.comments.map(c => c.text), ['Dzięki!']);
  assert.deepEqual(r.body.following.map(x => x.name), ['Anna']);
});

test('blocking, reports, staff moderation, suspension', async t => {
  const h = await startServer(t);
  for (const j of [h.cli, h.cl2, h.cl3, h.cl4, h.tr, h.admin]) await h.join(j, 'all');
  await h.put(h.cli, s => { s.workouts = [W('w1', '2026-11-20')]; });
  await h.put(h.cl2, s => { s.workouts = [W('x1', '2026-11-21')]; });
  await h.req('POST', '/api/social/follow', { jar: h.cl2, body: { id: 'CLI' } });
  let r = await h.req('POST', '/api/social/comment', { jar: h.cl2, body: { id: 'CLI', wid: 'w1', text: 'Słabo to wygląda' } });
  const c1 = r.body.comment.id;
  // Sylwester blocks Anna: she no longer sees him, cannot comment, like or follow; her comment is out of his sight.
  r = await h.req('POST', '/api/social/block', { jar: h.cli, body: { id: 'CL2' } });
  assert.equal(r.body.blocked, true);
  assert.ok(!(await h.wall(h.cl2)).cards.some(c => c.o.id === 'CLI'));
  assert.ok(!(await h.wall(h.cli)).cards.some(c => c.o.id === 'CL2'), 'it works both ways');
  assert.equal((await h.req('GET', '/api/social/profile?id=CLI', { jar: h.cl2 })).status, 404);
  assert.equal((await h.req('POST', '/api/social/comment', { jar: h.cl2, body: { id: 'CLI', wid: 'w1', text: 'halo' } })).status, 404);
  assert.equal((await h.req('POST', '/api/social/like', { jar: h.cl2, body: { id: 'CLI', wid: 'w1' } })).status, 404);
  assert.equal((await h.req('POST', '/api/social/follow', { jar: h.cl2, body: { id: 'CLI' } })).status, 404);
  assert.deepEqual((await h.req('GET', '/api/social/people', { jar: h.cl2 })).body.people.some(p => p.id === 'CLI'), false);
  assert.equal(h.social().follows.length, 0, 'the follow ended with the block');
  assert.deepEqual((await h.req('GET', '/api/social/workout?id=CLI&wid=w1', { jar: h.cli })).body.comments, []);
  assert.deepEqual((await h.req('GET', '/api/social/workout?id=CLI&wid=w1', { jar: h.cl3 })).body.comments.map(c => c.id), [c1], 'others still see it');
  assert.deepEqual((await h.req('GET', '/api/social/blocks', { jar: h.cli })).body.people.map(p => p.name), ['Anna']);
  await h.req('POST', '/api/social/block', { jar: h.cli, body: { id: 'CL2', on: false } });
  assert.equal((await h.req('GET', '/api/social/profile?id=CLI', { jar: h.cl2 })).status, 200);
  // Reports: one is a line in the staff's list; three different people hide the comment.
  assert.equal((await h.req('GET', '/api/social/mod', { jar: h.cl3 })).status, 403, 'clients do not moderate');
  assert.equal((await h.req('POST', '/api/social/mod', { jar: h.cl3, body: { op: 'delete', cid: c1 } })).status, 403);
  assert.equal((await h.req('POST', '/api/social/report', { jar: h.cli, body: { kind: 'comment', cid: c1, reason: 'offensive', note: '<i>niemiłe</i>' } })).status, 200);
  await h.req('POST', '/api/social/report', { jar: h.cli, body: { kind: 'comment', cid: c1, reason: 'offensive' } });
  r = await h.req('GET', '/api/social/mod', { jar: h.tr });
  assert.equal(r.body.open, 1, 'the same report twice is one');
  assert.deepEqual([r.body.reports[0].kind, r.body.reports[0].reason, r.body.reports[0].note, r.body.reports[0].text, r.body.reports[0].about.name], ['comment', 'offensive', 'niemiłe', 'Słabo to wygląda', 'Anna']);
  assert.equal((await h.req('GET', '/api/social/me', { jar: h.tr })).body.reports, 1);
  await h.req('POST', '/api/social/report', { jar: h.cl3, body: { kind: 'comment', cid: c1, reason: 'harassment' } });
  assert.equal((await h.req('GET', '/api/social/workout?id=CLI&wid=w1', { jar: h.cl4 })).body.comments.length, 1);
  await h.req('POST', '/api/social/report', { jar: h.cl4, body: { kind: 'comment', cid: c1, reason: 'spam' } });
  assert.deepEqual((await h.req('GET', '/api/social/workout?id=CLI&wid=w1', { jar: h.cl4 })).body.comments, [], 'hidden until staff look');
  r = await h.req('GET', '/api/social/mod', { jar: h.tr });
  assert.deepEqual(r.body.hidden.map(c => [c.id, c.hid.by]), [[c1, 'auto']]);
  // Staff: keep it (unhide), hide it, delete it.
  assert.equal((await h.req('POST', '/api/social/mod', { jar: h.tr, body: { op: 'unhide', cid: c1 } })).status, 200);
  assert.equal((await h.req('GET', '/api/social/workout?id=CLI&wid=w1', { jar: h.cl4 })).body.comments.length, 1);
  assert.equal((await h.req('GET', '/api/social/mod', { jar: h.tr })).body.open, 0);
  await h.req('POST', '/api/social/mod', { jar: h.tr, body: { op: 'hide', cid: c1 } });
  assert.deepEqual((await h.req('GET', '/api/social/workout?id=CLI&wid=w1', { jar: h.cl4 })).body.comments, []);
  assert.equal((await h.req('POST', '/api/social/mod', { jar: h.admin, body: { op: 'delete', cid: c1 } })).status, 200);
  assert.equal(h.social().comments.length, 0);
  // A profile report, then a suspension: nothing of hers is shown, she reads but cannot write.
  assert.equal((await h.req('POST', '/api/social/report', { jar: h.cli, body: { kind: 'profile', id: 'CL2', reason: 'harassment' } })).status, 200);
  assert.equal((await h.req('POST', '/api/social/mod', { jar: h.tr, body: { op: 'ban', id: 'CL2', why: 'nękanie' } })).status, 200);
  assert.equal((await h.req('POST', '/api/social/mod', { jar: h.tr, body: { op: 'ban', id: 'ADM' } })).status, 403, 'a trainer does not suspend the administrator');
  assert.ok(!(await h.wall(h.cl3)).cards.some(c => c.o.id === 'CL2'));
  assert.equal((await h.req('GET', '/api/social/profile?id=CL2', { jar: h.cl3 })).status, 404);
  r = await h.req('GET', '/api/social/me', { jar: h.cl2 });
  assert.equal(r.body.suspended, true);
  assert.equal((await h.req('GET', '/api/social/wall', { jar: h.cl2 })).status, 200);
  for (const [p, body] of [['like', { id: 'CLI', wid: 'w1' }], ['comment', { id: 'CLI', wid: 'w1', text: 'hej' }], ['follow', { id: 'CLI' }]])
    assert.equal((await h.req('POST', '/api/social/' + p, { jar: h.cl2, body })).body.code, 'suspended', p);
  r = await h.req('GET', '/api/social/mod', { jar: h.admin });
  assert.deepEqual(r.body.bans.map(b => [b.name, b.why, b.by]), [['Anna', 'nękanie', 'Tomasz']]);
  await h.req('POST', '/api/social/mod', { jar: h.admin, body: { op: 'unban', id: 'CL2' } });
  assert.equal((await h.req('POST', '/api/social/like', { jar: h.cl2, body: { id: 'CLI', wid: 'w1' } })).status, 200);
  // The limit on comments: the ninth within a minute waits.
  let last = 200;
  for (let i = 0; i < 9; i++) last = (await h.req('POST', '/api/social/comment', { jar: h.cl3, body: { id: 'CLI', wid: 'w1', text: 'nr ' + i } })).status;
  assert.equal(last, 429);
});

test('withdrawing the consent and deleting the account take everything out', async t => {
  const h = await startServer(t);
  for (const j of [h.cli, h.cl2, h.cl3]) await h.join(j, 'all');
  await h.put(h.cli, s => { s.workouts = [W('w1', '2026-11-20')]; });
  await h.put(h.cl2, s => { s.workouts = [W('x1', '2026-11-21')]; });
  await h.req('POST', '/api/social/follow', { jar: h.cli, body: { id: 'CL2' } });
  await h.req('POST', '/api/social/follow', { jar: h.cl2, body: { id: 'CLI' } });
  await h.req('POST', '/api/social/like', { jar: h.cli, body: { id: 'CL2', wid: 'x1' } });
  await h.req('POST', '/api/social/comment', { jar: h.cli, body: { id: 'CL2', wid: 'x1', text: 'Dobra robota' } });
  await h.req('POST', '/api/social/comment', { jar: h.cl2, body: { id: 'CLI', wid: 'w1', text: 'Ty też' } });
  await h.req('POST', '/api/social/like', { jar: h.cl3, body: { id: 'CLI', wid: 'w1' } });
  assert.equal((await h.req('POST', '/api/social/withdraw', { jar: h.cli, body: {} })).status, 200);
  // At once: off the wall, no profile, his likes, comments and follows gone, and what was under his workouts.
  assert.ok(!(await h.wall(h.cl2)).cards.some(c => c.o.id === 'CLI'));
  assert.equal((await h.req('GET', '/api/social/profile?id=CLI', { jar: h.cl2 })).status, 404);
  const x1 = (await h.req('GET', '/api/social/workout?id=CL2&wid=x1', { jar: h.cl2 })).body;
  assert.deepEqual([x1.card.likes, x1.comments.length], [0, 0]);
  let d = h.social();
  assert.deepEqual([d.follows.length, d.comments.length, Object.keys(d.likes).length], [0, 0, 0]);
  assert.deepEqual(d.users.CLI.log.map(e => e.ev), ['consent', 'withdraw'], 'only the record of the consent and its withdrawal stays');
  assert.equal(d.users.CLI.consent, undefined);
  assert.equal((await h.req('GET', '/api/social/me', { jar: h.cli })).body.joined, false);
  assert.equal((await h.req('GET', '/api/social/wall', { jar: h.cli })).body.code, 'no-consent');
  assert.deepEqual((await h.req('GET', '/api/social/activity', { jar: h.cl2 })).body.items, []);
  // Joining again starts clean; then the account is deleted.
  await h.join(h.cli, 'all');
  await h.req('POST', '/api/social/comment', { jar: h.cli, body: { id: 'CL2', wid: 'x1', text: 'Wróciłem' } });
  await h.req('POST', '/api/social/like', { jar: h.cl2, body: { id: 'CLI', wid: 'w1' } });
  const del = await h.req('POST', '/api/account/delete', { jar: h.cli, body: { name: 'Sylwester', current: 'correct horse battery staple' } });
  assert.equal(del.status, 200, JSON.stringify(del.body));
  d = h.social();
  assert.equal(d.users.CLI, undefined);
  assert.deepEqual([d.comments.length, Object.keys(d.likes).length, d.follows.length], [0, 0, 0]);
  assert.deepEqual((await h.req('GET', '/api/social/people', { jar: h.cl2 })).body.people.map(p => p.name).sort(), ['Anna', 'Bartek']);
  // SOCIAL=off: the routes are not there.
  const off = await startServer(t, { env: { SOCIAL: 'off' } });
  assert.equal((await off.req('GET', '/api/social/me', { jar: off.cli })).status, 404);
});

test('the Privacy policy quotes the consent word for word, in both languages', () => {
  const pub = path.join(API, '..', 'frontend', 'public');
  assert.ok(fs.readFileSync(path.join(pub, 'prywatnosc.html'), 'utf8').includes(SOCIAL_CONSENT.pl), 'prywatnosc.html, section 6a');
  assert.ok(fs.readFileSync(path.join(pub, 'privacy.html'), 'utf8').includes(SOCIAL_CONSENT.en), 'privacy.html, section 6a');
});
