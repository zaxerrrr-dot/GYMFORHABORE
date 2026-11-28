// @vitest-environment happy-dom
/* Habcore Gym (kl13): the body module page (views/Body.jsx) on the real store. */
import { pickDate } from '../components/DateField.test-util.js'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import Body, { BodyMeasurementForm, BodyProfileForm } from './Body.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const mounted = []
const mount = el => { const host = document.createElement('div'); document.body.appendChild(host); const r = createRoot(host); mounted.push(r); act(() => r.render(<MemoryRouter>{el}</MemoryRouter>)); return host }
const setS = patch => useStore.setState(s => ({ S: { ...structuredClone(DEF), unit: 'kg', ...patch } }))
beforeEach(() => { useUI.setState({ sheets: [] }); setS({}) })
afterEach(() => { act(() => mounted.splice(0).forEach(r => r.unmount())) })

describe('Body (kl13)', () => {
  it('asks for the profile first, and the profile form saves sex, date of birth and height', () => {
    const page = mount(<Body />)
    expect(page.querySelector('[data-body-need]')).toBeTruthy()
    const f = mount(<BodyProfileForm close={() => {}} />)
    act(() => [...f.querySelectorAll('button')].find(b => b.textContent === 'Female').click())
    const birth = f.querySelector('[data-testid=body-birth]')
    pickDate(birth, '1990-05-04')
    const h = f.querySelector('[data-testid=body-height] input, input[data-testid=body-height]')
    act(() => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(h, '168'); h.dispatchEvent(new Event('input', { bubbles: true })) })
    act(() => f.querySelector('[data-testid=body-profile-save]').click())
    expect(useStore.getState().S).toMatchObject({ sex: 'female', birthDate: '1990-05-04', birthYear: 1990, heightCm: 168 })
  })

  it('shows the latest reading with BMI, its category and the changes', () => {
    setS({ sex: 'male', birthDate: '1990-01-01', heightCm: 180, bodyweight: [{ d: '2026-11-01', w: 84 }, { d: '2026-11-20', w: 82 }], measurements: [{ d: '2026-11-20', t: 1, bodyFat: 18, body: { muscle: 38 }, src: 'scale', by: { id: 't', name: 'Tomek' } }] })
    const page = mount(<Body />)
    const latest = page.querySelector('[data-body-latest]')
    expect(latest.querySelector('[data-k=bmi] b').textContent).toBe('25.3')
    expect(latest.querySelector('.body-cat.is-over')).toBeTruthy()
    expect(latest.querySelector('[data-k=w]').textContent).toMatch(/−2 kg/)
    expect(page.querySelector('[data-body-row="2026-11-20"]').textContent).toMatch(/Tomek/)
    // kl17 (owner): the change since the previous weigh-in, coloured, and the actions in their own column
    const row = page.querySelector('[data-body-row="2026-11-20"]')
    expect(row.querySelector('[data-body-delta]').textContent).toBe('−2 kg')
    expect(row.querySelector('[data-body-delta]').classList.contains('down')).toBe(true)
    // kl22 (owner): without a goal the change is neutral, neither green nor red
    expect(row.querySelector('[data-body-delta]').dataset.bodyDelta).toBe('neutral')
    expect(row.querySelector('[data-body-delta]').classList.contains('good')).toBe(false)
    expect(row.querySelector('[data-body-delta]').classList.contains('bad')).toBe(false)
    expect(row.querySelectorAll('.body-row-acts .iconbtn')).toHaveLength(2)
    expect(page.querySelector('[data-body-row="2026-11-01"] [data-body-delta]')).toBeNull()
    // the chart switch is a segmented control, not loose chips
    expect(page.querySelector('.body-seg-wrap .seg')).toBeTruthy()
    expect(page.querySelector('.body-chips')).toBeNull()
  })

  it('kl22: the change is coloured by the goal: towards it good, away from it bad, hold neutral within 1 %', () => {
    const base = { sex: 'male', birthDate: '1990-01-01', heightCm: 180, bodyweight: [{ d: '2026-11-01', w: 84 }, { d: '2026-11-10', w: 82 }, { d: '2026-11-20', w: 82.5 }] }
    const tones = patch => { setS({ ...base, ...patch }); const page = mount(<Body />); return ['2026-11-10', '2026-11-20'].map(d => page.querySelector(`[data-body-row="${d}"] [data-body-delta]`).className.replace('body-delta ', '')) }
    expect(tones({})).toEqual(['down', 'up'])
    expect(tones({ weightGoal: 'lose' })).toEqual(['down good', 'up bad'])
    expect(tones({ weightGoal: 'gain' })).toEqual(['down bad', 'up good'])
    expect(tones({ weightGoal: 'hold' })).toEqual(['down bad', 'up'])
    // no goal picked: the target weight gives the direction, as on the weight cards
    expect(tones({ targetW: 78 })).toEqual(['down good', 'up bad'])
    // the picked goal wins over the target weight
    expect(tones({ targetW: 78, weightGoal: 'gain' })).toEqual(['down bad', 'up good'])
  })

  it('kl22: the profile form sets and clears the goal, also for a trainer leading the client', () => {
    setS({ sex: 'male', birthDate: '1990-01-01', heightCm: 180 })
    useStore.setState({ user: { id: 'c1', name: 'Klient', acting: { by: { id: 'tr1', name: 'Tomek' } } } })
    const pick = label => { const f = mount(<BodyProfileForm close={() => {}} />); act(() => [...f.querySelectorAll('[data-body-goal] button')].find(b => b.textContent === label).click()); act(() => f.querySelector('[data-testid=body-profile-save]').click()) }
    const f0 = mount(<BodyProfileForm close={() => {}} />)
    expect([...f0.querySelectorAll('[data-body-goal] button')].map(b => b.textContent)).toEqual(['Lose', 'Gain', 'Hold', 'None'])
    expect(f0.querySelector('[data-body-goal] button.on').textContent).toBe('None')
    pick('Lose')
    expect(useStore.getState().S.weightGoal).toBe('lose')
    expect(useStore.getState().S.edited.weightGoal).toBeGreaterThan(0)
    expect(mount(<Body />).querySelector('.body-prof').textContent).toMatch(/Goal: Lose/)
    pick('None')
    expect(useStore.getState().S.weightGoal).toBe(null)
    useStore.setState({ user: null })
  })

  it('under 18 says the adult ranges do not apply', () => {
    const y = new Date().getFullYear() - 15
    setS({ sex: 'female', birthDate: y + '-01-01', heightCm: 160, bodyweight: [{ d: '2026-11-20', w: 50 }] })
    expect(mount(<Body />).querySelector('[data-body-minor]')).toBeTruthy()
  })

  it('a trainer leading the client signs the entry', () => {
    setS({ sex: 'male', birthDate: '1990-01-01', heightCm: 180 })
    useStore.setState({ user: { id: 'c1', name: 'Klient', acting: { by: { id: 'tr1', name: 'Tomek' } } } })
    const f = mount(<BodyMeasurementForm close={() => {}} />)
    const w = f.querySelector('input[data-testid=body-w]')
    act(() => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(w, '81'); w.dispatchEvent(new Event('input', { bubbles: true })) })
    const fat = f.querySelector('input[data-testid=body-fat]')
    act(() => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(fat, '19'); fat.dispatchEvent(new Event('input', { bubbles: true })) })
    act(() => f.querySelector('[data-testid=body-save]').click())
    const S = useStore.getState().S
    expect(S.bodyweight.at(-1).w).toBe(81)
    expect(S.measurements.at(-1)).toMatchObject({ bodyFat: 19, by: { id: 'tr1', name: 'Tomek' } })
    useStore.setState({ user: null })
  })
})
