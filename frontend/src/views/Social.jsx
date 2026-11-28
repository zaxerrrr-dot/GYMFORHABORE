// Habcore Gym (kl20, local patch 0022): "Społeczność" (#/spolecznosc), the gym's own community.
// The wall of public workouts ("Everyone" / "Followed"), the people of the gym, the gym's week,
// and one's own profile, notifications and privacy settings. A person who has not joined sees the
// consent screen and nothing else (components/Social.jsx ConsentScreen, api/gymv2/social.js).
// Links: ?o=<owner>&w=<workout> opens a workout, ?p=<id> a profile, ?mod=1 the staff's list (pushes).
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t, tn } from '../lib/i18n.js'
import { fmtDate, fmtDur, fmtVol } from '../lib/format.js'
import { socialMe, socialWall, socialGym, socialLike, socialOn, socialError, joinCards, withLike, weeksText, setCachedMe } from '../lib/social.js'
import { Button, Segmented } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import EmptyState from '../components/EmptyState.jsx'
import { SocialCard, PeopleTab, ConsentScreen, Face, TrainerTag, workoutSheet, profileSheet, likesSheet, activitySheet, settingsSheet, modSheet } from '../components/Social.jsx'

const toast = m => { try { useUI.getState().toast(m) } catch { /* none */ } }

/** The wall: cards newest first, a page at a time; more as the end comes into view. */
function Wall({ scope, body, tick }) {
  const [d, setD] = useState(null)
  const [busy, setBusy] = useState(false)
  const end = useRef(null)
  const seq = useRef(0)
  const load = useCallback((before = null) => {
    const n = ++seq.current
    setBusy(true)
    socialWall(scope, before).then(r => {
      if (n !== seq.current) return
      setD(x => (before && x ? { ...r, cards: joinCards(x.cards, r.cards), names: { ...x.names, ...r.names } } : r))
    }).catch(e => { toast(socialError(e)); if (!before) setD({ cards: [], next: null, names: {}, failed: true }) }).finally(() => { if (n === seq.current) setBusy(false) })
  }, [scope])
  useEffect(() => { setD(null); load() }, [scope, tick, load])
  useEffect(() => {
    if (!d?.next || busy) return
    const IO = typeof window !== 'undefined' ? window.IntersectionObserver : undefined
    if (typeof IO !== 'function' || !end.current) return
    const io = new IO(es => { if (es.some(e => e.isIntersecting)) load(d.next) }, { rootMargin: '0px 0px 900px 0px' })
    io.observe(end.current)
    return () => io.disconnect()
  })
  if (!d) return <p className="muted" style={{ textAlign: 'center', margin: '24px 0' }}>{t('Loading…')}</p>
  const onCard = card => setD(x => ({ ...x, cards: x.cards.map(c => (c.key === card.key ? card : c)) }))
  const like = c => socialLike(c.o.id, c.w.id, !c.liked).then(r => setD(x => ({ ...x, cards: withLike(x.cards, c.key, r) }))).catch(e => toast(socialError(e)))
  if (!d.cards.length) return <EmptyState icon="people" text={d.failed ? t('Could not load the Community. Check your connection and try again.')
    : scope === 'following' ? t('Nothing here yet. Follow people in the “People” tab and their public workouts will show here.')
      : t('No public workouts yet. Finish a workout and it will land here.')} />
  return <div data-testid="soc-wall">
    {d.cards.map(c => <SocialCard key={c.key} c={c} names={d.names} body={body} onProfile={o => profileSheet(o.id)} onLike={like} onLikes={likesSheet}
      onOpen={(card, focus) => workoutSheet(card.o.id, card.w.id, { focus, onChange: onCard })} />)}
    {d.next && <>
      <div ref={end} aria-hidden="true" style={{ height: 1 }} />
      <Button variant="tinted" disabled={busy} onClick={() => load(d.next)} data-testid="soc-more">{t('Show more')}</Button>
    </>}
  </div>
}

