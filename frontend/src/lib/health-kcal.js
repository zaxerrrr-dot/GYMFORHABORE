// Habcore Gym (kl29): a workout's calories from what Apple Health measured over it (the watch, all its
// sessions together; Apple Health picks one source per moment), not from one piece of a watch session
// or an estimate. iPhone app only (AppleHealthPlugin `energy`: Apple Health's cumulative sum over the
// workout, this app's own estimates left out).
//
//   new workouts   one without measured calories, finished in the last 12 h: filled in by itself
//                  (it is what the watch's own total would have been)
//   older ones     Settings -> Apple Health -> "Recount calories": the last 7 days, shown first,
//                  changed only after a yes; each changed workout is written to Apple Health again
//                  (healthRev), with the measured active and resting energy.
import { MOBILE, nativePlatform } from './mobile.js'

export const AUTO_MS = 12 * 3600e3
export const RECOUNT_DAYS = 7
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)

/** The calories the app shows for `w` now: measured, else the stored estimate, else 0. */
export const shownKcal = w => Math.round(num(w?.kcal ?? w?.calories)) || Math.round(num(w?.kcalEst)) || 0

/**
 * Which workouts get other calories: [{ id, from, to }]. `read(start, end)` → { active } or null.
 * `onlyMissing`: only workouts with no measured calories at all (the automatic fill-in).
 */
export async function kcalChanges (S, read, { now = Date.now(), within = RECOUNT_DAYS * 864e5, onlyMissing = false } = {}) {
  const out = []
  for (const w of Array.isArray(S?.workouts) ? S.workouts : []) {
    const start = num(w?.start), end = num(w?.end)
    if (!w?.id || !(start > 0) || !(end > start) || end > now || now - end > within) continue
    if (onlyMissing && num(w.kcal) > 0) continue
    let e = null
    try { e = await read(start, end) } catch { e = null }
    const to = Math.round(num(e?.active))
    if (!(to > 0) || to >= 5000) continue
    // Apple Health's resting energy over the workout too: the app shows active + resting (kcal łącznie).
    const rest = Math.round(num(e?.basal))
    const from = shownKcal(w)
    if (from && Math.abs(to - from) < Math.max(5, from * 0.05) && !(rest > 0 && !(num(w.kcalRest) > 0))) continue
    out.push({ id: String(w.id), from, to, ...(rest > 0 && rest < 5000 && { rest }) })
  }
  return out
}

/** Writes the changes into the log; `rewrite`: each changed workout goes to Apple Health again. */
export function applyKcalChanges (S, changes, { now = Date.now(), rewrite = false } = {}) {
  let n = 0
  for (const c of changes || []) {
    const w = (S?.workouts || []).find(x => x && String(x.id) === c.id)
    if (!w) continue
    w.kcal = c.to
    if (c.rest > 0) w.kcalRest = c.rest
    delete w.kcalEst
    if (rewrite) w.healthRev = num(w.healthRev) + 1
    w._ts = now
    n++
  }
  return n
}

let pluginP = null
const healthPlugin = () => pluginP || (pluginP = (async () => {
  if (!MOBILE || (await nativePlatform()) !== 'ios') return null
  const { registerPlugin } = await import('@capacitor/core')
  return { AH: registerPlugin('AppleHealth') }
})().catch(() => null))

/** Apple Health's measured energy over a stretch on this iPhone: { active, basal } or null. */
export async function readEnergy (start, end) {
  const p = await healthPlugin()
  if (!p) return null
  try { return (await p.AH.energy({ start, end })) || null } catch { return null }
}

export function _setHealthKcalPluginForTest (plugin) { pluginP = Promise.resolve(plugin ? { AH: plugin } : null) }
