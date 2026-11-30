// @vitest-environment happy-dom
// Habcore Gym (kl30): the picker's "Ulubione" (the stars + every exercise done before, with how
// often and when last) and "Ulubione trenerów" (the gym's shared list, trainers only: most used /
// latest, take one out, add one by hand from the detail sheet).
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'

const calls = []
let serverItems = []
vi.mock('./lib/api.js', async orig => {
  const real = await orig()
  return {
    ...real,
    api: vi.fn(async (path, opts) => {
      calls.push([path, opts?.method || 'GET', opts?.body ? JSON.parse(opts.body) : null])
      if (path === '/api/gymv2/trainer-favs' && (!opts || !opts.method)) return { items: serverItems }
      if (path === '/api/gymv2/trainer-favs') {
        const b = JSON.parse(opts.body)
        serverItems = b.on ? [...serverItems.filter(x => x.id !== b.id), { id: b.id, n: 0, last: Date.now(), pin: true }] : serverItems.filter(x => x.id !== b.id)
        return { ok: true, items: serverItems }
      }
      throw new Error('unexpected ' + path)
    })
  }
})

const { EXDB } = await import('./lib/exercises.js')
const { DEF, useStore } = await import('./store/useStore.js')
const { useUI } = await import('./store/useUI.js')
const { exercisePicker, exerciseDetailSheet } = await import('./sheets.jsx')
const { useTrainerFavs } = await import('./lib/trainer-favs.js')
const { historyOf, favouritesWithHistory } = await import('./lib/favourites.js')

const mounted = []
function renderTop() {
  const sheet = useUI.getState().sheets.at(-1)
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  act(() => root.render(sheet.render(() => useUI.getState().closeSheet(sheet.id))))
  return host
}
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
const rowIds = host => [...host.querySelectorAll('.item[data-ex]')].map(el => el.getAttribute('data-ex'))
const chip = (host, id) => host.querySelector(`[data-testid="${id}"]`)
const [A, B, C, D] = EXDB.slice(0, 4)
const W = (id, d, ids) => ({ id, d, start: Date.parse(d + 'T10:00:00'), entries: ids.map(x => ({ id: x, sets: [] })) })
const trainerCfg = { gymv2: { on: true, role: 'trainer', acting: true } }

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  calls.length = 0
  serverItems = []
  useTrainerFavs.setState({ items: null, at: 0, error: null })
  useUI.setState({ sheets: [], toastMsg: '' })
  const S = structuredClone(DEF)
  S.workouts = [W('w1', '2026-11-01', [A.id, B.id]), W('w2', '2026-11-20', [B.id]), W('w3', '2026-11-25', [B.id, C.id])]
  S.favEx = [D.id]
  useStore.setState({ S, user: null, config: null })
  document.body.innerHTML = ''
})
afterEach(() => { act(() => { mounted.splice(0).forEach(root => root.unmount()) }) })

describe('history', () => {
  it('counts each exercise once per workout, with its latest day', () => {
    const h = historyOf(useStore.getState().S)
    expect(h[B.id]).toEqual({ n: 3, last: '2026-11-25' })
    expect(h[A.id]).toEqual({ n: 1, last: '2026-11-01' })
    const idx = new Map(EXDB.map(e => [e.id, e]))
    expect(favouritesWithHistory(useStore.getState().S, id => idx.get(id), h).map(e => e.id)).toEqual([D.id, B.id, C.id, A.id])
  })
})

describe('picker: Ulubione', () => {
  it('a client sees the stars first, then what they did, most often first, with count and last day; no trainers’ tab', async () => {
    exercisePicker(() => {})
    const host = renderTop()
    await flush()
    expect(chip(host, 'chip-tfav')).toBeNull()
    expect(chip(host, 'chip-fav').textContent).toContain('(4)')
    act(() => chip(host, 'chip-fav').click())
    expect(rowIds(host)).toEqual([D.id, B.id, C.id, A.id])
    const meta = [...host.querySelectorAll('[data-testid="pick-meta"]')].map(e => e.textContent)
    expect(meta[0]).toMatch(/^3× · last /)
    expect(calls.length).toBe(0)
  })

  it('a group member’s own history when the picker is for them (forState)', async () => {
    exercisePicker(() => {}, { forState: { workouts: [W('x', '2026-11-29', [C.id])], favEx: [] } })
    const host = renderTop()
    act(() => chip(host, 'chip-fav').click())
    expect(rowIds(host)).toEqual([C.id])
  })
})

