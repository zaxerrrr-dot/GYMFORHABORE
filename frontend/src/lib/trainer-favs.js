// Habcore Gym (kl30, local patch 0032): "Ulubione trenerów" - one list of exercises for the whole
// gym, shared by every trainer and shown only to trainers (api/gymv2/trainer-favs.js). It fills
// itself with what trainers give clients; a trainer can add one by hand or take one out (then it
// is not counted again for 30 days unless someone adds it back by hand).
import { create } from 'zustand'
import { api } from './api.js'

/** Whether the person is a trainer (or an admin) of the gym, in their own account or leading a client. */
export const trainerFavsOn = config => !!config?.gymv2?.on && ['trainer', 'admin'].includes(config.gymv2.role)

export const useTrainerFavs = create(() => ({ items: null, at: 0, error: null }))
let inflight = null

/** Reads the list (again after 15 s, or at once with `force`). Never throws. */
export function loadTrainerFavs(force = false) {
  const s = useTrainerFavs.getState()
  if (!force && s.items && Date.now() - s.at < 15000) return Promise.resolve(s.items)
  if (inflight) return inflight
  inflight = api('/api/gymv2/trainer-favs')
    .then(r => { const items = Array.isArray(r?.items) ? r.items : []; useTrainerFavs.setState({ items, at: Date.now(), error: null }); return items })
    .catch(e => { useTrainerFavs.setState({ error: e?.message || 'error', at: Date.now() }); return useTrainerFavs.getState().items || [] })
    .finally(() => { inflight = null })
  return inflight
}

/** By hand: `on` adds (it stays even unused), off takes it out. Resolves with the new list; throws on failure. */
export async function setTrainerFav(id, on) {
  const r = await api('/api/gymv2/trainer-favs', { method: 'POST', body: JSON.stringify({ id: String(id), on: !!on }) })
  const items = Array.isArray(r?.items) ? r.items : []
  useTrainerFavs.setState({ items, at: Date.now(), error: null })
  return items
}

/** The list in the picker's order: 'top' = most used (then latest), 'recent' = latest use first. */
export function sortTrainerFavs(items, order = 'top') {
  const list = Array.isArray(items) ? [...items] : []
  return order === 'recent'
    ? list.sort((a, b) => (b.last - a.last) || (b.n - a.n))
    : list.sort((a, b) => (b.n - a.n) || (b.last - a.last))
}
