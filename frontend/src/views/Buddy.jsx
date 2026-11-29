// "Trening z kumplem" (local patch 0025, Habcore Gym): #/kumpel - invitations to join, a code from a
// buddy's phone (or its link: #/kumpel?kod=XXXXXX), and the way to invite one yourself.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { buddy } from '../lib/buddy-app.js'
import { Button, TextField } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { InviteCard, acceptInvite, buddyError, buddyOn, startWithBuddy } from '../components/Buddy.jsx'

const codeOf = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)

export default function Buddy() {
  const nav = useNavigate()
  const active = useStore(s => s.S.active)
  const ready = useStore(s => !!s.config?.gymv2)
  const [, setN] = useState(0)
  useEffect(() => buddy()?.subscribe(() => setN(n => n + 1)), [])
  useEffect(() => { buddy()?.kick() }, [])
  const [code, setCode] = useState(() => { const m = /[?&]kod=([^&]+)/.exec(String(location.hash || '')); return m ? codeOf(decodeURIComponent(m[1])) : '' })
  const [pv, setPv] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setPv(null); setErr('')
    if (code.length !== 6 || !buddy()) return
    let gone = false
    buddy().preview(code).then(r => { if (!gone) setPv(r.invite) }).catch(e => { if (!gone) setErr(buddyError(e)) })
    return () => { gone = true }
  }, [code, ready])
  const st = buddy()?.state
  const back = <button className="iconbtn" data-back="/home" onClick={() => nav('/home')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
  const head = <div className="hdr">{back}<div className="grow"><h1>{t('Train with a buddy')}</h1></div></div>
  if (!buddyOn()) return <div className="narrow bd-page">{head}<p className="muted">{t('Training with a buddy is for people of the gym.')}</p></div>
  const mine = active?.buddy && !active.buddy.closed ? active.buddy : null
  const join = async () => { setBusy(true); await acceptInvite({ code }); setBusy(false) }
  return <div className="narrow bd-page" data-testid="buddy-page">
    {head}
    <p className="muted" style={{ marginTop: 0 }}>{t('You do the same exercises together. One of you sets the plan and invites the other; each logs their own weights, into their own history, Passa and records. A buddy can swap or drop an exercise just for themselves.')}</p>
    {mine && <div className="bd-joined"><Icon name="people" /> {mine.role === 'host' ? t('You are training with a buddy now.') : t('Workout together with {0}', mine.partner?.name || '')}
      <Button size="sm" variant="tinted" onClick={() => nav('/workout')}>{t('To the workout')}</Button></div>}
    {(st?.invites || []).length > 0 && <>
      <h4 className="sec">{t('Invitations')}</h4>
      {st.invites.map(i => <InviteCard key={i.id} inv={i} />)}
    </>}
    <h4 className="sec">{t('Have a code from your buddy?')}</h4>
    <div className="row" style={{ gap: 8 }}>
      <TextField value={code} onChange={e => setCode(codeOf(e.target.value))} placeholder="ABC234" inputMode="text" autoCapitalize="characters" autoComplete="off" aria-label={t('Code from your buddy')} className="bd-code-in" data-testid="buddy-code-in" />
    </div>
    {err && <p className="small" style={{ color: 'var(--red)' }}>{err}</p>}
    {pv && <div className="bd-inv" data-testid="buddy-preview">
      <div className="grow"><b>{t('{0} invites you to train together', pv.host.name)}</b>
        {pv.plan && <div className="small dim">{pv.plan.name}{pv.plan.exercises ? ' · ' + t('exercises: {0}', pv.plan.exercises) : ''}</div>}</div>
      <Button size="sm" variant="primary" disabled={busy} onClick={join} data-testid="buddy-code-join">{t('Join')}</Button>
    </div>}
    {!mine && <>
      <h4 className="sec">{t('Invite a buddy yourself')}</h4>
      <Button variant="primary" icon="people" onClick={() => startWithBuddy()} data-testid="buddy-host">{active ? t('Invite to this workout') : t('Start and invite')}</Button>
    </>}
  </div>
}
