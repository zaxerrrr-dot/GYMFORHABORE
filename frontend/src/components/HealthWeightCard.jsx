// Habcore Gym (kl26): Ciało → "Ważenia z Apple Zdrowie". The import of weigh-ins other apps (a smart scale)
// save to Apple Health / Health Connect was there (lib/health-sync.js readHealth), but only behind a switch
// on Settings → Integrations → Apple Health that starts off on every new phone, and the Habcore app is a new
// one for iOS (its own bundle id, its own permissions). Nothing ever asked, so no weigh-in came in. This card
// asks where weigh-ins live: the system dialog for the weight (then body fat and lean mass), and one read at
// once (the last 90 days on an iPhone, without duplicates: lib/health-read.js mergeWeighIns). The switch stays
// here, on or off; a phone that writes to Apple Health has it on by itself (lib/health-sync.js autoWeightRead).
import { useEffect, useState } from 'react'
import { t } from '../lib/i18n.js'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Switch } from './ui.jsx'
import { MOBILE } from '../lib/mobile.js'
import { healthStatus, loadHealth, enableRead, disableRead, onHealthChange } from '../lib/health-sync.js'

/** Turns on reading weigh-ins and body composition; resolves to whether the weight read is on. */
export async function connectHealthWeight () {
  const getState = () => useStore.getState().S
  const apply = fn => useStore.getState().update(fn)
  const w = await enableRead('weight', getState, { apply })
  if (!w.ok) return w
  await enableRead('body', getState, { apply }).catch(() => null)
  return w
}

export default function HealthWeightCard () {
  const [st, setSt] = useState(null)
  const [h, setH] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!MOBILE) return
    let gone = false
    Promise.all([healthStatus(), loadHealth()]).then(([s, f]) => { if (!gone) { setSt(s); setH(f) } }).catch(() => {})
    const off = onHealthChange(f => { if (!gone) setH(f) })
    return () => { gone = true; off() }
  }, [])
  if (!MOBILE || !st || !h || st.status !== 'available') return null
  const ios = st.platform === 'ios'
  const on = !!h.readWeight
  const toggle = async v => {
    setBusy(true)
    try {
      if (v) {
        const r = await connectHealthWeight()
        if (r.ok) useUI.getState().toast(t('Weigh-ins are coming in. New ones arrive whenever you open the app.'))
        else useUI.getState().toast(ios ? t('Apple Health did not allow it. iPhone Settings → Health → Data Access & Devices → Habcore Gym → allow Weight.') : t('Health Connect did not allow it.'))
      } else {
        await disableRead('weight'); await disableRead('body').catch(() => null)
      }
    } catch { useUI.getState().toast(ios ? t('Could not read Apple Health') : t('Could not read Health Connect')) }
    setBusy(false)
  }
  const title = ios ? t('Take weigh-ins from Apple Health') : t('Take weigh-ins from Health Connect')
  return <div className="card" data-body-health>
    <div className="row between" style={{ alignItems: 'center', gap: 10 }}>
      <div style={{ fontWeight: 700 }}>{title}</div>
      <Switch checked={on} disabled={busy} onChange={toggle} aria-label={title} />
    </div>
    <div className="muted small" style={{ marginTop: 6, lineHeight: 1.45 }}>
      {on
        ? t('New weigh-ins from your scale or other apps come in whenever you open the app. One you type in yourself always wins.') + (h.readError === 'permission' ? ' ' + (ios ? t('Apple Health did not allow it. iPhone Settings → Health → Data Access & Devices → Habcore Gym → allow Weight.') : t('Health Connect did not allow it.')) : '')
        : t('Your scale or another app saves your weight there. Habcore Gym can take it in: the last 90 days now, new weigh-ins each time you open the app. One you type in yourself always wins.')}
    </div>
  </div>
}
