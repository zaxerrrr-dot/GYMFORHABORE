/* "Trening z kumplem" (local patch 0025): lib/buddy-core.js (the buddy's workout follows the host's)
   and two copies of lib/buddy.js + lib/gym-live.js (the host's phone and the buddy's) on the server's
   real code (api/gymv2/live.js + buddy.js, in this process, files in a temp dir). Checked: joining
   in the middle, the host adding / moving / removing exercises and sets, the buddy's own numbers,
   a swap and a removal on the buddy's side kept, the host removing what the buddy swapped, offline
   and back, the end on both sides, two devices of the buddy making the same rows. */
import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { followHost, partnerEntry, doneSets } from './buddy-core.js'
import { createBuddyClient } from './buddy.js'
import { createLiveClient, ensureIds } from './gym-live.js'
import { createLive } from '../../../api/gymv2/live.js'
import { buddyRoutes } from '../../../api/gymv2/buddy.js'

const clone = v => JSON.parse(JSON.stringify(v))
const build = exId => ({ id: exId, target: { mode: 'reps' }, sets: [{ w: 50, r: 10, done: false }, { w: 50, r: 10, done: false }] })
const H0 = () => ({
  id: 'wh', name: 'Push A', entries: [
    { lid: 'eA', id: '0025', sets: [{ sid: 'a1', w: 80, r: 8 }, { sid: 'a2', w: 80, r: 8 }] },
    { lid: 'eB', id: '0030', sets: [{ sid: 'b1', w: 20, r: 12 }] },
  ],
})
const guest = () => ({ id: 'wg', entries: [], buddy: { id: 'b1', role: 'guest', known: [] } })
const apply = (A, H) => { const r = followHost(A, H, { build }); if (r) { A.entries = r.entries; A.buddy.known = r.known } return A }

describe('followHost', () => {
  it('builds the host exercises from the buddy\'s own numbers, one row per host row', () => {
    const A = apply(guest(), H0())
    expect(A.entries.map(e => [e.id, e.bud, e.sets.length])).toEqual([['0025', 'eA', 2], ['0030', 'eB', 1]])
    expect(A.entries[0].sets.map(s => [s.w, s.r, s.done, s.bs])).toEqual([[50, 10, false, 'a1'], [50, 10, false, 'a2']])
    expect(followHost(A, H0(), { build })).toBe(null)
  })
  it('takes new, moved and removed exercises and sets; never the host\'s numbers', () => {
    const A = apply(guest(), H0())
    A.entries[0].sets[0] = { ...A.entries[0].sets[0], w: 55, r: 9, done: true }
    const H = H0()
    H.entries[0].sets.push({ sid: 'a3', w: 85, r: 6 })
    H.entries[0].sets[0].w = 100
    H.entries.unshift({ lid: 'eC', id: '0040', sets: [{ sid: 'c1', w: 30, r: 10 }] })
    H.entries.splice(2, 1)        // eB gone
    apply(A, H)
    expect(A.entries.map(e => e.id)).toEqual(['0040', '0025'])
    expect(A.entries[1].sets.map(s => [s.w, s.r, !!s.done])).toEqual([[55, 9, true], [50, 10, false], [50, 10, false]])
    // reorder
    H.entries.reverse(); apply(A, H)
    expect(A.entries.map(e => e.id)).toEqual(['0025', '0040'])
  })
  it('keeps what the buddy removed removed, a swap in its place, own extras after their exercise', () => {
    const A = apply(guest(), H0())
    A.entries.splice(1, 1)                                         // drops eB
    A.entries[0] = { ...A.entries[0], id: '0099', budSwap: true }   // swaps eA for their own
    A.entries.push({ lid: 'own1', id: '0200', sets: [{ w: 10, r: 15, done: true }] })
    const H = H0(); H.entries[0].sets.push({ sid: 'a3', w: 80, r: 8 })
    apply(A, H)
    expect(A.entries.map(e => e.id)).toEqual(['0099', '0200'])
    expect(A.entries[0].sets.length).toBe(2, 'a swapped place takes no host rows')
    // The host removes what the buddy swapped: the buddy's version stays.
    H.entries.splice(0, 1); apply(A, H)
    expect(A.entries.map(e => [e.id, e.bud])).toEqual([['0099', undefined], ['0200', undefined]])
  })
  it('a set the buddy removed is not brought back; done work stays when the host removes it', () => {
    const A = apply(guest(), H0())
    A.entries[0].sets.splice(1, 1)
    A.entries[1].sets[0].done = true
    const H = H0(); H.entries[1].sets = []
    apply(A, H)
    expect(A.entries[0].sets.map(s => s.bs)).toEqual(['a1'])
    expect(A.entries[1].sets.length).toBe(1)
  })
  it('the host changing an exercise in place: rebuilt, unless the buddy did work in it', () => {
    const A = apply(guest(), H0())
    A.entries[1].sets[0].done = true
    const H = H0(); H.entries[0].id = '0050'; H.entries[1].id = '0060'
    apply(A, H)
    expect(A.entries.map(e => [e.id, e.bud || null])).toEqual([['0050', 'eA'], ['0030', null], ['0060', 'eB']])
  })
  it('partnerEntry/doneSets both ways', () => {
    const A = apply(guest(), H0())
    A.entries[0].sets[0].done = true
    const H = H0(); H.entries[0].sets[1].done = true
    expect(doneSets(partnerEntry(A.entries[0], 'guest', H))).toEqual([{ w: 80, r: 8, sec: undefined, dist: undefined }])
    expect(doneSets(partnerEntry(H.entries[0], 'host', A))).toEqual([{ w: 50, r: 10, sec: undefined, dist: undefined }])
  })
  it('two devices of the buddy following at once make the same ids', () => {
    const a = apply(guest(), H0()), b = apply(guest(), H0())
    expect(a.entries.map(e => [e.lid, e.sets.map(s => s.sid)])).toEqual(b.entries.map(e => [e.lid, e.sets.map(s => s.sid)]))
  })
})

