// @vitest-environment happy-dom
// Habcore Gym (kl25): the chart - a line with readings, bars with per-set numbers only, nothing without.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import HeartChart from './HeartChart.jsx'

const T0 = Date.UTC(2026, 10, 29, 17, 0, 0)
const sets = [{ w: 60, r: 8, done: true, at: T0 + 60e3, hr: { avg: 104, max: 107 } }, { w: 60, r: 8, done: true, at: T0 + 180e3, hr: { avg: 110, max: 121 } }]
const W = extra => ({ id: 'w', d: '2026-11-29', start: T0, end: T0 + 300e3, entries: [{ id: '0025', sets }], ...extra })

let host, root
const render = el => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); act(() => root.render(el)); const q = id => host.querySelector(`[data-testid="${id}"]`); return { container: host, getByTestId: q } }
afterEach(() => { act(() => root?.unmount()); host?.remove() })
void React
describe('HeartChart', () => {
  it('nothing without any heart rate', () => {
    const { container } = render(<HeartChart w={{ ...W(), entries: [{ id: '0025', sets: [{ w: 60, r: 8, done: true }] }] }} S={{}} />)
    expect(container.innerHTML).toBe('')
  })
  it('bars per set, with the note about the watch', () => {
    const { getByTestId } = render(<HeartChart w={W()} S={{}} />)
    expect(getByTestId('heart-chart').dataset.kind).toBe('bars')
    expect(getByTestId('heart-chart').querySelectorAll('.hc-bar').length).toBe(2)
  })
  it('a line with readings, zones with an age, a tap shows the value', () => {
    const v = []; for (let i = 0; i < 60; i++) v.push(100 + i)
    const { getByTestId, container } = render(<HeartChart w={W({ hrs: { t0: T0, step: 5000, v } })} S={{ birthDate: '1996-01-01' }} />)
    expect(getByTestId('heart-chart').dataset.kind).toBe('line')
    expect(container.querySelector('.hc-line').getAttribute('d')).toMatch(/^M/)
    expect(container.querySelectorAll('.hc-set').length).toBe(2)
    const svg = container.querySelector('.hc-svg')
    svg.getBoundingClientRect = () => ({ left: 0, width: 340, top: 0, height: 150 })
    act(() => { svg.dispatchEvent(new (globalThis.PointerEvent || MouseEvent)('pointerdown', { bubbles: true, clientX: 330 })) })
    expect(getByTestId('heart-tip').textContent).toMatch(/^15[89] bpm · /)
  })
})
