// "Trening z kumplem" (local patch 0025, Habcore Gym): the app's side of api/gymv2/buddy.js.
//
// Each of the two trains their own running workout (S.active), shared on their own live channel by
// lib/gym-live.js as always (their phone, the watch, another browser). This client adds:
//   - invitations: the in-app list (polled while nothing runs; Web Push brings people here too);
//   - while a workout with a buddy runs (S.active.buddy = { id, role, partner, known }): one long
//     poll of the other person's workout (cut down by the server). The buddy's app makes its own
//     workout follow the host's exercises (lib/buddy-core.js followHost); both see what the other
//     did (partnerEntry, doneSets);
//   - the end: the workout gone from S.active (Finish or Discard) tells the server; the host's end
//     reaches the buddy (hooks.hostEnded), the buddy leaving reaches the host (hooks.buddyLeft).
// Everything it needs is passed in (tests run it against the server code without a browser).
import * as core from '../../../api/gymv2/live-core.js'
import { followHost, partnerEntry, doneSets } from './buddy-core.js'

const IDLE_MS = 20000
const WAIT_S = 25
const clone = v => JSON.parse(JSON.stringify(v))

export function createBuddyClient({ get, update, request, hooks = {}, build, now = () => Date.now(), newId = () => 'w' + now().toString(36) + Math.random().toString(36).slice(2, 8), timers = { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: id => clearTimeout(id) }, visible = () => (typeof document === 'undefined' ? true : !document.hidden) }) {
  const st = { session: null, invites: [], social: false, peer: null, peerA: null, m: '', running: false, seenLeft: 0, seenEnd: 0, seenGuest: '', lastId: null, backoff: 1000 }
  const subs = new Set()
  const emit = () => { for (const f of subs) { try { f() } catch { /* a view */ } } }
  const eligible = () => {
    const s = get()
    const g = s.config?.gymv2
    return !!(s.user && !s.user.acting && s.ready !== false && !s.tourSandbox && g?.on && g.live && g.buddy && !g.acting && ['member', 'trainer', 'admin'].includes(g.role))
  }
  const active = () => get().S?.active || null
  const meta = () => { const A = active(); return A && A.buddy && typeof A.buddy === 'object' ? A.buddy : null }
  const setMeta = fn => update(S => { if (S.active?.buddy) S.active.buddy = { ...S.active.buddy, ...fn(S.active.buddy) } }, false)

  /* ---------- the other one's workout ---------- */
  function takePeer(p) {
    const l = p?.live
    if (!l) { if (st.peer) { st.peer = null; st.peerA = null } return }
    if (l.el) st.peer = { wid: l.wid, el: clone(l.el), seq: l.seq }
    else if (st.peer && st.peer.wid === l.wid && Array.isArray(l.ops)) {
      // (The server cut some ops out, so their numbers have holes; one too old gets the whole store.)
      core.applyOps(st.peer.el, l.ops)
      st.peer.seq = l.seq
    } else return
    st.peerA = core.render(st.peer.el, l.wid)
    st.peerEnded = l.ended || null
  }
  /** The buddy's workout after the host's (when the host's is there). */
  function follow() {
    const b = meta(), A = active()
    if (!b || b.role !== 'guest' || b.closed || !A || !st.peerA) return false
    const next = followHost(A, st.peerA, { build })
    if (!next) return false
    update(S => {
      const cur = S.active
      if (!cur) return
      const lid = cur.entries?.[cur.cur]?.lid
      cur.entries = next.entries
      cur.buddy = { ...cur.buddy, known: next.known }
      const at = lid ? next.entries.findIndex(e => e.lid === lid) : -1
      cur.cur = at >= 0 ? at : Math.max(0, Math.min(cur.cur || 0, next.entries.length - 1))
    }, false)
    hooks.changed?.()
    return true
  }
  function takeSession(s) {
    st.session = s || null
    const b = meta()
    if (!s || !b || s.id !== b.id) return
    if (b.role === 'host') {
      if (s.guest && !s.left && st.seenGuest !== s.guest.id) {
        st.seenGuest = s.guest.id
        if (b.partner?.id !== s.guest.id) { setMeta(() => ({ partner: s.guest })); hooks.joined?.(s.guest) }
      }
      if (s.left && s.left.at !== st.seenLeft) { st.seenLeft = s.left.at; hooks.buddyLeft?.(s.guest, s.left) }
    } else if (s.st === 'ended' && s.ended?.at !== st.seenEnd) {
      st.seenEnd = s.ended?.at
      setMeta(() => ({ closed: true }))
      hooks.hostEnded?.(s.host, s.ended)
    }
  }

  /* ---------- the end of a workout with a buddy ---------- */
  function onStore(s, prev) {
    const P = prev?.S?.active, A = s.S?.active
    const pb = P?.buddy
    if (!pb?.id || pb.closed) return
    if (A && String(A.id) === String(P.id)) return
    const saved = (s.S?.workouts || []).some(w => w && String(w.id) === String(P.id))
    leave(pb.id, saved ? 'finished' : 'discarded')
  }
  async function leave(id, how = 'left') {
    for (let i = 0; i < 4; i++) {
      try { const r = await request('POST', '/api/buddy/leave', { id, how }); takeSession(r.session); emit(); return true }
      catch (e) { if (e?.status && e.status < 500) return false; await new Promise(r => timers.setTimeout(r, 1500 * (i + 1))) }
    }
    return false
  }

  /* ---------- the loop ---------- */
  let wake = null
  const kick = () => { if (wake) { const w = wake; wake = null; w() } }
  const nap = ms => new Promise(r => { const tm = timers.setTimeout(() => { wake = null; r() }, ms); wake = () => { timers.clearTimeout(tm); r() } })
  async function tick() {
    const b = meta()
    if (b?.id && !b.closed) {
      if (st.lastId !== b.id) { st.lastId = b.id; st.peer = null; st.peerA = null; st.m = '' }
      const q = `id=${encodeURIComponent(b.id)}` + (st.peer && st.peer.seq >= 0 ? `&wid=${encodeURIComponent(st.peer.wid)}&since=${st.peer.seq}` : '') + `&wait=${WAIT_S}&m=${encodeURIComponent(st.m)}`
      const r = await request('GET', '/api/buddy/peer?' + q, null, { timeout: (WAIT_S + 10) * 1000 })
      st.m = r.m || ''
      takePeer(r.peer)
      takeSession(r.session)
      follow()
      emit()
      return 0
    }
    if (!visible()) return IDLE_MS
    const r = await request('GET', '/api/buddy/me')
    st.invites = Array.isArray(r.invites) ? r.invites : []
    st.social = !!r.social
    st.session = r.session || null
    emit()
    return IDLE_MS
  }
  async function loop() {
    if (st.running) return
    st.running = true
    while (st.running) {
      if (!eligible()) { await nap(10000); continue }
      try { const ms = await tick(); st.backoff = 1000; if (ms) await nap(ms) }
      catch (e) {
        if (e?.status === 404 && meta()?.id) setMeta(() => ({ closed: true }))
        await nap(st.backoff); st.backoff = Math.min(15000, st.backoff * 2)
      }
    }
  }
  const stop = () => { st.running = false; kick() }

  /* ---------- what the person does ---------- */
  /** The host: a session for the running workout (code, invitations). */
  async function host() {
    const r = await request('POST', '/api/buddy/start', {})
    const s = r.session
    update(S => { if (S.active) S.active.buddy = { id: s.id, role: 'host', partner: s.partner || null, known: [] } }, false)
    st.session = s; st.lastId = null; emit(); kick()
    return s
  }
  const invite = async id => { const r = await request('POST', '/api/buddy/invite', { id }); st.session = r.session; emit(); return r.session }
  const people = q => request('GET', '/api/buddy/people' + (q ? '?q=' + encodeURIComponent(q) : ''))
  const preview = code => request('GET', '/api/buddy/code?c=' + encodeURIComponent(code))
  async function decline(id) { await request('POST', '/api/buddy/decline', { id }); st.invites = st.invites.filter(i => i.id !== id); emit() }
  /** The buddy: joins (an invitation's id, or a code) and starts their own workout following the host's. */
  async function accept({ id, code }) {
    if (active()) throw Object.assign(new Error('busy'), { code: 'busy-here' })
    const r = await request('POST', '/api/buddy/accept', code ? { code } : { id })
    const s = r.session
    st.lastId = s.id; st.peer = null; st.peerA = null; st.m = ''
    takePeer(r.peer)
    const H = st.peerA
    const d = new Date(now())
    const A = {
      id: newId(), d: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, start: now(), routineIds: [], cur: 0,
      name: H?.name || hooks.defaultName?.() || 'Workout', bw: null, entries: [], workoutView: get().S?.workoutView || 'cards',
      buddy: { id: s.id, role: 'guest', partner: s.host, known: [] },
    }
    if (H) { const next = followHost(A, H, { build }); if (next) { A.entries = next.entries; A.buddy.known = next.known } }
    update(S => { S.active = A }, false)
    st.invites = st.invites.filter(i => i.id !== s.id)
    st.session = s
    emit(); kick()
    return s
  }
  /** Leaves the session; the workout goes on alone. */
  async function leaveHere() {
    const b = meta(); if (!b?.id) return false
    setMeta(() => ({ closed: true }))
    const ok = await leave(b.id, 'left')
    st.peer = null; st.peerA = null; emit()
    return ok
  }

  return {
    onStore, loop, stop, kick, tickOnce: tick, host, invite, people, preview, accept, decline, leaveHere, follow,
    subscribe: f => { subs.add(f); return () => subs.delete(f) },
    get state() { return st },
    /** What the other one did in the exercise that goes with `entry` (mine): their work sets, or null. */
    partnerOf(entry) {
      const b = meta()
      if (!b || b.closed || !st.peerA) return null
      const p = partnerEntry(entry, b.role, st.peerA)
      return p ? { id: p.id, sets: doneSets(p), unit: st.session?.peerUnit || 'kg' } : null
    },
  }
}
