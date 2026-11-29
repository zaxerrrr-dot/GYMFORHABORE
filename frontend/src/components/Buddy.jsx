// "Trening z kumplem" (local patch 0025, Habcore Gym): what a person sees of lib/buddy.js.
//   - startWithBuddy(): from the start picker, the workout screen and a Community profile: a workout
//     (empty or a plan) and the invitation sheet (a code + QR + link to show, people to invite);
//   - BuddyLine: one line under the workout's header (with whom, waiting, leave);
//   - BuddyPeek: under an exercise, what the other one did in it ("Kasia: 80 kg × 8 · 80 × 8");
//   - BuddyInvites: invitations, a card over every screen but the workout (the iPhone app has no
//     push, so this list is how it hears of one); acceptInvite() starts the buddy's own workout.
import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { fmtNum } from '../lib/format.js'
import { buddy } from '../lib/buddy-app.js'
import { MOBILE } from '../lib/mobile.js'
import { appBase } from '../lib/api.js'
import { gErr } from '../lib/gymv2.js'
import { Button, SearchField } from './ui.jsx'
import QrCanvas from './QrCanvas.jsx'
import Icon from './Icon.jsx'

const ui = () => useUI.getState()
const toast = m => { try { ui().toast(m) } catch { /* none */ } }
const fail = e => toast(buddyError(e))
const nav = h => { try { location.hash = h } catch { /* none */ } }

export function buddyError(e) {
  const c = e?.data?.code || e?.code
  const M = {
    'bad-code': t('No workout with this code. Check it with your buddy.'),
    'no-invite': t('This invitation is no longer open.'),
    taken: t('Someone else joined this workout first.'),
    'in-session': t('You are already in a workout with a buddy. Leave it first.'),
    'busy-here': t('Finish or discard the workout you are on first, then join.'),
    'not-visible': t('You can invite this person with the code only.'),
    full: t('Your buddy is already here.'),
    'too-many': t('Too many open invitations. Wait for an answer.'),
    'rate-limited': t('Too many tries. Wait a moment.'),
    'not-member': t('Training with a buddy is for people of the gym.'),
  }
  return M[c] || gErr(e)
}

/** Whether this account can train with a buddy right now (a gym person in their own account). */
export function buddyOn() {
  const s = useStore.getState()
  const g = s.config?.gymv2
  return !!(buddy() && g?.on && g.live && g.buddy && !g.acting && !s.user?.acting && ['member', 'trainer', 'admin'].includes(g.role))
}
function useBuddyState() {
  const [, setN] = useState(0)
  useEffect(() => buddy()?.subscribe(() => setN(n => n + 1)), [])
  return buddy()?.state || null
}

/* ---------- the host ---------- */
// Runs `fn` once a workout is running (a start goes through the preview or the weigh-in first).
function whenStarted(fn) {
  if (useStore.getState().S.active) { fn(); return }
  let off = null
  const tm = setTimeout(() => off?.(), 15 * 60 * 1000)
  off = useStore.subscribe(s => { if (s.S.active) { off(); clearTimeout(tm); setTimeout(fn, 300) } })
}
/**
 * "Trenuj z kumplem": with a workout running, its invitation sheet; else the start picker first
 * (empty or a plan), then the sheet. `person` ({ id, name }): invited at once (from a profile).
 */
export async function startWithBuddy({ person = null } = {}) {
  if (!buddyOn()) { toast(t('Training with a buddy is for people of the gym.')); return }
  const A = useStore.getState().S.active
  if (A?.buddy?.role === 'guest' && !A.buddy.closed) { toast(t('You are a buddy in this workout. The plan is set by {0}.', A.buddy.partner?.name || '')); return }
  const go = async () => {
    try {
      const cur = useStore.getState().S.active
      const b = cur?.buddy
      const s = b?.role === 'host' && !b.closed ? (buddy().state.session?.id === b.id && buddy().state.session.st !== 'ended' ? buddy().state.session : await buddy().host()) : await buddy().host()
      if (person && s.st === 'open') { try { await buddy().invite(person.id); toast(t('Invitation sent to {0}.', person.name)) } catch (e) { fail(e) } }
      ui().openSheet(close => <InviteSheet close={close} />)
    } catch (e) { fail(e) }
  }
  if (A) { go(); return }
  const { startPickerSheet } = await import('./StartSheets.jsx')
  startPickerSheet({ buddy: true })
  whenStarted(go)
}

