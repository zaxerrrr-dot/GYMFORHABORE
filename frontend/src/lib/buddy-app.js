// "Trening z kumplem" (local patch 0025): lib/buddy.js with the app's store, network and builders.
import { createBuddyClient } from './buddy.js'
import { api } from './api.js'
import { groupBuild } from './gym-group-app.js'
import { t } from './i18n.js'

let client = null
const request = (method, path, body, opts = {}) => api(path, { method, ...(body != null ? { body: JSON.stringify(body) } : {}), ...(opts.timeout ? { timeout: opts.timeout } : {}) })

/** Starts it once (App.jsx). `hooks`: the UI side (components/Buddy.jsx buddyHooks). */
export function initBuddy({ useStore, hooks = {} }) {
  if (client) return client
  client = createBuddyClient({
    get: () => useStore.getState(),
    update: (fn, push) => useStore.getState().update(fn, push),
    request,
    // An exercise the host added, as the buddy's own app adds one: from the buddy's own history.
    build: exId => { try { return groupBuild.entry(useStore.getState().S, exId) } catch { return { id: exId, sets: [{ w: null, r: null, done: false }] } } },
    hooks: { defaultName: () => t('Workout with a buddy'), ...hooks },
  })
  useStore.subscribe((s, prev) => client.onStore(s, prev))
  try {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) client.kick() })
    window.addEventListener('online', () => client.kick())
  } catch { /* no DOM */ }
  client.loop()
  return client
}
export const buddy = () => client
