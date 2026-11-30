// @vitest-environment jsdom
// kl29 "Nie wygaszaj ekranu podczas treningu": the browser's Screen Wake Lock is held while wanted,
// let go at the end, and asked for again when the page is shown again (iOS drops it on every hide).
import { describe, expect, it, beforeEach, vi } from 'vitest'

function fakeWakeLock() {
  const log = []
  const live = new Set()
  const api = {
    request: vi.fn(async () => {
      const listeners = []
      const s = { released: false, addEventListener: (ev, fn) => { if (ev === 'release') listeners.push(fn) },
        release: async () => { if (!s.released) { s.released = true; live.delete(s); log.push('release'); listeners.forEach(f => f()) } } }
      live.add(s); log.push('request'); return s
    }),
  }
  return { api, log, live, drop: () => { for (const s of [...live]) { s.released = true; live.delete(s); s.release() } } }
}
const flush = () => new Promise(r => setTimeout(r, 0))
const setHidden = h => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('wake lock in a browser', () => {
  let W, mod
  beforeEach(async () => {
    vi.resetModules()
    W = fakeWakeLock()
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: W.api })
    setHidden(false)
    mod = await import('./wakelock.js')
  })
  it('held while a workout runs, let go at its end', async () => {
    expect(mod.wakeLockSupported()).toBe(true)
    mod.requestWakeLock(); await flush()
    expect(W.live.size).toBe(1)
    mod.releaseWakeLock(); await flush()
    expect(W.live.size).toBe(0)
  })
  it('asked for again when the page comes back (the browser dropped it on hide)', async () => {
    mod.requestWakeLock(); await flush()
    setHidden(true); [...W.live].forEach(s => s.release()); await flush()
    expect(W.live.size).toBe(0)
    setHidden(false); await flush()
    expect(W.live.size).toBe(1)
    expect(W.api.request).toHaveBeenCalledTimes(2)
    mod.releaseWakeLock(); await flush()
    setHidden(true); setHidden(false); await flush()
    expect(W.live.size).toBe(0)
  })
  it('a refusal (Low Power Mode) stays quiet', async () => {
    W.api.request.mockRejectedValueOnce(new Error('NotAllowedError'))
    mod.requestWakeLock(); await flush()
    expect(W.live.size).toBe(0)
    mod.releaseWakeLock()
  })
})

describe('no Screen Wake Lock in the browser', () => {
  it('nothing happens and nothing throws', async () => {
    vi.resetModules()
    delete navigator.wakeLock
    const mod = await import('./wakelock.js')
    expect(mod.wakeLockSupported()).toBe(false)
    expect(() => { mod.requestWakeLock(); mod.releaseWakeLock() }).not.toThrow()
  })
})

describe('the phone app: native keep-awake (KeepAwakePlugin)', () => {
  it('turns the idle timer off for the workout and back on after', async () => {
    vi.resetModules()
    const calls = []
    vi.doMock('./mobile.js', () => ({ MOBILE: true }))
    vi.doMock('@capacitor/core', () => ({ registerPlugin: name => ({ set: async o => { calls.push([name, o.on]); return o } }) }))
    const mod = await import('./wakelock.js')
    expect(mod.wakeLockSupported()).toBe(true)
    mod.requestWakeLock(); await flush(); await flush()
    expect(calls).toEqual([['KeepAwake', true]])
    setHidden(true); setHidden(false); await flush(); await flush()
    expect(calls.at(-1)).toEqual(['KeepAwake', true])
    mod.releaseWakeLock(); await flush(); await flush()
    expect(calls.at(-1)).toEqual(['KeepAwake', false])
    vi.doUnmock('./mobile.js'); vi.doUnmock('@capacitor/core')
  })
})
