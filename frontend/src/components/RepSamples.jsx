// Habcore Gym (kl31): Settings -> Apple Watch -> Rep samples. The rep counter's test files the watch
// sent (its "Counting test mode", Send samples to iPhone), with what the counter counted; the lifter
// enters how many reps they really did and sends a file for analysis (lib/rep-samples.js). The files
// are also in the Files app (On My iPhone > Habcore Gym > RepSamples). Nothing shows without any.
import { useEffect, useState } from 'react'
import { t } from '../lib/i18n.js'
import { Section, Row, TextField } from './ui.jsx'
import { repSampleCall, onRepSamples } from '../lib/watch-sync.js'
import { describe, setActual, sendForAnalysis, forget } from '../lib/rep-samples.js'
import { EXIDX } from '../lib/exercises.js'
import { exerciseNameFor } from '../lib/i18n-core.js'
import { useUI } from '../store/useUI.js'

const toast = m => { try { useUI.getState().toast(m) } catch { /* no UI */ } }
const when = ms => { try { return new Date(ms).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }) } catch { return '' } }

export function RepSamplesSection () {
  const [items, setItems] = useState(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(null)
  const load = () => repSampleCall('repSamples').then(r => setItems(describe(r?.files || []))).catch(() => setItems([]))
  useEffect(() => {
    load()
    let sub = null, gone = false
    onRepSamples(load).then(h => { if (gone) h?.remove?.(); else sub = h }).catch(() => null)
    return () => { gone = true; sub?.remove?.() }
  }, [])
  if (!items || !items.length) return null
  const send = async it => {
    setBusy(it.name)
    try {
      const r = await repSampleCall('repSampleText', { name: it.name })
      await sendForAnalysis(it.name, r?.text || '', it.actual)
      toast(t('Sent for analysis. Thank you!'))
      load()
    } catch { toast(t('Could not send it. Try again later.')) } finally { setBusy(null) }
  }
  const remove = async it => { await repSampleCall('repSampleDelete', { name: it.name }).catch(() => {}); forget(it.name); load() }
  return (
    <Section title={t('Rep samples')}
      footer={t('The rep counter’s test files from your watch. Enter how many reps you really did and send them for analysis: they help make the counter better. Also in the Files app: On My iPhone › Habcore Gym › RepSamples.')}>
      <Row icon="watch" iconTint="var(--grey)" title={t('Rep samples')} value={String(items.length)}
        accessory="chevron" onClick={() => setOpen(o => !o)} />
      {open && items.map(it => (
        <Row key={it.name} icon="watch" iconTint="var(--indigo)"
          title={(it.exId && EXIDX[it.exId] ? exerciseNameFor(EXIDX[it.exId]) : it.exId || it.name)}
          subtitle={[when(it.at), it.counted != null ? t('Counted: {0}', it.counted) : null, it.sentAt ? t('Sent') : null].filter(Boolean).join(' · ')}>
          <TextField type="number" inputMode="numeric" min="0" max="200" style={{ width: 64 }} aria-label={t('Reps you really did')}
            placeholder={t('Reps')} defaultValue={it.actual ?? ''}
            onChange={e => { const n = parseInt(e.target.value, 10); setActual(it.name, Number.isFinite(n) ? n : null); it.actual = Number.isFinite(n) ? n : null }} />
          <button className="btn small" disabled={busy === it.name} onClick={() => send(it)}>{t('Send for analysis')}</button>
          <button className="btn small ghost" onClick={() => remove(it)} aria-label={t('Delete')}>✕</button>
        </Row>
      ))}
    </Section>
  )
}
