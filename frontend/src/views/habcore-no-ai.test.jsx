// @vitest-environment happy-dom
// Habcore Gym (kl22, owner's decision 1): "there is no AI assistant at all". The suite runs with the
// AI Coach built in (vite.config.js), so this file switches it off the way the shipped build is
// (VITE_AI_COACH unset), loads the Polish pack and looks at what a person actually reads: the first
// Settings screen, the settings search, the week row on Home, the Modules presets. The human
// trainer ("Trener i siłownia", the gym's trainers) stays, so the words looked for are the AI's.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
globalThis.__APP_VERSION__ ??= 'test'

const mocks = vi.hoisted(() => {
  const state = { S: null, user: null, MOBILE: false, config: null }
  state.snapshot = () => ({
    S: state.S, user: state.user, config: state.config, coachLocal: { mode: 'byok' },
    sync: { status: 'ok', offline: false, pending: false, auth: false, lastError: null, lastSynced: Date.now(), server: 'https://gym.example.com' },
    update: vi.fn(), replaceState: vi.fn(), setUser: vi.fn(), pullState: vi.fn(), pushState: vi.fn(), resetDemo: vi.fn(),
    syncNow: vi.fn(), unsyncedChanges: () => ({ owed: false, count: 0 }), keptChanges: async () => [],
    disconnectServer: vi.fn(), signOut: vi.fn(), signOutAll: vi.fn(), adoptProfile: vi.fn(), isGuest: () => false,
  })
  return state
})
vi.mock('../store/useStore.js', () => {
  const useStore = selector => selector ? selector(mocks.snapshot()) : mocks.snapshot()
  useStore.getState = mocks.snapshot
  return { useStore, DEF: { reminder: { time: '17:30' } }, hasData: () => false }
})
vi.mock('../store/useUI.js', () => {
  const snap = () => ({ toast: vi.fn(), openSheet: vi.fn() })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {}, Navigate: () => null }))
vi.mock('../lib/api.js', () => ({
  api: vi.fn(() => Promise.resolve({})), webauthnOK: () => true, passkeyLogin: vi.fn(), passkeyRegister: vi.fn(), IS_ANDROID: false,
}))
vi.mock('../lib/push.js', () => ({ pushSupported: () => false, enablePush: vi.fn(), disablePush: vi.fn(), sendTestPush: vi.fn() }))
vi.mock('../lib/wakelock.js', () => ({ wakeLockSupported: () => false }))
vi.mock('../lib/mobile.js', () => ({
  get MOBILE() { return mocks.MOBILE },
  isAndroid: () => Promise.resolve(false), shareExport: vi.fn(), syncReminder: vi.fn(),
}))
vi.mock('./MobileOnboarding.jsx', () => ({ ConnectSheet: () => null }))
vi.mock('../sheets.jsx', () => ({
  starterPlanSheet: vi.fn(), confirmSheet: vi.fn(), importFromApp: vi.fn(),
  importFromHevy: vi.fn(), equipmentProfileSheet: vi.fn(), menuSheet: vi.fn(), askAddDeviceData: vi.fn(),
}))

// The AI's words, in English and in Polish. "Trener" alone is the gym's human trainer and is fine;
// "Trener AI", "Zapytaj Trenera", "Trener proponuje" and the like are the Coach.
const AI_WORDS = /\bAI\b|\bCoach\b|coach’s|Claude|ChatGPT|Gemini|OpenRouter|\bMCP\b|klucz\w* API|API key|asystent|assistant|swojej subskrypcji|your subscription|łącznik|connector|zapytaj trenera|trener proponuje|od trenera|Trenera\b/i

const mounted = []
function mount(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(el))
  return host
}
const type = (input, value) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})

beforeEach(async () => {
  vi.stubEnv('VITE_AI_COACH', ''); vi.stubEnv('VITE_ZEPP', ''); vi.stubEnv('VITE_CHECKIN', ''); vi.stubEnv('VITE_INTEGRATIONS_FULL', '')
  vi.resetModules()
  mocks.S = { unit: 'kg', lang: 'pl', restSec: 90, restPauseSec: 15, sound: false, effort: 'none', gifSize: 'full', workouts: [], routines: [], exWeights: {},
    // What a profile that used the Coach upstream would carry: none of it may surface.
    coach: { consent: { agreedAt: 1, version: 3 }, cadence: 'weekly', log: [], snapshots: [], chat: [], timings: [], profile: {} }, modules: { coach: true } }
  mocks.user = { id: 'u1', name: 'Ola', admin: true }
  mocks.config = { coach: { enabled: true }, trainers: true, gymv2: { on: true } }
  mocks.MOBILE = false
  const { setLang } = await import('../lib/i18n.js')
  await setLang('pl')
})
afterEach(() => {
  act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) })
  vi.unstubAllEnvs(); vi.resetModules()
})

// Settings is loaded afresh for every test (resetModules): on a busy machine that alone takes seconds.
vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 })

