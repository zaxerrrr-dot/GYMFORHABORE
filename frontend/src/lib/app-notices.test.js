// Habcore Gym (kl26): the pure parts of the phone app's notices (lib/app-notices.js).
import { describe, it, expect } from 'vitest'
import { freshNotices, toastFor, startAppNotices, iosApp } from './app-notices.js'

const tn = (one, other, n) => (n === 1 ? one : other).replace('{0}', n)

describe('app notices', () => {
  it('fresh: only what came after the last shown, valid ids only', () => {
    const items = [{ id: 1, title: 'a' }, { id: 2, title: 'b' }, { id: 'x' }, null, { id: 3, title: 'c' }]
    expect(freshNotices(items, 1).map(x => x.id)).toEqual([2, 3])
    expect(freshNotices(null, 0)).toEqual([])
  })
  it('toast: one as it is, several counted with the newest', () => {
    expect(toastFor([], tn)).toBe('')
    expect(toastFor([{ id: 1, title: 'Polubienie', body: 'Kasia' }], tn)).toBe('Polubienie: Kasia')
    expect(toastFor([{ id: 1, title: 'A' }, { id: 2, title: 'B', body: 'b' }], tn)).toBe('2 new notifications · B: b')
  })
  it('does nothing outside the phone app', async () => {
    expect(iosApp()).toBe(false)
    const stop = await startAppNotices({ useStore: null, useUI: null, tn })
    expect(typeof stop).toBe('function')
    stop()
  })
})
