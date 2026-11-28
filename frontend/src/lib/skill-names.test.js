import { describe, it, expect, afterEach } from 'vitest'
import { SKILLS, SKILL_IDS, BRANCHES, nodeLabel, skillName, skillShort, branchName, skillOfExercise, withSkill, withoutSkill, withNote, withEarned, haveOf, provedNames } from './skill-tree.js'
import { SKILL_NAME, BRANCH_NAME } from './skill-names.js'
import { skillExercise } from './skill-ladder.js'
import { mergeStampedMap } from './sync-merge.js'
import { _setLangState } from './i18n-core.js'

const pl = () => _setLangState('pl', {}, {}, {})
afterEach(() => _setLangState('en', {}, {}, {}))

describe('Habcore Gym: the skill names (kl21)', () => {
  it('has a spelt-out English and a Polish name for every skill and branch, no Polish name twice', () => {
    for (const id of SKILL_IDS) {
      const e = SKILL_NAME[SKILLS[id].name]
      expect(e, id).toBeTruthy()
      expect(e[0].length, id).toBeGreaterThan(2)
      expect(e[1].length, id).toBeGreaterThan(2)
      // No chart shorthand left in the English shown.
      expect(e[0], id).not.toMatch(/\b(Adv|OA|OL|RTO|PL|HS|HeS|PU|SA|Str|Sup|Neg|MU|FL|BL|NC|HLR|T2B|2H|Int|Shld)\b/)
    }
    for (const b of BRANCHES) expect(BRANCH_NAME[b.name], b.name).toBeTruthy()
    const pls = SKILL_IDS.map(id => SKILL_NAME[SKILLS[id].name][1])
    expect(new Set(pls).size).toBe(pls.length)
  })

  it('shows "Polska nazwa (English Name)" in Polish, the English name elsewhere', () => {
    expect(skillName('tuck-front-lever')).toBe('Tuck Front Lever')
    expect(skillName('adv-tuck-pl')).toBe('Advanced Tuck Planche')
    pl()
    expect(skillName('tuck-front-lever')).toBe('Waga przodem w podkurczu (Tuck Front Lever)')
    expect(skillName('wall-handstand')).toBe('Stanie na rękach przy ścianie (Wall Handstand)')
    expect(skillShort('wall-handstand')).toBe('Stanie na rękach przy ścianie')
    // The same word in both: once.
    expect(branchName('Planche')).toBe('Planche')
    expect(branchName('Front Lever')).toBe('Waga przodem (Front Lever)')
    // A tree's node drops its branch's name.
    expect(nodeLabel('adv-tuck-skin-the-cat')).toBe('W zaaw. podkurczu')
    expect(nodeLabel('back-lever')).toBe('Waga tyłem')
    expect(nodeLabel('pull-up-negative')).toBe('Na drążku – faza negatywna')
  })

  it('names a branch-made exercise in the language it was made in, and still knows its skill', () => {
    pl()
    const ex = skillExercise('tuck-front-lever')
    expect(ex.n).toBe('Waga przodem w podkurczu (Tuck Front Lever)')
    expect(ex.hd).toBe(true)
    const S = { customEx: [{ id: 'c1', n: 'Waga przodem w podkurczu (Tuck Front Lever)' }, { id: 'c2', n: 'stanie na rękach przy ścianie' }, { id: 'c3', n: 'Wejście siłowe na drążek' }] }
    expect(skillOfExercise(S, 'c1')).toBe('tuck-front-lever')
    expect(skillOfExercise(S, 'c2')).toBe('wall-handstand')
    expect(skillOfExercise(S, 'c3')).toBe('muscle-up')
  })

  it('names the skills of a toast by their short form', () => {
    pl()
    expect(provedNames(['push-up'], { 'push-up': { day: '2026-11-01', t: 1 } })).toBe('Pompki')
  })
})

describe('Habcore Gym: a note on a skill (kl21)', () => {
  it('writes, keeps through a tick, a take-back and the log, and removes an empty one', () => {
    let m = withSkill({}, 'front-lever', 10, '2026-11-01')
    m = withNote(m, 'front-lever', '  depresja łopatek  ', 20)
    expect(m['front-lever']).toEqual({ at: '2026-11-01', note: 'depresja łopatek', _ts: 20 })
    // Ticking a later skill restamps the ones before it, the note stays.
    m = withSkill(m, 'fl-to-inverted', 30, '2026-11-05')
    expect(m['front-lever'].note).toBe('depresja łopatek')
    expect(m['front-lever'].at).toBe('2026-11-01')
    // Taken back: not had any more, the note kept for when it comes back.
    m = withoutSkill(m, 'front-lever', 40)
    expect(haveOf({ skills: m })['front-lever']).toBeUndefined()
    expect(m['front-lever'].note).toBe('depresja łopatek')
    m = withEarned(m, { 'front-lever': { day: '2026-11-09', t: 50 } }, 50)
    expect(m['front-lever']).toMatchObject({ at: '2026-11-09', note: 'depresja łopatek' })
    m = withNote(m, 'front-lever', '   ', 60)
    expect(m['front-lever'].note).toBeUndefined()
    expect(m['front-lever'].at).toBe('2026-11-09')
  })

  it('syncs on the skill stamp: the newer note wins', () => {
    const a = withNote(withSkill({}, 'plank', 10, '2026-11-01'), 'plank', 'phone', 30)
    const b = withNote(withSkill({}, 'plank', 10, '2026-11-01'), 'plank', 'laptop', 20)
    expect(mergeStampedMap(a, b)['plank'].note).toBe('phone')
    expect(mergeStampedMap(b, a)['plank'].note).toBe('phone')
  })
})