function InviteSheet({ close }) {
  const st = useBuddyState()
  const s = st?.session
  const [q, setQ] = useState('')
  const [ppl, setPpl] = useState(null)
  const [busy, setBusy] = useState('')
  useEffect(() => {
    let gone = false
    const tm = setTimeout(() => buddy().people(q).then(r => { if (!gone) setPpl(r) }).catch(() => { if (!gone) setPpl({ people: [], social: false }) }), q ? 250 : 0)
    return () => { gone = true; clearTimeout(tm) }
  }, [q])
  if (!s) return <p className="muted">{t('Loading…')}</p>
  const link = s.code ? (MOBILE ? String(appBase() || '').replace(/\/$/, '') + '/' : location.origin + location.pathname) + '#/kumpel?kod=' + s.code : ''
  const share = async () => {
    try { if (navigator.share) { await navigator.share({ title: t('Train with a buddy'), text: t('Join my workout in Habcore Gym. Code: {0}', s.code), url: link }); return } } catch { return }
    try { await navigator.clipboard.writeText(link); toast(t('Link copied.')) } catch { toast(link) }
  }
  const inv = new Map((s.invited || []).map(i => [i.id, i.st]))
  const ask = async p => { setBusy(p.id); try { await buddy().invite(p.id); toast(t('Invitation sent to {0}.', p.name)) } catch (e) { fail(e) } finally { setBusy('') } }
  const stLabel = x => ({ pending: t('Invited'), accepted: t('Joined'), declined: t('Declined'), taken: t('Too late'), over: t('Over') }[x] || '')
  return <div data-testid="buddy-invite">
    <h3 style={{ marginBottom: 4 }}>{t('Train with a buddy')}</h3>
    <p className="muted small" style={{ marginTop: 0 }}>{t('Your buddy gets your exercises live. Each of you logs your own weights, into your own history.')}</p>
    {s.guest && !s.left ? <div className="bd-joined" data-testid="buddy-joined"><Icon name="checkCircle" /> {t('{0} is training with you.', s.guest.name)}</div> : <>
      {s.code && <div className="bd-code-card">
        <div className="small dim">{t('Show this code to your buddy')}</div>
        <div className="bd-code" data-testid="buddy-code">{s.code}</div>
        <QrCanvas value={link} size={176} className="bd-qr" />
        <Button size="sm" variant="tinted" icon="share" onClick={share}>{t('Share the link')}</Button>
      </div>}
      <h4 className="sec">{t('Invite from the Community')}</h4>
      {ppl && !ppl.social ? <p className="muted small">{t('Invitations by name work in the Community, for people who joined it. Or show the code above.')}</p> : <>
        <SearchField value={q} onChange={setQ} onClear={() => setQ('')} placeholder={t('Search by name')} />
        <div className="list menu-list" style={{ marginTop: 8 }}>
          {(ppl?.people || []).map(p => <div key={p.id} className="item" data-testid="buddy-person">
            <div className="grow"><div className="tt">{p.name}{p.trainer ? <span className="tag" style={{ marginLeft: 6 }}>{t('Trainer')}</span> : null}</div>
              <div className="ss">{[p.following && t('You follow'), p.followsMe && t('Follows you'), p.busy && t('Training with a buddy')].filter(Boolean).join(' · ')}</div></div>
            {inv.get(p.id) && inv.get(p.id) !== 'pending' ? <span className="small dim">{stLabel(inv.get(p.id))}</span>
              : <Button size="sm" variant={inv.get(p.id) === 'pending' ? 'plain' : 'tinted'} disabled={busy === p.id} onClick={() => ask(p)}>{inv.get(p.id) === 'pending' ? t('Invited') : t('Invite')}</Button>}
          </div>)}
          {ppl && !ppl.people.length && <p className="muted small">{q ? t('Nobody of that name.') : t('Nobody to invite yet.')}</p>}
        </div>
      </>}
    </>}
    <Button variant="primary" onClick={() => { close(); nav('#/workout') }} style={{ marginTop: 12 }}>{t('To the workout')}</Button>
  </div>
}

