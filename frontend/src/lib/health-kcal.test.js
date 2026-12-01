// kl29: a workout's calories are Apple Health's measured sum over the whole workout, whatever pieces
// (watch sessions, samples) it came in; older workouts change only after a yes.
import { describe, expect, it } from 'vitest'
import { kcalChanges, applyKcalChanges, shownKcal } from './health-kcal.js'

const MIN = 60e3
const now = Date.UTC(2026, 11, 1, 20)
const start = now - 70 * MIN, end = now - 3 * MIN
// What Apple Health holds: the watch's energy in several sessions (restarted at every wake), one
// sample running over the start. The read sums what lies inside the workout, a straddling sample by its part.
const pieces = [
  { s: start - 2 * MIN, e: start + 2 * MIN, kcal: 8 },     // half inside: 4
  { s: start + 2 * MIN, e: start + 20 * MIN, kcal: 120 },
  { s: start + 20 * MIN, e: start + 21 * MIN, kcal: 6 },
  { s: start + 21 * MIN, e: start + 50 * MIN, kcal: 190 },
  { s: start + 50 * MIN, e: end, kcal: 118 },
]
const read = async (a, b) => ({ active: pieces.reduce((n, p) => n + p.kcal * Math.max(0, Math.min(b, p.e) - Math.max(a, p.s)) / (p.e - p.s), 0) })

describe('calories from Apple Health', () => {
  it('a workout gets the sum of every piece, not the last one', async () => {
    const S = { workouts: [{ id: 'w1', name: 'Push', start, end, kcal: 118 }] }
    const ch = await kcalChanges(S, read, { now })
    expect(ch).toEqual([{ id: 'w1', from: 118, to: 438 }])
    expect(applyKcalChanges(S, ch, { now, rewrite: true })).toBe(1)
    expect(S.workouts[0]).toMatchObject({ kcal: 438, healthRev: 1, _ts: now })
    expect(shownKcal(S.workouts[0])).toBe(438)
  })
  it('the automatic fill-in only takes workouts without measured calories, of the last hours', async () => {
    const S = { workouts: [
      { id: 'measured', start, end, kcal: 300 },
      { id: 'estimate', start, end, kcalEst: 210 },
      { id: 'old', start: now - 3 * 864e5, end: now - 3 * 864e5 + 60 * MIN },
    ] }
    const ch = await kcalChanges(S, read, { now, within: 12 * 3600e3, onlyMissing: true })
    expect(ch.map(c => c.id)).toEqual(['estimate'])
    applyKcalChanges(S, ch, { now })
    expect(S.workouts[1].kcalEst).toBeUndefined()
    expect(S.workouts[1].healthRev).toBeUndefined()
  })
  it('nothing measured, or about the same: nothing changes', async () => {
    const S = { workouts: [{ id: 'a', start, end, kcal: 430 }, { id: 'b', start, end }] }
    expect(await kcalChanges(S, async () => null, { now })).toEqual([])
    expect((await kcalChanges(S, read, { now })).map(c => c.id)).toEqual(['b'])
  })
})
