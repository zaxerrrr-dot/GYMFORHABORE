// Habcore Gym (local patch 0028, kl26): pushes to the iPhone app over Apple's APNs, behind a switch.
// Off by default (APNS unset): a free Apple ID (Personal Team) cannot have the Push Notifications
// capability, so an app built with one never gets a device token and there is nobody to send to.
// With a paid Apple Developer account the owner uploads the .p8 key and sets (docs/APNS.md):
//   APNS=on  APNS_KEY_ID=<10 chars>  APNS_TEAM_ID=<10 chars>
//   APNS_KEY_FILE=/data/apns/AuthKey.p8 (default: <DATA>/apns/AuthKey.p8)
//   APNS_TOPICS=pl.habcore.gym (optional: the bundle ids allowed; default any starting with pl.habcore.gym)
// The app (InboxCheckPlugin.swift, only in a build switched on with ustaw-push.command) registers its
// token with POST /api/apns/register; every notice (api/app-notices.js) then goes out at once.
// No dependency: node's http2 and an ES256 JWT signed with node's crypto (token-based auth).
import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';

export const APNS_HOSTS = { production: 'https://api.push.apple.com', sandbox: 'https://api.sandbox.push.apple.com' };
const TOKEN_RE = /^[0-9a-f]{64,200}$/;
const TOPIC_RE = /^[A-Za-z0-9][A-Za-z0-9.-]{2,150}$/;
const MAX_TOKENS_PER_USER = 10;
const JWT_TTL_MS = 40 * 60e3;          // Apple: refresh no more than every 20 min, no less than every 60
const SEND_TIMEOUT_MS = 10000;
const on = v => /^(1|true|yes|on)$/i.test(String(v || ''));
const b64u = b => Buffer.from(b).toString('base64url');

/** The JWT Apple asks for (ES256, kid = key id, iss = team id, iat in seconds). */
export function apnsJwt({ key, keyId, teamId, now = Date.now() }) {
  const head = b64u(JSON.stringify({ alg: 'ES256', kid: keyId }));
  const claims = b64u(JSON.stringify({ iss: teamId, iat: Math.floor(now / 1000) }));
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + claims), { key, dsaEncoding: 'ieee-p1363' });
  return head + '.' + claims + '.' + b64u(sig);
}

/** The notification Apple shows: title, body, the badge, and where a tap goes (custom key `url`). */
export function apnsPayload(n, badge) {
  const aps = { alert: { title: String(n.title || ''), body: String(n.body || '') }, sound: 'default' };
  if (Number.isInteger(badge) && badge >= 0) aps.badge = badge;
  if (n.tag) aps['thread-id'] = String(n.tag).replace(/-.*$/, '');
  return { aps, url: n.url || '', nid: n.id || 0 };
}

export function topicAllowed(topic, allow) {
  if (typeof topic !== 'string' || !TOPIC_RE.test(topic)) return false;
  if (allow.length) return allow.includes(topic);
  return topic === 'pl.habcore.gym' || topic.startsWith('pl.habcore.gym.');
}

/**
 * env: process.env-like. file: where the registered tokens live (data/apns-tokens.json).
 * request(host, path, headers, body) → Promise<{ status, reason }> is replaceable for the tests.
 */
