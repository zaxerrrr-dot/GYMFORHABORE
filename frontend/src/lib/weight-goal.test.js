/* Habcore Gym (kl22, owner's decision 4): the weight goal and the colour of a change of weight. */
import { describe, expect, it } from 'vitest'
import { weightGoalOf, weightDeltaTone, pickedWeightGoal } from './weight-goal.js'
import { mergeStates, stampEdits } from './sync-merge.js'

describe('weightDeltaTone', () => {
  it('is neutral without a goal, whichever way the weight went', () => {
    for (const d of [-2, 2, 0]) for (const g of [null, undefined, '', 'bogus']) expect(weightDeltaTone(d, g, 80)).toBe('neutral')
  })
  it('lose: down is good, up is bad', () => {
    expect(weightDeltaTone(-0.4, 'lose', 80)).toBe('good')
    expect(weightDeltaTone(0.4, 'lose', 80)).toBe('bad')
    expect(weightDeltaTone(0, 'lose', 80)).toBe('neutral')
  })
  it('gain: up is good, down is bad', () => {
    expect(weightDeltaTone(0.4, 'gain', 80)).toBe('good')
    expect(weightDeltaTone(-0.4, 'gain', 80)).toBe('bad')
  })
  it('hold: neutral up to 1 % of the weight it started from, bad beyond it either way, never good', () => {
    expect(weightDeltaTone(0.8, 'hold', 80)).toBe('neutral')
    expect(weightDeltaTone(-0.8, 'hold', 80)).toBe('neutral')
    expect(weightDeltaTone(0.9, 'hold', 80)).toBe('bad')
    expect(weightDeltaTone(-0.9, 'hold', 80)).toBe('bad')
    expect(weightDeltaTone(-5, 'hold', null)).toBe('neutral')
  })
})

describe('weightGoalOf', () => {
  it('none without a picked goal, a target weight or a weekly rate', () => {
    expect(weightGoalOf({}, 80)).toBe(null)
    expect(weightGoalOf({ weightGoal: null, targetW: null, rateGoal: null }, 80)).toBe(null)
    expect(pickedWeightGoal({ weightGoal: 'cut' })).toBe(null)
  })
  it('the picked goal wins over the target weight and the rate', () => {
    expect(weightGoalOf({ weightGoal: 'gain', targetW: 70, rateGoal: { dir: 'lose', lo: 0.5, hi: 1 } }, 80)).toBe('gain')
  })
  it('falls back to the target weight against the current weight, then to the rate', () => {
    expect(weightGoalOf({ targetW: 75 }, 80)).toBe('lose')
    expect(weightGoalOf({ targetW: 85 }, 80)).toBe('gain')
    expect(weightGoalOf({ targetW: 80 }, 80)).toBe('hold')
    expect(weightGoalOf({ targetW: 75, rateGoal: { dir: 'gain', lo: 0.25, hi: 0.5 } }, 80)).toBe('lose')
    expect(weightGoalOf({ rateGoal: { dir: 'hold', lo: 0, hi: 0.3 } }, 80)).toBe('hold')
    expect(weightGoalOf({ rateGoal: { dir: 'lose', lo: 0, hi: 0 } }, 80)).toBe(null)
  })
})

describe('weightGoal in the sync merge', () => {
  it('a goal set on one copy survives the other copy being newer', () => {
    const base = { _ts: 1000, unit: 'kg', sex: 'female', heightCm: 167, bodyweight: [] }
    const trainer = stampEdits(base, { ...base, weightGoal: 'lose', _ts: 2000 }, 2000)
    const phone = stampEdits(base, { ...base, bodyweight: [{ d: '2026-11-20', w: 66, t: 3000 }], restSec: 90, _ts: 3000 }, 3000)
    for (const [a, b] of [[trainer, phone], [phone, trainer]]) {
      const m = mergeStates(a, b)
      expect(m.weightGoal).toBe('lose')
      expect(m.restSec).toBe(90)
      expect(m.bodyweight).toHaveLength(1)
    }
  })
  it('clearing it (null) later wins over the older pick', () => {
    const base = { _ts: 1000, unit: 'kg', weightGoal: 'gain' }
    const cleared = stampEdits(base, { ...base, weightGoal: null, _ts: 3000 }, 3000)
    const other = stampEdits(base, { ...base, restSec: 60, _ts: 4000 }, 4000)
    expect(mergeStates(cleared, other).weightGoal).toBe(null)
    expect(mergeStates(other, cleared).weightGoal).toBe(null)
  })
})
