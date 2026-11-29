// Habcore Gym (local patch 0028, kl26): notifications in the phone app without Web Push.
//
// The iPhone app is a WebView, and iOS gives Web Push only to a web app added to the Home Screen,
// so a like, a comment, a trainer's note or a buddy invitation never reached an iPhone. The server
// now also keeps each of them as a notice (api/app-notices.js, GET /api/notices) and the app reads
// them three ways:
//   1. when it opens and every minute while it is open: a toast in the app, the badge goes to 0;
//   2. in the background, when iOS lets it (InboxCheckPlugin.swift, BGAppRefreshTask): a local
//      notification and the number on the icon. iOS decides when that runs: usually tens of minutes
//      to a few hours apart, less often for an app opened rarely, never after it was swiped away
//      in the app switcher or with Background App Refresh / Low Power Mode off;
//   3. with a paid Apple Developer account and the server's APNS=on: at once, over APNs
//      (a build switched on with ustaw-push.command; docs/APNS.md).
// Device-specific choice (localStorage), like the Live Activity's switch: on unless switched off,
// and nothing happens before iOS was asked for its permission.
import { MOBILE } from './mobile.js'
import { api, remoteAuth } from './api.js'
import { deviceId } from './push.js'
import { t } from './i18n.js'

const KEY = 'gym_notices_v1'
export const POLL_MS = 60e3
const READ_AFTER_MS = 2500
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {} } catch { return {} } }
const write = patch => { try { localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch })) } catch { /* private mode */ } }
export const noticesOff = () => read().off === true
export const noticesAsked = () => read().asked === true
export const setNoticesAsked = () => write({ asked: true })
export const lastNotice = () => Number(read().last) || 0

/** The iPhone app (the native side is iOS only; Android keeps its own reminders). */
export const iosApp = () => { try { return MOBILE && globalThis.Capacitor?.getPlatform?.() === 'ios' } catch { return false } }

let pluginP = null
const plugin = () => pluginP || (pluginP = (async () => {
  if (!MOBILE) return null
  const { registerPlugin, Capacitor } = await import('@capacitor/core')
  if (Capacitor.getPlatform?.() !== 'ios') return null
  return registerPlugin('InboxCheck')
})().catch(() => null))
const localN = () => import('@capacitor/local-notifications').then(m => m.LocalNotifications).catch(() => null)

/** iOS's answer about notifications: 'granted' | 'denied' | 'prompt' | 'unknown'. */
export async function noticePermission () {
  const L = await localN()
  if (!L) return 'unknown'
  try { const p = await L.checkPermissions(); return p.display === 'granted' ? 'granted' : p.display === 'denied' ? 'denied' : 'prompt' } catch { return 'unknown' }
}

/** Asks iOS (alerts, sounds and the badge). Resolves to whether it is allowed now. */
export async function askNoticePermission () {
  setNoticesAsked()
  const L = await localN()
  if (!L) return false
  try { return (await L.requestPermissions())?.display === 'granted' } catch { return false }
}

/** What the phone can do: { native, apnsBuilt, apnsOn, refresh: 'available'|'denied'|'restricted'|'unknown' }. */
export async function noticeStatus () {
  const p = await plugin()
  if (!p) return { native: false, apnsBuilt: false, apnsOn: false, refresh: 'unknown', token: '' }
  try { const r = await p.status(); return { native: true, apnsBuilt: !!r.apnsBuilt, apnsOn: !!r.apnsOn, refresh: r.refresh || 'unknown', token: r.token || '' } }
  catch { return { native: true, apnsBuilt: false, apnsOn: false, refresh: 'unknown', token: '' } }
}

/** The new notices among `items` (oldest first) a page that already has `last` has not shown. */
export function freshNotices (items, last) {
  return (Array.isArray(items) ? items : []).filter(x => x && Number.isInteger(x.id) && x.id > last)
}

/** The toast for what came in while the app was open: one notice as it is, several counted. */
export function toastFor (fresh, tn) {
  if (!fresh.length) return ''
  const n = fresh[fresh.length - 1]
  const one = [n.title, n.body].filter(Boolean).join(': ')
  return fresh.length === 1 ? one : tn('{0} new notification', '{0} new notifications', fresh.length) + ' · ' + one
}

const navTo = url => { if (typeof url === 'string' && url.startsWith('#/')) location.hash = url.slice(1) }

/** Sends a test notice through the server (POST /api/notices/test). */
export const sendTestNotice = () => api('/api/notices/test', { method: 'POST', body: '{}' })

let pollNow = null
/** Reads at once (Settings after switching on, or a test). */
export const pollNoticesNow = () => pollNow?.()

/**
 * Runs for the whole life of the phone app. deps: useStore (S, user), useUI (toast), tn.
 * Returns a stop function. On the web it does nothing: the browser has Web Push.
 */