export function createApns({ env = process.env, dataDir, file, request = null, now = () => Date.now(), log = console }) {
  const enabled = on(env.APNS);
  const keyFile = env.APNS_KEY_FILE || (dataDir ? dataDir + '/apns/AuthKey.p8' : '');
  const keyId = String(env.APNS_KEY_ID || '').trim();
  const teamId = String(env.APNS_TEAM_ID || '').trim();
  const allow = String(env.APNS_TOPICS || '').split(',').map(s => s.trim()).filter(Boolean);
  let key = null, problem = null;
  if (enabled) {
    try { key = crypto.createPrivateKey(fs.readFileSync(keyFile, 'utf8')); }
    catch (e) { problem = 'no readable .p8 key at ' + keyFile + ' (' + e.code + ')'; }
    if (!problem && !/^[A-Z0-9]{10}$/.test(keyId)) problem = 'APNS_KEY_ID must be the 10-character key id';
    if (!problem && !/^[A-Z0-9]{10}$/.test(teamId)) problem = 'APNS_TEAM_ID must be the 10-character team id';
    if (problem) log.error('apns: off,', problem);
  }
  const ready = enabled && !problem;

  let tokens = null;
  const load = () => {
    if (tokens) return tokens;
    try { tokens = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { tokens = []; }
    if (!Array.isArray(tokens)) tokens = [];
    return tokens;
  };
  const save = () => {
    try { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(load()), { mode: 0o600 }); fs.renameSync(tmp, file); }
    catch (e) { log.error('apns: could not save tokens', e.message); }
  };

  let jwt = null, jwtAt = 0;
  const bearer = () => {
    if (!jwt || now() - jwtAt > JWT_TTL_MS) { jwt = apnsJwt({ key, keyId, teamId, now: now() }); jwtAt = now(); }
    return jwt;
  };

  const sessions = new Map();
  const http2Request = (host, path, headers, body) => new Promise(resolve => {
    let s = sessions.get(host);
    if (!s || s.closed || s.destroyed) {
      s = http2.connect(host);
      s.on('error', () => sessions.delete(host));
      s.on('close', () => sessions.delete(host));
      s.setTimeout(10 * 60e3, () => s.close());
      sessions.set(host, s);
    }
    let status = 0, data = '';
    const req = s.request({ ':method': 'POST', ':path': path, ...headers });
    const t = setTimeout(() => { req.close(); resolve({ status: 0, reason: 'timeout' }); }, SEND_TIMEOUT_MS);
    req.on('response', h => { status = h[':status']; });
    req.setEncoding('utf8');
    req.on('data', c => { data += c; });
    req.on('end', () => { clearTimeout(t); let reason = ''; try { reason = JSON.parse(data || '{}').reason || ''; } catch { /* none */ } resolve({ status, reason }); });
    req.on('error', e => { clearTimeout(t); resolve({ status: 0, reason: e.message }); });
    req.end(body);
  });
  const send1 = request || http2Request;

  async function deliver(row, payload) {
    const body = JSON.stringify(payload);
    const headers = { authorization: 'bearer ' + bearer(), 'apns-topic': row.topic, 'apns-push-type': 'alert', 'apns-priority': '10', 'content-type': 'application/json' };
    const first = row.env === 'production' ? 'production' : 'sandbox';
    let r = await send1(APNS_HOSTS[first], '/3/device/' + row.token, headers, body);
    // A token of the other environment (an Xcode Run is "development", TestFlight/App Store "production").
    if (r.status === 400 && r.reason === 'BadDeviceToken') {
      const other = first === 'production' ? 'sandbox' : 'production';
      const r2 = await send1(APNS_HOSTS[other], '/3/device/' + row.token, headers, body);
      if (r2.status === 200) { row.env = other; save(); return r2; }
      r = r2;
    }
    return r;
  }

  return {
    enabled, ready, problem,
    /** POST /api/apns/register: { token, topic, env, device } for the signed-in person. */
    register(uid, { token, topic, env: tenv, device } = {}) {
      if (!ready) return { ok: false, code: 'apns-off' };
      const tok = String(token || '').toLowerCase();
      if (!TOKEN_RE.test(tok)) return { ok: false, code: 'token-invalid' };
      if (!topicAllowed(topic, allow)) return { ok: false, code: 'topic-invalid' };
      const list = load();
      const dev = typeof device === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(device) ? device : '';
      // A token belongs to one app on one phone: it moves to whoever registers it now.
      for (let i = list.length - 1; i >= 0; i--) if (list[i].token === tok || (dev && list[i].uid === uid && list[i].dev === dev)) list.splice(i, 1);
      list.push({ uid, token: tok, topic, env: tenv === 'production' ? 'production' : 'sandbox', dev, at: now() });
      const mine = list.filter(r => r.uid === uid);
      for (const old of mine.slice(0, Math.max(0, mine.length - MAX_TOKENS_PER_USER))) list.splice(list.indexOf(old), 1);
      save();
      return { ok: true };
    },
    unregister(uid, token) {
      const list = load();
      const tok = String(token || '').toLowerCase();
      const n = list.length;
      tokens = list.filter(r => !(r.uid === uid && (!tok || r.token === tok)));
      if (tokens.length !== n) save();
      return { ok: true };
    },
    has(uid) { return ready && load().some(r => r.uid === uid); },
    /** One notice to every phone of the person. Never throws; dead tokens are dropped. */
    async send(uid, notice, badge) {
      if (!ready || !notice) return 0;
      const rows = load().filter(r => r.uid === uid);
      let ok = 0, dirty = false;
      for (const row of rows) {
        let r;
        try { r = await deliver(row, apnsPayload(notice, badge)); } catch (e) { r = { status: 0, reason: e.message }; }
        if (r.status === 200) { ok++; continue; }
        log.error('apns send failed', uid, r.status, r.reason);
        if (r.status === 410 || (r.status === 400 && (r.reason === 'BadDeviceToken' || r.reason === 'DeviceTokenNotForTopic'))) {
          tokens = load().filter(x => x !== row); dirty = true;
        }
      }
      if (dirty) save();
      return ok;
    },
    drop(uid) { const n = load().length; tokens = load().filter(r => r.uid !== uid); if (tokens.length !== n) save(); },
  };
}