/* ---------- the workout screen ---------- */
export function BuddyLine() {
  const b = useStore(s => s.S.active?.buddy || null)
  const backfill = useStore(s => !!s.S.active?.backfill)
  const st = useBuddyState()
  if (!st || backfill) return null
  if (!b) return buddyOn() ? <button type="button" className="bd-add" onClick={() => startWithBuddy()} data-testid="buddy-add"><Icon name="people" /> {t('Train with a buddy')}</button> : null
  const s = st.session && st.session.id === b.id ? st.session : null
  const leave = () => ui().openSheet(close => <div>
    <h3>{t('Leave the workout together?')}</h3>
    <p className="muted">{b.role === 'host' ? t('Your buddy can finish their workout; your workout goes on.') : t('Your workout goes on with what you have now; new exercises of {0} no longer come in.', b.partner?.name || '')}</p>
    <Button variant="danger" onClick={() => { close(); buddy().leaveHere() }}>{t('Leave')}</Button>
    <Button variant="ghost" onClick={close}>{t('Cancel')}</Button>
  </div>)
  let text
  if (b.closed) text = b.partner ? t('Workout together with {0}', b.partner.name) + ' · ' + t('ended') : t('Workout with a buddy') + ' · ' + t('ended')
  else if (b.role === 'guest') text = t('Workout together with {0}', b.partner?.name || '') + ' · ' + t('plan live')
  else if (s?.guest && !s.left) text = t('Workout together with {0}', s.guest.name) + ' · ' + t('your plan')
  else if (s?.left) text = t('{0} left the workout together', s.guest?.name || '')
  else text = t('Waiting for your buddy')
  return <div className="bd-line" data-testid="buddy-line" data-role={b.role}>
    <Icon name="people" /><span className="grow">{text}</span>
    {!b.closed && b.role === 'host' && (!s?.guest || s.left) && <button type="button" className="chip" onClick={() => startWithBuddy()}>{t('Invite')}</button>}
    {!b.closed && <button type="button" className="chip" onClick={leave} data-testid="buddy-leave">{t('Leave')}</button>}
  </div>
}

const setText = (x, unit) => (x.w ? fmtNum(x.w) + ' ' + unit + ' × ' + (x.r ?? '–') : x.r != null ? '× ' + x.r : x.sec ? x.sec + ' s' : '✓')
export function BuddyPeek({ entry }) {
  const b = useStore(s => s.S.active?.buddy || null)
  useBuddyState()
  if (!b || b.closed || !entry) return null
  const p = buddy()?.partnerOf(entry)
  if (!p || !p.sets.length) return null
  const name = b.partner?.name || buddy().state.session?.partner?.name || t('Buddy')
  return <div className="bd-peek small" data-testid="buddy-peek"><Icon name="person" /> <b>{name}:</b> {p.sets.slice(-4).map(x => setText(x, p.unit)).join(' · ')}</div>
}

/* ---------- the buddy ---------- */
/** Joins an invitation (`id`) or a code: the buddy's own workout starts, following the host's. */
export async function acceptInvite({ id, code }) {
  if (useStore.getState().S.active) { toast(buddyError({ code: 'busy-here' })); return false }
  try { const s = await buddy().accept({ id, code }); toast(t('You are training with {0}.', s.host.name)); nav('#/workout'); return true }
  catch (e) { fail(e); return false }
}
export function InviteCard({ inv, onDone }) {
  const [busy, setBusy] = useState(false)
  return <div className="bd-inv" data-testid="buddy-inv">
    <div className="grow"><b>{t('{0} invites you to train together', inv.host.name)}</b>
      {inv.plan && <div className="small dim">{inv.plan.name}{inv.plan.exercises ? ' · ' + t('exercises: {0}', inv.plan.exercises) : ''}</div>}</div>
    <div className="row" style={{ gap: 6, flex: 'none' }}>
      <Button size="sm" variant="plain" disabled={busy} onClick={() => { setBusy(true); buddy().decline(inv.id).catch(fail).finally(() => { setBusy(false); onDone?.() }) }} data-testid="buddy-decline">{t('Decline')}</Button>
      <Button size="sm" variant="primary" disabled={busy} onClick={() => { setBusy(true); acceptInvite({ id: inv.id }).finally(() => { setBusy(false); onDone?.() }) }} data-testid="buddy-accept">{t('Join')}</Button>
    </div>
  </div>
}
export function BuddyInvites() {
  const st = useBuddyState()
  const hidden = useStore(s => !!s.S.active)
  if (!st || hidden || !st.invites?.length || String(location.hash || '').startsWith('#/kumpel')) return null
  return <div className="bd-banner" role="status">{st.invites.slice(0, 2).map(i => <InviteCard key={i.id} inv={i} />)}</div>
}

/** The UI side of the client's events (App.jsx gives them to initBuddy). */
export const buddyHooks = {
  joined: g => toast(t('{0} is joining your workout.', g.name)),
  buddyLeft: g => toast(t('{0} left the workout together.', g?.name || '')),
  hostEnded: (host, e) => {
    if (e?.how === 'gone') { toast(t('The workout with a buddy has ended.')); return }
    ui().openSheet(close => <div data-testid="buddy-host-ended">
      <h3>{e?.how === 'finished' ? t('{0} finished the workout', host?.name || '') : t('{0} ended the workout together', host?.name || '')}</h3>
      <p className="muted">{t('Your sets are in your own workout. Finish it now, or keep training on your own.')}</p>
      <Button variant="primary" onClick={async () => { close(); const { finishWorkoutNow } = await import('../sheets.jsx'); finishWorkoutNow() }} data-testid="buddy-finish">{t('Finish workout')}</Button>
      <Button variant="ghost" onClick={close}>{t('Keep training')}</Button>
    </div>)
  },
}
