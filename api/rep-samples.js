// Habcore Gym (kl31): the Apple Watch rep counter's test files (Watch/RepSensor.swift, its "Counting
// test mode"), sent from the phone by the lifter ("Send for analysis", Settings -> Apple Watch ->
// Rep samples), to tune the counter on real sets. Only a signed-in person's own files, kept under
// DATA_DIR/rep-samples/<uid>/: the CSV as it came, and next to it what the lifter said they did.
// No names, no health data beyond the motion of one set. Limits: a file at most MAX_CSV, 60 an hour
// and 300 kept per person (the oldest go).
import fs from 'node:fs';
import path from 'node:path';

export const MAX_CSV = 600 * 1024;
export const PER_HOUR = 60;
export const KEEP = 300;
const NAME_RE = /^reps-\d{8}-\d{6}-[A-Za-z0-9_-]{1,40}\.csv$/;
const UID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function createRepSamples({ dir, now = () => Date.now() }) {
  const hits = new Map();
  return {
    /** { ok, name } or throws { status, code }. */
    save(uid, body) {
      const fail = (status, code) => Object.assign(new Error(code), { status, code });
      if (!UID_RE.test(String(uid || ''))) throw fail(401, 'not-signed-in');
      const name = String(body?.name || '');
      const csv = body?.csv;
      if (!NAME_RE.test(name)) throw fail(400, 'bad-name');
      if (typeof csv !== 'string' || !csv.length) throw fail(400, 'no-csv');
      if (Buffer.byteLength(csv) > MAX_CSV) throw fail(413, 'too-large');
      // The test mode's file: a "# exId=…" line, then the column heads, then numbers.
      if (!/^# exId=/.test(csv) || !/\nt,ax,ay,az,/.test(csv)) throw fail(400, 'not-a-sample');
      const t = now();
      const recent = (hits.get(uid) || []).filter(x => t - x < 3600e3);
      if (recent.length >= PER_HOUR) throw fail(429, 'too-many');
      recent.push(t); hits.set(uid, recent);
      const actual = Number.isInteger(body?.actual) && body.actual >= 0 && body.actual <= 200 ? body.actual : null;
      const own = path.join(dir, uid);
      fs.mkdirSync(own, { recursive: true, mode: 0o700 });
      fs.writeFileSync(path.join(own, name), csv, { mode: 0o600 });
      fs.writeFileSync(path.join(own, name.replace(/\.csv$/, '.json')), JSON.stringify({ name, actual, at: t }), { mode: 0o600 });
      const files = fs.readdirSync(own).filter(f => f.endsWith('.csv')).sort();
      for (const old of files.slice(0, Math.max(0, files.length - KEEP))) {
        try { fs.unlinkSync(path.join(own, old)); fs.unlinkSync(path.join(own, old.replace(/\.csv$/, '.json'))); } catch { /* gone */ }
      }
      return { ok: true, name };
    },
  };
}
