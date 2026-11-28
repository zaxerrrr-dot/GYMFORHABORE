// @vitest-environment happy-dom
/* Habcore Gym (kl20): the Community's screens (components/Social.jsx, views/Social.jsx) against a fake
   server (lib/api.js mocked): nothing is shown before the consent and joining needs the tick; the wall
   pages and switches between everyone and the followed; a like; the owner of a workout deletes any
   comment under it while a third person cannot; a blocked or locked profile; a workout's visibility is
   written on the workout itself; the way in from Home only for people of the gym. */
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const calls = []
let server = {}
vi.mock('../lib/api.js', async orig => ({
  ...(await orig()),
  api: vi.fn(async (path, opts) => {
    const body = opts?.body ? JSON.parse(opts.body) : null
    calls.push({ path, body })
    const key = (opts?.method || 'GET') + ' ' + path.split('?')[0]
    const h = server[key]
    if (!h) throw Object.assign(new Error('no route ' + key), { status: 404, code: 'no-route' })
    return h(body, new URLSearchParams(path.split('?')[1] || ''))
  }),
  apiBlob: vi.fn(async () => new Blob(['x'])),
}))

const { DEF, useStore } = await import('../store/useStore.js')
const { useUI } = await import('../store/useUI.js')
const { setCachedMe } = await import('../lib/social.js')
const { ConsentScreen, SocialHomeCard, workoutSheet, profileSheet } = await import('./Social.jsx')
const { WorkoutVisibility } = await import('./WorkoutVisibility.jsx')
const { default: Social } = await import('../views/Social.jsx')

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mounted = []
const mount = el => { const host = document.createElement('div'); document.body.appendChild(host); const r = createRoot(host); mounted.push(r); act(() => r.render(<MemoryRouter>{el}</MemoryRouter>)); return host }
const top = () => { const s = useUI.getState().sheets.at(-1); return mount(s.render(() => useUI.getState().closeSheet(s.id))) }
const flush = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve() })
const q = (host, id) => host.querySelector(`[data-testid=${id}]`)
const qa = (host, id) => [...host.querySelectorAll(`[data-testid=${id}]`)]

const ANNA = { id: 'CL2', name: 'Anna' }, SYL = { id: 'CLI', name: 'Sylwester' }, TOM = { id: 'TR1', name: 'Tomasz', trainer: true }
const card = (o, wid, extra = {}) => ({ key: o.id + '|' + wid, o, at: Date.now() - 3600000, unit: 'kg', likes: 0, liked: false, comments: 0,
  w: { id: wid, d: '2026-11-27', start: 1, end: 2, name: 'Push ' + wid, entries: [{ id: '0025', sets: [{ w: 80, r: 8, done: true }] }], prs: ['0025'] },
  facts: { ms: 3600000, vol: 640, sets: 1, reps: 8, exercises: 1, prs: 1 }, ...extra })
const ME = { joined: true, me: SYL, consent: { v: 1, at: Date.UTC(2026, 10, 28) }, settings: { vis: 'all', show: { workouts: true, volume: true, records: true, streak: true, body: false }, def: 'gym', defLog: [{ at: 1000, def: 'gym' }] }, suspended: false, staff: false, unseen: 2, followers: 1, followingCount: 0, people: 3, reports: 0 }
const NOT_JOINED = { joined: false, consent: { v: 1, hash: 'h1', pl: 'Zgoda PL', en: 'The consent text' }, people: 3, staff: false }
const signIn = (role = 'member', extra = {}) => useStore.setState({ user: { id: 'CLI', name: 'Sylwester', ...extra }, config: { gymv2: { on: true, role, social: true } }, S: { ...structuredClone(DEF), unit: 'kg' } })

beforeEach(() => { calls.length = 0; server = {}; setCachedMe(null); useUI.setState({ sheets: [] }); signIn() })
afterEach(() => { act(() => mounted.splice(0).forEach(r => r.unmount())); document.body.innerHTML = '' })

