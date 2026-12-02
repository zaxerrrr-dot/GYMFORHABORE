// Habcore Gym (kl20, local patch 0022): the pieces of "Społeczność" (views/Social.jsx): a person's
// face, a workout card of the wall, the workout's sheet with likes and comments, a public profile,
// the consent screen, the privacy settings, reports and the staff's moderation list.
// Everything is read from the server when shown (lib/social.js); nothing of other people is stored.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { workoutTitle } from '../lib/led-title.js'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t, tn, getLang, dateLocale } from '../lib/i18n.js'
import { fmtDate, fmtDur, fmtVol, fmtNum, exerciseNameText, todayISO } from '../lib/format.js'
import { setLabel } from '../lib/history.js'
import { hasCompletedWork } from '../lib/workout-model.js'
import { EXIDX } from '../lib/exercises.js'
import { loadOfWorkouts } from '../lib/muscles.js'
import { topExercises } from '../lib/workout-feed.js'
import { AVATAR_PRESETS, initialOf } from '../lib/avatar.js'
import { MOBILE, shareExport } from '../lib/mobile.js'
import {
  COMMENT_MAX, socialWorkout, socialLikes, socialLike, socialComment, socialCommentDelete, socialPeople, socialProfile, socialFollow,
  socialBlock, socialBlocks, socialActivity, socialSeen, socialReport, socialMod, socialModDo, socialExport, socialSettings,
  socialWithdraw, socialJoin, socialAvatarBlob, socialError, timeAgo, joinCards, withLike, activityText, weeksText, threadOf,
  visibilityOf, cachedMe, setCachedMe,
} from '../lib/social.js'
import { LegalLink } from '../lib/legal.jsx'
import { ledLabel } from './WorkoutFeed.jsx'
import { Button, SearchField, Segmented, Check, Switch, Row, SelectRow, Section, TextArea } from './ui.jsx'
import { confirmSheet } from '../sheets.jsx'
import { buddyOn, startWithBuddy } from './Buddy.jsx'
import BodyMap from './BodyMap.jsx'
import Glyph from './Glyph.jsx'
import Icon from './Icon.jsx'

const openSheet = (render, opts) => useUI.getState().openSheet(render, opts)
const toast = m => { try { useUI.getState().toast(m) } catch { /* none */ } }
const fail = e => toast(socialError(e))
const PRESET = Object.fromEntries(AVATAR_PRESETS.map(p => [p.id, p]))