/** The gym's week: how much the Community trained, who came most often, the longest streaks. */
function GymWeek() {
  const [g, setG] = useState(null)
  useEffect(() => { socialGym().then(setG).catch(e => { toast(socialError(e)); setG({ failed: true }) }) }, [])
  if (!g) return <p className="muted" style={{ textAlign: 'center', margin: '24px 0' }}>{t('Loading…')}</p>
  if (g.failed) return <EmptyState icon="chart" text={t('Could not load the Community. Check your connection and try again.')} />
  const tiles = [
    [t('Workouts'), String(g.workouts)],
    [t('People training'), t('{0} of {1}', String(g.active), String(g.people))],
    g.volume > 0 && [t('Volume'), fmtVol(g.volume, 'kg')],
    g.ms >= 60000 && [t('Time'), fmtDur(g.ms)],
  ].filter(Boolean)
  const board = (title, rows, fmt) => rows.length > 0 && <div className="card">
    <h3 style={{ marginTop: 0 }}>{title}</h3>
    {rows.map((r, i) => <button key={r.who.id} type="button" className="soc-rank" onClick={() => profileSheet(r.who.id)}>
      <span className="soc-rank-n">{i + 1}</span><Face who={r.who} size={32} />
      <span className="grow soc-who-t"><span><b>{r.who.name}</b>{r.who.trainer && <TrainerTag />}</span></span>
      <span className="wf-v">{fmt(r.n)}</span>
    </button>)}
  </div>
  return <div data-testid="soc-gym">
    <div className="card">
      <div className="lbl2">{fmtDate(g.from)} – {fmtDate(g.to)}</div>
      <h3 style={{ margin: '2px 0 0' }}>{t('This week at Habcore')}</h3>
      <div className="wf-stats">{tiles.map(([k, v]) => <div key={k}><span className="wf-k">{k}</span><span className="wf-v">{v}</span></div>)}</div>
      <p className="small dim" style={{ margin: '10px 0 0' }}>{t('Counted from public workouts only.')}</p>
    </div>
    {board(t('Most workouts this week'), g.most, n => tn('{0} workout', '{0} workouts', n))}
    {board(t('Longest streaks'), g.streaks, weeksText)}
    {!g.most.length && !g.streaks.length && <p className="muted" style={{ textAlign: 'center' }}>{t('Nobody has a public workout this week yet. Be the first.')}</p>}
  </div>
}

