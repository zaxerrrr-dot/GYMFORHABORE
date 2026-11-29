// Habcore Gym (local patch 0028, kl26): the phone app's notices. The iPhone app runs the page in a
// WebView, and a WebView has no Web Push (iOS gives it only to a web app added to the Home Screen),
// so everything the server sent as a push (a like, a comment, a trainer's note, a buddy invitation,
// a trainer's change) never reached an iPhone. Each such push is now also kept here, per person,
// and the app reads it:
//   - when it opens and every minute while it is open (lib/app-notices.js),
//   - in the background, when iOS lets it run (InboxCheckPlugin.swift, BGAppRefreshTask: iOS picks
//     the moment, often tens of minutes or hours apart), as a local notification and a badge,
//   - and, once the owner has a paid Apple Developer account, at once over APNs (api/apns.js,
//     APNS=on): the same notice, sent to the tokens the app registered.
// Only the notices of other people's actions come here (server.js notifyUser), never the rest
// timer, reminders or nudges: the phone plans those itself.
//
// data/app-notices.json: { v, users: { uid: { seq, read, items: [{ id, at, title, body, tag, url }] } } }
// `id` is a number counted per person, so "after" is a plain comparison; `read` is the highest id
// the person has seen (the badge is the count above it).
import fs from 'node:fs';

export const NOTICES_MAX = 60;                       // per person
export const NOTICE_KEEP_MS = 30 * 86400e3;          // a month
const SAVE_DELAY_MS = 200;               // a burst of likes is one write; a restart loses at most this
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (v, n) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, n);

/** The fields a notice keeps of a push payload: text and where a tap goes, nothing else. */
export function noticeOf(p) {
  if (!isObj(p)) return null;
  const title = str(p.title, 120).trim();
  const body = str(p.body, 300).trim();
  if (!title && !body) return null;
  const url = str(p.url, 300);
  return { title, body, tag: str(p.tag, 60), url: url.startsWith('#/') ? url : '' };
}

export function createNotices({ file, now = () => Date.now(), delay = SAVE_DELAY_MS }) {
  let doc = null, timer = null;
  const get = () => {
    if (doc) return doc;
    try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { doc = null; }
    if (!isObj(doc) || !isObj(doc.users)) doc = { v: 1, users: {} };
    return doc;
  };
  const userOf = uid => {
    const d = get();
    const u = isObj(d.users[uid]) ? d.users[uid] : (d.users[uid] = { seq: 0, read: 0, items: [] });
    if (!Array.isArray(u.items)) u.items = [];
    return u;
  };
  const flush = () => {
    clearTimeout(timer); timer = null;
    if (!doc) return;
    const cut = now() - NOTICE_KEEP_MS;
    for (const [uid, u] of Object.entries(doc.users)) {
      u.items = (u.items || []).filter(x => x.at > cut);
      if (!u.items.length && (u.read || 0) >= (u.seq || 0)) delete doc.users[uid];
    }
    try {
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(doc), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch (e) { console.error('app notices: could not save', e.message); }
  };
  const later = () => { if (!timer) { timer = setTimeout(flush, delay); timer.unref?.(); } };
  const unreadOf = u => u.items.filter(x => x.id > (u.read || 0)).length;
  return {
    /** Keeps one push for the person; returns the notice (with its id and the unread count) or null. */
    add(uid, payload) {
      const n = noticeOf(payload);
      if (!uid || !n) return null;
      const u = userOf(uid);
      // The same push twice within a minute (a like taken back and given again) is one notice.
      const dup = u.items.find(x => x.tag === n.tag && x.title === n.title && x.body === n.body && now() - x.at < 60e3);
      if (dup) return null;
      const item = { id: (u.seq = (u.seq || 0) + 1), at: now(), ...n };
      u.items.push(item);
      if (u.items.length > NOTICES_MAX) u.items.splice(0, u.items.length - NOTICES_MAX);
      later();
      return { ...item, unread: unreadOf(u) };
    },
    /** What came after `after` (an id), oldest first, and the count still unread. */
    list(uid, after = 0) {
      const u = get().users[uid];
      if (!isObj(u)) return { items: [], unread: 0, last: 0 };
      const a = Number(after) || 0;
      return { items: u.items.filter(x => x.id > a), unread: unreadOf(u), last: u.seq || 0 };
    },
    /** Everything up to `upTo` (default: all) was seen: the badge goes down. */
    read(uid, upTo = null) {
      const u = get().users[uid];
      if (!isObj(u)) return 0;
      const to = upTo == null ? (u.seq || 0) : Math.min(Number(upTo) || 0, u.seq || 0);
      if (to > (u.read || 0)) { u.read = to; later(); }
      return unreadOf(u);
    },
    unread(uid) { const u = get().users[uid]; return isObj(u) ? unreadOf(u) : 0; },
    /** An account removed: its notices go too. */
    drop(uid) { const d = get(); if (d.users[uid]) { delete d.users[uid]; later(); } },
    flush,
  };
}
