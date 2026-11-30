// Screen Wake Lock — keeps the display on while a workout is running, so nobody has to
// unlock their phone between sets.
//
// The browser drops the lock on its own whenever the document stops being visible (tab
// switch, app backgrounded, screen locked by hand). A one-shot request therefore works
// exactly once and then silently dies, which is why `wanted` is kept as our own intent
// and the lock is re-acquired on every visibilitychange for as long as it holds.
//
// Habcore Gym (kl29, "Nie wygaszaj ekranu podczas treningu"): the phone apps do it natively
// (KeepAwakePlugin: iOS UIApplication.isIdleTimerDisabled, Android FLAG_KEEP_SCREEN_ON) — a
// WKWebView has navigator.wakeLock only from iOS 18.4 and the Android WebView not at all. The
// browser and the PWA keep the Screen Wake Lock, asked again whenever the page is shown again
// (visibilitychange, pageshow, focus). No hidden-video fallback (battery, sound): an old browser
// without the API simply leaves the screen to the phone's own auto-lock.
import { useEffect } from 'react'
import { MOBILE } from './mobile.js'

const webLock = () => typeof navigator !== 'undefined' && 'wakeLock' in navigator
export const wakeLockSupported = () => MOBILE || webLock()

// The app's native switch (no-op off the app; a build without the plugin just stays quiet).
let native = null
let nativeOn = null
function setNative(on) {
  if (!MOBILE || nativeOn === on) return
  nativeOn = on
  if (!native) native = import('@capacitor/core').then(({ registerPlugin }) => registerPlugin('KeepAwake')).catch(() => null)
  native.then(p => p?.set({ on })).catch(() => { nativeOn = null })
}

let sentinel = null       // the live WakeLockSentinel, null when we hold nothing
let wanted = false        // do we currently want the screen to stay on?
let pending = false       // a request() is in flight — don't stack a second one

async function acquire() {
  if (MOBILE) { if (wanted) setNative(true); return }
  if (!wanted || sentinel || pending || !webLock()) return
  if (document.visibilityState !== 'visible') return   // request() rejects on a hidden document
  pending = true
  try {
    const s = await navigator.wakeLock.request('screen')
    if (!wanted) { s.release().catch(() => {}); return }   // released while we were awaiting
    sentinel = s
    s.addEventListener('release', () => { if (sentinel === s) sentinel = null })
  } catch (e) {
    // iOS refuses in Low Power Mode, and some browsers refuse on low battery. Nothing to
    // do about it and nothing the user could act on — stay quiet and try again next time
    // the document becomes visible.
    sentinel = null
  } finally { pending = false }
}

const onVisible = () => { if (document.visibilityState === 'visible') { if (MOBILE) nativeOn = null; acquire() } }

export function requestWakeLock() {
  if (wanted) return
  wanted = true
  document.addEventListener('visibilitychange', onVisible)
  globalThis.addEventListener?.('pageshow', onVisible)
  globalThis.addEventListener?.('focus', onVisible)
  acquire()
}

export function releaseWakeLock() {
  wanted = false
  document.removeEventListener('visibilitychange', onVisible)
  globalThis.removeEventListener?.('pageshow', onVisible)
  globalThis.removeEventListener?.('focus', onVisible)
  setNative(false)
  const s = sentinel
  sentinel = null
  if (s) s.release().catch(() => {})
}

// Holds the lock for as long as `enabled` stays true.
export function useWakeLock(enabled) {
  useEffect(() => {
    if (!enabled) return
    requestWakeLock()
    return releaseWakeLock
  }, [enabled])
}

/**
 * Whether this profile wants the screen kept on right now: a workout is running (not the editor of
 * a saved one), the setting is on, and the workout is not paused. A paused workout waits for you,
 * possibly for hours, and used to hold the screen awake the whole time (QA 1.4.5).
 */
export const wantsWakeLock = S => !!S?.active && !S.active.editingWorkoutId && !S.active.pausedAt && S.keepAwake !== false
