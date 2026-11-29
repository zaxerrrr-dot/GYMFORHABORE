// @vitest-environment happy-dom
// Habcore Gym (kl24): a workout started on the phone that did not open the watch app says why
// (Settings → Apple Watch), instead of failing silently.
import { beforeEach, describe, expect, it } from 'vitest'
import { readWatchOpen, writeWatchOpen, watchOpenLine } from './watch-settings.js'
import { startWatchSync, _setWatchPluginForTest, _resetWatchSync } from './watch-sync.js'

beforeEach(() => { localStorage.clear(); _resetWatchSync() })

const store = init => { let s = init; const subs = new Set(); return { getState: () => s, setState: p => { const prev = s; s = { ...s, ...p }; subs.forEach(f => f(s, prev)) }, subscribe: f => { subs.add(f); return () => subs.delete(f) } } }
const plugin = (status, open) => ({ status: async () => status, sendSnapshot: async () => ({ sent: true }), drain: async () => ({ events: [] }), ack: async () => {}, sendClips: async () => ({}), dropClips: async () => ({}), openOnWatch: open, addListener: async () => ({ remove () {} }) })
const active = () => ({ id: 'w1', start: Date.now(), name: 'Push A', cur: 0, entries: [{ id: '0025', sets: [{ w: 40, r: 8, done: false }] }] })

async function run (st, open) {
  const S = store({ S: { unit: 'kg', routines: [], workouts: [] }, ready: true, update (fn) { const x = JSON.parse(JSON.stringify(S.getState().S)); fn(x); S.setState({ S: x }) } })
  const UI = store({ timer: null })
  _setWatchPluginForTest(plugin(st, open), S.getState)
  const stop = await startWatchSync({ useStore: S, useUI: UI })
  S.getState().update(x => { x.active = active() })
  await new Promise(r => setTimeout(r, 50))
  stop()
}

describe('the last "Open on the watch"', () => {
  it('a try that worked says nothing', async () => {
    await run({ paired: true, installed: true }, async () => ({ ok: true }))
    expect(readWatchOpen().ok).toBe(true)
    expect(watchOpenLine(readWatchOpen())).toBe('')
  })
  it('HealthKit refused: the reason and the error are kept and shown', async () => {
    await run({ paired: true, installed: true }, async () => ({ ok: false, reason: 'healthkit', error: '5 Not authorized' }))
    const v = readWatchOpen()
    expect(v).toMatchObject({ ok: false, reason: 'healthkit', error: '5 Not authorized' })
    expect(watchOpenLine(v)).toMatch(/did not open.*Apple Health did not open the watch app.*\(5 Not authorized\)/)
  })
  it('no watch app the phone knows of: said too, the watch is not asked', async () => {
    let asked = 0
    await run({ paired: true, installed: false }, async () => { asked++; return { ok: true } })
    expect(asked).toBe(0)
    expect(readWatchOpen().reason).toBe('nolink')
  })
  it('an old failure (over a week) says nothing', () => {
    const v = writeWatchOpen({ ok: false, reason: 'missing' }, Date.now() - 8 * 864e5)
    expect(watchOpenLine(v)).toBe('')
  })
})