/* ---------- two apps on the real server code ---------- */
let dir
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buddy-')) })
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))
const tick = (n = 6) => new Promise(r => setTimeout(r, n))

// buddyRoutes takes its json/readBody/me at creation: a small wrapper that reads them off the request.
function serverWithDeps() {
  const live = createLive({ dataDir: dir })
  const people = [{ id: 'CLI', name: 'Sylwester' }, { id: 'CL2', name: 'Anna' }]
  const pushes = []
  const B = buddyRoutes({
    file: path.join(dir, 'buddy.json'), live, users: () => people, isStaff: () => false, isMember: () => true,
    json: (res, status, b) => res.__done(status, b), readBody: async req => req.__body || {}, me: req => ({ self: people.find(x => x.id === req.__uid), acting: null }),
    sendPush: (to, m) => pushes.push([to, m.body]),
  })
  const call = (uid, method, p, body) => new Promise((resolve, reject) => {
    const u = new URL(p, 'http://x')
    const fail = e => { const err = new Error(e.message); err.status = e.status; err.data = { code: e.code, ...(e.extra || {}) }; reject(err) }
    try {
      if (u.pathname === '/api/live/ops') return resolve(live.push(uid, { ...body, actor: null }))
      if (u.pathname === '/api/live/end') return resolve(live.end(uid, { ...body, actor: null }))
      if (u.pathname === '/api/live') { const sp = u.searchParams; return resolve(live.answer(uid, sp.get('wid'), sp.has('since') ? Number(sp.get('since')) : null)) }
    } catch (e) { return fail(e) }
    const res = { writableEnded: false, destroyed: false, __done: (status, b) => { res.writableEnded = true; if (status >= 400) reject(Object.assign(new Error(String(b?.code)), { status, data: b })); else resolve(b) } }
    const fn = B.routes[method + ' ' + u.pathname]
    if (!fn) return reject(new Error('no route ' + p))
    fn({ url: p, on: () => {}, __uid: uid, __body: body }, res)
  })
  return { live, B, call, pushes }
}

function app(srv, uid, name) {
  let state = { S: { workouts: [], active: null, unit: 'kg', workoutView: 'cards' }, user: { id: uid, name }, config: { gymv2: { on: true, live: true, buddy: true, role: 'member' } }, ready: true }
  const subs = []
  let online = true
  const events = []
  const get = () => state
  const update = fn => { const prev = state; const S = clone(state.S); fn(S); state = { ...state, S }; for (const f of subs) f(state, prev) }
  const request = async (method, p, body) => {
    if (!online) throw Object.assign(new Error('offline'), { status: 0 })
    // The test drives the loop by hand: no long poll here.
    return srv.call(uid, method, p.replace(/&wait=\d+/, ''), body)
  }
  const timers = { setTimeout: () => 0, clearTimeout: () => {} }
  const liveC = createLiveClient({ get, update, request, storage: null, timers })
  const bud = createBuddyClient({ get, update, request, build, timers, hooks: { hostEnded: (h, e) => events.push(['hostEnded', e.how]), joined: g => events.push(['joined', g.name]), buddyLeft: g => events.push(['left', g.name]) } })
  subs.push((s, p) => liveC.onStore(s, p), (s, p) => bud.onStore(s, p))
  return { get, update, liveC, bud, events, setOnline: v => { online = v } }
}