describe('Habcore Gym without the AI Coach (kl22)', () => {
  it('the build flag is off here', async () => {
    expect((await import('../lib/habcore-off.js')).AI_BUILT).toBe(false)
    const { t } = await import('../lib/i18n.js')
    expect(t('Settings')).toBe('Ustawienia')
  })

  for (const mobile of [false, true]) {
    it('Settings, first screen (' + (mobile ? 'phone' : 'browser') + '): no AI row, and the search finds none', async () => {
      mocks.MOBILE = mobile
      const { default: Settings } = await import('./Settings.jsx')
      const page = mount(<Settings />)
      expect(page.textContent.length).toBeGreaterThan(200)
      expect(page.textContent).toContain('Połączenia')
      expect(page.textContent).not.toMatch(AI_WORDS)
      const input = page.querySelector('input')
      expect(input).toBeTruthy()
      for (const q of ['coach', 'trener', 'AI', 'asystent', 'claude', 'chatgpt', 'gemini', 'mcp', 'klucz', 'subskrypcja']) {
        type(input, q)
        // The empty answer repeats what was typed („AI”): that is the person's word, not the app's.
        expect(page.textContent.split('„' + q + '”').join(''), q).not.toMatch(AI_WORDS)
      }
      type(input, 'trener')   // what is left is not the AI: the voice style "Spokojny trener" (and Trainer & gym where offered)
      expect(page.textContent).toContain('Spokojny trener')
    })
  }

  it('the settings search itself: no Coach, Assistants, MCP or model-key row for any profile', async () => {
    const { searchSettings, pageVisible, PAGES } = await import('./settings-pages.js')
    const { isOn } = await import('../lib/modules.js')
    const { t } = await import('../lib/i18n.js')
    expect(t(PAGES.coach.title)).toBe('Trener AI')   // the pack is loaded: the search runs in Polish
    for (const ctx of [
      { user: { id: 'u', admin: true }, mobile: false, trainers: true, apiTokens: false, mod: id => isOn(mocks.S, id) },
      { user: { id: 'u' }, mobile: true, ios: true, trainers: true, mod: id => isOn(mocks.S, id) },
      { user: null, mobile: true, mod: id => isOn(mocks.S, id) },
      { user: { id: 'u' }, mobile: false },
    ]) {
      expect(pageVisible('coach', ctx)).toBe(false)
      for (const q of ['coach', 'trener', 'ai', 'asystent', 'assistant', 'claude', 'chatgpt', 'gemini', 'mcp', 'llm', 'model', 'klucz', 'key', 'subskrypcja', 'subscription', 'connector', 'openrouter', 'review', 'plan']) {
        const hits = searchSettings(q, ctx)
        expect(hits.filter(h => h.page === 'coach' || h.route === '/assistants' || h.mod === 'coach'), q).toEqual([])
        expect(hits.map(h => h.label + ' | ' + h.trail).filter(x => AI_WORDS.test(x)), q).toEqual([])
      }
    }
  })

  it('Home’s week row and the Modules presets say nothing about a coach', async () => {
    const { default: QueueRow } = await import('../components/QueueRow.jsx')
    const { presetCopy } = await import('../lib/modules-copy.js')
    const { MODULES, moduleBuilt } = await import('../lib/modules.js')
    const { todayISO } = await import('../lib/format.js')
    const today = todayISO()
    const S = { routines: [{ id: 'r1', name: 'Góra', ex: [] }], week: {}, dayPlan: {},
      queue: { ids: ['r1'], since: Date.now() - 86400000, startsOn: today, label: 'Tydzień 1' },
      workouts: [{ id: 'w1', rid: 'r1', routineId: 'r1', name: 'Góra', d: today, start: Date.now() - 3600000, end: Date.now() - 1800000, entries: [] }] }
    const row = mount(<QueueRow S={S} today={today} onStart={() => {}} />)
    expect(row.textContent).toContain('Tydzień 1')
    expect(row.textContent).toMatch(/Week complete|Tydzień ukończony/)   // the finished week's line (Polish once the pack has the new key)
    expect(row.textContent).not.toMatch(AI_WORDS)
    expect(row.textContent).not.toMatch(/trener|coach/i)
    for (const [title, desc] of Object.values(presetCopy())) expect(title + ' ' + desc).not.toMatch(/Trener|Coach/)
    expect(MODULES.filter(m => moduleBuilt(m.id)).map(m => m.id)).not.toContain('coach')
  })

  it('the integrations directory has no AI card and no "AI & API" group', async () => {
    const { directory } = await import('../lib/integrations.js')
    const dir = directory({ user: { id: 'u' }, calendarOn: true, mod: () => true, offered: [], health: null, platform: null, coach: true, coachMode: 'byok' })
    expect(dir.map(c => c.id)).not.toContain('ai')
    expect(JSON.stringify(dir)).not.toMatch(/Coach|MCP|Claude/)
  })

  it('#/coach…, #/assistants and #/connect are no routes without the build flags, so they land on Home', () => {
    const app = readFileSync('src/App.jsx', 'utf8')
    const routes = app.split('\n').filter(l => /<Route path="\/(coach|assistants|connect)/.test(l))
    expect(routes.length).toBe(6)
    for (const l of routes) expect(l.trim(), l).toMatch(/^\{(isOn\(S, 'coach'\)|AI_BUILT|\(AI_BUILT \|\| INTEGRATIONS_FULL\)) && <Route /)
    expect(app).toContain('<Route path="*" element={<Navigate to="/home" replace />} />')
  })
})
