/* Habcore Gym (local patch 0029, Mikrus move): ORIGINS = more addresses the same server answers on.
   The passkey ceremony takes its RP ID from the address the request came in on, when that is one of
   them; the same-origin check accepts each of them and nothing else. Real server.js in a child. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { boundPort } from './helpers.mjs';

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

async function startServer(t, extra = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-origins-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), 'c'.repeat(64), { mode: 0o600 });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({ users: [], creds: [], subs: [], invites: [] }));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN: 'https://gym.example.com', RP_ID: 'gym.example.com', PASSWORD_LOGIN: '1', ...extra }
  });
  let log = '';
  child.stdout.on('data', d => log += d);
  child.stderr.on('data', d => log += d);
  t.after(() => { child.kill('SIGKILL'); fs.rmSync(dataDir, { recursive: true, force: true }); });
  return await boundPort(child, () => log);
}

function send(port, method, p, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers }, res => {
      let data = '';
      res.on('data', d => data += d);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

const rpIdAt = async (port, host) => {
  const r = await send(port, 'POST', '/api/login/options', { Host: host, 'Content-Type': 'application/json' }, '{}');
  assert.equal(r.status, 200, r.body);
  const j = JSON.parse(r.body);
  return (j.options || j).rpId;
};

test('the passkey RP ID follows the address the request came in on, among ORIGIN and ORIGINS only', async t => {
  const port = await startServer(t, { ORIGINS: 'https://alt.example.org, https://app.example.net/' });
  assert.equal(await rpIdAt(port, 'gym.example.com'), 'gym.example.com');
  assert.equal(await rpIdAt(port, 'alt.example.org'), 'alt.example.org');
  assert.equal(await rpIdAt(port, 'APP.example.net'), 'app.example.net');
  assert.equal(await rpIdAt(port, 'evil.example'), 'gym.example.com');
});

test('without ORIGINS every address gets RP_ID, as before', async t => {
  const port = await startServer(t);
  assert.equal(await rpIdAt(port, 'alt.example.org'), 'gym.example.com');
});

test('a browser POST from any of the allowed addresses passes the same-origin check, another site does not', async t => {
  const port = await startServer(t, { ORIGINS: 'https://alt.example.org' });
  const post = origin => send(port, 'POST', '/api/login/password',
    { Origin: origin, 'Content-Type': 'application/json' }, JSON.stringify({ name: 'nobody', password: 'wrong-password' }));
  for (const ok of ['https://gym.example.com', 'https://alt.example.org']) {
    const r = await post(ok);
    assert.notEqual(r.status, 403, ok + ': ' + r.body);
  }
  const bad = await post('https://evil.example');
  assert.equal(bad.status, 403);
  assert.equal(JSON.parse(bad.body).code, 'origin-mismatch');
});
