// Habcore Gym (kl31): the watch's rep-counter test files sent for analysis (api/rep-samples.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRepSamples, PER_HOUR, MAX_CSV } from '../rep-samples.js';

const csv = '# exId=0025 axis=vertical counted=9 confirmed=8\nt,ax,ay,az,gx,gy,gz,ux,uy,uz,grx,gry,grz,signal,reps\n0.02,0,0,0.1,0,0,0,0,0,1,0,0,-1,0,0\n';

test('a person\'s own sample is kept with what they did, bad ones are refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reps-'));
  let t = 1_800_000_000_000;
  const R = createRepSamples({ dir, now: () => t });
  assert.deepEqual(R.save('U1', { name: 'reps-20261201-101500-0025.csv', csv, actual: 8 }), { ok: true, name: 'reps-20261201-101500-0025.csv' });
  assert.equal(fs.readFileSync(path.join(dir, 'U1', 'reps-20261201-101500-0025.csv'), 'utf8'), csv);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'U1', 'reps-20261201-101500-0025.json'), 'utf8')).actual, 8);
  const code = fn => { try { fn(); return 'ok' } catch (e) { return e.status + ' ' + e.code } };
  assert.equal(code(() => R.save('U1', { name: '../x.csv', csv })), '400 bad-name');
  assert.equal(code(() => R.save('U1', { name: 'reps-20261201-101501-0025.csv', csv: 'hello' })), '400 not-a-sample');
  assert.equal(code(() => R.save('U1', { name: 'reps-20261201-101502-0025.csv', csv: csv + 'x'.repeat(MAX_CSV) })), '413 too-large');
  assert.equal(code(() => R.save('', { name: 'reps-20261201-101503-0025.csv', csv })), '401 not-signed-in');
  for (let i = 1; i < PER_HOUR; i++) R.save('U1', { name: `reps-20261201-1016${String(i).padStart(2, '0')}-0025.csv`, csv })
  assert.equal(code(() => R.save('U1', { name: 'reps-20261201-111500-0025.csv', csv })), '429 too-many');
  t += 3600e3
  assert.equal(code(() => R.save('U1', { name: 'reps-20261201-121500-0025.csv', csv })), 'ok');
  fs.rmSync(dir, { recursive: true, force: true });
});
