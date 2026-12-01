// @vitest-environment happy-dom
// kl30.7 (owner's report, group training): the weight and reps are fields - typed on the number
// keyboard (a Polish comma too), not only − / +.
import React, { act } from 'react'
import { describe, expect, it, beforeEach } from 'vitest'
import { createRoot } from 'react-dom/client'
import { Stepper } from './GroupWorkout.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let host, root
beforeEach(() => { document.body.innerHTML = ''; host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host) })
const type = (input, v) => act(() => {
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  set.call(input, v); input.dispatchEvent(new window.Event('input', { bubbles: true }))
})

describe('group training: weight and reps typed', () => {
  it('the weight is a decimal field; 62,5 typed is 62.5; − / + still step', () => {
    let v = 60
    const draw = () => act(() => root.render(<Stepper label="Seria 1: Ciężar" value={v} step={2.5} unit="kg" onSet={x => { v = x; draw() }} />))
    draw()
    const input = host.querySelector('input[aria-label="Seria 1: Ciężar"]')
    expect(input).not.toBeNull()
    expect(input.getAttribute('inputmode')).toBe('decimal')
    expect(input.readOnly).toBe(false)
    type(input, '62,5')
    expect(v).toBe(62.5)
    act(() => host.querySelector('button[aria-label$="more"], button[aria-label$="więcej"]')?.click() ?? host.querySelectorAll('button')[1].click())
    expect(v).toBe(65)
  })
  it('reps: a whole-number field; cleared is empty, not 0', () => {
    let v = 8
    const draw = () => act(() => root.render(<Stepper label="Seria 1: Powt." value={v} step={1} decimal={false} onSet={x => { v = x; draw() }} />))
    draw()
    const input = host.querySelector('input[aria-label="Seria 1: Powt."]')
    expect(input.getAttribute('inputmode')).toBe('numeric')
    type(input, '12')
    expect(v).toBe(12)
    type(input, '')
    expect(v).toBe(null)
  })
})
