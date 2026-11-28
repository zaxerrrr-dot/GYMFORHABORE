// Habcore Gym (kl20, local patch 0022): "Społeczność", the gym's community (api/gymv2/social.js).
// The calls, and the small pure helpers the screens share. Nothing here is kept on the device: the
// wall, the profiles and the comments live on the server and are read when the page is open.
import { api, apiBlob } from './api.js'
import { t, tn, dateLocale } from './i18n.js'

const get = p => api(p)
const post = (p, body) => api(p, { method: 'POST', body: JSON.stringify(body || {}) })
const q = o => Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&')

export const COMMENT_MAX = 500
export const socialMe = () => get('/api/social/me')
export const socialJoin = (hash, scope, lang) => post('/api/social/consent', { hash, agree: true, scope, lang })
export const socialWithdraw = () => post('/api/social/withdraw')
export const socialSettings = body => post('/api/social/settings', body)
export const socialWall = (scope, before) => get('/api/social/wall?' + q({ scope, before }))
export const socialWorkout = (id, wid) => get('/api/social/workout?' + q({ id, wid }))
export const socialLikes = (id, wid) => get('/api/social/likes?' + q({ id, wid }))
export const socialLike = (id, wid, on) => post('/api/social/like', { id, wid, on })
export const socialComment = (id, wid, text, re) => post('/api/social/comment', { id, wid, text, ...(re ? { re } : {}) })
export const socialCommentDelete = cid => post('/api/social/comment/delete', { cid })
export const socialPeople = (query, kind, id) => get('/api/social/people?' + q({ q: query, kind, id }))
export const socialProfile = (id, before) => get('/api/social/profile?' + q({ id, before }))
export const socialFollow = (id, on) => post('/api/social/follow', { id, on })
export const socialBlock = (id, on) => post('/api/social/block', { id, on })
export const socialBlocks = () => get('/api/social/blocks')
export const socialActivity = () => get('/api/social/activity')
export const socialSeen = () => post('/api/social/activity/seen')
export const socialGym = () => get('/api/social/gym')
export const socialReport = body => post('/api/social/report', body)
export const socialMod = () => get('/api/social/mod')
export const socialModDo = body => post('/api/social/mod', body)
export const socialExport = () => get('/api/social/export')
export const socialAvatarBlob = id => apiBlob('/api/social/avatar?id=' + encodeURIComponent(id), { expectSize: 64 * 1024 })

/** Whether this account can open the Community at all: gym mode with it on, in the gym, not leading. */
export const socialOn = (config, user) => !!(user && config?.gymv2?.social && ['member', 'trainer', 'admin'].includes(config.gymv2.role) && !config.gymv2.acting && !user.acting)

/** What a refusal means, in words. */
export function socialError(e) {
  const c = e?.code
  if (c === 'rate-limited') return t('Slow down a little and try again in a moment.')
  if (c === 'bad-words') return t('Please keep it friendly: this comment has words we do not use here.')
  if (c === 'suspended') return t('The gym has paused your part in the Community.')
  if (c === 'no-workout') return t('This workout is no longer public.')
  if (c === 'no-comment') return t('That comment is gone.')
  if (c === 'no-profile') return t('This profile is not available.')
  if (c === 'no-consent') return t('Join the Community first.')
  if (c === 'empty') return t('Write something first.')
  if (c === 'too-long') return t('That is too long.')
  return t('Something went wrong. Try again.')
}

/** "5 min ago", "yesterday", then the date; in the app's language. */
export function timeAgo(ms, now = Date.now()) {
  const d = Math.max(0, now - (Number(ms) || 0))
  const min = Math.floor(d / 60000), h = Math.floor(d / 3600000), days = Math.floor(d / 86400000)
  try {
    if (min < 1) return t('just now')
    const rtf = new Intl.RelativeTimeFormat(dateLocale(), { numeric: 'auto', style: 'short' })
    if (min < 60) return rtf.format(-min, 'minute')
    if (h < 24) return rtf.format(-h, 'hour')
    if (days < 7) return rtf.format(-days, 'day')
    const dt = new Date(ms)
    return dt.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', ...(dt.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) })
  } catch { return '' }
}

/** Pages of cards joined: no card twice (a workout finished while the wall was open shifts the pages). */
export function joinCards(have, more) {
  const seen = new Set(have.map(c => c.key))
  return [...have, ...more.filter(c => !seen.has(c.key))]
}
/** A card with its like state changed. */
export const withLike = (cards, key, r) => cards.map(c => (c.key === key ? { ...c, likes: r.likes, liked: r.liked } : c))
/** One line of the activity list. */
export function activityText(a) {
  const n = a?.from?.name || '?'
  if (a.t === 'follow') return t('{0} follows you', n)
  if (a.t === 'like') return a.wname ? t('{0} likes your workout “{1}”', n, a.wname) : t('{0} likes your workout', n)
  if (a.t === 'reply') return t('{0} replied to your comment', n)
  return a.wname ? t('{0} commented on your workout “{1}”', n, a.wname) : t('{0} commented on your workout', n)
}
/** "3 weeks" for a streak. */
export const weeksText = n => tn('{0} week', '{0} weeks', n)
/** The comments as a thread: each one with the comment it answers (if that one is still shown). */
export function threadOf(comments) {
  const by = new Map((comments || []).map(c => [c.id, c]))
  return (comments || []).map(c => ({ ...c, parent: c.re ? by.get(c.re) || null : null }))
}
/** The default in force at `ts` (api/gymv2/social.js defAt): the last change at or before it, 'me' before the first. */
export function defAt(defLog, ts) {
  let out = 'me'
  for (const e of Array.isArray(defLog) ? defLog : []) { if ((Number(e?.at) || 0) <= ts) out = e.def === 'gym' ? 'gym' : 'me'; else break }
  return out
}
/** The workout's own choice, else the default that was in force when it ended: 'gym' | 'me'. */
export function visibilityOf(w, defLog = []) {
  if (w?.vis === 'gym' || w?.vis === 'me') return w.vis
  return defAt(defLog, Number(w?.end) || Number(w?.start) || 0)
}

// One copy of "me in the Community" for the screens that only need to know whether to show
// something (Home's card, a workout's visibility row). Asked again after `maxAge`.
let meCache = null, meAt = 0, mePending = null
export function cachedMe(maxAge = 60000) {
  if (meCache && Date.now() - meAt < maxAge) return Promise.resolve(meCache)
  if (!mePending) mePending = socialMe().then(m => { meCache = m; meAt = Date.now(); return m }).finally(() => { mePending = null })
  return mePending
}
export const setCachedMe = m => { meCache = m; meAt = m ? Date.now() : 0 }
