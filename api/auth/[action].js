// @ts-check
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * Signing in with Google, the only part of DoomReader that runs on a server (a Vercel function). It exists because
 * renewing access to Drive takes a client secret, which can't be in the page. Nothing is stored here: the renewal
 * token goes back to the browser encrypted, in a cookie that page scripts can't read, and books travel straight
 * between the browser and Drive.
 *
 *   GET  /api/auth/login     sends the browser to Google
 *   GET  /api/auth/callback  Google sends it back here
 *   POST /api/auth/token     a fresh access token, good for about an hour
 *   POST /api/auth/logout    forgets the sign-in on this browser
 *
 * Needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and SESSION_SECRET in the environment.
 */

const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const SESSION = '__Host-doomreader-drive'
const FLOW = '__Host-doomreader-oauth'
/** Browsers keep cookies for 400 days at most; every renewal starts the count again. */
const SESSION_AGE = 400 * 24 * 60 * 60
const FLOW_AGE = 10 * 60

function config() {
  const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret, SESSION_SECRET: session } = process.env
  if (!id || !secret || !session || session.length < 32) {
    console.error('Drive sign-in needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and a SESSION_SECRET of 32+ characters')
    return null
  }
  return { id: id.trim(), secret: secret.trim(), key: createHash('sha256').update(session).digest() }
}

/* ---------- encrypted cookies ---------- */

/** `use` ties a value to its cookie, so one can't be passed off as the other. @param {Buffer} key @param {string} use @param {unknown} data */
function seal(key, use, data) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(use))
  const body = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url')
}

/** @param {Buffer} key @param {string} use @param {string | undefined} value */
function open(key, use, value) {
  if (!value) return null
  try {
    const b = Buffer.from(value, 'base64url')
    const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 })
    d.setAAD(Buffer.from(use)).setAuthTag(b.subarray(12, 28))
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'))
  } catch {
    return null
  }
}

/** @param {Request} req @param {string} name */
const cookie = (req, name) =>
  (req.headers.get('cookie') ?? '')
    .split(/;\s*/)
    .find(c => c.startsWith(name + '='))
    ?.slice(name.length + 1)

/** @param {string} name @param {string} value @param {number} age */
const setCookie = (name, value, age) => `${name}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`

/* ---------- responses ---------- */

/** @param {string[]} cookies @param {Record<string, string>} [more] */
function headers(cookies, more = {}) {
  const h = new Headers({ 'Cache-Control': 'no-store', ...more })
  for (const c of cookies) h.append('Set-Cookie', c)
  return h
}
/** @param {string} to @param {string[]} [cookies] */
const redirect = (to, cookies = []) => new Response(null, { status: 302, headers: headers(cookies, { Location: to }) })
/** @param {number} status @param {unknown} data @param {string[]} [cookies] */
const json = (status, data, cookies = []) =>
  new Response(JSON.stringify(data), { status, headers: headers(cookies, { 'Content-Type': 'application/json' }) })

/** Back to the app, which reads `drive` from the address (src/lib/drive/cloud.ts). @param {string} result @param {string[]} [cookies] */
const backToApp = (result, cookies = []) => redirect(`/?drive=${result}`, [...cookies, setCookie(FLOW, '', 0)])

/* ---------- Google ---------- */

/** Must match an "Authorized redirect URI" of the OAuth client exactly. @param {URL} url */
const redirectUri = url =>
  `${/^(localhost|127\.0\.0\.1)$/.test(url.hostname) ? 'http' : 'https'}://${url.host}/api/auth/callback`

/** @param {{ id: string, secret: string }} cfg @param {Record<string, string>} params */
const askGoogle = (cfg, params) =>
  fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: cfg.id, client_secret: cfg.secret, ...params }),
    signal: AbortSignal.timeout(8000),
  })

