// Habcore Gym (kl25): a session note a trainer wrote while leading the client (live, or "Prowadź jako
// klient") is the trainer's note in the finished workout's thread - not the client's, not editable by them.
import { describe, expect, it } from 'vitest'
import { buildCompletedWorkout, noteAuthor } from './finish-workout.js'
import { notesOf, mayChange, rawNotesOf } from './workout-notes.js'

const A = extra => ({ id: 'w1', d: '2026-11-29', start: 1000, name: 'Dowolny', entries: [{ id: '0025', sets: [{ w: 60, r: 8, done: true }] }], ...extra })

describe('session note author', () => {
  it('a trainer\'s session note becomes the trainer\'s first note', () => {
    const w = buildCompletedWorkout(A({ note: 'Tutaj też walnij 4 serie', noteBy: { id: 'TR', name: 'Maciej', role: 'trainer' } }), { end: 5000 })
    expect(w.note).toBe('Tutaj też walnij 4 serie')
    expect(notesOf(w)).toEqual([{ id: 'n0', text: 'Tutaj też walnij 4 serie', at: 5000, by: { id: 'TR', name: 'Maciej', role: 'trainer' } }])
    const n = notesOf(w)[0]
    expect(mayChange(n, 'CLIENT')).toBe(false)
    expect(mayChange(n, 'TR')).toBe(true)
  })
  it('the client\'s own note stays theirs; an old workout without an author reads as the owner\'s', () => {
    const w = buildCompletedWorkout(A({ note: 'dobrze', noteBy: { id: 'CLIENT', name: 'Sylwester', role: 'self' } }), { end: 5000 })
    expect(notesOf(w)[0].by).toEqual({ id: 'CLIENT', name: 'Sylwester', role: 'self' })
    const old = buildCompletedWorkout(A({ note: 'stara' }), { end: 5000 })
    expect(old.notes).toBeUndefined()
    expect(rawNotesOf(old, { id: 'CLIENT', name: 'Sylwester' })[0].by.role).toBe('self')
  })
  it('noteAuthor cleans what it is given', () => {
    expect(noteAuthor({ noteBy: { id: 7, name: 'X', role: 'admin' } })).toEqual({ id: '7', name: 'X', role: 'self' })
    expect(noteAuthor({})).toBe(null)
  })
})
