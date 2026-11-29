// "Trening z kumplem" (local patch 0025, Habcore Gym): how the buddy's workout follows the host's
// exercises. Pure: no store, no network (lib/buddy.js brings the host's workout, cut down by the
// server: api/gymv2/buddy.js PEER_FIELDS).
//
// The buddy's running workout (`A`, their own S.active, on their own live channel) holds:
//   - mirrored exercises: `bud` = the host's exercise (its live id, `lid`), `budEx` = the host's
//     exercise id it was made from. Their sets mirror the host's rows by `bs` (the host's set id);
//     `bsk` = the host rows this exercise ever had (a row the buddy deleted is not brought back).
//   - swapped ones: `budSwap` (the buddy picked their own exercise for that place, sheets.jsx
//     commitActiveSwap): the place stays theirs, the host's later changes to it are not taken.
//   - their own extras (no `bud`), kept after the exercise they were added behind.
// A.buddy.known = the host's exercises this workout ever had: one the buddy removed stays removed.
//
// What the host changes reaches the buddy: a new exercise (built from the buddy's own history,
// `build(exId)`), its place in the order, a new set (with the buddy's last weight in that exercise),
// a set or exercise removed (only while the buddy has not done anything in it: done work stays as
// the buddy's own), an exercise changed in place (the same, rebuilt). The numbers (weight, reps,
// done) are never taken from the host.

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const list = v => (Array.isArray(v) ? v : [])
const clone = v => JSON.parse(JSON.stringify(v))
const stable = v => JSON.stringify(v)
// Ids made from the host's ones: two devices of the buddy (a phone and a browser) that both follow
// the host make the same exercise and the same row, which the live merge then takes as one.
const idOf = s => ('b' + String(s).replace(/[^A-Za-z0-9_-]/g, '')).slice(0, 40)

const isWarm = s => isObj(s) && (s.phase === 'warmup' || s.warmup === true)
const rowDone = s => isObj(s) && (s.done === true || (isObj(s.sides) && (s.sides.L?.done || s.sides.R?.done)))
export const hasDone = e => list(e?.sets).some(rowDone)
const strip = e => { const { bud, budEx, budSwap, bsk, ...rest } = e; return { ...rest, sets: list(rest.sets).map(({ bs, ...r }) => r) } }

/** A new row like `tpl` (the buddy's own numbers), for host row `hs`: not done, no notes, no tick. */
function rowFrom(tpl, hs) {
  const base = isObj(tpl) ? tpl : {}
  const { done, at, note, sid, bs, hr, restHr, media, sides, ...rest } = base
  const row = { ...rest }
  if (isObj(sides)) row.sides = { L: { ...sides.L, done: false }, R: { ...sides.R, done: false } }
  if (row.r == null && hs.r != null) row.r = hs.r
  if (isWarm(hs)) { row.phase = 'warmup' } else if (row.phase === 'warmup') delete row.phase
  if (hs.type && !row.type) row.type = hs.type
  if (hs.sec != null && row.sec == null) row.sec = hs.sec
  delete row.warmup
  return { ...row, sid: idOf(hs.sid), bs: hs.sid, done: false }
}

/** The buddy's rows of mirrored exercise `e` after host exercise `h`. */
function mirrorSets(e, h, tplRows) {
  const known = new Set(list(e.bsk))
  const hostIds = new Set(list(h.sets).map(s => s.sid))
  const slot = new Map(), anchor = new Map()
  let last = ''
  const mine = []
  for (const r of list(e.sets)) {
    if (!isObj(r)) continue
    if (r.bs && hostIds.has(r.bs) && !slot.has(r.bs)) { slot.set(r.bs, r); last = r.bs; continue }
    if (r.bs && !hostIds.has(r.bs) && !rowDone(r)) continue       // the host removed it: gone, unless done
    const own = r.bs && !hostIds.has(r.bs) ? (({ bs, ...x }) => x)(r) : r
    mine.push(own); anchor.set(own, last)
  }
  const out = []
  const ownAfter = a => { for (const r of mine) if (anchor.get(r) === a) out.push(r) }
  ownAfter('')
  const at = { w: 0, n: 0 }
  for (const hs of list(h.sets)) {
    const kind = isWarm(hs) ? 'w' : 'n'
    let r = slot.get(hs.sid)
    if (!r && !known.has(hs.sid)) {
      // A new row: the buddy's previous row of the same kind, or what their own exercise was built with.
      const prev = [...out].reverse().find(x => isWarm(x) === isWarm(hs)) || out[out.length - 1]
      const same = tplRows ? tplRows.filter(x => isWarm(x) === isWarm(hs)) : []
      const tpl = tplRows ? (same[at[kind]] || same[same.length - 1] || prev || tplRows[tplRows.length - 1]) : prev
      r = rowFrom(tpl, hs)
    }
    known.add(hs.sid)
    if (r) out.push(r)
    at[kind]++
    ownAfter(hs.sid)
  }
  for (const r of mine) if (!out.includes(r)) out.push(r)
  e.sets = out
  e.bsk = [...known]
  return e
}

