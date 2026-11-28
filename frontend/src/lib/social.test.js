import { describe, it, expect } from 'vitest'
import { socialOn, joinCards, withLike, threadOf, visibilityOf, timeAgo, activityText, socialError } from './social.js'

describe('the Community helpers (kl20)', () => {
  it('is open only to people of the gym, and never while a trainer leads a client', () => {
    const cfg = role => ({ gymv2: { on: true, role, social: true } })
    expect(socialOn(cfg('member'), { id: 'a' })).toBe(true)
    expect(socialOn(cfg('trainer'), { id: 'a' })).toBe(true)
    expect(socialOn(cfg('admin'), { id: 'a' })).toBe(true)
    expect(socialOn(cfg('none'), { id: 'a' })).toBe(false)
    expect(socialOn(cfg('member'), null)).toBe(false)
    expect(socialOn({ gymv2: { on: true, role: 'member' } }, { id: 'a' })).toBe(false)
    expect(socialOn({ gymv2: { on: true, role: 'member', social: true, acting: true } }, { id: 'a' })).toBe(false)
    expect(socialOn(cfg('member'), { id: 'a', acting: { by: { id: 't' } } })).toBe(false)
  })
  it('joins pages without a card twice and changes one like', () => {
    const a = [{ key: 'u|1', likes: 0 }, { key: 'u|2', likes: 0 }]
    const all = joinCards(a, [{ key: 'u|2' }, { key: 'u|3' }])
    expect(all.map(c => c.key)).toEqual(['u|1', 'u|2', 'u|3'])
    expect(withLike(all, 'u|2', { likes: 4, liked: true })[1]).toEqual({ key: 'u|2', likes: 4, liked: true })
  })
  it('threads replies onto the comment they answer', () => {
    const th = threadOf([{ id: 'a', text: 'x' }, { id: 'b', re: 'a' }, { id: 'c', re: 'gone' }])
    expect(th[1].parent.id).toBe('a')
    expect(th[2].parent).toBe(null)
  })
  it('a workout\'s own choice wins over the default', () => {
    const log = [{ at: 100, def: 'gym' }, { at: 200, def: 'me' }]
    expect(visibilityOf({ vis: 'me', end: 150 }, log)).toBe('me')
    expect(visibilityOf({ vis: 'gym', end: 50 }, log)).toBe('gym')
    expect(visibilityOf({ end: 150 }, log)).toBe('gym')
    expect(visibilityOf({ end: 50 }, log)).toBe('me')
    expect(visibilityOf({ end: 250 }, log)).toBe('me')
    expect(visibilityOf({ vis: 'everyone', end: 150 })).toBe('me')
  })
  it('says when, who and what went wrong', () => {
    const now = Date.UTC(2026, 10, 28, 12)
    expect(timeAgo(now - 20000, now)).toBe('just now')
    expect(timeAgo(now - 5 * 60000, now)).toMatch(/5/)
    expect(timeAgo(now - 3 * 3600000, now)).toMatch(/3/)
    expect(timeAgo(now - 40 * 86400000, now)).toMatch(/19|Oct|paź/)
    expect(activityText({ t: 'like', from: { name: 'Anna' }, wname: 'Push' })).toContain('Anna')
    expect(activityText({ t: 'follow', from: { name: 'Anna' } })).toContain('follows you')
    expect(socialError({ code: 'bad-words' })).toMatch(/friendly/)
    expect(socialError({})).toMatch(/went wrong/)
  })
})
