// Habcore Gym (kl25): heart rate over a workout and its calories, for the summary, the history, the
// trainer's panel and (calories, by choice) the Community card.
//
// Heart rate: a finished workout carries per set `hr` / `restHr` ({ avg, max }) and the session's
// `w.hr` (lib/heart-rate.js). New: `w.hrs` = { t0, step, v: [bpm | 0] } - the readings of the session
// every HRS_STEP_MS (0 = no reading in that slot), kept when the phone reads Apple Health / Health
// Connect after the workout (lib/health-read.js mergeHeartRate). Without it, the chart falls back to
// bars per set.
// Calories: measured (`w.kcal` / `w.calories`, e.g. a watch) or estimated: Keytel (heart rate, weight,
// age, sex) when all are known, else MET × weight × time (lib/active-energy.js). An estimate needs a
// real body weight (a weigh-in or the workout's own): no weight, no number. Stored at Finish as
// `w.kcalEst` so the Community card (server) can show it without the client's profile.
import { activeKcal } from './active-energy.js'
import { bodyweightAt } from './relative-strength.js'
import { isWarmupRow } from './workout-model.js'
import { ageOf } from './body.js'

export const HRS_STEP_MS = 5000
export const HRS_MAX_POINTS = 2160          // 3 h at 5 s
const LB_PER_KG = 2.2046226218
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)

/** Readings [[t, bpm]] -> { t0, step, v } (the mean of each slot), or null for fewer than 2. */
export function packSeries(samples, start, end, step = HRS_STEP_MS) {
  const all = (Array.isArray(samples) ? samples : []).map(s => (Array.isArray(s) ? [num(s[0]), num(s[1])] : [num(s?.t ?? s?.start), num(s?.bpm ?? s?.v ?? s?.value)]))
    .filter(([t, v]) => t >= start && t <= end && v >= 25 && v <= 250)
  if (all.length < 2 || !(end > start)) return null
  const n = Math.min(HRS_MAX_POINTS, Math.ceil((end - start) / step) + 1)
  const sum = new Array(n).fill(0), cnt = new Array(n).fill(0)
  for (const [t, v] of all) { const i = Math.min(n - 1, Math.floor((t - start) / step)); sum[i] += v; cnt[i]++ }
  return { t0: start, step, v: sum.map((s, i) => (cnt[i] ? Math.round(s / cnt[i]) : 0)) }
}

/** The series as points [[t, bpm]], or null. */
export function seriesOf(w) {
  const h = w?.hrs
  if (!h || !Array.isArray(h.v) || !(num(h.t0) > 0) || !(num(h.step) > 0)) return null
  const pts = []
  h.v.forEach((v, i) => { if (v > 0) pts.push([h.t0 + i * h.step, v]) })
  return pts.length >= 2 ? pts : null
}

const hrOk = h => h && typeof h === 'object' && num(h.avg) > 0
/** The work sets with a heart rate, in order: [{ ei, si, at, avg, max, rest }]. */
export function setBeats(w) {
  const out = []
  ;(w?.entries || []).forEach((e, ei) => (e?.sets || []).forEach((s, si) => {
    if (!s || isWarmupRow(s)) return
    const h = hrOk(s.hr) ? s.hr : null
    if (!h) return
    out.push({ ei, si, id: e.id, at: num(s.at) || null, avg: Math.round(num(h.avg)), max: Math.round(num(h.max) || num(h.avg)), rest: hrOk(s.restHr) ? Math.round(num(s.restHr.avg)) : null })
  }))
  return out
}

/** The session's average and max: w.hr, else from the series or the sets. */
export function sessionHr(w) {
  if (hrOk(w?.hr)) return { avg: Math.round(num(w.hr.avg)), max: Math.round(num(w.hr.max) || num(w.hr.avg)) }
  const pts = seriesOf(w)
  if (pts) return { avg: Math.round(pts.reduce((a, p) => a + p[1], 0) / pts.length), max: Math.max(...pts.map(p => p[1])) }
  const sets = setBeats(w)
  if (!sets.length) return null
  return { avg: Math.round(sets.reduce((a, s) => a + s.avg, 0) / sets.length), max: Math.max(...sets.map(s => s.max)) }
}
export const hasHeart = w => !!(seriesOf(w) || setBeats(w).length)

/** Heart-rate zones as fractions of max HR (220 − age); null without an age. */
export function zonesFor(S, w) {
  const age = ageOf(S, w?.d || undefined)
  if (!(age >= 10 && age <= 100)) return null
  const max = 220 - age
  return [0.5, 0.6, 0.7, 0.8, 0.9].map((f, i) => ({ z: i + 1, from: Math.round(max * f), to: i < 4 ? Math.round(max * [0.6, 0.7, 0.8, 0.9][i]) : max + 30 }))
}

/** A real body weight for the workout (kg), or null (no fallback here: no weight, no estimate). */
export function realKg(S, w) {
  const toKg = v => (S?.unit === 'lb' ? v / LB_PER_KG : v)
  const ok = v => Number.isFinite(v) && v >= 20 && v <= 400
  const own = toKg(num(w?.bw)); if (ok(own)) return own
  const near = Array.isArray(S?.bodyweight) ? toKg(num(bodyweightAt(S.bodyweight, num(w?.start), Infinity))) : 0; return ok(near) ? near : null
}

/** Keytel et al. 2005 (kcal/min from heart rate) × minutes; null when something is missing. */
export function keytelKcal({ hr, kg, age, sex, minutes }) {
  if (!(hr > 0 && kg > 0 && age > 0 && minutes > 0) || (sex !== 'male' && sex !== 'female')) return null
  const perMin = sex === 'male' ? (-55.0969 + 0.6309 * hr + 0.1988 * kg + 0.2017 * age) / 4.184 : (-20.4022 + 0.4472 * hr - 0.1263 * kg + 0.074 * age) / 4.184
  const k = Math.round(perMin * Math.min(minutes, 180))
  return k > 0 ? k : null
}

/** The estimate for a finished workout: kcal or null. */
export function estimateKcal(S, w) {
  const kg = realKg(S, w)
  if (!kg) return null
  const minutes = (num(w?.end) - num(w?.start)) / 60e3
  const hr = sessionHr(w)
  const k = hr ? keytelKcal({ hr: hr.avg, kg, age: ageOf(S, w?.d || undefined), sex: S?.sex, minutes }) : null
  if (k) return k
  const m = activeKcal(w, kg)
  return Number.isFinite(m) && m > 0 ? Math.round(m) : null
}

/** What to show: { kcal, est } (est = an estimate, "ok."), or null. */
export function kcalOf(w, S = null) {
  const measured = Math.round(num(w?.kcal ?? w?.calories))
  if (measured > 0) return { kcal: measured, est: false }
  const stored = Math.round(num(w?.kcalEst))
  if (stored > 0) return { kcal: stored, est: true }
  let k = null
  try { k = S ? estimateKcal(S, w) : null } catch { k = null }   // never a broken card over an estimate
  return k ? { kcal: k, est: true } : null
}