describe('two apps', () => {
  it('the host starts, the buddy joins in the middle by code, both log their own, the end reaches the buddy', async () => {
    const srv = serverWithDeps()
    const host = app(srv, 'CLI', 'Sylwester'), mate = app(srv, 'CL2', 'Anna')
    // Sylwester trains (a plan of two), already did a set.
    const A = clone(H0()); A.id = 'wHost'; A.d = '2026-11-29'; A.start = Date.now(); A.cur = 0; A.routineIds = []
    A.entries[0].sets[0].done = true
    host.update(S => { S.active = A })
    ensureIds(host.get().S.active)
    await tick(); await host.liveC.flush(); await tick(); host.liveC.diffNow(); await host.liveC.flush()
    const s = await host.bud.host()
    expect(host.get().S.active.buddy.role).toBe('host')
    // Anna joins with the code.
    await mate.bud.accept({ code: s.code })
    const G = mate.get().S.active
    expect(G.buddy).toMatchObject({ role: 'guest', partner: { name: 'Sylwester' } })
    expect(G.entries.map(e => e.id)).toEqual(['0025', '0030'])
    expect(G.entries[0].sets.every(x => !x.done && x.w === 50)).toBe(true)
    expect(srv.pushes.some(([to, b]) => to === 'CLI' && /Anna/.test(b))).toBe(true)
    // Anna logs her own set; it goes to her own channel; Sylwester sees it next to his exercise.
    mate.update(S => { S.active.entries[0].sets[0] = { ...S.active.entries[0].sets[0], w: 45, r: 10, done: true } })
    await tick(); await mate.liveC.flush(); await tick(); mate.liveC.diffNow(); await mate.liveC.flush()
    expect(srv.live.answer('CL2', null, null).live.wid).toBe(G.id)
    await host.bud.tickOnce()
    const me0 = host.get().S.active.entries[0]
    expect(host.bud.partnerOf(me0)).toMatchObject({ sets: [{ w: 45, r: 10 }] })
    expect(host.events).toContainEqual(['joined', 'Anna'])
    // Sylwester adds an exercise: Anna gets it on her next poll.
    host.update(S => { S.active.entries.push({ id: '0040', sets: [{ w: 30, r: 10, done: false }] }) })
    ensureIds(host.get().S.active)
    host.update(S => { ensureIds(S.active) })
    await tick(); host.liveC.diffNow(); await host.liveC.flush()
    await mate.bud.tickOnce()
    expect(mate.get().S.active.entries.map(e => e.id)).toEqual(['0025', '0030', '0040'])
    expect(mate.get().S.active.entries[0].sets[0]).toMatchObject({ w: 45, done: true })
    // Anna offline: Sylwester removes 0030; back online, she catches up (only the ops she missed).
    mate.setOnline(false)
    host.update(S => { S.active.entries.splice(1, 1) })
    await tick(); host.liveC.diffNow(); await host.liveC.flush()
    await expect(mate.bud.tickOnce()).rejects.toBeTruthy()
    mate.setOnline(true)
    await mate.bud.tickOnce()
    expect(mate.get().S.active.entries.map(e => e.id)).toEqual(['0025', '0040'])
    // Both offline at once: each changes their own; back online, both land.
    host.setOnline(false); mate.setOnline(false)
    host.update(S => { S.active.entries[0].sets.push({ w: 80, r: 8, done: false }) }); host.update(S => { ensureIds(S.active) })
    mate.update(S => { S.active.entries[0].sets[1] = { ...S.active.entries[0].sets[1], w: 47.5, r: 8, done: true } })
    host.liveC.diffNow(); mate.liveC.diffNow()
    await host.liveC.flush().catch(() => {}); await mate.liveC.flush().catch(() => {})
    host.setOnline(true); mate.setOnline(true)
    await tick(); await host.liveC.flush(); await mate.liveC.flush()
    await mate.bud.tickOnce(); await host.bud.tickOnce()
    expect(mate.get().S.active.entries[0].sets.map(x => [x.w, !!x.done])).toEqual([[45, true], [47.5, true], [47.5, false]])
    expect(host.bud.partnerOf(host.get().S.active.entries[0]).sets.map(x => x.w)).toEqual([45, 47.5])
    // Sylwester finishes (his workout saved): Anna hears of it and finishes hers.
    const hostA = host.get().S.active
    host.update(S => { S.workouts.push({ ...clone(hostA), end: Date.now() }); S.active = null })
    await tick(20)
    await mate.bud.tickOnce()
    expect(mate.events).toContainEqual(['hostEnded', 'finished'])
    expect(mate.get().S.active.buddy.closed).toBe(true)
  })
})
