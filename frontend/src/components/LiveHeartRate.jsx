import Glyph from './Glyph.jsx'
import { useEffect, useState } from 'react'
import { t } from '../lib/i18n.js'
import { liveHeartRate, onLiveHeartRate } from '../lib/phone-workout.js'

// " · ♥ 128" in the workout header while the iPhone's own workout session (#818) has a fresh
// reading from AirPods that measure it, or the Apple Watch sends its live one (kl29, with the
// active calories: " · ♥ 128 · 85 kcal"). Nothing at all without one: on the web, on Android, or
// with the buds back in their case and no watch.
export default function LiveHeartRate() {
  const [hr, setHr] = useState(() => liveHeartRate())
  useEffect(() => {
    const off = onLiveHeartRate(() => setHr(liveHeartRate()))
    // A reading over a minute old goes away even when no new one comes (AirPods taken out).
    const iv = setInterval(() => { if (!document.hidden) setHr(liveHeartRate()) }, 15000)
    return () => { off(); clearInterval(iv) }
  }, [])
  if (!hr) return null
  return <>
    {hr.bpm ? <> · <span className="live-hr" aria-label={t('Heart rate') + ' ' + hr.bpm}><Glyph icon="heart" emoji="❤️" /> {hr.bpm}</span></> : null}
    {hr.kcal > 0 ? <> · <span className="live-kcal">{hr.kcal} kcal</span></> : null}
  </>
}
