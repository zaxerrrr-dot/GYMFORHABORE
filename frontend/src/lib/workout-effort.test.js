// Habcore Gym (kl25): heart-rate series, per-set beats, zones and the calories shown/estimated.
import { describe, expect, it } from 'vitest'
import { packSeries, seriesOf, setBeats, sessionHr, zonesFor, keytelKcal, estimateKcal, kcalOf, hasHeart, restKcal } from './workout-effort.js'
import { mergeHeartRate } from './health-read.js'

const T0 = Date.UTC(2026, 10, 29, 17, 0, 0)
const W = extra => ({ id: 'w', d: '2026-11-29', start: T0, end: T0 + 3600e3, entries: [{ id: '0025', sets: [{ w: 60, r: 8, done: true, at: T0 + 600e3, hr: { avg: 104, max: 107 } }, { w: 60, r: 8, done: true, phase: 'warmup', hr: { avg: 90, max: 95 } }] }], ...extra })

describe('heart rate', () => {
  it('packs readings into 5 s slots and reads them back', () => {
    const samples = []; for (let s = 0; s < 120; s++) samples.push([T0 + s * 1000, 100 + (s % 10)])
    const p = packSeries(samples, T0, T0 + 120e3)
    expect(p.step).toBe(5000); expect(p.v.length).toBe(25); expect(p.v[0]).toBe(102)
    const pts = seriesOf({ hrs: p }); expect(pts.length).toBe(24); expect(pts[1][0]).toBe(T0 + 5000)
    expect(packSeries([[T0, 100]], T0, T0 + 1000)).toBe(null)
  })
  it('per set: work sets only; session numbers from w.hr, else the sets', () => {
    expect(setBeats(W()).map(s => [s.avg, s.max])).toEqual([[104, 107]])
    expect(sessionHr(W())).toEqual({ avg: 104, max: 107 })
    expect(sessionHr(W({ hr: { avg: 120, max: 150 } }))).toEqual({ avg: 120, max: 150 })
    expect(hasHeart(W({ entries: [] }))).toBe(false)
  })
  it('zones only with an age', () => {
    expect(zonesFor({}, W())).toBe(null)
    const z = zonesFor({ birthDate: '1996-01-01' }, W())
    expect(z.map(x => x.from)).toEqual([95, 114, 133, 152, 171])
  })
  it('the phone keeps the readings when it reads Apple Health after the workout', () => {
    const S = { workouts: [W({ hr: { avg: 104, max: 107, src: 'watch' } })] }
    const samples = []; for (let s = 0; s < 3600; s += 2) samples.push({ t: T0 + s * 1000, bpm: 110 })
    expect(mergeHeartRate(S, 'w', samples, 'hk', T0 + 4000e3)).toBe(true)
    expect(S.workouts[0].hrs.v.filter(v => v > 0).length).toBeGreaterThan(600)
    expect(S.workouts[0].hr.src).toBe('watch')
  })
})

describe('calories', () => {
  it('Keytel needs heart rate, weight, age and sex', () => {
    expect(keytelKcal({ hr: 130, kg: 80, age: 30, sex: 'male', minutes: 60 })).toBe(Math.round((-55.0969 + 0.6309 * 130 + 0.1988 * 80 + 0.2017 * 30) / 4.184 * 60))
    expect(keytelKcal({ hr: 130, kg: 80, age: 30, sex: null, minutes: 60 })).toBe(null)
  })
  it('no body weight, no estimate; measured wins; an estimate is marked', () => {
    expect(estimateKcal({}, W())).toBe(null)
    const S = { sex: 'male', birthDate: '1996-01-01', bodyweight: { '2026-11-28': 80 }, unit: 'kg' }
    const k = kcalOf(W({ bw: 80 }), S)
    expect(k.est).toBe(true); expect(k.kcal).toBeGreaterThan(100)
    expect(kcalOf(W({ kcal: 412, bw: 80 }), S)).toEqual({ kcal: 412 + 80, est: false })   // + resting 80 kg × 1 h
    expect(kcalOf(W({ kcalEst: 300 }))).toEqual({ kcal: 300, est: true })
    expect(kcalOf(W(), null)).toBe(null)
  })
  it('total = active + resting; a partial watch measurement does not win over the estimate', () => {
    const S = { sex: 'male', birthDate: '1996-01-01', bodyweight: [{ d: '2026-11-28', w: 80 }], unit: 'kg' }
    // Apple Health's measured resting energy wins over 1 kcal/kg/h.
    expect(restKcal(S, W({ kcalRest: 95 }))).toBe(95)
    expect(restKcal(S, W())).toBe(80)
    expect(kcalOf(W({ kcal: 300, kcalRest: 95 }), S)).toEqual({ kcal: 395, est: false })
    // Lifting 1 h at 80 kg: MET 5 → 320 active. 3 kcal measured is a watch that was not running: estimate.
    expect(kcalOf(W({ kcal: 3 }), S)).toEqual({ kcal: 320 + 80, est: true })
    // 60% of 320 = 192: 191 is not taken, 192 is.
    expect(kcalOf(W({ kcal: 191 }), S).est).toBe(true)
    expect(kcalOf(W({ kcal: 192 }), S)).toEqual({ kcal: 192 + 80, est: false })
    // Lifting: the estimate is MET (Keytel overshoots strength training), not Keytel.
    expect(kcalOf(W({ bw: 80 }), S)).toEqual({ kcal: 400, est: true })
    // No profile on hand (server copies): the measured number as stored.
    expect(kcalOf(W({ kcal: 3 }))).toEqual({ kcal: 3, est: false })
  })
})
