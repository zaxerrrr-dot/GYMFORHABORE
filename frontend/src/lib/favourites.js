// Favourite exercises (issue #6): a personal shortlist that floats to the top of the picker,
// the Library and the muscle explorer so building a routine takes fewer scrolls.
//
// Stored as a flat id list in synced state (S.favEx) — catalogue or custom ids alike. It is
// personal, so it stays out of shared plan bundles (lib/plan-share.js) on purpose. Profiles
// written before the field existed simply have no list, hence every reader tolerates undefined.

export const favIds = S => (Array.isArray(S?.favEx) ? S.favEx : [])

export const isFav = (S, id) => favIds(S).includes(id)

/** Flip one exercise in a state draft. Returns true when it is a favourite afterwards. */
export function toggleFav(s, id) {
  const list = favIds(s)
  const on = !list.includes(id)
  s.favEx = on ? [...list, id] : list.filter(x => x !== id)
  return on
}

/**
 * Favourites first, everything else after — both halves keep the order they came in, so a
 * list that is already sorted by name (or by usage) stays that way within each half.
 */
export function sortFavouritesFirst(list, S) {
  const fav = favIds(S)
  if (!fav.length) return list
  const set = new Set(fav)
  return [...list.filter(e => set.has(e.id)), ...list.filter(e => !set.has(e.id))]
}

/**
 * A search's results the way a person scans them: favourites, then the exercises they have
 * already logged or planned (`usage`: id -> count, the picker's "Chosen"), then the rest. Each
 * group keeps the search's own order. Someone who imported years of history types "press" and
 * wants their press on top, not the best name match among 5,000.
 */
export function sortYoursFirst(list, S, usage) {
  const fav = new Set(favIds(S))
  const group = e => (fav.has(e.id) ? 0 : usage?.[e.id] ? 1 : 2)
  if (!fav.size && !list.some(e => usage?.[e.id])) return list
  return [0, 1, 2].flatMap(g => list.filter(e => group(e) === g))
}

/** How often each exercise sits in a routine or a logged workout: id -> count. */
export function usageOf(S) {
  const u = {}
  for (const r of S?.routines || []) for (const e of r.ex || []) u[e.id] = (u[e.id] || 0) + 1
  for (const w of S?.workouts || []) for (const e of w.entries || []) u[e.id] = (u[e.id] || 0) + 1
  return u
}

/**
 * Habcore Gym (kl30): what this person has actually done, for the picker's "Ulubione": every
 * exercise of their past workouts, id -> { n: workouts it was in, last: 'YYYY-MM-DD' of the latest }.
 * Read from whichever document the picker is for (the client a trainer leads, or a group member's).
 */
export function historyOf(S) {
  const h = {}
  for (const w of Array.isArray(S?.workouts) ? S.workouts : []) {
    if (!w || w.deleted || !Array.isArray(w.entries)) continue
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(w.d || '')) ? w.d : ''
    const seen = new Set()
    for (const e of w.entries) {
      const id = e?.id
      if (id == null || seen.has(id)) continue
      seen.add(id)
      const x = h[id] || (h[id] = { n: 0, last: '' })
      x.n++
      if (day > x.last) x.last = day
    }
  }
  return h
}

/**
 * The picker's "Ulubione": the stars first (in the order they were starred), then everything done
 * before, most often first, then the most recent. `exOf` turns an id into an exercise (or null).
 */
export function favouritesWithHistory(S, exOf, hist = historyOf(S)) {
  const stars = favIds(S)
  const set = new Set(stars)
  const done = Object.keys(hist).filter(id => !set.has(id))
    .sort((a, b) => (hist[b].n - hist[a].n) || (hist[b].last > hist[a].last ? 1 : hist[b].last < hist[a].last ? -1 : 0))
  return [...stars, ...done].map(exOf).filter(Boolean)
}
