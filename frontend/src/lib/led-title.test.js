// kl30.8 (0041): a workout a trainer led is titled for it, worked out when shown.
import { describe, expect, it } from 'vitest'
import { workoutTitle, trainersOfWorkout } from './led-title.js'

describe('workoutTitle', () => {
  it('free / unnamed with a trainer: "Workout with trainer – name"', () => {
    expect(workoutTitle({ name: 'Freestyle', led: { kind: 'trainer', name: 'Tomasz' } })).toBe('Workout with trainer – Tomasz')
    expect(workoutTitle({ name: 'Dowolny', led: { kind: 'live', name: 'Tomasz' } })).toBe('Workout with trainer – Tomasz')
    expect(workoutTitle({ name: '', led: { kind: 'trainer', name: 'Tomasz' } })).toBe('Workout with trainer – Tomasz')
  })
  it('named by the trainer: "NAME – Workout with trainer – name"', () => {
    expect(workoutTitle({ name: 'Nogi', led: { kind: 'trainer', name: 'Tomasz' } })).toBe('Nogi – Workout with trainer – Tomasz')
  })
  it('group: "Group workout with trainer – name"; the old fixed group name counts as unnamed', () => {
    expect(workoutTitle({ name: 'Trening z trenerem', led: { kind: 'group', name: 'Wiktor' } })).toBe('Group workout with trainer – Wiktor')
    expect(workoutTitle({ name: 'Trening z trenerem' })).toBe('Group workout with trainer')
  })
  it('several trainers: all names; a joined workout names who joined it', () => {
    expect(workoutTitle({ name: 'Push', led: { kind: 'live', name: 'Tomasz', more: [{ name: 'Wiktor' }] } })).toBe('Push – Workout with trainer – Tomasz, Wiktor')
    expect(workoutTitle({ name: 'Freestyle', gymMerge: { by: { name: 'Maciej' } } })).toBe('Workout with trainer – Maciej')
  })
  it('one\'s own and a buddy\'s workout keep their name; nothing stored changes', () => {
    const w = { name: 'Push A', led: { kind: 'buddy', name: 'Ola' } }
    expect(workoutTitle(w)).toBe('Push A')
    expect(workoutTitle({ name: 'Push A' })).toBe('Push A')
    expect(trainersOfWorkout(w)).toBe(null)
    expect(w.name).toBe('Push A')
  })
})
