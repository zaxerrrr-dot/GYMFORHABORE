// Habcore Gym (kl30.8, local patch 0041, owner): a workout a trainer led is named for it everywhere it
// is shown - "Trening z trenerem – Tomasz" for a free one, "Nogi – Trening z trenerem – Tomasz" for one
// with its own name; a group workout "Trening grupowy z trenerem – Wiktor". Worked out when shown, from
// what the workout already carries (w.led since kl14, the old group name, a joined workout's merge
// record), so every workout saved before reads the same and nothing stored changes. A buddy workout
// is no trainer's: it keeps its name.
import { t } from './i18n.js'

const LED = new Set(['trainer', 'live', 'group', 'joint'])
// The names a workout gets when nobody named it: the free one in the app's languages, the old group name.
const UNNAMED = new Set(['', 'freestyle', 'dowolny', 'trening dowolny', 'freestyle workout', 'trening z trenerem', 'workout with trainer', 'workout', 'trening'])
const str = v => (typeof v === 'string' ? v : '')

/** Who led it, for the title: { group, names: [..] } or null. */
export function trainersOfWorkout(w) {
  if (!w || typeof w !== 'object') return null
  const names = []
  const add = n => { const s = str(n).trim(); if (s && !names.includes(s)) names.push(s) }
  let group = false, led = false
  if (w.led && typeof w.led === 'object' && LED.has(w.led.kind)) { led = true; group = w.led.kind === 'group'; add(w.led.name) }
  for (const x of Array.isArray(w.led?.more) ? w.led.more : []) add(x?.name)
  if (w.gymMerge && typeof w.gymMerge === 'object') { led = true; add(w.gymMerge.by?.name) }
  const nm = str(w.name).trim().toLowerCase()
  if (nm === 'trening z trenerem' || nm === 'workout with trainer') { led = true; group = group || !w.led }
  return led ? { group, names } : null
}

/** Whether the workout's own name is just the default one (nobody named it). */
export function unnamed(w) {
  const nm = str(w?.name).trim()
  return UNNAMED.has(nm.toLowerCase()) || nm === t('Freestyle')
}

/** The title to show: the workout's name, or the trainer's form of it. */
export function workoutTitle(w, fallback = null) {
  const own = str(w?.name).trim()
  const tr = trainersOfWorkout(w)
  if (!tr) return own || fallback || t('Workout')
  const who = tr.names.join(', ')
  const base = tr.group ? (who ? t('Group workout with trainer – {0}', who) : t('Group workout with trainer')) : (who ? t('Workout with trainer – {0}', who) : t('Workout with trainer'))
  return unnamed(w) ? base : `${own} – ${base}`
}
