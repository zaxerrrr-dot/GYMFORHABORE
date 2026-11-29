/* Habcore Gym (kl26): the phone app's notices (api/app-notices.js) and APNs behind its switch
   (api/apns.js), as modules and through the real server.js in a child. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { boundPort } from './helpers.mjs';
import { createNotices, noticeOf, NOTICES_MAX } from '../app-notices.js';
import { createApns, apnsJwt, apnsPayload, topicAllowed, APNS_HOSTS } from '../apns.js';

const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-notices-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test('a notice keeps only text and an in-app link', () => {
  assert.deepEqual(noticeOf({ title: 'A', body: 'B', tag: 'soc-like', url: '#/spolecznosc', extra: 1 }), { title: 'A', body: 'B', tag: 'soc-like', url: '#/spolecznosc' });
  assert.equal(noticeOf({ title: 'A', url: 'https://evil.example' }).url, '');
  assert.equal(noticeOf({ title: '', body: '' }), null);
  assert.equal(noticeOf(null), null);
});

test('notices: ids per person, after, unread, read, duplicates, limit, saved to disk', async t => {
  const dir = tmp(t);
  let clock = 1_000_000;
  const file = path.join(dir, 'n.json');
  const n = createNotices({ file, now: () => clock, delay: 0 });
  const a = n.add('u1', { title: 'Like', body: 'Kasia', tag: 'soc-like', url: '#/spolecznosc' });
  assert.equal(a.id, 1); assert.equal(a.unread, 1);
  assert.equal(n.add('u1', { title: 'Like', body: 'Kasia', tag: 'soc-like' }), null, 'the same push within a minute is one notice');
  clock += 61e3;
  assert.equal(n.add('u1', { title: 'Like', body: 'Kasia', tag: 'soc-like' }).id, 2);
  assert.equal(n.add('u2', { title: 'Note', body: 'x' }).id, 1, 'counted per person');
  assert.deepEqual(n.list('u1', 1).items.map(x => x.id), [2]);
  assert.equal(n.list('u1').unread, 2);
  assert.equal(n.read('u1', 1), 1);
  assert.equal(n.read('u1'), 0);
  assert.equal(n.list('nobody').items.length, 0);
  for (let i = 0; i < NOTICES_MAX + 5; i++) { clock += 1; n.add('u3', { title: 'T' + i }); }
  assert.equal(n.list('u3').items.length, NOTICES_MAX);
  n.flush();
  const again = createNotices({ file, now: () => clock });
  assert.equal(again.list('u1').last, 2);
  assert.equal(again.list('u1').unread, 0);
  again.drop('u1'); again.flush();
  assert.equal(createNotices({ file }).list('u1').items.length, 0);
});

test('apns: JWT is ES256 and verifies, payload carries the badge and the link, topics', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwt = apnsJwt({ key: privateKey, keyId: 'ABCDEFGHIJ', teamId: 'TEAM123456', now: 1700000000000 });
  const [h, c, s] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'ES256', kid: 'ABCDEFGHIJ' });
  assert.deepEqual(JSON.parse(Buffer.from(c, 'base64url')), { iss: 'TEAM123456', iat: 1700000000 });
  assert.ok(crypto.verify('sha256', Buffer.from(h + '.' + c), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  const p = apnsPayload({ id: 7, title: 'Polubienie', body: 'Kasia', tag: 'soc-like', url: '#/spolecznosc' }, 3);
  assert.deepEqual(p, { aps: { alert: { title: 'Polubienie', body: 'Kasia' }, sound: 'default', badge: 3, 'thread-id': 'soc' }, url: '#/spolecznosc', nid: 7 });
  assert.ok(topicAllowed('pl.habcore.gym', []));
  assert.ok(topicAllowed('pl.habcore.gym.sylwester', []));
  assert.ok(!topicAllowed('com.other.app', []));
  assert.ok(topicAllowed('com.other.app', ['com.other.app']));
  assert.ok(!topicAllowed('bad topic', []));
});

function keyDir(t) {
  const dir = tmp(t);
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  fs.mkdirSync(path.join(dir, 'apns'));
  fs.writeFileSync(path.join(dir, 'apns', 'AuthKey.p8'), privateKey.export({ type: 'pkcs8', format: 'pem' }));
  return dir;
}
const TOKEN = 'ab'.repeat(32);

test('apns: off without the switch or with a broken config; on: register, send, fallback env, dead tokens', async t => {
  const quiet = { error: () => {} };
  assert.equal(createApns({ env: {}, file: '/nonexistent' }).ready, false);
  const off = createApns({ env: { APNS: 'on', APNS_KEY_ID: 'X' }, dataDir: '/nonexistent', file: '/nonexistent/t.json', log: quiet });
  assert.equal(off.ready, false); assert.match(off.problem, /p8/);
  assert.equal(off.register('u1', { token: TOKEN, topic: 'pl.habcore.gym' }).code, 'apns-off');

  const dir = keyDir(t);
  const calls = [];
  let answer = () => ({ status: 200 });
  const apns = createApns({
    env: { APNS: 'on', APNS_KEY_ID: 'ABCDEFGHIJ', APNS_TEAM_ID: 'TEAM123456' }, dataDir: dir, file: path.join(dir, 'tokens.json'), log: quiet,
    request: async (host, p, headers, body) => { calls.push({ host, p, headers, body: JSON.parse(body) }); return answer(host); }
  });
  assert.equal(apns.ready, true);
  assert.equal(apns.register('u1', { token: 'nothex', topic: 'pl.habcore.gym' }).code, 'token-invalid');
  assert.equal(apns.register('u1', { token: TOKEN, topic: 'com.evil' }).code, 'topic-invalid');
  assert.ok(apns.register('u1', { token: TOKEN.toUpperCase(), topic: 'pl.habcore.gym.ja', env: 'sandbox', device: 'dev_aaaaaaaa' }).ok);
  assert.ok(apns.has('u1'));
  assert.equal(await apns.send('u1', { id: 1, title: 'T', body: 'B', url: '#/x' }, 1), 1);
  assert.equal(calls[0].host, APNS_HOSTS.sandbox);
  assert.equal(calls[0].p, '/3/device/' + TOKEN);
  assert.equal(calls[0].headers['apns-topic'], 'pl.habcore.gym.ja');
  assert.equal(calls[0].headers['apns-push-type'], 'alert');
  assert.match(calls[0].headers.authorization, /^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  assert.equal(calls[0].body.aps.badge, 1);
  // A production token sent to the sandbox: tried on the other host, and remembered.
  calls.length = 0;
  answer = host => (host === APNS_HOSTS.sandbox ? { status: 400, reason: 'BadDeviceToken' } : { status: 200 });
  assert.equal(await apns.send('u1', { id: 2, title: 'T' }, 2), 1);
  assert.deepEqual(calls.map(c => c.host), [APNS_HOSTS.sandbox, APNS_HOSTS.production]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'tokens.json'), 'utf8'))[0].env, 'production');
  // Unregistered: the token goes.
  answer = () => ({ status: 410, reason: 'Unregistered' });
  assert.equal(await apns.send('u1', { id: 3, title: 'T' }, 3), 0);
  assert.equal(apns.has('u1'), false);
});

/* ---- through server.js ---- */
const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = crypto.randomBytes(32).toString('hex');
function mintSession(uid) {
  const payload = `${uid}:${Date.now() + 86400000}:0`;
  return payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
}
const cookie = { Cookie: `gymsid=${mintSession('u_test_1')}` };
async function startServer(t, env = {}, dataDir = tmp(t)) {
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({
    users: [{ id: 'u_test_1', name: 'One', created: new Date().toISOString() }], creds: [], subs: [], invites: []
  }));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN: 'http://localhost:8080', RP_ID: 'localhost', ...env }
  });
  const h = { log: '', dataDir };
  child.stdout.on('data', d => h.log += d);
  child.stderr.on('data', d => h.log += d);
  t.after(() => child.kill('SIGKILL'));
  h.api = `http://127.0.0.1:${await boundPort(child, () => h.log)}`;
  return h;
}
const get = (h, p, hdr = cookie) => fetch(h.api + p, { headers: hdr });
const post = (h, p, body, hdr = cookie) => fetch(h.api + p, { method: 'POST', headers: { ...hdr, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('server: notices list, test notice, read; APNs routes answer apns-off without the switch', async t => {
  const h = await startServer(t);
  assert.equal((await get(h, '/api/notices', {})).status, 401);
  assert.deepEqual(await (await get(h, '/api/notices')).json(), { items: [], unread: 0, last: 0, apns: false });
  assert.equal((await post(h, '/api/notices/test', {})).status, 200);
  const l = await (await get(h, '/api/notices?after=0')).json();
  assert.equal(l.items.length, 1); assert.equal(l.unread, 1); assert.equal(l.items[0].url, '#/settings');
  assert.equal((await (await get(h, '/api/notices?after=1')).json()).items.length, 0);
  assert.deepEqual(await (await post(h, '/api/notices/read', { upTo: 1 })).json(), { unread: 0 });
  const r = await post(h, '/api/apns/register', { token: TOKEN, topic: 'pl.habcore.gym' });
  assert.equal(r.status, 409); assert.equal((await r.json()).code, 'apns-off');
});

test('server: with APNS=on and a key, the app registers its token', async t => {
  const dir = keyDir(t);
  const h = await startServer(t, { APNS: 'on', APNS_KEY_ID: 'ABCDEFGHIJ', APNS_TEAM_ID: 'TEAM123456' }, dir);
  assert.equal((await (await get(h, '/api/notices')).json()).apns, true);
  assert.equal((await post(h, '/api/apns/register', { token: 'zz', topic: 'pl.habcore.gym' })).status, 400);
  assert.equal((await post(h, '/api/apns/register', { token: TOKEN, topic: 'pl.habcore.gym', env: 'sandbox' })).status, 200);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'apns-tokens.json'), 'utf8'));
  assert.equal(saved.length, 1); assert.equal(saved[0].uid, 'u_test_1');
  assert.equal((await post(h, '/api/apns/unregister', { token: TOKEN })).status, 200);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'apns-tokens.json'), 'utf8')).length, 0);
});