describe('picker: Ulubione trenerów', () => {
  it('a trainer sees the tab beside Ulubione, most used or latest first, and can take one out', async () => {
    serverItems = [{ id: A.id, n: 2, last: 1000 }, { id: C.id, n: 5, last: 500 }, { id: B.id, n: 1, last: 3000 }]
    useStore.setState({ config: trainerCfg })
    exercisePicker(() => {})
    const host = renderTop()
    await flush()
    const t = chip(host, 'chip-tfav')
    expect(t.textContent).toContain('Trainers’ favourites (3)')
    // Next to each other: Ulubione, then Ulubione trenerów, then All.
    const chips = [...t.parentElement.querySelectorAll('button')].map(b => b.getAttribute('data-testid') || b.textContent)
    expect(chips.indexOf('chip-fav')).toBe(chips.indexOf('chip-tfav') - 1)
    act(() => t.click())
    await flush()
    expect(rowIds(host)).toEqual([C.id, A.id, B.id])
    expect(host.textContent).toContain('Only trainers see this list.')
    act(() => chip(host, 'tfav-recent').click())
    expect(rowIds(host)).toEqual([B.id, A.id, C.id])
    // Take one out.
    const row = host.querySelector(`.item[data-ex="${A.id}"] [data-testid="tfav-remove"]`)
    await act(async () => { row.click() })
    await flush()
    expect(calls.some(c => c[1] === 'POST' && c[2].id === A.id && c[2].on === false)).toBe(true)
    expect(rowIds(host)).toEqual([B.id, C.id])
    expect(useUI.getState().toastMsg).toMatch(/30 days/)
  })

  it('empty: says how it fills', async () => {
    useStore.setState({ config: { gymv2: { on: true, role: 'admin' } } })
    exercisePicker(() => {})
    const host = renderTop()
    await flush()
    act(() => chip(host, 'chip-tfav').click())
    await flush()
    expect(chip(host, 'tfav-empty').textContent).toMatch(/Every exercise a trainer gives a client/)
  })

  it('the detail sheet’s button adds by hand (trainers only)', async () => {
    exerciseDetailSheet(A)
    let host = renderTop()
    expect(host.querySelector('[data-testid="tfav-btn"]')).toBeNull()
    act(() => { mounted.splice(0).forEach(r => r.unmount()) })
    useUI.setState({ sheets: [] })
    useStore.setState({ config: trainerCfg })
    exerciseDetailSheet(A)
    host = renderTop()
    await flush()
    const b = host.querySelector('[data-testid="tfav-btn"]')
    expect(b.getAttribute('aria-pressed')).toBe('false')
    await act(async () => { b.click() })
    await flush()
    expect(calls.some(c => c[1] === 'POST' && c[2].id === A.id && c[2].on === true)).toBe(true)
    expect(useUI.getState().toastMsg).toBe('Added to trainers’ favourites')
    expect(host.querySelector('[data-testid="tfav-btn"]').getAttribute('aria-pressed')).toBe('true')
  })
})

describe('picker: the last filter comes back (kl30.3)', () => {
  it('opens on Ulubione trenerów after it was chosen, and on All when the trainers’ tab is not there', async () => {
    localStorage.clear()
    serverItems = [{ id: A.id, n: 1, last: 1 }]
    useStore.setState({ config: trainerCfg })
    exercisePicker(() => {})
    let host = renderTop()
    await flush()
    act(() => chip(host, 'chip-tfav').click())
    act(() => { mounted.splice(0).forEach(r => r.unmount()) }); useUI.setState({ sheets: [] })
    exercisePicker(() => {})
    host = renderTop()
    await flush()
    expect(chip(host, 'chip-tfav').className).toContain(' on')
    // A client (no trainers' tab): All.
    act(() => { mounted.splice(0).forEach(r => r.unmount()) }); useUI.setState({ sheets: [] })
    useStore.setState({ config: null })
    exercisePicker(() => {})
    host = renderTop()
    expect([...host.querySelectorAll('.chips button.on')].map(b => b.textContent)).toContain('All')
  })
})