describe('the Community (kl20)', () => {
  it('before the consent the page shows only the consent; joining needs the tick and sends the chosen scope', async () => {
    let joined = false
    server['GET /api/social/me'] = () => (joined ? ME : NOT_JOINED)
    server['POST /api/social/consent'] = () => { joined = true; return { ok: true } }
    server['GET /api/social/wall'] = () => ({ cards: [], next: null, names: {}, total: 0 })
    const page = mount(<Social />)
    await flush()
    expect(q(page, 'soc-consent')).toBeTruthy()
    expect(q(page, 'soc-consent-text').textContent).toBe('The consent text')
    expect(q(page, 'soc-wall')).toBeNull()
    expect(calls.some(c => c.path.startsWith('/api/social/wall'))).toBe(false)
    const join = q(page, 'soc-join')
    expect(join.disabled).toBe(true)
    act(() => q(page, 'soc-scope-all').click())
    act(() => page.querySelector('[role=checkbox]').click())
    expect(join.disabled).toBe(false)
    await act(async () => { join.click() })
    await flush()
    expect(calls.find(c => c.path === '/api/social/consent').body).toMatchObject({ hash: 'h1', agree: true, scope: 'all' })
    expect(q(page, 'soc-page')).toBeTruthy()
    expect(q(page, 'soc-consent')).toBeNull()
  })

  it('the wall: cards with the author, the numbers and records; pages; everyone / followed; a like', async () => {
    server['GET /api/social/me'] = () => ME
    server['GET /api/social/wall'] = (b, p) => (p.get('scope') === 'following' ? { cards: [card(TOM, 't1')], next: null, names: {} }
      : p.get('before') ? { cards: [card(ANNA, 'a2'), card(ANNA, 'a3')], next: null, names: {} }
        : { cards: [card(ANNA, 'a1', { likes: 2, comments: 1 }), card(ANNA, 'a2')], next: 'cur', names: {} })
    server['POST /api/social/like'] = b => ({ ok: true, likes: 3, liked: b.on })
    const page = mount(<Social />)
    await flush()
    let cards = qa(page, 'soc-card')
    expect(cards.map(c => c.dataset.key)).toEqual(['CL2|a1', 'CL2|a2'])
    expect(cards[0].textContent).toMatch(/Anna/)
    expect(cards[0].textContent).toMatch(/Push a1/)
    expect(cards[0].textContent).toMatch(/640 kg/)
    expect(cards[0].textContent).toMatch(/1 PR/)
    expect(q(cards[0], 'soc-likes').textContent).toBe('2 likes')
    expect(q(cards[0], 'soc-comments').textContent).toBe('1 comment')
    await act(async () => { q(page, 'soc-more').click() })
    await flush()
    expect(qa(page, 'soc-card').map(c => c.dataset.key)).toEqual(['CL2|a1', 'CL2|a2', 'CL2|a3'])
    expect(q(page, 'soc-more')).toBeNull()
    await act(async () => { q(qa(page, 'soc-card')[0], 'soc-like').click() })
    await flush()
    expect(calls.find(c => c.path === '/api/social/like').body).toEqual({ id: 'CL2', wid: 'a1', on: true })
    expect(q(qa(page, 'soc-card')[0], 'soc-likes').textContent).toBe('3 likes')
    expect(q(qa(page, 'soc-card')[0], 'soc-like').getAttribute('aria-pressed')).toBe('true')
    await act(async () => { q(page, 'soc-scope-following').click() })
    await flush()
    cards = qa(page, 'soc-card')
    expect(cards.map(c => c.dataset.key)).toEqual(['TR1|t1'])
    expect(cards[0].textContent).toMatch(/Tomasz\s*Trainer/)
  })

  it('under my workout I delete anybody\'s comment; under somebody else\'s only my own; any can be reported', async () => {
    const thread = mine => [
      { id: 'c1', by: ANNA, text: 'Brawo!', at: Date.now() - 60000, mine: false, canDelete: mine },
      { id: 'c2', by: SYL, text: 'Dzięki', at: Date.now() - 30000, re: 'c1', mine: true, canDelete: true },
    ]
    let comments = thread(true)
    server['GET /api/social/workout'] = (b, p) => ({ card: card(p.get('id') === 'CLI' ? SYL : ANNA, p.get('wid'), p.get('id') === 'CLI' ? { mine: true } : {}), comments, names: {}, canComment: true })
    server['POST /api/social/comment/delete'] = b => { comments = comments.filter(c => c.id !== b.cid); return { ok: true } }
    server['POST /api/social/comment'] = b => { comments = [...comments, { id: 'c9', by: SYL, text: b.text, at: Date.now(), mine: true, canDelete: true }]; return { ok: true } }
    workoutSheet('CLI', 'w1')
    let sheet = top()
    await flush()
    let rows = qa(sheet, 'soc-comment')
    expect(rows.length).toBe(2)
    expect(rows[1].textContent).toMatch(/In reply to Anna/)
    expect(rows.map(r => !!q(r, 'soc-comment-del'))).toEqual([true, true])
    expect(rows.map(r => !!q(r, 'soc-comment-report'))).toEqual([true, false])
    act(() => q(rows[0], 'soc-comment-del').click())
    const confirm = top()
    await act(async () => { confirm.querySelector('.btn.danger').click() })
    await flush()
    expect(calls.find(c => c.path === '/api/social/comment/delete').body).toEqual({ cid: 'c1' })
    expect(qa(sheet, 'soc-comment').length).toBe(1)
    // Writing one: the box, the button, the thread again.
    const box = q(sheet, 'soc-comment-box')
    const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
    act(() => { set.call(box, 'Jutro znowu'); box.dispatchEvent(new Event('input', { bubbles: true })) })
    await act(async () => { q(sheet, 'soc-comment-send').click() })
    await flush()
    expect(calls.find(c => c.path === '/api/social/comment').body).toEqual({ id: 'CLI', wid: 'w1', text: 'Jutro znowu' })
    expect(qa(sheet, 'soc-comment').length).toBe(2)
    // Somebody else's workout: Anna's comment has no Delete for me.
    useUI.setState({ sheets: [] })
    comments = thread(false)
    workoutSheet('CL2', 'a1')
    sheet = top()
    await flush()
    rows = qa(sheet, 'soc-comment')
    expect(rows.map(r => !!q(r, 'soc-comment-del'))).toEqual([false, true])
  })

  it('a profile: numbers, follow, block and report; a locked one shows only the name', async () => {
    let following = false
    server['GET /api/social/profile'] = () => ({ who: ANNA, since: '2026-10-01', followers: following ? 1 : 0, followingCount: 2, following, followsMe: true, me: false, blocked: false,
      stats: { workouts: 12, month: 5, volume: 43210, streak: 3, best: 6, fav: [{ id: '0025', n: 9 }], records: [{ id: '0025', w: 80, r: 8, d: '2026-11-20' }], unit: 'kg' }, cards: [card(ANNA, 'a1')], next: null, names: {} })
    server['POST /api/social/follow'] = b => { following = b.on; return { ok: true, following, followers: following ? 1 : 0 } }
    server['POST /api/social/block'] = () => ({ ok: true, blocked: true })
    profileSheet('CL2')
    let sheet = top()
    await flush()
    expect(sheet.textContent).toMatch(/Anna/)
    expect(sheet.textContent).toMatch(/Workouts this month\s*5/)
    expect(sheet.textContent).toMatch(/43[\s,.  ]?210 kg/)
    expect(sheet.textContent).toMatch(/3 weeks/)
    expect(sheet.textContent).toMatch(/Follows you/)
    expect(sheet.textContent).not.toMatch(/Body weight/)
    expect(q(sheet, 'soc-prof-follow').textContent).toBe('Follow')
    await act(async () => { q(sheet, 'soc-prof-follow').click() })
    await flush()
    expect(calls.find(c => c.path === '/api/social/follow').body).toEqual({ id: 'CL2', on: true })
    expect(q(sheet, 'soc-prof-follow').textContent).toBe('Following')
    expect(q(sheet, 'soc-prof-report')).toBeTruthy()
    act(() => q(sheet, 'soc-block').click())
    const confirm = top()
    await act(async () => { confirm.querySelector('.btn.danger').click() })
    await flush()
    expect(calls.find(c => c.path === '/api/social/block').body).toEqual({ id: 'CL2', on: true })
    useUI.setState({ sheets: [] })
    server['GET /api/social/profile'] = () => ({ who: TOM, since: '2026-10-01', followers: 4, followingCount: 1, following: false, followsMe: false, me: false, blocked: false, locked: true })
    profileSheet('TR1')
    sheet = top()
    await flush()
    expect(q(sheet, 'soc-locked')).toBeTruthy()
    expect(qa(sheet, 'soc-card').length).toBe(0)
  })

  it('a workout\'s visibility: shown only to someone who joined, written on the workout', async () => {
    server['GET /api/social/me'] = () => NOT_JOINED
    const seen = []
    let page = mount(<WorkoutVisibility w={{ id: 'w1', end: 5000 }} onSet={v => seen.push(v)} />)
    await flush()
    expect(q(page, 'soc-vis')).toBeNull()
    setCachedMe(null)
    server['GET /api/social/me'] = () => ME
    page = mount(<WorkoutVisibility w={{ id: 'w1', end: 5000 }} onSet={v => seen.push(v)} />)
    await flush()
    const on = () => [...q(page, 'soc-vis').querySelectorAll('button')].find(b => b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true' || b.className.split(' ').includes('on'))
    expect(on().textContent).toBe('Public in the gym')   // the default in force when it ended
    const priv = [...q(page, 'soc-vis').querySelectorAll('button')].find(b => b.textContent === 'Only me and my trainer')
    act(() => priv.click())
    expect(seen).toEqual(['me'])
    const older = mount(<WorkoutVisibility w={{ id: 'w0', end: 500 }} onSet={() => {}} />)
    await flush()
    const cur = [...q(older, 'soc-vis').querySelectorAll('button')].find(b => b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true' || b.className.split(' ').includes('on'))
    expect(cur.textContent).toBe('Only me and my trainer')   // from before the consent: private
  })

  it('the way in from Home: for people of the gym, never while leading a client', async () => {
    server['GET /api/social/me'] = () => ME
    let page = mount(<SocialHomeCard onOpen={() => {}} />)
    await flush()
    expect(q(page, 'home-social').textContent).toMatch(/2 new notifications/)
    signIn('none')
    page = mount(<SocialHomeCard onOpen={() => {}} />)
    expect(q(page, 'home-social')).toBeNull()
    signIn('member', { acting: { by: { id: 'TR1', name: 'Tomasz' } } })
    page = mount(<SocialHomeCard onOpen={() => {}} />)
    expect(q(page, 'home-social')).toBeNull()
    const whole = mount(<Social />)
    expect(whole.textContent).toMatch(/not available while you lead a client/)
  })

  it('the consent screen says what is never shown', () => {
    const page = mount(<ConsentScreen me={NOT_JOINED} onJoined={() => {}} />)
    expect(page.textContent).toMatch(/Never shown: your notes with your trainer, photos, heart rate/)
    expect(page.textContent).toMatch(/3 people have joined already/)
  })
})
