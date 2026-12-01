// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { normalizeServerUrl } from './remote.js'

// The pairing flow lives or dies on this being forgiving about what someone types on a phone
// keyboard, while still refusing input that can't possibly be a server address.
describe('normalizeServerUrl', () => {
  it('accepts a bare host and adds https://', () => {
    expect(normalizeServerUrl('gym.example.com')).toBe('https://gym.example.com')
  })

  it('keeps an explicit scheme, including http for LAN testing', () => {
    expect(normalizeServerUrl('http://192.168.1.20:8080')).toBe('http://192.168.1.20:8080')
    expect(normalizeServerUrl('https://gym.example.com')).toBe('https://gym.example.com')
  })

  it('trims whitespace and trailing slashes but keeps a sub-path', () => {
    expect(normalizeServerUrl('  gym.example.com/  ')).toBe('https://gym.example.com')
    expect(normalizeServerUrl('https://gym.example.com/some/path')).toBe('https://gym.example.com/some/path')
    expect(normalizeServerUrl('https://host/opengym/')).toBe('https://host/opengym')
    expect(normalizeServerUrl('https://host/opengym///')).toBe('https://host/opengym')
  })

  it('rejects empty or unusable input', () => {
    for (const v of ['', '   ', null, undefined, 'not a url at all!!']) {
      expect(normalizeServerUrl(v)).toBe(null)
    }
  })
})

// Habcore Gym (local patch 0029): a phone signed in at the old address moves to HABCORE_SERVER.
import { movedRemote, LEGACY_SERVERS } from './remote.js'
import { HABCORE_SERVER } from './habcore-server.js'
describe('movedRemote', () => {
  it('leaves a phone alone while HABCORE_SERVER is still the old address, or for another server', () => {
    const same = { mode: 'remote', base: HABCORE_SERVER, token: 'T' }
    expect(movedRemote(same)).toBe(null)
    expect(movedRemote({ mode: 'remote', base: 'https://gym.example.com', token: 'T' })).toBe(null)
    expect(movedRemote({ mode: 'local' })).toBe(null)
    expect(movedRemote(null)).toBe(null)
  })
  it('moves a legacy address to HABCORE_SERVER, token and user kept', () => {
    const legacy = LEGACY_SERVERS.find(b => b !== HABCORE_SERVER)
    if (!legacy) return // this build still points at the old address
    const r = { mode: 'remote', base: legacy + '/', token: 'T', user: { id: 'u' } }
    expect(movedRemote(r)).toEqual({ ...r, base: HABCORE_SERVER })
  })
})

// habcore-21: the new address does not answer yet -> the phone stays on / signs in at the old one.
describe('server address fallback (habcore-21)', () => {
  it('serverReachable: any answer below 500 counts, a network error or 5xx does not', async () => {
    const { serverReachable } = await import('./remote.js')
    expect(await serverReachable('https://a', 100, async () => ({ ok: true, status: 200 }))).toBe(true)
    expect(await serverReachable('https://a', 100, async () => ({ ok: false, status: 404 }))).toBe(true)
    expect(await serverReachable('https://a', 100, async () => ({ ok: false, status: 502 }))).toBe(false)
    expect(await serverReachable('https://a', 100, async () => { throw new TypeError('Load failed') })).toBe(false)
  })
  it('liveServer: the new address when it answers, else an old one that does', async () => {
    const { liveServer, _resetLiveServer, LEGACY_SERVERS } = await import('./remote.js')
    const { HABCORE_SERVER } = await import('./habcore-server.js')
    _resetLiveServer()
    expect(await liveServer(async url => { if (!url.startsWith(HABCORE_SERVER)) throw new TypeError('x'); return { ok: true, status: 200 } })).toBe(HABCORE_SERVER)
    _resetLiveServer()
    const old = LEGACY_SERVERS.find(b => b !== HABCORE_SERVER)
    if (old) expect(await liveServer(async url => { if (!url.startsWith(old)) throw new TypeError('dns'); return { ok: true, status: 200 } })).toBe(old)
    _resetLiveServer()
    expect(await liveServer(async () => { throw new TypeError('dns') })).toBe(HABCORE_SERVER)
    _resetLiveServer()
  })
})
