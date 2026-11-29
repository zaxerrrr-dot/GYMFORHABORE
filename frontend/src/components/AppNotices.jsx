// Habcore Gym (local patch 0028, kl26): the phone app's notifications of what other people did
// (lib/app-notices.js): the one-time question after an update, and the rows in Settings →
// Notifications. Plain words about what iOS allows an app without a paid developer account.
import { useEffect, useState } from 'react'
import { t } from '../lib/i18n.js'
import { useUI } from '../store/useUI.js'
import { Section, Row, Switch, Button } from './ui.jsx'
import { noticePermission, noticeStatus, noticesOff, setNoticesOn, setNoticesAsked, sendTestNotice, pollNoticesNow } from '../lib/app-notices.js'
import { openAppSettings } from '../lib/gym-reminder.js'

const why = () => t('Likes, comments, notes from your trainer and buddy invitations.')
const howFast = apns => apns
  ? t('They arrive at once (Apple push).')
  : t('With the app open they show at once. With the app closed, iOS lets it check now and then: a notification can come tens of minutes or a few hours later, and not at all after you swipe the app away in the app switcher or with Low Power Mode on. Opening the app always catches up.')

/** Once, after the update, on a phone that was never asked (the first-start step asks new installs). */
export function askNoticesOnce () {
  setNoticesAsked()
  useUI.getState().openSheet(close => <>
    <h3>{t('Notifications in the app')}</h3>
    <div className="muted small" style={{ lineHeight: 1.5, marginBottom: 10 }}>{why()}</div>
    <div className="dim small" style={{ lineHeight: 1.5, marginBottom: 16 }}>{howFast(false)}</div>
    <Button variant="primary" icon="bell" onClick={async () => { await setNoticesOn(true); close() }}>{t('Turn on notifications')}</Button>
    <div style={{ height: 8 }} />
    <Button onClick={close}>{t('Not now')}</Button>
    <div className="dim small" style={{ marginTop: 12 }}>{t('You can change it anytime in Settings → Notifications.')}</div>
  </>)
}

/** Settings → Notifications on the phone: the switch, iOS's answer, and a test. */
export function AppNoticeRows ({ toast }) {
  const [perm, setPerm] = useState(null)
  const [st, setSt] = useState(null)
  const [off, setOff] = useState(noticesOff())
  const [busy, setBusy] = useState(false)
  const refresh = () => { noticePermission().then(setPerm); noticeStatus().then(setSt) }
  useEffect(() => {
    refresh()
    const v = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', v)
    return () => document.removeEventListener('visibilitychange', v)
  }, [])
  const on = !off && perm === 'granted'
  const toggle = async v => {
    setBusy(true)
    const ok = await setNoticesOn(v)
    setOff(!v)
    if (v && !ok) toast(t('iOS does not allow notifications for Habcore Gym. Open the iPhone settings to allow them.'))
    refresh(); setBusy(false)
  }
  const test = async () => {
    try { await sendTestNotice(); pollNoticesNow(); toast(t('Test sent. Lock the phone or go to the Home Screen to see how long it takes.')) }
    catch (e) { toast(e.message || t('Test failed')) }
  }
  const apns = !!st?.apnsOn
  return <>
    <Section title={t('Notifications in the app')} footer={why() + ' ' + howFast(apns) + (st?.refresh === 'denied' || st?.refresh === 'restricted' ? ' ' + t('Background App Refresh is off for Habcore Gym: iPhone Settings → General → Background App Refresh.') : '')}>
      <Row icon="bell" iconTint="var(--red)" title={t('Notify me about activity')} subtitle={perm === 'denied' ? t('Off in the iPhone settings') : null}>
        <Switch checked={on} disabled={busy || perm == null} onChange={toggle} aria-label={t('Notify me about activity')} />
      </Row>
      {perm === 'denied' && <Row icon="gear" iconTint="var(--grey)" title={t('Open the iPhone settings')} accessory="chevron" onClick={() => openAppSettings()} />}
      {on && <Row icon="envelope" iconTint="var(--blue)" title={t('Send test notification')} accessory="chevron" onClick={test} />}
    </Section>
  </>
}
