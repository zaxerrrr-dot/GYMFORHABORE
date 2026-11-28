// Habcore Gym (kl22, owner's decision 4): which way the body weight is meant to go, and what a
// change of weight means against it. One answer for the whole app (the Body history, the weight
// cards on Home and Stats, the weigh-in list), so the colours never disagree.
//
// S.weightGoal 'lose' | 'gain' | 'hold' (null or absent: none) is the goal picked in the body
// profile (views/Body.jsx), by the client or by a trainer leading them. It uses the words of the
// weekly rate (S.rateGoal.dir, lib/bodyweight.js). Without it the direction follows what the
// profile already says elsewhere: the target weight (S.targetW) against the current weight, then
// the weekly rate's direction. With none of the three there is no goal and every change is neutral.
import { rateCorridor } from './bodyweight.js'

export const WEIGHT_GOALS = ['lose', 'gain', 'hold']
/** On "hold", a change larger than this share of the weight it started from is a step away. */
export const HOLD_PCT = 1
// A target this close to the current weight is reached (Home says "reached!" at the same margin).
const AT_TARGET = 0.05

/** The picked goal alone: 'lose' | 'gain' | 'hold' | null. */
export const pickedWeightGoal = S => (WEIGHT_GOALS.includes(S?.weightGoal) ? S.weightGoal : null)

/**
 * The goal in force for a profile whose weight is `currentW` (in the profile's unit):
 * 'lose' | 'gain' | 'hold' | null. The picked goal first, then the target weight, then the rate.
 */
export function weightGoalOf(S, currentW) {
  const picked = pickedWeightGoal(S)
  if (picked) return picked
  const target = Number(S?.targetW), cur = Number(currentW)
  if (target > 0 && cur > 0) return Math.abs(target - cur) < AT_TARGET ? 'hold' : target > cur ? 'gain' : 'lose'
  return rateCorridor(S?.rateGoal)?.dir || null
}

/**
 * What a change of `delta` from the weight `fromW` means for `goal`: 'good' (towards the goal),
 * 'bad' (away from it) or 'neutral'. No goal or no change: neutral. Lose: down is good, up is bad.
 * Gain: the other way round. Hold: neutral, except a change of more than HOLD_PCT % of `fromW`
 * either way, which is bad (and nothing is ever "good": holding has no direction to move in).
 */
export function weightDeltaTone(delta, goal, fromW) {
  const d = Number(delta)
  if (!d || !WEIGHT_GOALS.includes(goal)) return 'neutral'
  if (goal === 'hold') return Number(fromW) > 0 && Math.abs(d) / Number(fromW) * 100 > HOLD_PCT ? 'bad' : 'neutral'
  return (d < 0) === (goal === 'lose') ? 'good' : 'bad'
}