export async function startAppNotices ({ useStore, useUI, tn }) {
  if (!MOBILE) return () => {}
  const p = await plugin()
  let timer = null, readTm = null, gone = false, busy = false, apnsAsked = false
  const signedIn = () => !!useStore.getState().user && !!remoteAuth()
  const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible'

  // The native side's copy: the server, the headers it signs with (the token, in the Keychain),
  // the last notice already shown, and whether APNs brings them (then the check only sets the badge).
  const arm = async (last, apnsOn) => {
    if (!p) return
    const auth = remoteAuth()
    try {
      if (!auth || noticesOff() || (await noticePermission()) !== 'granted') { await p.disarm(); return }
      await p.arm({ server: auth.base, headers: auth.headers, last, apns: !!apnsOn })
    } catch { /* an older native shell: no background check */ }
  }

  // APNs: only a build with the capability (ustaw-push.command) and a server with a key.
  const registerApns = async serverOn => {
    if (!p || apnsAsked || !serverOn || noticesOff()) return
    const st = await noticeStatus()
    if (!st.apnsBuilt) return
    apnsAsked = true
    try { await p.registerApns() } catch { /* no token now; next launch tries again */ }
  }
  const tokenSub = p ? await Promise.resolve(p.addListener('apnsToken', async e => {
    try {
      await api('/api/apns/register', { method: 'POST', body: JSON.stringify({ token: e.token, topic: e.topic, env: e.env, device: deviceId() }) })
      await p.setApns({ on: true })
    } catch { try { await p.setApns({ on: false }) } catch { /* fine */ } }
  })).catch(() => null) : null

  const poll = async () => {
    if (gone || busy || !signedIn()) return
    busy = true
    try {
      // The background check may have shown some already: the higher of the two marks.
      let last = lastNotice()
      if (p) { try { last = Math.max(last, Number((await p.state())?.last) || 0) } catch { /* fine */ } }
      const r = await api('/api/notices?after=' + last)
      const fresh = freshNotices(r?.items, last)
      const top = Math.max(last, Number(r?.last) || 0)
      write({ last: top })
      if (fresh.length && visible() && !noticesOff()) {
        const n = fresh[fresh.length - 1]
        useUI.getState().toast(toastFor(fresh, tn), n.url ? { action: t('Show'), onAction: () => navTo(n.url) } : {})
      }
      await arm(top, r?.apns && (await noticeStatus()).apnsOn)
      // Open and looked at: the badge goes to 0 (after a moment, not for a launch in the background).
      clearTimeout(readTm)
      if (visible()) {
        readTm = setTimeout(async () => {
          if (!visible()) return
          try { await api('/api/notices/read', { method: 'POST', body: JSON.stringify({ upTo: top }) }) } catch { /* next time */ }
          try { await p?.badge({ count: 0 }) } catch { /* fine */ }
        }, READ_AFTER_MS)
      } else if (p && Number.isInteger(r?.unread)) { try { await p.badge({ count: r.unread }) } catch { /* fine */ } }
      registerApns(!!r?.apns)
    } catch { /* offline or signed out: the next round */ }
    busy = false
  }
  pollNow = poll

  const loop = () => { clearTimeout(timer); timer = setTimeout(() => { if (visible()) poll(); loop() }, POLL_MS) }
  const onVisible = () => { if (visible()) poll() }
  document.addEventListener('visibilitychange', onVisible)
  const offStore = useStore.subscribe((s, prev) => { if (s.user && !prev.user) poll(); if (!s.user && prev.user) p?.disarm?.().catch?.(() => {}) })

  // A tap on one of these notifications (local or APNs) opens what it is about.
  const L = await localN()
  const tapSub = L ? await Promise.resolve(L.addListener('localNotificationActionPerformed', e => {
    const x = e?.notification?.extra
    if (e?.actionId !== 'dismiss' && x?.notice) navTo(x.url)
  })).catch(() => null) : null
  const pushTap = p ? await Promise.resolve(p.addListener('noticeTap', e => navTo(e?.url))).catch(() => null) : null

  poll(); loop()
  return () => {
    gone = true; clearTimeout(timer); clearTimeout(readTm); pollNow = null
    document.removeEventListener('visibilitychange', onVisible)
    offStore()
    for (const h of [tokenSub, tapSub, pushTap]) { try { h?.remove?.() } catch { /* gone */ } }
  }
}

/** Settings' switch: off forgets the background check (and the APNs token on the server). */
export async function setNoticesOn (on) {
  write({ off: !on })
  const p = await plugin()
  if (!on) {
    try { await p?.disarm() } catch { /* fine */ }
    try { await p?.badge({ count: 0 }) } catch { /* fine */ }
    try {
      const st = await noticeStatus()
      if (st.apnsOn && st.token) { await api('/api/apns/unregister', { method: 'POST', body: JSON.stringify({ token: st.token }) }); await p?.setApns({ on: false }) }
    } catch { /* fine */ }
    return true
  }
  const ok = await askNoticePermission()
  pollNoticesNow()
  return ok
}

export function _resetAppNotices () { pluginP = null; pollNow = null }
