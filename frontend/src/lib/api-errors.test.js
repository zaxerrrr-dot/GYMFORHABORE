// Habcore Gym (kl22): the server's refusals in the app's language (lib/api-errors.js).
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./i18n-core.js', () => ({ t: (s, ...args) => 'PL[' + args.reduce((v, a, i) => v.replaceAll('{' + i + '}', a), s) + ']' }))
const { apiErrorText, KNOWN_API_ERRORS } = await import('./api-errors.js')
const pl = (await import('../locales/pl.js')).default

const apiDir = join(dirname(fileURLToPath(import.meta.url)), '../../../api')
const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'test') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (name.endsWith('.js')) out.push(readFileSync(p, 'utf8'))
  }
  return out
}
const api = walk(apiDir).join('\n')

describe('apiErrorText', () => {
  it('translates a known refusal and leaves everything else as it came', () => {
    expect(apiErrorText('not signed in')).toBe('PL[not signed in]')
    expect(apiErrorText('this link has expired')).toBe('PL[this link has expired]')
    expect(apiErrorText('some new refusal nobody listed')).toBe('some new refusal nobody listed')
    expect(apiErrorText('')).toBe('')
    expect(apiErrorText(undefined)).toBe(undefined)
  })
  it('reads the number out of a sentence that has one', () => {
    expect(apiErrorText('the password needs at least 8 characters')).toBe('PL[the password needs at least 8 characters]')
    expect(apiErrorText('the password can have at most 128 characters')).toBe('PL[the password can have at most 128 characters]')
    expect(apiErrorText('a profile can have at most 10 passkeys')).toBe('PL[a profile can have at most 10 passkeys]')
    expect(apiErrorText('a group has 2-6 people')).toBe('PL[a group has 2-6 people]')
  })
  it('lists only sentences the server really says', () => {
    expect(KNOWN_API_ERRORS.length).toBeGreaterThan(100)
    const gone = KNOWN_API_ERRORS.filter(k => !api.includes("'" + k.replace(/'/g, "\\'") + "'"))
    expect(gone).toEqual([])
  })
  it('has Polish for every one of them', () => {
    const templates = ['the password needs at least {0} characters', 'the password can have at most {0} characters', 'a profile can have at most {0} passkeys', 'a group has {0}-{1} people']
    expect([...KNOWN_API_ERRORS, ...templates].filter(k => typeof pl[k] !== 'string' || !pl[k].trim())).toEqual([])
  })
})
