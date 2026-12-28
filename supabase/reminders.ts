// Habit tracker: reminder function.
// Supabase > Edge Functions > new function named exactly "reminders". Paste this and deploy,
// then turn OFF the setting "Verify JWT" for it: the checks below replace it.
// It has no passwords in it. Its keys are made on first use and kept in your own database.

type Row = Record<string, any>
declare const Deno: any

const BASE = Deno.env.get('SUPABASE_URL')!
const SECRET: string =
  JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

// ---- database ----
async function db(path: string, method = 'GET', body?: unknown, prefer = ''): Promise<Row[]> {
  const headers: Record<string, string> = { apikey: SECRET, 'Content-Type': 'application/json' }
  if (SECRET.startsWith('eyJ')) headers.Authorization = `Bearer ${SECRET}`
  if (prefer) headers.Prefer = prefer
  const res = await fetch(`${BASE}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined })
  if (!res.ok) throw new Error(`database ${res.status}: ${await res.text()}`)
  const text = await res.text()
  return text ? JSON.parse(text) : []
}
async function config(key: string): Promise<string | undefined> {
  return (await db(`private_config?key=eq.${key}&select=value`))[0]?.value
}

// ---- small helpers ----
const enc = new TextEncoder()
const b64 = (data: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(data as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

// ---- notification keys: created once, kept in private_config ----
async function vapid(): Promise<{ publicKey: string; jwk: JsonWebKey }> {
  let saved = await config('vapid')
  if (!saved) {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
    const value = JSON.stringify({
      publicKey: b64(await crypto.subtle.exportKey('raw', pair.publicKey)),
      jwk: await crypto.subtle.exportKey('jwk', pair.privateKey),
    })
    await db('private_config?on_conflict=key', 'POST', { key: 'vapid', value }, 'resolution=ignore-duplicates')
    saved = await config('vapid')
  }
  return JSON.parse(saved!)
}

// ---- encryption for web push (RFC 8291 and RFC 8188) ----
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8))
}
async function encrypt(text: string, p256dh: string, auth: string) {
  const phoneKey = unb64(p256dh)
  const mine = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const myKey = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey))
  const theirs = await crypto.subtle.importKey('raw', phoneKey, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, mine.privateKey, 256))
  const ikm = await hkdf(unb64(auth), shared, join(enc.encode('WebPush: info\0'), phoneKey, myKey), 32)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16)
  const iv = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(enc.encode(text), new Uint8Array([2]))))
  return join(salt, new Uint8Array([0, 0, 16, 0, 65]), myKey, sealed)
}

// Only the push services phones and browsers really use, so a stored address can't point anywhere else.
const PUSH_HOSTS = ['web.push.apple.com', 'fcm.googleapis.com', 'updates.push.services.mozilla.com']
const allowed = (endpoint: string) => {
  try {
    const u = new URL(endpoint)
    return u.protocol === 'https:' && (PUSH_HOSTS.includes(u.hostname) || u.hostname.endsWith('.push.apple.com') || u.hostname.endsWith('.notify.windows.com'))
  } catch { return false }
}

async function push(sub: Row, message: { title: string; body: string; tag: string }) {
  if (!allowed(sub.endpoint)) return false
  const { publicKey, jwk } = await vapid()
  const signer = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const claims = { aud: new URL(sub.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: BASE }
  const unsigned = `${b64(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))}.${b64(enc.encode(JSON.stringify(claims)))}`
  const signature = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signer, enc.encode(unsigned)))
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${unsigned}.${signature}, k=${publicKey}`,
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'normal',
    },
    body: await encrypt(JSON.stringify(message), sub.p256dh, sub.auth),
  })
  if (res.status === 404 || res.status === 410) {
    await db(`push_subscriptions?endpoint=eq.${encodeURIComponent(sub.endpoint)}`, 'DELETE') // phone unsubscribed
  } else if (!res.ok) {
    console.error('push refused', res.status, await res.text())
  }
  return res.ok
}

// ---- which reminders are due right now ----
export function localNow(timezone: string, at = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(at).map((x) => [x.type, x.value]))
  const day = `${p.year}-${p.month}-${p.day}`
  return { day, minutes: +p.hour * 60 + +p.minute, weekday: (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7 }
}
export function due(settings: Row, today: Row | undefined, now: { minutes: number; weekday: number }) {
  const r = settings.reminders || {}
  const inWindow = (time: string) => {
    const [h, m] = String(time || '').split(':').map(Number)
    const late = now.minutes - (h * 60 + m)
    return late >= 0 && late < 30
  }
  const out: { kind: string; title: string; body: string }[] = []
  const water = today?.water ?? 0
  if (r.water?.on && inWindow(r.water.time) && water < settings.water_goal / 2)
    out.push({ kind: 'water', title: 'Water', body: water ? `${water} of ${settings.water_goal} glasses so far.` : 'No glasses logged yet today.' })
  if (r.workout?.on && inWindow(r.workout.time) && (r.workout.days || []).includes(now.weekday) && !today?.workout)
    out.push({ kind: 'workout', title: 'Workout', body: 'It’s one of your workout days.' })
  if (r.evening?.on && inWindow(r.evening.time) && (today?.mood == null || today?.water == null || !today?.workout))
    out.push({ kind: 'evening', title: 'Check-in', body: 'Time for your check-in.' })
  return out
}

async function run() {
  let sent = 0
  const subs = await db('push_subscriptions?select=*')
  for (const userId of new Set(subs.map((s) => s.user_id))) {
    const settings = (await db(`settings?user_id=eq.${userId}&select=*`))[0]
    if (!settings) continue
    const now = localNow(settings.timezone)
    const today = (await db(`days?user_id=eq.${userId}&day=eq.${now.day}&select=water,workout,mood`))[0]
    for (const m of due(settings, today, now)) {
      // The log makes sure each reminder goes out once a day at most.
      const first = await db('reminder_log?on_conflict=user_id,day,kind', 'POST', { user_id: userId, day: now.day, kind: m.kind }, 'resolution=ignore-duplicates,return=representation')
      if (!first.length) continue
      for (const s of subs.filter((x) => x.user_id === userId)) if (await push(s, { title: m.title, body: m.body, tag: m.kind })) sent++
    }
  }
  return sent
}

async function userFrom(req: Request): Promise<Row | null> {
  const token = req.headers.get('Authorization')
  if (!token) return null
  const res = await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: req.headers.get('apikey') || SECRET, Authorization: token } })
  return res.ok ? await res.json() : null
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  try {
    const { action } = await req.json().catch(() => ({}))
    if (action === 'run') {
      const secret = await config('cron_secret')
      if (!secret || req.headers.get('x-cron-secret') !== secret) return reply({ error: 'not allowed' }, 401)
      return reply({ sent: await run() })
    }
    const user = await userFrom(req)
    if (!user?.id) return reply({ error: 'not logged in' }, 401)
    if (action === 'key') {
      // Lets the five-minute check know where this function lives.
      await db('private_config?on_conflict=key', 'POST', { key: 'project_url', value: BASE }, 'resolution=merge-duplicates')
      return reply({ publicKey: (await vapid()).publicKey })
    }
    if (action === 'test') {
      const subs = await db(`push_subscriptions?user_id=eq.${user.id}&select=*`)
      let sent = 0
      for (const s of subs) if (await push(s, { title: 'It works', body: 'Your reminders will look like this.', tag: 'test' })) sent++
      return reply({ sent })
    }
    return reply({ error: 'unknown action' }, 400)
  } catch (e) {
    console.error(e)
    return reply({ error: 'something went wrong' }, 500)
  }
})
