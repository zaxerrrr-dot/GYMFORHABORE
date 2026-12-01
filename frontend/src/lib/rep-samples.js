// Habcore Gym (kl31): the Apple Watch rep counter's test files on the iPhone (the watch's "Counting
// test mode" sends them, WatchBridgePlugin keeps them in Documents/RepSamples, also in the Files app).
// Settings -> Apple Watch -> Rep samples lists them, the lifter says how many reps they really did,
// and "Send for analysis" uploads one to the server (api/rep-samples.js), only the person's own.
import { api } from './api.js'

export const SENT_KEY = 'gym_rep_sent_v1'
export const ACTUAL_KEY = 'gym_rep_actual_v1'

const read = k => { try { return JSON.parse(localStorage.getItem(k) || '{}') || {} } catch { return {} } }
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* private mode */ } }

/** "# exId=0025 axis=vertical counted=9 confirmed=8 …" → { exId, counted, confirmed, … } (numbers as numbers). */
export function parseHeader (line) {
  const out = {}
  for (const m of String(line || '').replace(/^#\s*/, '').matchAll(/([A-Za-z]+)=(\S+)/g)) {
    const n = Number(m[2])
    // the exercise id stays text ("0025"); the rest that are numbers become numbers
    out[m[1]] = m[1] !== 'exId' && Number.isFinite(n) && /^-?[\d.]+$/.test(m[2]) ? n : m[2]
  }
  return out
}

/** reps-20261201-101500-0025.csv → its time (ms, local) or null. */
export function timeOfName (name) {
  const m = /^reps-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-/.exec(String(name || ''))
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null
}

/** The files with what they say and what the lifter entered / sent. */
export function describe (files, { sent = read(SENT_KEY), actual = read(ACTUAL_KEY) } = {}) {
  return (files || []).map(f => {
    const h = parseHeader(f.header)
    const said = Number.isInteger(actual[f.name]) ? actual[f.name] : Number.isInteger(h.confirmed) ? h.confirmed : null
    return { name: f.name, at: timeOfName(f.name) || f.at || 0, size: f.size || 0, exId: h.exId ? String(h.exId) : null,
      counted: Number.isInteger(h.counted) ? h.counted : null, actual: said, sentAt: sent[f.name] || null }
  })
}

export const setActual = (name, n) => { const a = read(ACTUAL_KEY); if (Number.isInteger(n) && n >= 0 && n <= 200) a[name] = n; else delete a[name]; write(ACTUAL_KEY, a) }

/** One file to the server with the reps the lifter really did. Resolves { ok } or throws. */
export async function sendForAnalysis (name, text, actual, { post = (p, body) => api(p, { method: 'POST', body: JSON.stringify(body) }), now = Date.now() } = {}) {
  await post('/api/rep-samples', { name, csv: text, ...(Number.isInteger(actual) ? { actual } : {}) })
  const sent = read(SENT_KEY); sent[name] = now; write(SENT_KEY, sent)
  return { ok: true }
}

export function forget (name) {
  const s = read(SENT_KEY); delete s[name]; write(SENT_KEY, s)
  const a = read(ACTUAL_KEY); delete a[name]; write(ACTUAL_KEY, a)
}
