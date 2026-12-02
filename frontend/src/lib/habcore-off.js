// Habcore Gym (local patch 0013, kl11): parts of upstream this app does not offer, switched off for
// the whole build. Each comes back only with its build variable set to 1 (the test suite sets them,
// so upstream's own tests keep covering that code):
//   VITE_AI_COACH  the AI Coach (CoachChat/Setup/Intake, the admin's Coach card, "Use your
//                  subscription" / Assistants, the OpenRouter sign-in). The server has its own lock
//                  (AI_COACH, off): its Coach routes answer 410.
//   VITE_ZEPP      the Zepp OS watch page and the watch relay (the server's /api/watch/* are off
//                  without ZEPP=1). Garmin, Apple Watch and Wear OS stay.
//   VITE_CHECKIN   "Gym check-in": membership codes on Home and the NFC stickers (the gym has RFID
//                  cards). The codes people saved stay in their data (S.gymCards), unused and unshown.
// import.meta.env is Vite's: plain node (the api's tests import some of these modules) has none.
const env = import.meta.env || {}
export const AI_BUILT = env.VITE_AI_COACH === '1'
export const ZEPP_BUILT = env.VITE_ZEPP === '1'
export const CHECKIN_BUILT = env.VITE_CHECKIN === '1'
//   VITE_ADVENT    the Christmas theme's advent calendar (kl30.5, owner): no Home card, no Settings row, no
//                  doors, tree or baubles, no search hit. Snow, lights and the rest of Christmas stay;
//                  what people opened before stays in their data (S.advent), unshown.
export const ADVENT_BUILT = env.VITE_ADVENT === '1'
// The integrations below come back only with VITE_INTEGRATIONS_FULL=1 (the test suite).
export const INTEGRATIONS_FULL = env.VITE_INTEGRATIONS_FULL === '1'
export const WEBDAV_BUILT = INTEGRATIONS_FULL
//   Integrations: no WebDAV backup, webhooks, MCP server, openNutrition (and no word of the
//                 "sister apps"), no Strava (until Strava approves it, STRAVA-WNIOSEK.md) and no
//                 personal API tokens (the server's API_TOKENS is off). The health stores, Hevy and
//                 file import, the CSV export and the calendar feed stay; so does the "Works with" list.
export const HABCORE_OFF_CARDS = [...(INTEGRATIONS_FULL ? [] : ['strava', 'webdav', 'webhook', 'mcp', 'opennutrition']), ...(AI_BUILT ? [] : ['coach'])]
//   Self-hosting (kl22): the gym runs the one server, so nothing tells a client or a trainer to
//                 "run your own server", to "connect to my server", or links the source's hosting guide.
export const SELF_HOST_COPY = INTEGRATIONS_FULL
//   Screen orientation (kl26): the phone apps are portrait only (Info.plist, AndroidManifest, manifest.json),
//                 so Android's Settings → Screen orientation (#821) is not offered and the app always locks upright.
export const ORIENTATION_CHOICE = INTEGRATIONS_FULL
//   Upstream's own news (1.4.6): the "What's new" sheet lists upstream's release notes (advent calendar,
//                 Coach, Garmin…), and "Report a problem" opens upstream's GitHub bug form. Neither is
//                 Habcore Gym's: no sheet after an update, no update toast, no rows in Settings → About.
export const UPSTREAM_NEWS = INTEGRATIONS_FULL
/** Settings search rows of the parts above (views/settings-pages.js SEARCH titles). */
export const HABCORE_OFF_SEARCH = [...(INTEGRATIONS_FULL ? [] : ['Back up to WebDAV', 'WebDAV backup', 'Webhooks', 'MCP server', 'Strava', 'openNutrition']), ...(AI_BUILT ? [] : ['AI Coach'])]
/** Modules (lib/modules.js) this build does not have at all. */
// kl20: upstream's "Community" module (the shared library of plans and tips, views/Community.jsx, needs
// LIBRARY=on on the server, which this server never had) is not offered: "Społeczność" here is the
// gym's own community (views/Social.jsx). It comes back with the test suite's full build.
export const HABCORE_OFF_MODULES = [!AI_BUILT && 'coach', !CHECKIN_BUILT && 'checkin', !INTEGRATIONS_FULL && 'community'].filter(Boolean)
/** Habcore Gym (kl15, patch 0017): modules that are always on and have no switch on Settings → Modules
 *  ("Integracje": the health stores, Hevy, files, CSV and the calendar feed live there). A profile
 *  that switched one off before gets it back; the saved choice is simply not read. */
export const HABCORE_FORCED_MODULES = INTEGRATIONS_FULL ? [] : ['integrations']