/**
 * The buddy's entries after the host's workout `H`: { entries, known } (new objects), or null when
 * nothing changes. `build(exId)` -> an entry as the app adds one ({ id, sets, ... }).
 */
export function followHost(A, H, { build }) {
  if (!isObj(A) || !isObj(H)) return null
  const meta = isObj(A.buddy) ? A.buddy : {}
  const known = new Set(list(meta.known))
  const hostE = list(H.entries).filter(h => isObj(h) && h.lid && h.id != null)
  const host = new Map(hostE.map(h => [h.lid, h]))
  const before = stable([list(A.entries), [...known]])
  const slot = new Map(), anchor = new Map()
  const mine = []
  let last = ''
  for (const e0 of list(A.entries)) {
    if (!isObj(e0)) continue
    const e = clone(e0)
    if (e.bud && e.budEx != null && e.id !== e.budEx) e.budSwap = true   // changed by the buddy's own hand
    if (e.bud && host.has(e.bud)) {
      const had = slot.get(e.bud)
      if (!had) { slot.set(e.bud, e); last = e.bud; continue }
      // Two in one place (a swap beside logged sets keeps the first): the swapped one holds it.
      if (e.budSwap && !had.budSwap) { slot.set(e.bud, e); mine.push(strip(had)); anchor.set(mine[mine.length - 1], last); continue }
      const s = strip(e); mine.push(s); anchor.set(s, last); continue
    }
    if (e.bud) {
      // The host removed this exercise: the buddy's own version (swapped, or with work done) stays.
      if (!e.budSwap && !hasDone(e)) continue
      const s = strip(e); mine.push(s); anchor.set(s, last); continue
    }
    mine.push(e); anchor.set(e, last)
  }
  const out = []
  const ownAfter = a => { for (const e of mine) if (anchor.get(e) === a) out.push(e) }
  ownAfter('')
  for (const h of hostE) {
    let e = slot.get(h.lid)
    if (!e && known.has(h.lid)) { ownAfter(h.lid); continue }    // removed by the buddy
    if (e && !e.budSwap && e.budEx !== h.id) {
      // The host changed the exercise in place: what the buddy did in the old one stays theirs.
      if (hasDone(e)) { out.push(strip(e)); e = null } else e = { lid: e.lid, bud: h.lid, _rebuild: true }
    }
    if (!e || e._rebuild) {
      const built = clone(build(h.id) || { id: h.id, sets: [] })
      const tpl = list(built.sets)
      e = { ...built, id: h.id, lid: e?.lid || idOf(h.lid + '_' + h.id), bud: h.lid, budEx: h.id, sets: [], bsk: [] }
      if (h.sg) e.sg = h.sg
      mirrorSets(e, h, tpl.length ? tpl : null)
    } else if (!e.budSwap) mirrorSets(e, h, null)
    known.add(h.lid)
    out.push(e)
    ownAfter(h.lid)
  }
  for (const e of mine) if (!out.includes(e)) out.push(e)
  const after = stable([out, [...known]])
  if (after === before) return null
  return { entries: out, known: [...known] }
}

/** The other person's exercise that goes with mine: the host's for a buddy, the buddy's for the host. */
export function partnerEntry(mine, role, peer) {
  if (!isObj(mine) || !isObj(peer)) return null
  if (role === 'guest') return mine.budSwap || !mine.bud ? null : list(peer.entries).find(p => p.lid === mine.bud) || null
  return list(peer.entries).find(p => p.bud === mine.lid && !p.budSwap) || null
}

/** The work sets done in an exercise: [{ w, r, sec, dist }] (warm-ups left out). */
export function doneSets(e) {
  const out = []
  for (const s of list(e?.sets)) {
    if (!isObj(s) || isWarm(s)) continue
    if (isObj(s.sides)) { const d = ['L', 'R'].map(k => s.sides[k]).find(x => x?.done); if (d) out.push({ w: d.w, r: d.r, sec: d.sec, dist: d.dist }) }
    else if (s.done) out.push({ w: s.w, r: s.r, sec: s.sec, dist: s.dist })
  }
  return out
}