/* ------------------------------------------------------------ faces */
// Object URLs of profile pictures, kept while the app runs: the same face is on many cards.
const faces = new Map()
function useFace(who) {
  const key = who?.av?.h ? who.id + ':' + who.av.h : null
  const [url, setUrl] = useState(() => (key && faces.get(key)) || null)
  useEffect(() => {
    if (!key) { setUrl(null); return }
    if (faces.has(key)) { setUrl(faces.get(key)); return }
    let live = true
    socialAvatarBlob(who.id).then(b => { const u = URL.createObjectURL(b); faces.set(key, u); if (live) setUrl(u) }).catch(() => {})
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return url
}
/** A person's mark: their picture, their icon, or their initial. Decorative: the name stands beside it. */
export function Face({ who, size = 40 }) {
  const url = useFace(who)
  const preset = who?.av?.preset ? PRESET[who.av.preset] : null
  return <span className={'soc-face' + (url ? ' photo' : '')} style={{ width: size, height: size, fontSize: Math.round(size * 0.44) }} aria-hidden="true">
    {url ? <img src={url} alt="" draggable="false" /> : preset ? <Glyph icon={preset.icon} emoji={preset.emoji} /> : initialOf(who?.name || '?') || '?'}
  </span>
}
export const TrainerTag = () => <span className="wf-role soc-role">{t('Trainer')}</span>
const Name = ({ who }) => <><b className="soc-name">{who?.name || '?'}</b>{who?.trainer && <TrainerTag />}</>

/* ------------------------------------------------------------ names of exercises */
const nameOfWith = names => id => (EXIDX[id] ? exerciseNameText(EXIDX[id]) : names?.[id]?.name || String(id || ''))

/* ------------------------------------------------------------ the card */
/**
 * One workout of the wall: who and when, the name, the key numbers, the muscles, the first
 * exercises, records; under it the like button with its counter and the comments counter.
 */
export function SocialCard({ c, names, body, onOpen, onProfile, onLike, onLikes }) {
  const w = c.w, f = c.facts
  const nameOf = useMemo(() => nameOfWith(names), [names])
  const load = useMemo(() => loadOfWorkouts([w]), [w])
  const hasMap = Object.values(load).some(v => v > 0)
  const top = topExercises(w, 3)
  const stats = [
    f.ms >= 60000 && [t('Time'), fmtDur(f.ms)],
    f.vol > 0 && [t('Volume'), fmtVol(f.vol, c.unit || 'kg')],
    [t('Sets / reps'), f.sets + ' / ' + fmtNum(f.reps)],
    [t('Exercises'), String(f.exercises)],
    f.kcal > 0 && [t('Calories'), (f.kcalEst ? t('approx.') + ' ' : '') + f.kcal + ' kcal'],
  ].filter(Boolean)
  return <article className="card soc-card" data-testid="soc-card" data-key={c.key}>
    <button type="button" className="soc-who" onClick={() => onProfile(c.o)} aria-label={t('Profile: {0}', c.o.name)}>
      <Face who={c.o} />
      <span className="soc-who-t"><span><Name who={c.o} /></span>
        <span className="small dim">{timeAgo(c.at)}{w.d ? ' · ' + fmtDate(w.d, true) : ''}</span></span>
    </button>
    <button type="button" className="soc-open" onClick={() => onOpen(c)} aria-label={workoutTitle(w) + ', ' + c.o.name}>
      <div className="wf-head">
        <div className="grow">
          <div className="wf-name">{workoutTitle(w)}</div>
          {w.led && <div className="wf-led small"><Icon name="person" />{ledLabel(w.led)}</div>}
        </div>
        {hasMap && <span className="wf-map" aria-hidden="true"><BodyMap aria-hidden="true" className="bm-mini" load={load} body={body} /></span>}
      </div>
      <div className="wf-stats">{stats.map(([k, v]) => <div key={k}><span className="wf-k">{k}</span><span className="wf-v">{v}</span></div>)}</div>
      {top.ids.length > 0 && <div className="wf-ex small muted">{top.ids.map(nameOf).join(' · ')}{top.more > 0 ? ' ' + t('+{0}', top.more) : ''}</div>}
      {f.prs > 0 && <div className="wf-foot small"><span className="pr"><Icon name="trophy" />{f.prs} PR</span></div>}
    </button>
    <div className="soc-bar">
      <button type="button" className={'soc-like' + (c.liked ? ' on' : '')} aria-pressed={!!c.liked} onClick={() => onLike(c)} data-testid="soc-like"
        aria-label={c.liked ? t('Unlike') : t('Like')}><Icon name="heart" /></button>
      <button type="button" className="soc-count" disabled={!c.likes} onClick={() => onLikes(c)} data-testid="soc-likes">{tn('{0} like', '{0} likes', c.likes)}</button>
      <span className="grow" />
      <button type="button" className="soc-count" onClick={() => onOpen(c, true)} data-testid="soc-comments"><Icon name="chat" />{tn('{0} comment', '{0} comments', c.comments)}</button>
    </div>
  </article>
}

/* ------------------------------------------------------------ a list of people */
function PeopleRows({ people, onProfile, onFollow, empty }) {
  if (!people.length) return <p className="muted" style={{ textAlign: 'center', margin: '18px 0' }}>{empty}</p>
  return <div className="soc-people">{people.map(p => <div key={p.id} className="soc-person" data-testid="soc-person">
    <button type="button" className="soc-who" onClick={() => onProfile(p)}>
      <Face who={p} size={36} />
      <span className="soc-who-t"><span><Name who={p} /></span>
        {p.me ? <span className="small dim">{t('You')}</span> : p.followsMe ? <span className="small dim">{t('Follows you')}</span> : null}</span>
    </button>
    {!p.me && onFollow && <Button size="sm" variant={p.following ? 'plain' : 'tinted'} onClick={() => onFollow(p)} data-testid="soc-follow">{p.following ? t('Following') : t('Follow')}</Button>}
  </div>)}</div>
}
export function PeopleSheet({ title, load, close }) {
  const [people, setPeople] = useState(null)
  const refresh = () => load().then(r => setPeople(r.people)).catch(e => { fail(e); setPeople([]) })
  useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const follow = p => socialFollow(p.id, !p.following).then(refresh).catch(fail)
  return <>
    <h3>{title}</h3>
    {!people ? <p className="muted">{t('Loading…')}</p>
      : <PeopleRows people={people} onProfile={p => { close(); profileSheet(p.id) }} onFollow={follow} empty={t('Nobody here yet.')} />}
    <Button variant="ghost" className="dim" onClick={close}>OK</Button>
  </>
}
export const likesSheet = c => openSheet(close => <PeopleSheet title={t('Liked by')} load={() => socialLikes(c.o.id, c.w.id)} close={close} />)

/** The people tab: a search over everyone in the Community. */
export function PeopleTab() {
  const [query, setQuery] = useState('')
  const [people, setPeople] = useState(null)
  const seq = useRef(0)
  const load = useCallback(v => { const n = ++seq.current; socialPeople(v).then(r => { if (n === seq.current) setPeople(r.people) }).catch(e => { fail(e); setPeople([]) }) }, [])
  useEffect(() => { const id = setTimeout(() => load(query), query ? 250 : 0); return () => clearTimeout(id) }, [query, load])
  const follow = p => socialFollow(p.id, !p.following).then(() => load(query)).catch(fail)
  return <div data-testid="soc-people-tab">
    <SearchField value={query} onChange={e => setQuery(e.target.value)} onClear={() => setQuery('')} placeholder={t('Search people in the gym')} aria-label={t('Search people in the gym')} data-testid="soc-search" />
    <div style={{ height: 8 }} />
    {!people ? <p className="muted">{t('Loading…')}</p>
      : <PeopleRows people={people} onProfile={p => profileSheet(p.id)} onFollow={follow} empty={query ? t('Nobody by that name in the Community.') : t('Nobody here yet.')} />}
  </div>
}

/* ------------------------------------------------------------ reporting */
const REASONS = () => [['offensive', t('Rude or offensive')], ['harassment', t('Harassment')], ['spam', t('Spam')], ['personal', t('Somebody’s private data')], ['other', t('Something else')]]
function ReportSheet({ target, what, close }) {
  const [reason, setReason] = useState('offensive')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const send = () => { setBusy(true); socialReport({ ...target, reason, note }).then(() => { toast(t('Thank you. The gym’s staff will look at it.')); close() }).catch(e => { fail(e); setBusy(false) }) }
  return <>
    <h3>{t('Report')}</h3>
    <p className="muted small">{what}</p>
    <div className="soc-reasons" role="radiogroup" aria-label={t('Reason')}>{REASONS().map(([k, l]) =>
      <button key={k} type="button" role="radio" aria-checked={reason === k} className={'chip nocap' + (reason === k ? ' on' : '')} onClick={() => setReason(k)}>{l}</button>)}</div>
    <TextArea rows={2} maxLength={300} value={note} onChange={e => setNote(e.target.value)} placeholder={t('Anything to add? (optional)')} aria-label={t('Anything to add? (optional)')} />
    <div style={{ height: 10 }} />
    <Button variant="primary" disabled={busy} onClick={send} data-testid="soc-report-send">{t('Send report')}</Button>
    <Button variant="ghost" onClick={close}>{t('Cancel')}</Button>
  </>
}
export const reportSheet = (target, what) => openSheet(close => <ReportSheet target={target} what={what} close={close} />)

/* ------------------------------------------------------------ a workout with its thread */
function WorkoutSheet({ oid, wid, focus = false, close, onChange }) {
  const body = useStore(s => s.S.body)
  const [d, setD] = useState(null)
  const [gone, setGone] = useState(false)
  const [text, setText] = useState('')
  const [re, setRe] = useState(null)
  const [busy, setBusy] = useState(false)
  const box = useRef(null)
  const load = () => socialWorkout(oid, wid).then(r => { setD(r); onChange?.(r.card) }).catch(e => { if (e?.status === 404) setGone(true); else fail(e) })
  useEffect(() => { load() }, [oid, wid]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (focus && d) setTimeout(() => box.current?.focus(), 80) }, [!!d]) // eslint-disable-line react-hooks/exhaustive-deps
  if (gone) return <><h3>{t('Workout')}</h3><p className="muted">{t('This workout is no longer public.')}</p><Button variant="ghost" onClick={close}>OK</Button></>
  if (!d) return <p className="muted">{t('Loading…')}</p>
  const c = d.card, w = c.w, f = c.facts
  const nameOf = nameOfWith(d.names)
  const load2 = loadOfWorkouts([w])
  const like = () => socialLike(oid, wid, !c.liked).then(r => { const card = { ...c, likes: r.likes, liked: r.liked }; setD(x => ({ ...x, card })); onChange?.(card) }).catch(fail)
  const send = () => {
    const v = text.trim(); if (!v || busy) return
    setBusy(true)
    socialComment(oid, wid, v, re?.id).then(() => { setText(''); setRe(null); return load() }).catch(fail).finally(() => setBusy(false))
  }
  const del = cm => confirmSheet({ title: t('Delete this comment?'), message: cm.text.slice(0, 140), confirmText: t('Delete'), danger: true, onConfirm: () => socialCommentDelete(cm.id).then(load).catch(fail) })
  const thread = threadOf(d.comments)
  return <div data-testid="soc-workout">
    <button type="button" className="soc-who" onClick={() => { close(); profileSheet(c.o.id) }}>
      <Face who={c.o} />
      <span className="soc-who-t"><span><Name who={c.o} /></span><span className="small dim">{fmtDate(w.d, true)} · {timeAgo(c.at)}</span></span>
    </button>
    <h3 style={{ margin: '10px 0 2px' }}>{workoutTitle(w)}</h3>
    {w.led && <div className="wf-led small"><Icon name="person" />{ledLabel(w.led)}</div>}
    <div className="wf-stats">{[
      f.ms >= 60000 && [t('Time'), fmtDur(f.ms)], f.vol > 0 && [t('Volume'), fmtVol(f.vol, c.unit || 'kg')],
      [t('Sets / reps'), f.sets + ' / ' + fmtNum(f.reps)], [t('Exercises'), String(f.exercises)],
    ].filter(Boolean).map(([k, v]) => <div key={k}><span className="wf-k">{k}</span><span className="wf-v">{v}</span></div>)}</div>
    {Object.values(load2).some(v => v > 0) && <div className="soc-map" aria-hidden="true"><BodyMap aria-hidden="true" load={load2} body={body} /></div>}
    <div className="list" style={{ margin: '12px 0' }}>{w.entries.map((e, i) => <div key={i} className="item">
      <div className="grow"><div className="tt">{nameOf(e.id)}{w.prs.includes(e.id) && <span className="pr" style={{ marginInlineStart: 6 }}><Icon name="trophy" />PR</span>}</div>
        <div className="ss">{(e.sets || []).filter(hasCompletedWork).map(s => setLabel(e.id, s, e.target)).join(' · ') || t('no sets')}</div></div>
    </div>)}</div>
    <div className="soc-bar">
      <button type="button" className={'soc-like' + (c.liked ? ' on' : '')} aria-pressed={!!c.liked} onClick={like} aria-label={c.liked ? t('Unlike') : t('Like')}><Icon name="heart" /></button>
      <button type="button" className="soc-count" disabled={!c.likes} onClick={() => likesSheet(c)}>{tn('{0} like', '{0} likes', c.likes)}</button>
      <span className="grow" />
      {!c.mine && <button type="button" className="wf-link small" onClick={() => reportSheet({ kind: 'workout', id: oid, wid }, c.o.name + ': ' + workoutTitle(w))}>{t('Report')}</button>}
    </div>
    <h4 className="sec" style={{ marginTop: 10 }}>{t('Comments')}{thread.length ? ` (${thread.length})` : ''}</h4>
    {thread.length === 0 && <p className="small dim" style={{ margin: '0 0 8px' }}>{t('No comments yet. Be the first to say something nice.')}</p>}
    {thread.map(cm => <div key={cm.id} className={'wf-note soc-comment' + (cm.by?.trainer ? ' trainer' : '')} data-testid="soc-comment">
      <div className="wf-note-h small"><Face who={cm.by} size={22} /><Name who={cm.by} /><span className="dim">{timeAgo(cm.at)}</span></div>
      {cm.parent && <div className="soc-re small dim">{t('In reply to {0}', cm.parent.by?.name || '?')}: {cm.parent.text.slice(0, 60)}{cm.parent.text.length > 60 ? '…' : ''}</div>}
      <div className="wf-note-t">{cm.text}</div>
      <div className="wf-note-a small">
        {d.canComment && <button type="button" className="wf-link" onClick={() => { setRe(cm); box.current?.focus() }}>{t('Reply')}</button>}
        {cm.canDelete && <button type="button" className="wf-link danger" onClick={() => del(cm)} data-testid="soc-comment-del">{t('Delete')}</button>}
        {!cm.mine && <button type="button" className="wf-link" onClick={() => reportSheet({ kind: 'comment', cid: cm.id }, cm.by.name + ': ' + cm.text.slice(0, 120))} data-testid="soc-comment-report">{t('Report')}</button>}
      </div>
    </div>)}
    {d.canComment ? <div className="wf-compose">
      {re && <div className="soc-re small" style={{ alignSelf: 'stretch' }}>{t('In reply to {0}', re.by?.name || '?')} <button type="button" className="wf-link" onClick={() => setRe(null)}>{t('Cancel')}</button></div>}
      <textarea ref={box} className="input" rows={2} maxLength={COMMENT_MAX} value={text} placeholder={t('Write a comment…')} aria-label={t('Write a comment…')} onChange={e => setText(e.target.value)} data-testid="soc-comment-box" />
      <Button size="sm" variant="primary" icon="plus" disabled={busy || !text.trim()} onClick={send} data-testid="soc-comment-send">{t('Add comment')}</Button>
    </div> : <p className="small dim">{t('The gym has paused your part in the Community.')}</p>}
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>OK</Button>
  </div>
}
export const workoutSheet = (oid, wid, { focus = false, onChange } = {}) => openSheet(close => <WorkoutSheet oid={oid} wid={wid} focus={focus} close={close} onChange={onChange} />)

/* ------------------------------------------------------------ a public profile */
const sinceText = iso => { try { const s = new Date(iso + 'T12:00:00').toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' }); return s } catch { return '' } }
function ProfileSheet({ id, close }) {
  const body = useStore(s => s.S.body)
  const [p, setP] = useState(null)
  const [gone, setGone] = useState(false)
  const [busy, setBusy] = useState(false)
  const load = () => socialProfile(id).then(setP).catch(e => { if (e?.status === 404) setGone(true); else fail(e) })
  useEffect(() => { load() }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (gone) return <><h3>{t('Profile')}</h3><p className="muted">{t('This profile is not available.')}</p><Button variant="ghost" onClick={close}>OK</Button></>
  if (!p) return <p className="muted">{t('Loading…')}</p>
  const who = p.who, st = p.stats
  const nameOf = nameOfWith(p.names)
  const follow = () => { setBusy(true); socialFollow(id, !p.following).then(r => setP(x => ({ ...x, following: r.following, followers: r.followers }))).then(load).catch(fail).finally(() => setBusy(false)) }
  const block = () => confirmSheet({
    title: t('Block {0}?', who.name), message: t('You will not see each other in the Community: no profile, no workouts, no comments. Following ends on both sides. You can unblock in the Community settings.'),
    confirmText: t('Block'), danger: true, onConfirm: () => socialBlock(id, true).then(() => { toast(t('Blocked.')); close() }).catch(fail),
  })
  const more = () => socialProfile(id, p.next).then(r => setP(x => ({ ...x, cards: joinCards(x.cards, r.cards), next: r.next, names: { ...x.names, ...r.names } }))).catch(fail)
  const onCard = card => setP(x => ({ ...x, cards: x.cards.map(c => (c.key === card.key ? card : c)) }))
  const like = c => socialLike(c.o.id, c.w.id, !c.liked).then(r => setP(x => ({ ...x, cards: withLike(x.cards, c.key, r) }))).catch(fail)
  const tiles = st ? [
    [t('Workouts this month'), String(st.month)],
    [t('Public workouts'), String(st.workouts)],
    st.volume != null && [t('Total volume'), fmtVol(st.volume, st.unit)],
    st.streak != null && [t('Streak'), weeksText(st.streak)],
    st.best > 0 && [t('Best streak'), weeksText(st.best)],
    st.body && [t('Body weight'), fmtNum(st.body.w) + ' ' + st.body.unit],
  ].filter(Boolean) : []
  return <div data-testid="soc-profile">
    <div className="soc-prof-h">
      <Face who={who} size={72} />
      <div className="grow">
        <div className="soc-prof-n"><Name who={who} /></div>
        {p.since && <div className="small dim">{t('At Habcore since {0}', sinceText(p.since))}</div>}
        <div className="soc-prof-c small">
          <button type="button" className="wf-link" disabled={p.locked} onClick={() => openSheet(cl => <PeopleSheet title={t('Followers')} load={() => socialPeople('', 'followers', id)} close={cl} />)}><b>{p.followers}</b> {t('followers')}</button>
          <button type="button" className="wf-link" disabled={p.locked} onClick={() => openSheet(cl => <PeopleSheet title={t('Followed')} load={() => socialPeople('', 'following', id)} close={cl} />)}><b>{p.followingCount}</b> {t('following')}</button>
        </div>
      </div>
    </div>
    {!p.me && <div className="row" style={{ gap: 8, margin: '10px 0' }}>
      <Button variant={p.following ? 'plain' : 'primary'} disabled={busy} onClick={follow} data-testid="soc-prof-follow">{p.following ? t('Following') : t('Follow')}</Button>
      {/* "Trening z kumplem" (kl23): a workout together, the invitation sent at once. */}
      {buddyOn() && <Button variant="tinted" icon="people" onClick={() => { close(); startWithBuddy({ person: { id, name: who.name } }) }} data-testid="soc-prof-buddy">{t('Train together')}</Button>}
    </div>}
    {p.followsMe && !p.me && <div className="small dim">{t('Follows you')}</div>}
    {p.locked ? <p className="muted" data-testid="soc-locked"><Icon name="lock" /> {t('Only the people {0} follows can see this profile.', who.name)}</p> : <>
      <div className="wf-stats soc-tiles">{tiles.map(([k, v]) => <div key={k}><span className="wf-k">{k}</span><span className="wf-v">{v}</span></div>)}</div>
      {st.fav?.length > 0 && <><h4 className="sec">{t('Favourite exercises')}</h4>
        <div className="small">{st.fav.map(x => nameOf(x.id)).join(' · ')}</div></>}
      {st.records?.length > 0 && <><h4 className="sec">{t('Records')}</h4>
        <div className="list">{st.records.map(r => <div key={r.id} className="item"><div className="grow"><div className="tt">{nameOf(r.id)}</div>
          <div className="ss">{fmtNum(r.w)} {st.unit} × {r.r} · {fmtDate(r.d, true)}</div></div><Icon name="trophy" className="pr" /></div>)}</div></>}
      <h4 className="sec">{t('Public workouts')}</h4>
      {p.cards.length === 0 && <p className="muted small">{p.me ? t('None of your workouts is public yet.') : t('No public workouts yet.')}</p>}
      {p.cards.map(c => <SocialCard key={c.key} c={c} names={p.names} body={body} onProfile={() => {}} onLike={like} onLikes={likesSheet}
        onOpen={(card, focus) => workoutSheet(card.o.id, card.w.id, { focus, onChange: onCard })} />)}
      {p.next && <Button variant="tinted" onClick={more}>{t('Show more')}</Button>}
    </>}
    {!p.me && <div className="soc-prof-a small">
      <button type="button" className="wf-link danger" onClick={block} data-testid="soc-block">{t('Block')}</button>
      <button type="button" className="wf-link" onClick={() => reportSheet({ kind: 'profile', id }, who.name)} data-testid="soc-prof-report">{t('Report profile')}</button>
    </div>}
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>OK</Button>
  </div>
}
export const profileSheet = id => openSheet(close => <ProfileSheet id={id} close={close} />)

/* ------------------------------------------------------------ activity */
function ActivitySheet({ close, onSeen }) {
  const [items, setItems] = useState(null)
  useEffect(() => { socialActivity().then(r => { setItems(r.items); socialSeen().then(onSeen).catch(() => {}) }).catch(e => { fail(e); setItems([]) }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const open = a => { close(); if (a.w) workoutSheet(a.o, a.w); else profileSheet(a.from.id) }
  return <div data-testid="soc-activity">
    <h3>{t('Notifications')}</h3>
    {!items ? <p className="muted">{t('Loading…')}</p> : !items.length ? <p className="muted">{t('Nothing new. Likes, comments and new followers will show here.')}</p>
      : items.map(a => <button key={a.id} type="button" className={'soc-act' + (a.fresh ? ' fresh' : '')} onClick={() => open(a)}>
        <Face who={a.from} size={34} />
        <span className="soc-who-t"><span>{activityText(a)}</span>{a.text && <span className="small muted soc-act-x">{a.text}</span>}<span className="small dim">{timeAgo(a.at)}</span></span>
      </button>)}
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>OK</Button>
  </div>
}
export const activitySheet = onSeen => openSheet(close => <ActivitySheet close={close} onSeen={onSeen} />)

/* ------------------------------------------------------------ rules, consent */
export function RulesText() {
  return <div className="soc-rules small">
    <p>{t('The Community is for people who train at Habcore. Be kind: cheer, ask, advise. No insults, no mocking of anyone’s body, results or technique, no harassment, no ads or spam, nobody’s private data.')}</p>
    <p>{t('You can report any comment or profile and block anyone. The gym’s trainers and administrator look at reports, hide or delete comments and can pause a person’s part in the Community.')}</p>
    <p>{t('More in the Terms and the Privacy policy:')} <LegalLink kind="terms">{t('Terms')}</LegalLink> · <LegalLink kind="privacy">{t('Privacy policy')}</LegalLink></p>
  </div>
}
export const rulesSheet = () => openSheet(close => <><h3>{t('Community rules')}</h3><RulesText /><Button variant="ghost" onClick={close}>OK</Button></>)

/** First visit: what this is, the consent in its own words, which workouts go public, and the yes. */
export function ConsentScreen({ me, onJoined }) {
  const [agree, setAgree] = useState(false)
  const [scope, setScope] = useState('new')
  const [busy, setBusy] = useState(false)
  const pl = String(getLang() || '').toLowerCase().startsWith('pl')
  const join = () => {
    setBusy(true)
    socialJoin(me.consent.hash, scope, getLang()).then(() => { setCachedMe(null); onJoined() }).catch(e => { fail(e); setBusy(false) })
  }
  const scopes = [
    ['new', t('Only new workouts'), t('From now on. What you did before stays private.')],
    ['all', t('All my workouts'), t('Also the ones you have done so far.')],
    ['none', t('None for now'), t('You pick the public ones yourself, one by one.')],
  ]
  return <div className="soc-consent" data-testid="soc-consent">
    <div className="card">
      <h3 style={{ marginTop: 0 }}>{t('The Habcore Community')}</h3>
      <p>{t('See how others at the gym train, follow them, like and comment on workouts, and share your own.')}</p>
      <ul className="soc-points small">
        <li><Icon name="check" /> {t('Taking part is up to you. Nothing of yours is shown until you join.')}</li>
        <li><Icon name="check" /> {t('Only people of the Habcore gym who joined too can see it. Nobody outside.')}</li>
        <li><Icon name="check" /> {t('You choose which workouts are public, one by one or by default.')}</li>
        <li><Icon name="lock" /> {t('Never shown: your notes with your trainer, photos, heart rate. Body data (weight, BMI, composition) only if you switch it on yourself.')}</li>
        <li><Icon name="check" /> {t('You can leave at any time. Your profile and workouts disappear at once.')}</li>
      </ul>
      {me.people > 0 && <p className="small dim">{tn('{0} person has joined already.', '{0} people have joined already.', me.people)}</p>}
    </div>
    <div className="card">
      <h3 style={{ marginTop: 0 }}>{t('Which workouts do you want to share?')}</h3>
      <div role="radiogroup" aria-label={t('Which workouts do you want to share?')}>{scopes.map(([k, title, sub]) =>
        <button key={k} type="button" role="radio" aria-checked={scope === k} className={'soc-scope' + (scope === k ? ' on' : '')} onClick={() => setScope(k)} data-testid={'soc-scope-' + k}>
          <span className="soc-radio" aria-hidden="true" /><span><b>{title}</b><span className="small dim">{sub}</span></span>
        </button>)}</div>
      <p className="small dim">{t('You can change this later, also for each workout.')}</p>
    </div>
    <div className="card">
      <h3 style={{ marginTop: 0 }}>{t('Your consent')}</h3>
      <p className="soc-consent-t small" data-testid="soc-consent-text">{pl ? me.consent.pl : me.consent.en}</p>
      <div className="soc-agree">
        <Check checked={agree} onChange={setAgree} label={t('I agree to share my public workouts and profile with the members of the Habcore gym, as described above.')} />
        <span onClick={() => setAgree(v => !v)}>{t('I agree to share my public workouts and profile with the members of the Habcore gym, as described above.')}</span>
      </div>
      <div className="small" style={{ margin: '8px 0 12px' }}><button type="button" className="wf-link" onClick={rulesSheet}>{t('Community rules')}</button></div>
      <Button variant="primary" disabled={!agree || busy} onClick={join} data-testid="soc-join">{t('Join the Community')}</Button>
    </div>
  </div>
}

/* ------------------------------------------------------------ settings */
function BlockedSheet({ close }) {
  const [people, setPeople] = useState(null)
  const load = () => socialBlocks().then(r => setPeople(r.people)).catch(e => { fail(e); setPeople([]) })
  useEffect(() => { load() }, [])
  return <>
    <h3>{t('Blocked people')}</h3>
    {!people ? <p className="muted">{t('Loading…')}</p> : !people.length ? <p className="muted">{t('You have not blocked anyone.')}</p>
      : people.map(p => <div key={p.id} className="soc-person"><span className="grow"><b>{p.name}</b></span>
        <Button size="sm" onClick={() => socialBlock(p.id, false).then(load).catch(fail)}>{t('Unblock')}</Button></div>)}
    <Button variant="ghost" className="dim" onClick={close}>OK</Button>
  </>
}
async function downloadMine() {
  try {
    const json = JSON.stringify(await socialExport(), null, 2)
    const name = 'habcore-gym-spolecznosc-' + todayISO() + '.json'
    if (MOBILE) { await shareExport(json, name); return }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' })); a.download = name; a.click(); URL.revokeObjectURL(a.href)
    toast(t('Saved.'))
  } catch (e) { fail(e) }
}
function SettingsSheet({ me, close, onChange, onLeft, nav }) {
  const [s, setS] = useState(me.settings)
  const save = body => socialSettings(body).then(r => { setS(r.settings); setCachedMe(null); onChange?.(r.settings) }).catch(fail)
  const show = (k, v) => save({ show: { [k]: v } })
  const leave = () => confirmSheet({
    title: t('Leave the Community?'),
    message: t('Your profile and workouts disappear from the Community at once. Your likes, comments and follows are deleted, and so are the comments under your workouts. This cannot be undone. Your workouts themselves stay in the app.'),
    confirmText: t('Withdraw consent and leave'), danger: true,
    onConfirm: () => socialWithdraw().then(() => { setCachedMe(null); toast(t('You left the Community.')); close(); onLeft() }).catch(fail),
  })
  const sw = (k, title, subtitle) => <Row title={title} subtitle={subtitle}><Switch checked={s.show[k] === true} onChange={v => show(k, v)} aria-label={title} /></Row>
  return <div data-testid="soc-settings">
    <h3>{t('Community settings')}</h3>
    <Section title={t('Who sees what')}>
      <SelectRow title={t('Who can see my profile')} value={s.vis} stackedValue onChange={v => save({ vis: v })}
        options={[{ value: 'all', label: t('Everyone in the Community') }, { value: 'following', label: t('Only people I follow') }]} />
      <SelectRow title={t('New workouts')} value={s.def} stackedValue onChange={v => save({ def: v })}
        options={[{ value: 'gym', label: t('Public in the gym') }, { value: 'me', label: t('Only me and my trainer') }]} />
    </Section>
    <p className="small dim" style={{ margin: '-4px 4px 12px' }}>{t('You change a single workout in its summary: “Public in the gym” or “Only me and my trainer”.')}</p>
    <Section title={t('What my profile shows')}>
      {sw('workouts', t('My public workouts'))}
      {sw('volume', t('Loads and volume'))}
      {sw('records', t('Records'))}
      {sw('streak', t('Streak'))}
      {sw('body', t('Body weight'), t('From the Body module. Off unless you switch it on. BMI and body composition are never shown.'))}
      {sw('kcal', t('Calories of a workout'), t('Measured by a watch, or estimated from heart rate or time and body weight. Shown only on workouts public in the gym.'))}
    </Section>
    <Section>
      <Row icon="bell" title={t('Notifications')} subtitle={t('New follower, like, comment, reply')} accessory="chevron" onClick={() => { close(); nav('/settings/reminders') }} />
      <Row icon="shield" title={t('Blocked people')} accessory="chevron" onClick={() => openSheet(cl => <BlockedSheet close={cl} />)} />
      <Row icon="info" title={t('Community rules')} accessory="chevron" onClick={rulesSheet} />
      <Row icon="download" title={t('Download my Community data')} accessory="chevron" onClick={downloadMine} />
    </Section>
    <p className="small dim" style={{ margin: '0 4px 10px' }}>{t('You joined on {0}.', fmtDate(new Date(me.consent.at).toISOString().slice(0, 10), true))}</p>
    <Button variant="danger" onClick={leave} data-testid="soc-leave">{t('Withdraw consent and leave')}</Button>
    <Button variant="ghost" className="dim" onClick={close}>OK</Button>
  </div>
}
export const settingsSheet = (me, opts) => openSheet(close => <SettingsSheet me={me} close={close} {...opts} />)

/* ------------------------------------------------------------ staff */
const REASON_LABEL = () => Object.fromEntries(REASONS())
function ModSheet({ close, onChange }) {
  const [d, setD] = useState(null)
  const load = () => socialMod().then(r => { setD(r); onChange?.(r.open) }).catch(e => { fail(e); setD({ reports: [], hidden: [], bans: [] }) })
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const act = body => socialModDo(body).then(load).catch(fail)
  const ban = who => confirmSheet({
    title: t('Pause {0} in the Community?', who.name), message: t('Nobody will see their profile, workouts or comments, and they cannot like, comment or follow until you let them back.'),
    confirmText: t('Pause'), danger: true, onConfirm: () => act({ op: 'ban', id: who.id }),
  })
  if (!d) return <p className="muted">{t('Loading…')}</p>
  const labels = REASON_LABEL()
  const open = d.reports.filter(r => !r.done)
  return <div data-testid="soc-mod">
    <h3>{t('Moderation')}</h3>
    <h4 className="sec">{t('Reports')}{open.length ? ` (${open.length})` : ''}</h4>
    {!open.length && <p className="muted small">{t('No open reports.')}</p>}
    {open.map(r => <div key={r.id} className="wf-note" data-testid="soc-mod-report">
      <div className="wf-note-h small"><b>{r.kind === 'comment' ? t('Comment') : r.kind === 'profile' ? t('Profile') : t('Workout')}: {r.about.name}</b><span className="dim">{timeAgo(r.at)}</span></div>
      {r.text != null && <div className="wf-note-t">{r.text}</div>}
      {r.kind === 'comment' && r.text == null && <div className="small dim">{t('That comment is gone.')}</div>}
      <div className="small muted">{t('Reported by {0}', r.by.name)} · {labels[r.reason] || r.reason}{r.note ? ' · ' + r.note : ''}{r.hidden ? ' · ' + t('hidden') : ''}</div>
      <div className="wf-note-a small">
        {r.cid && r.text != null && !r.hidden && <button type="button" className="wf-link" onClick={() => act({ op: 'hide', cid: r.cid })}>{t('Hide')}</button>}
        {r.cid && r.text != null && <button type="button" className="wf-link danger" onClick={() => act({ op: 'delete', cid: r.cid })} data-testid="soc-mod-delete">{t('Delete')}</button>}
        {r.cid && r.hidden ? <button type="button" className="wf-link" onClick={() => act({ op: 'unhide', cid: r.cid })}>{t('Keep it')}</button>
          : <button type="button" className="wf-link" onClick={() => act({ op: 'dismiss', rid: r.id })}>{t('Dismiss')}</button>}
        <button type="button" className="wf-link danger" onClick={() => ban(r.about)}>{t('Pause this person')}</button>
      </div>
    </div>)}
    {d.hidden.length > 0 && <><h4 className="sec">{t('Hidden comments')}</h4>
      {d.hidden.map(c => <div key={c.id} className="wf-note">
        <div className="wf-note-h small"><b>{c.by.name}</b><span className="dim">{timeAgo(c.at)}</span></div>
        <div className="wf-note-t">{c.text}</div>
        <div className="wf-note-a small"><button type="button" className="wf-link" onClick={() => act({ op: 'unhide', cid: c.id })}>{t('Show again')}</button>
          <button type="button" className="wf-link danger" onClick={() => act({ op: 'delete', cid: c.id })}>{t('Delete')}</button></div>
      </div>)}</>}
    <h4 className="sec">{t('Paused people')}</h4>
    {!d.bans.length && <p className="muted small">{t('Nobody is paused.')}</p>}
    {d.bans.map(b => <div key={b.id} className="soc-person"><span className="grow"><b>{b.name}</b><div className="small dim">{timeAgo(b.at)}{b.by ? ' · ' + b.by : ''}</div></span>
      <Button size="sm" onClick={() => act({ op: 'unban', id: b.id })}>{t('Let back in')}</Button></div>)}
    {d.reports.some(r => r.done) && <><h4 className="sec">{t('Closed')}</h4>
      <div className="small dim">{d.reports.filter(r => r.done).slice(0, 20).map(r => <div key={r.id}>{r.about.name} · {labels[r.reason] || r.reason} · {r.done.by} · {timeAgo(r.done.at)}</div>)}</div></>}
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>OK</Button>
  </div>
}
export const modSheet = onChange => openSheet(close => <ModSheet close={close} onChange={onChange} />)

/* ------------------------------------------------------------ in the rest of the app */
/** Home: the way in. A line about what is new for someone who joined, an invitation for the rest. */
export function SocialHomeCard({ onOpen }) {
  const on = useStore(s => !!(s.user && s.config?.gymv2?.social && ['member', 'trainer', 'admin'].includes(s.config.gymv2.role) && !s.config.gymv2.acting && !s.user.acting))
  const [me, setMe] = useState(null)
  useEffect(() => { if (on) cachedMe().then(setMe).catch(() => {}) }, [on])
  if (!on) return null
  const sub = !me ? t('See how others at the gym train.')
    : !me.joined ? t('See how others at the gym train. You join when you want.')
      : me.unseen > 0 ? tn('{0} new notification', '{0} new notifications', me.unseen)
        : tn('{0} person in the Community', '{0} people in the Community', me.people)
  return <button type="button" className="card soc-home" onClick={onOpen} data-testid="home-social">
    <span className="lrow-i" style={{ background: 'var(--acc)' }} aria-hidden="true"><Icon name="people" /></span>
    <span className="soc-who-t"><b>{t('Community')}</b><span className="small dim">{sub}</span></span>
    {me?.joined && me.unseen > 0 && <span className="soc-badge" aria-hidden="true">{me.unseen > 9 ? '9+' : me.unseen}</span>}
    <Icon name="chevronRight" className="chev" />
  </button>
}
