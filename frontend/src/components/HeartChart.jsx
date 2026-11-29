// Habcore Gym (kl25): the workout's heart rate (lib/workout-effort.js). With readings: a line over
// the session, the sets as light bands (rest stays grey), zones behind when the age is known, a tap
// shows the value and the time. With only per-set numbers: a bar per set (average, max as a tick)
// and a line saying the full chart needs readings from a watch. Nothing without any heart rate.
import { useMemo, useState } from 'react'
import { t } from '../lib/i18n.js'
import { dateLocale } from '../lib/i18n.js'
import { seriesOf, setBeats, sessionHr, zonesFor } from '../lib/workout-effort.js'
import Icon from './Icon.jsx'

const W = 340, H = 150, PL = 30, PR = 6, PT = 8, PB = 18
const ZONE = ['#8e8e93', '#2f80ed', '#27ae60', '#f2994a', '#eb5757']
const clock = ms => { try { return new Date(ms).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) } catch { return '' } }
const mins = ms => Math.round(ms / 60000) + ' min'

export default function HeartChart({ w, S }) {
  const pts = useMemo(() => seriesOf(w), [w])
  const sets = useMemo(() => setBeats(w), [w])
  const tot = useMemo(() => sessionHr(w), [w])
  const zones = useMemo(() => zonesFor(S, w), [S, w])
  const [tip, setTip] = useState(null)
  if (!pts && !sets.length) return null
  const head = <div className="hc-head"><span className="hc-title"><Icon name="heart" />{t('Heart rate')}</span>
    {tot && <span className="small dim">{t('avg. {0}', tot.avg)} · {t('max {0}', tot.max)} {t('bpm')}</span>}</div>

  if (pts) {
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0]
    const vals = pts.map(p => p[1])
    const lo = Math.max(30, Math.floor((Math.min(...vals) - 8) / 10) * 10), hi = Math.ceil((Math.max(...vals) + 8) / 10) * 10
    const x = tm => PL + ((tm - t0) / Math.max(1, t1 - t0)) * (W - PL - PR)
    const y = v => PT + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - PT - PB)
    const path = pts.map((p, i) => (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1)).join(' ')
    const bands = sets.filter(s => s.at && s.at >= t0 && s.at <= t1 + 60000).map(s => ({ ...s, from: Math.max(t0, s.at - 40000), to: Math.min(t1, s.at) }))
    const ticks = [lo, Math.round((lo + hi) / 2), hi]
    const pick = ev => {
      const r = ev.currentTarget.getBoundingClientRect()
      const px = ((ev.clientX - r.left) / r.width) * W
      const tm = t0 + ((px - PL) / (W - PL - PR)) * (t1 - t0)
      let best = pts[0]
      for (const p of pts) if (Math.abs(p[0] - tm) < Math.abs(best[0] - tm)) best = p
      setTip(best)
    }
    return <div className="hc" data-testid="heart-chart" data-kind="line">
      {head}
      <svg viewBox={`0 0 ${W} ${H}`} className="hc-svg" role="img" aria-label={t('Heart rate during the workout')}
        onPointerDown={pick} onPointerMove={ev => { if (ev.buttons || ev.pointerType === 'mouse') pick(ev) }}>
        <rect x={PL} y={PT} width={W - PL - PR} height={H - PT - PB} className="hc-rest" />
        {zones && zones.map((z, i) => { const a = Math.max(lo, z.from), b = Math.min(hi, z.to); return b > a ? <rect key={z.z} x={PL} width={W - PL - PR} y={y(b)} height={y(a) - y(b)} fill={ZONE[i]} opacity="0.16" /> : null })}
        {bands.map((b, i) => <rect key={i} x={x(b.from)} width={Math.max(2, x(b.to) - x(b.from))} y={PT} height={H - PT - PB} className="hc-set" />)}
        {ticks.map(v => <g key={v}><line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} className="hc-grid" /><text x={PL - 4} y={y(v) + 3} className="hc-ax" textAnchor="end">{v}</text></g>)}
        <text x={PL} y={H - 4} className="hc-ax">{clock(t0).slice(0, 5)}</text>
        <text x={W - PR} y={H - 4} className="hc-ax" textAnchor="end">{mins(t1 - t0)}</text>
        <path d={path} className="hc-line" />
        {tip && <g><line x1={x(tip[0])} x2={x(tip[0])} y1={PT} y2={H - PB} className="hc-cursor" /><circle cx={x(tip[0])} cy={y(tip[1])} r="3.5" className="hc-dot" /></g>}
      </svg>
      <div className="hc-foot small dim">{tip ? <b className="hc-tip" data-testid="heart-tip">{tip[1]} {t('bpm')} · {clock(tip[0])}</b> : t('Tap the chart to see the value.')}
        {zones ? ' · ' + t('Zones from max HR {0}', zones[4].to - 30) : ''}</div>
    </div>
  }

  const hi = Math.ceil((Math.max(...sets.map(s => s.max)) + 5) / 10) * 10, lo = Math.max(40, Math.floor((Math.min(...sets.map(s => s.avg)) - 15) / 10) * 10)
  const bw = (W - PL - PR) / sets.length
  const y = v => PT + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - PT - PB)
  return <div className="hc" data-testid="heart-chart" data-kind="bars">
    {head}
    <svg viewBox={`0 0 ${W} ${H}`} className="hc-svg" role="img" aria-label={t('Heart rate per set')}>
      {[lo, hi].map(v => <g key={v}><line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} className="hc-grid" /><text x={PL - 4} y={y(v) + 3} className="hc-ax" textAnchor="end">{v}</text></g>)}
      {sets.map((s, i) => { const cx = PL + i * bw; const first = i === 0 || sets[i - 1].ei !== s.ei; return <g key={i} onPointerDown={() => setTip(s)}>
        {first && i > 0 && <line x1={cx} x2={cx} y1={PT} y2={H - PB} className="hc-grid" />}
        <rect x={cx + bw * 0.18} width={bw * 0.64} y={y(s.avg)} height={H - PB - y(s.avg)} className="hc-bar" rx="2" />
        <line x1={cx + bw * 0.12} x2={cx + bw * 0.88} y1={y(s.max)} y2={y(s.max)} className="hc-max" />
        {first && <text x={cx + 2} y={H - 4} className="hc-ax">{s.ei + 1}</text>}
      </g> })}
    </svg>
    <div className="hc-foot small dim">{tip ? <b className="hc-tip">{t('Exercise {0}', tip.ei + 1)}, {t('set {0}', tip.si + 1)}: {t('avg. {0}', tip.avg)} · {t('max {0}', tip.max)} {t('bpm')}</b>
      : t('Bars: average per set, the line: max. The full chart needs heart-rate readings from a watch (Apple Health).')}</div>
  </div>
}
