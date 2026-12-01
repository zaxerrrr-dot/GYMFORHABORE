// Habcore Gym (kl30.6, local patch 0039): one live workout per account. When a new one meets the one
// already running (a trainer starting a workout for a client who trains, or the other way round):
// "Dołącz" puts this device's rows into the running one, "Zastąp" (confirmed) ends that one - the
// server saves it if anything was done - and this one goes live. "Później" keeps it on this device;
// it goes live by itself as soon as the other ends (lib/gym-live.js unblockIfFree).
import { useState } from 'react'
import { g } from '../lib/gymv2.js'
import { render as renderLive } from '../../../api/gymv2/live-core.js'

function infoOf(other) {
  try {
    if (other?.exercises != null) return { ex: other.exercises, done: other.setsDone, total: other.setsTotal, name: other.name }
    const A = other?.el ? renderLive(other.el, other.wid) : null
    if (!A) return null
    const sets = A.entries.flatMap(e => e.sets || [])
    return { ex: A.entries.length, done: sets.filter(s => s.done).length, total: sets.length, name: A.name }
  } catch { return null }
}

export function LiveConflict({ conflict, close }) {
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const i = infoOf(conflict.other)
  const join = () => { close(); conflict.join() }
  const replace = async () => { setBusy(true); try { await conflict.replace() } finally { close() } }
  return <div className="live-conflict" data-testid="live-conflict" style={{ textAlign: 'center', padding: '6px 0' }}>
    <h3 style={{ margin: '4px 0 8px' }}>{g(conflict.acting ? 'conflictTitleTrainer' : 'conflictTitleClient')}</h3>
    {i && <p className="muted small" style={{ margin: '0 0 12px' }}>{g('liveInfo', i.name || '–', i.ex, i.done, i.total)}</p>}
    {!ask ? <>
      <button type="button" className="btn primary" data-testid="conflict-join" onClick={join}>{g('conflictJoin')}</button>
      <p className="small dim" style={{ margin: '4px 0 12px' }}>{g('conflictJoinSub')}</p>
      <button type="button" className="btn" data-testid="conflict-replace" onClick={() => setAsk(true)}>{g('conflictReplace')}</button>
      <p className="small dim" style={{ margin: '4px 0 12px' }}>{g('conflictReplaceSub')}</p>
      <button type="button" className="btn ghost dim" data-testid="conflict-later" onClick={close}>{g('conflictLater')}</button>
    </> : <>
      <p style={{ margin: '0 0 12px' }}>{g('conflictReplaceQ')}</p>
      <button type="button" className="btn danger" disabled={busy} data-testid="conflict-replace-yes" onClick={replace}>{g('conflictReplace')}</button>
      <div style={{ height: 8 }} />
      <button type="button" className="btn ghost" onClick={() => setAsk(false)}>{g('conflictBack')}</button>
    </>}
  </div>
}