export default function Social() {
  const nav = useNavigate()
  const config = useStore(s => s.config)
  const user = useStore(s => s.user)
  const body = useStore(s => s.S.body)
  const on = socialOn(config, user)
  const [me, setMe] = useState(null)
  const [failed, setFailed] = useState(false)
  const [tab, setTab] = useState('wall')
  const [scope, setScope] = useState('all')
  const [tick, setTick] = useState(0)
  const opened = useRef(false)
  const load = useCallback(() => socialMe().then(m => { setMe(m); setCachedMe(m); setFailed(false); return m }).catch(() => setFailed(true)), [])
  useEffect(() => { if (on) load() }, [on, load])
  // A push or a link: open what it points at, once.
  useEffect(() => {
    if (!me?.joined || opened.current) return
    opened.current = true
    const h = location.hash || ''
    const p = k => { const m = new RegExp('[?&]' + k + '=([^&]+)').exec(h); return m ? decodeURIComponent(m[1]) : '' }
    if (p('o') && p('w')) workoutSheet(p('o'), p('w'))
    else if (p('p')) profileSheet(p('p'))
    else if (p('mod') && me.staff) modSheet(n => setMe(x => ({ ...x, reports: n })))
    if (/[?&](o|p|mod)=/.test(h)) { try { history.replaceState(null, '', location.pathname + location.search + '#/spolecznosc') } catch { /* fine */ } }
  }, [me])
  const back = <button className="iconbtn" data-back="/home" onClick={() => nav('/home')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
  if (!on) return <div className="narrow soc"><div className="hdr">{back}<div className="grow"><h1>{t('Community')}</h1></div></div>
    <EmptyState icon="people" text={user?.acting ? t('The Community is not available while you lead a client.') : t('The Community is for the members of the Habcore gym. Join the gym with the code from your trainer first.')} /></div>
  if (failed && !me) return <div className="narrow soc"><div className="hdr">{back}<div className="grow"><h1>{t('Community')}</h1></div></div>
    <EmptyState icon="people" text={t('Could not load the Community. Check your connection and try again.')}><Button variant="tinted" onClick={load}>{t('Try again')}</Button></EmptyState></div>
  if (!me) return <div className="narrow soc"><div className="hdr">{back}<div className="grow"><h1>{t('Community')}</h1></div></div><p className="muted" style={{ textAlign: 'center', margin: '24px 0' }}>{t('Loading…')}</p></div>
  if (!me.joined) return <div className="narrow soc"><div className="hdr">{back}<div className="grow"><h1>{t('Community')}</h1></div></div>
    <ConsentScreen me={me} onJoined={load} /></div>
  const refresh = () => { load(); setTick(n => n + 1) }
  return <div className="narrow soc" data-testid="soc-page">
    <div className="hdr">
      {back}
      <div className="grow"><h1>{t('Community')}</h1><div className="sub">{tn('{0} person', '{0} people', me.people)}</div></div>
      <button className="iconbtn soc-ib" onClick={() => activitySheet(() => setMe(x => ({ ...x, unseen: 0 })))} aria-label={me.unseen ? t('Notifications') + ' (' + me.unseen + ')' : t('Notifications')} data-testid="soc-bell">
        <Icon name="bell" />{me.unseen > 0 && <span className="soc-badge" aria-hidden="true">{me.unseen > 9 ? '9+' : me.unseen}</span>}</button>
      <button className="iconbtn soc-ib" onClick={() => settingsSheet(me, { nav, onChange: settings => setMe(x => ({ ...x, settings })), onLeft: load })} aria-label={t('Community settings')} data-testid="soc-settings-open"><Icon name="gear" /></button>
    </div>
    {me.suspended && <div className="card soc-warn" role="status">{t('The gym has paused your part in the Community. You can read, but others do not see you and you cannot like, comment or follow. Ask your trainer.')}</div>}
    <button type="button" className="card soc-mine" onClick={() => profileSheet(me.me.id)} data-testid="soc-my-profile">
      <Face who={me.me} size={44} />
      <span className="soc-who-t"><b>{me.me.name}</b><span className="small dim">{t('My profile')} · {me.followers} {t('followers')} · {me.followingCount} {t('following')}</span></span>
      <Icon name="chevronRight" className="chev" />
    </button>
    {me.staff && <button type="button" className="card soc-mine soc-modrow" onClick={() => modSheet(n => setMe(x => ({ ...x, reports: n })))} data-testid="soc-mod-open">
      <span className="lrow-i" style={{ background: 'var(--surface-3)' }} aria-hidden="true"><Icon name="shield" /></span>
      <span className="soc-who-t"><b>{t('Moderation')}</b><span className="small dim">{me.reports > 0 ? tn('{0} open report', '{0} open reports', me.reports) : t('No open reports.')}</span></span>
      {me.reports > 0 && <span className="soc-badge" aria-hidden="true">{me.reports > 9 ? '9+' : me.reports}</span>}
      <Icon name="chevronRight" className="chev" />
    </button>}
    <Segmented className="soc-tabs" value={tab} onChange={setTab} options={[{ value: 'wall', label: t('Wall') }, { value: 'people', label: t('People') }, { value: 'gym', label: t('Week') }]} />
    {tab === 'wall' && <>
      <div className="soc-scope-row" role="group" aria-label={t('Whose workouts')}>
        {[['all', t('Everyone')], ['following', t('Followed')]].map(([k, l]) =>
          <button key={k} type="button" className={'chip nocap' + (scope === k ? ' on' : '')} aria-pressed={scope === k} onClick={() => setScope(k)} data-testid={'soc-scope-' + k}>{l}</button>)}
        <span className="grow" />
        <button className="iconbtn" onClick={refresh} aria-label={t('Refresh')} title={t('Refresh')} data-testid="soc-refresh"><Icon name="reset" /></button>
      </div>
      <Wall scope={scope} body={body} tick={tick} />
    </>}
    {tab === 'people' && <PeopleTab key={tick} />}
    {tab === 'gym' && <GymWeek key={tick} />}
  </div>
}