/** @param {string} a @param {string} b */
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** @param {URL} url */
function login(url) {
  const cfg = config()
  if (!cfg) return backToApp('setup')
  const state = randomBytes(24).toString('hex')
  const verifier = randomBytes(48).toString('hex')
  const to = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  to.search = new URLSearchParams({
    client_id: cfg.id,
    redirect_uri: redirectUri(url),
    response_type: 'code',
    scope: SCOPE,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    // Google only hands out a renewal token when it asks for consent
    access_type: 'offline',
    prompt: 'consent',
  }).toString()
  const flow = seal(cfg.key, FLOW, { state, verifier, until: Date.now() + FLOW_AGE * 1000 })
  return redirect(to.href, [setCookie(FLOW, flow, FLOW_AGE)])
}

/** @param {Request} req @param {URL} url */
async function callback(req, url) {
  const cfg = config()
  if (!cfg) return backToApp('setup')
  if (url.searchParams.get('error')) return backToApp('denied')
  const flow = open(cfg.key, FLOW, cookie(req, FLOW))
  const code = url.searchParams.get('code')
  // the state proves this sign-in was started by this browser
  if (!flow || flow.until < Date.now() || !code || !same(flow.state, url.searchParams.get('state') ?? ''))
    return backToApp('failed')
  try {
    const r = await askGoogle(cfg, {
      grant_type: 'authorization_code',
      code,
      code_verifier: flow.verifier,
      redirect_uri: redirectUri(url),
    })
    const t = /** @type {any} */ (await r.json())
    if (!r.ok || !t.refresh_token) {
      console.error('Google refused the sign-in:', r.status, t.error)
      return backToApp('failed')
    }
    // the consent screen lets people untick Drive
    if (!String(t.scope ?? '').split(' ').includes(SCOPE)) return backToApp('denied')
    return backToApp('connected', [setCookie(SESSION, seal(cfg.key, SESSION, { r: t.refresh_token }), SESSION_AGE)])
  } catch (e) {
    console.error('Could not reach Google:', e instanceof Error ? e.message : e)
    return backToApp('failed')
  }
}

/** @param {Request} req */
async function token(req) {
  const cfg = config()
  if (!cfg) return json(500, { error: 'setup' })
  const session = open(cfg.key, SESSION, cookie(req, SESSION))
  if (!session) return json(401, { error: 'signed_out' })
  try {
    const r = await askGoogle(cfg, { grant_type: 'refresh_token', refresh_token: session.r })
    const t = /** @type {any} */ (await r.json())
    if (r.ok && t.access_token)
      return json(200, { token: t.access_token, expiresIn: t.expires_in ?? 3600 }, [
        setCookie(SESSION, seal(cfg.key, SESSION, { r: t.refresh_token ?? session.r }), SESSION_AGE),
      ])
    // access was withdrawn, or the sign-in ran out: only signing in again helps
    if (t.error === 'invalid_grant') return json(401, { error: 'signed_out' }, [setCookie(SESSION, '', 0)])
    console.error('Google refused to renew access:', r.status, t.error)
  } catch (e) {
    console.error('Could not reach Google:', e instanceof Error ? e.message : e)
  }
  return json(502, { error: 'google' })
}

/** @param {URL} url */
const actionOf = url => url.pathname.split('/').pop()

/** @param {Request} req */
export async function GET(req) {
  const url = new URL(req.url)
  if (actionOf(url) === 'login') return login(url)
  if (actionOf(url) === 'callback') return callback(req, url)
  return json(404, { error: 'not_found' })
}

/** @param {Request} req */
export async function POST(req) {
  // other sites can't send this header without permission, which is never given
  if (req.headers.get('x-doomreader') !== '1') return json(403, { error: 'forbidden' })
  const action = actionOf(new URL(req.url))
  if (action === 'token') return token(req)
  // the grant itself is left alone: withdrawing it would sign out every other device too
  if (action === 'logout') return json(200, { ok: true }, [setCookie(SESSION, '', 0)])
  return json(404, { error: 'not_found' })
}
