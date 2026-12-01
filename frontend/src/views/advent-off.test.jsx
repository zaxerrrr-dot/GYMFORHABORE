// @vitest-environment happy-dom
// Habcore Gym (kl30.5, owner: "Wyłącz kalendarz adwentowy"): a build without VITE_ADVENT has
// Christmas without its advent calendar - in December the theme, its snow and lights are there, but
// no Home card, no Settings row, no way in through openSeasonal or the chunk, no search hit, and the
// theme's line does not promise one. The suite builds with VITE_ADVENT=1, so this turns it off.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => {
  const state = { S: null, user: null, sync: null, config: null, MOBILE: false, push: false, sheets: [], navs: [], toast: null }
  state.snapshot = () => ({
    S: state.S, user: state.user, coachLocal: null, sync: state.sync, config: state.config,
    update: mut => { const next = structuredClone(state.S); mut(next); state.S = next },
    replaceState: vi.fn(), setUser: vi.fn(), pullState: vi.fn(), pushState: vi.fn(), setUnit: vi.fn(),
    resetEverything: vi.fn(), resetDemo: vi.fn(), importBackup: vi.fn(), importConflict: vi.fn(),
  })
  return state
})
vi.mock('../store/useStore.js', () => {
  const useStore = selector => selector ? selector(mocks.snapshot()) : mocks.snapshot()
  useStore.getState = mocks.snapshot
  return { useStore, DEF: { reminder: { time: '17:30' } }, hasData: () => false }
})
vi.mock('../store/useUI.js', () => {
  const snap = () => ({ toast: mocks.toast, openSheet: render => { mocks.sheets.push(render); return { close: vi.fn() } } })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('react-router-dom', () => ({ useNavigate: () => (...a) => mocks.navs.push(a) }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(path => Promise.resolve(path === '/api/account/passkeys' ? { passkeys: [] } : {})), webauthnOK: () => false, passkeyLogin: vi.fn(), passkeyRegister: vi.fn(), IS_ANDROID: false }))
vi.mock('../lib/push.js', () => ({ pushSupported: () => mocks.push, enablePush: vi.fn(), disablePush: vi.fn(), sendTestPush: vi.fn(), syncPushSubscription: vi.fn(() => Promise.resolve(mocks.pushOn)) }))
vi.mock('../lib/wakelock.js', () => ({ wakeLockSupported: () => true }))
vi.mock('../lib/mobile.js', () => ({ get MOBILE() { return mocks.MOBILE }, isAndroid: () => Promise.resolve(false), shareExport: vi.fn(), shareExportBlob: vi.fn(), syncReminder: vi.fn() }))
vi.mock('./MobileOnboarding.jsx', () => ({ ConnectSheet: () => null }))
vi.mock('../sheets.jsx', () => ({
  starterPlanSheet: vi.fn(), confirmSheet: vi.fn(), importFromApp: vi.fn(), importFromHevy: vi.fn(),
  equipmentProfileSheet: vi.fn(), plateInventorySheet: vi.fn(), menuSheet: vi.fn(),
}))


globalThis.__APP_VERSION__ ??= 'test'


vi.stubEnv('VITE_ADVENT', '')
const { searchSettings } = await import('./settings-pages.js')
const { activeSeason } = await import('../lib/seasonal.js')
const { default: Settings } = await import('./Settings.jsx')
const { openSeasonal } = await import('../components/Seasonal.jsx')
const { ADVENT_BUILT } = await import('../lib/habcore-off.js')

const DEC = new Date(2026, 11, 3, 12, 0)
const guestWeb = { user: null, mobile: false, ios: false, android: false, demo: false, desktopWeb: true, mod: () => true }
let host, root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true })
  vi.setSystemTime(DEC)
  mocks.S = {
    unit: 'kg', lang: 'en', workouts: [], routines: [], exWeights: {}, equipProfiles: [{ id: 'p1', name: 'Home', equipment: [] }], activeEquipId: 'p1',
    reminder: { on: false, time: '17:30' }, seasonal: { christmas: 'on', christmasColors: true, halloween: 'off' },
    advent: { year: 2026, opened: [1, 2], done: [] },
  }
  Object.assign(mocks, { user: null, sync: null, config: null, MOBILE: false, push: false, pushOn: false, toast: vi.fn(), sheets: [], navs: [] })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers() })

describe('a Habcore build without the advent calendar, in December', () => {
  it('Christmas is on, the calendar is nowhere: Settings, search, openSeasonal, the chunk, the Home card', async () => {
    expect(ADVENT_BUILT).toBe(false)
    expect(activeSeason(mocks.S)).toBe('christmas')
    act(() => root.render(<Settings page="themes" key="themes" />))
    expect(host.textContent).toContain('Christmas')
    expect(host.textContent).not.toMatch(/advent/i)
    expect(host.textContent).toContain('Snow, fairy lights and a sleigh until the end of December.')
    expect(searchSettings('advent', guestWeb, s => s)).toEqual([])
    expect(searchSettings('advent calendar', guestWeb, s => s)).toEqual([])
    expect(searchSettings('christmas', guestWeb, s => s).length).toBeGreaterThan(0)
    expect(await openSeasonal('christmas', 'advent')).toBe(false)
    expect(mocks.sheets).toHaveLength(0)
    const xm = await import('../seasonal/christmas.jsx')
    expect(xm.open('advent')).toBe(false)
    act(() => root.render(<xm.Deco spot="home-advent" />))
    expect(host.querySelector('[data-advent-home]')).toBeNull()
    // The snow and lights stay: the header's lights still draw.
    act(() => root.render(<xm.Deco spot="header-bats" />))
    expect(host.innerHTML).not.toBe('')
    // What people opened before stays in their data.
    expect(mocks.S.advent.opened).toEqual([1, 2])
  })
})
