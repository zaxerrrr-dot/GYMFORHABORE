#!/usr/bin/env node
// Habcore Gym (kl22): "there is no AI assistant at all". Proof by reading the sources: every line
// outside the Coach's own files whose text names the AI Coach, an assistant, a model provider, MCP or
// a connector must either choose its words on AI_BUILT (lib/habcore-off.js) on that line, or be
// listed below with the condition that keeps it off the screen. A new, unlisted line fails.
//   node scripts/check-no-ai.mjs        (from frontend/)       --list prints every line and its reason
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')
// The Coach's own screens and libraries. Reached only through the gates checked at the end.
const COACH_FILES = /^(views\/(CoachChat|CoachIntake|CoachSetup|AdminCoach|Assistants)\.jsx|components\/(CoachActions|CoachConsentSheet|CoachSees|WorkoutCoachSheet)\.jsx|lib\/(coach[a-z-]*|assistants|openrouter-signin|use-coach-gate)\.js|views\/ApiTokens\.jsx)$/
const WORDS = /['"`>][^'"`]*(\b[Cc]oach(’s)?\b|\bAI\b|Claude|ChatGPT|Gemini|OpenRouter|\bMCP\b|connector|\b[Aa]ssistants?\b|language model|\bLLM\b)/
// [file, text on the line, why a person without the AI build never reads it]
const KNOWN = [
  ['App.jsx', "import('./views/Assistants.jsx')", 'lazy import; its route is behind AI_BUILT'],
  ['App.jsx', '/api/admin/coach/connect', 'inside the effect that returns at once without AI_BUILT'],
  ['App.jsx', '/api/admin/coach/config', 'same effect'],
  ['App.jsx', 'Signed in with OpenRouter. The Coach uses it now.', 'same effect'],
  ['views/Settings.jsx', "nav('/assistants')", 'second line of the "Use your subscription" row, which starts with AI_BUILT &&'],
  ['views/Settings.jsx', 'const adminCoach =', 'coachAvailable() is false; the row also has AI_BUILT'],
  ['views/Plan.jsx', 'const showCoach =', 'isOn(S, "coach") and coachAvailable() are both false'],
  ['App.jsx', "loc.pathname === '/coach'", 'a path test, no text'],
  ['App.jsx', 'The MCP connector’s consent screen', 'a comment'],
  ['App.jsx', "The MCP connector's consent screen", 'a comment'],
  ['App.jsx', "isOn(S, 'coach') && <Route", 'isOn is false for a module that is not built (lib/modules.js)'],
  ['main.jsx', "import './coach.css'", 'a stylesheet'],
  ['components/VoiceShortcuts.jsx', 'Assistant', 'Google Assistant / Siri voice shortcuts of the phone, not an AI in the app'],
  ['components/CsvExportSheet.jsx', 'your coach', 'a human coach (PL: „dla trenera”)'],
  ['components/ReportSheet.jsx', 'your coach', 'a human coach'],
  ['components/VoiceSettings.jsx', 'your coach would say', 'a human coach, a figure of speech'],
  ['lib/voice-styles.js', 'Calm coach', 'the name of a voice style'],
  ['views/settings-pages.js', "title: 'Calm coach'", 'the name of a voice style'],
  ['views/Settings.jsx', 'Coach wants you back on the bar.', 'the whistle sound’s hint: a human coach with a whistle'],
  ['lib/habcore-off.js', 'coach', 'the switch itself'],
  ['lib/habcore-off.js', 'MCP server', 'the switch itself'],
  ['lib/build-caps.js', "'coach'", 'ids of what the offline build lacks'],
  ['lib/modules.js', "id: 'coach'", 'module row: moduleBuilt("coach") is false, Settings → Modules filters on it'],
  ['lib/modules.js', 'and the MCP server.', 'Integrations is a forced module here (HABCORE_FORCED_MODULES): no row, no description'],
  ['lib/modules.js', "desc: 'Streaks, the Coach, themes, the lot.'", 'English search words only; the screen reads modules-copy.js (AI_BUILT there)'],
  ['lib/modules-copy.js', "t('AI Coach')", 'copy of the coach module row, which is not built'],
  ['lib/modules-copy.js', 'and the MCP server.', 'forced module: no row'],
  ['lib/integrations.js', "title: 'AI & API'", 'group title; directory() drops a group with no cards, and both its cards are in HABCORE_OFF_CARDS'],
  ['lib/integrations.js', "id: 'coach'", 'card in HABCORE_OFF_CARDS'],
  ['lib/integrations.js', "id: 'mcp'", 'card in HABCORE_OFF_CARDS'],
  ['lib/integrations.js', 'Claude Desktop', 'the mcp card’s text'],
  ['lib/integrations.js', 'Home Assistant', 'the webhook card (HABCORE_OFF_CARDS); Home Assistant is home automation'],
  ['lib/integrations.js', "coach: 'coach'", 'a map of ids'],
  ['lib/integrations.js', "case 'coach'", 'state of a card that is off'],
  ['views/Integrations.jsx', "case 'coach'", 'action of a card that is off'],
  ['views/Integrations.jsx', 'The MCP server runs next to', 'action of the mcp card, which is off'],
  ['views/Integrations.jsx', 'For AI assistants over MCP', 'only with config.api_tokens, which the server sends with API_TOKENS=1 (off)'],
  ['views/Integrations.jsx', 'Home Assistant', 'the webhook form: the webhook card is off'],
  ['views/Connect.jsx', 'from the assistant', 'route /connect/:id exists only with AI_BUILT or INTEGRATIONS_FULL'],
  ['views/settings-pages.js', "coach: { title: 'AI Coach'", 'pageVisible("coach") is false without AI_BUILT'],
  ['views/settings-pages.js', 'home assistant', 'search words of Integrations (webhooks)'],
  ['views/settings-pages.js', "'api-tokens': {", 'pageVisible("api-tokens") needs config.api_tokens (server: off)'],
  ['views/settings-pages.js', "ids: ['watches', 'zepp', 'integrations', 'coach']", 'ids; the root shows only visible pages'],
  ['views/settings-pages.js', "coach: 'ai coach llm", 'search words of the coach module (not built)'],
  ['views/settings-pages.js', "title: 'MCP server'", 'in HABCORE_OFF_SEARCH'],
  ['views/settings-pages.js', "title: 'AI Coach'", 'in HABCORE_OFF_SEARCH'],
  ['views/settings-pages.js', "title: 'Webhooks'", 'in HABCORE_OFF_SEARCH'],
  ['views/settings-pages.js', "title: 'Use your subscription'", 'inside if (AI_BUILT && …)'],
  ['views/settings-pages.js', "kw: 'claude chatgpt gemini", 'inside if (AI_BUILT && …)'],
  ['views/settings-pages.js', "trainer: { title: 'Trainer & gym'", 'the human trainer; "coach" is a search word for it'],
  ['views/Settings.jsx', "page === 'coach'", 'a redirect for a page that is not visible'],
  ['views/Settings.jsx', "'/api/coach/forget'", 'a request on account deletion, no text'],
  ['views/Settings.jsx', "id === 'coach'", 'navigation for a row that is not shown'],
  ['views/Settings.jsx', "hit.page === 'coach'", 'navigation for a search hit that cannot come'],
  ['views/Settings.jsx', "coach: () => (coachLocal?.mode", 'value of the coach row, drawn only for visible pages'],
  ['views/Settings.jsx', "section: 'coach'", 'the row is behind AI_BUILT on the line above'],
  ['views/Admin.jsx', "section === 'coach'", 'a scroll target; the card is behind AI_BUILT'],
  ['views/Modules.jsx', "id === 'coach' && conn.coach", 'the coach module has no switch to flip (not built)'],
  ['views/Plan.jsx', "nav('/coach')", 'showCoach = isOn(S, "coach") && coachAvailable(…): both false'],
  ['views/Workout.jsx', "t('Ask the Coach')", 'onAskCoach is set only when useCoachGate().ok (coachAvailable is false)'],
  ['sheets.jsx', "t('Ask the Coach for a swap')", 'askCoach is passed only when the Coach gate is ok (views/Workout.jsx)'],
  ['sheets.jsx', 'coach.map(row)', 'code, no text'],
  ['store/useStore.js', 'coach', 'imports and config keys, no text'],
  ['lib/', "/api/coach/core/", 'shared pure modules (streak, starter plans, routine library) that live in the api’s coach folder'],
  ['lib/', "coach-secrets.js", 'the keychain helper, used for other secrets too'],
  ['lib/daily-form.js', "coach-adapt.js", 'the "lighter today" maths, no text'],
]
const files = []
const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
  const p = path.join(d, e.name)
  if (e.isDirectory()) { if (!/(locales|exercise-names|instr)$/.test(p)) walk(p) }
  else if (/\.(jsx?|mjs)$/.test(e.name) && !/\.test\./.test(e.name)) files.push(p)
} }
walk(SRC)
const list = process.argv.includes('--list')
let bad = 0, gated = 0, known = 0
for (const f of files.sort()) {
  const rel = path.relative(SRC, f).split(path.sep).join('/')
  if (COACH_FILES.test(rel)) continue
  fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    if (!WORDS.test(line) || /^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line) || /^import .* from '[^']+'$/.test(line.trim())) return
    if (line.includes('AI_BUILT')) { gated++; if (list) console.log(`gated  ${rel}:${i + 1}  AI_BUILT on the line`); return }
    const why = KNOWN.find(([file, text]) => rel.startsWith(file) && line.includes(text))
    if (why) { known++; if (list) console.log(`known  ${rel}:${i + 1}  ${why[2]}`); return }
    bad++; console.log(`OPEN   ${rel}:${i + 1}  ${line.trim().slice(0, 160)}`)
  })
}
// The gates the list above leans on.
const read = p => fs.readFileSync(path.join(SRC, p), 'utf8')
const must = (ok, what) => { if (!ok) { bad++; console.log('GATE   ' + what) } }
must(/export const coachAvailable = [^\n]*\n\s*!AI_BUILT \|\|/.test(read('lib/coach.js')), 'lib/coach.js: coachAvailable() must answer false without AI_BUILT')
must(/HABCORE_OFF_MODULES = \[!AI_BUILT && 'coach'/.test(read('lib/habcore-off.js')), 'lib/habcore-off.js: the coach module must be off without AI_BUILT')
must(/if \(page === 'coach'\) return AI_BUILT &&/.test(read('views/settings-pages.js')), 'views/settings-pages.js: pageVisible("coach")')
must(/\{AI_BUILT && <div ref=\{coachRef\}/.test(read('views/Admin.jsx')), 'views/Admin.jsx: the admin’s Coach card')
must(/if \(!AI_BUILT \|\| !user\?\.admin \|\| MOBILE\) return/.test(read('App.jsx')), 'App.jsx: the OpenRouter return')
must(/const ok = coachOn && coachAvailable\(/.test(read('lib/use-coach-gate.js')), 'lib/use-coach-gate.js: the gate reads coachAvailable')
console.log(`${gated} lines choose on AI_BUILT, ${known} are behind a listed condition, ${bad} open.`)
process.exit(bad ? 1 : 0)
