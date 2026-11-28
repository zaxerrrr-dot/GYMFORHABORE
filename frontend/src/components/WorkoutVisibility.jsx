// Habcore Gym (kl20): who sees one workout in the gym's Community (views/Social.jsx). Its own small
// file: the workout summary (sheets.jsx) shows it, and must not pull the Community's screens in.
import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { visibilityOf, cachedMe } from '../lib/social.js'
import { Segmented } from './ui.jsx'

/**
 * In a workout's own summary (sheets.jsx WorkoutDetail): who sees this workout. Only for someone who
 * joined the Community; the choice is written on the workout itself, so it syncs and exports with it.
 */
export function WorkoutVisibility({ w, onSet }) {
  const on = useStore(s => !!(s.user && s.config?.gymv2?.social && !s.user.acting))
  const [me, setMe] = useState(null)
  useEffect(() => { if (on) cachedMe().then(setMe).catch(() => {}) }, [on])
  if (!on || !me?.joined) return null
  const v = visibilityOf(w, me.settings.defLog)
  return <div className="soc-vis" data-testid="soc-vis">
    <h4 className="sec" style={{ marginTop: 6 }}>{t('Who sees this workout')}</h4>
    <Segmented value={v} onChange={onSet} options={[{ value: 'gym', label: t('Public in the gym') }, { value: 'me', label: t('Only me and my trainer') }]} />
    {me.settings.show.workouts === false && <p className="small dim" style={{ margin: '6px 2px 0' }}>{t('Your profile does not show workouts now (Community settings).')}</p>}
  </div>
}
