// Pure Web Crypto API implementation of RFC 8291 (aes128gcm Web Push Encryption)
// and RFC 8292 (VAPID ES256 JWT Authentication).
// Zero npm dependencies -> works natively in Deno (Supabase Edge Functions) & Node 22.

const ENCODER = new TextEncoder()

export interface WebPushSubscription {
  endpoint: string
  keys: {
    p256dh: string
    auth: string
  }
}

export interface VapidConfig {
  publicKey: string
  privateKey: string
  subject: string
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function base64UrlDecode(input: string): Uint8Array {
  const clean = input.trim().replace(/^["']|["']$/g, '')
  const padding = '='.repeat((4 - (clean.length % 4)) % 4)
  const base64 = (clean + padding).replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const a of arrays) {
    out.set(a, offset)
    offset += a.length
  }
  return out
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

async function hkdfDerive(
  ikmBytes: Uint8Array,
  saltBytes: Uint8Array,
  infoBytes: Uint8Array,
  lengthBytes: number
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', toArrayBuffer(ikmBytes), 'HKDF', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(saltBytes),
      info: toArrayBuffer(infoBytes),
    },
    key,
    lengthBytes * 8
  )
  return new Uint8Array(bits)
}

/**
 * Builds the RFC 8292 VAPID Authorization header (`vapid t=<jwt>, k=<pub>`).
 */
export async function buildVapidAuthHeader(opts: {
  endpoint: string
  vapidPublicKey: string
  vapidPrivateKey: string
  subject: string
  nowSeconds?: number
}): Promise<{ authorization: string; jwt: string }> {
  const pubBytes = base64UrlDecode(opts.vapidPublicKey)
  const privBytes = base64UrlDecode(opts.vapidPrivateKey)

  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error(
      `VAPID_PUBLIC_KEY hat ungültige Länge (${pubBytes.length} Bytes, erwartet 65 Bytes uncompressed P-256).`
    )
  }
  if (privBytes.length !== 32) {
    throw new Error(
      `VAPID_PRIVATE_KEY hat ungültige Länge (${privBytes.length} Bytes, erwartet 32 Bytes P-256 Private Key).`
    )
  }

  const x = base64UrlEncode(pubBytes.slice(1, 33))
  const y = base64UrlEncode(pubBytes.slice(33, 65))
  const d = base64UrlEncode(privBytes)

  const signingKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x, y, d, ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  )

  const audience = new URL(opts.endpoint).origin
  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000)
  const exp = now + 12 * 3600 // 12h (Apple APNs strictly requires <= 24h)

  const headerB64 = base64UrlEncode(ENCODER.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const payloadB64 = base64UrlEncode(
    ENCODER.encode(JSON.stringify({ aud: audience, exp, sub: opts.subject }))
  )
  const signingInput = `${headerB64}.${payloadB64}`

  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signingKey,
    toArrayBuffer(ENCODER.encode(signingInput))
  )
  const sigB64 = base64UrlEncode(new Uint8Array(sigBuf))
  const jwt = `${signingInput}.${sigB64}`
  const cleanPub = base64UrlEncode(pubBytes)

  return {
    authorization: `vapid t=${jwt}, k=${cleanPub}`,
    jwt,
  }
}

/**
 * Encrypts a UTF-8 push payload per RFC 8291 + RFC 8188 (`aes128gcm` content coding).
 */
export async function encryptWebPushPayload(
  plaintext: Uint8Array,
  userPublicKeyB64: string,
  authSecretB64: string
): Promise<Uint8Array> {
  const uaPublicBytes = base64UrlDecode(userPublicKeyB64)
  const authSecretBytes = base64UrlDecode(authSecretB64)

  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error('Ungültiger p256dh-Schlüssel in der Push-Subscription.')
  }
  if (authSecretBytes.length !== 16) {
    throw new Error('Ungültiger auth-Schlüssel in der Push-Subscription.')
  }

  // 1. Ephemeral application-server ECDH P-256 keypair
  const asKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  )
  const asPublicBytes = new Uint8Array(
    await crypto.subtle.exportKey('raw', asKeyPair.publicKey)
  )

  // 2. Import user-agent public key & derive shared ECDH secret
  const uaPublicKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(uaPublicBytes),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  )
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: uaPublicKey },
      asKeyPair.privateKey,
      256
    )
  )

  // 3. RFC 8291 Section 3.3: IKM = HKDF(salt=auth_secret, ikm=ecdh_secret, info="WebPush: info\0" || ua_public || as_public, 32)
  const keyInfo = concatBytes(ENCODER.encode('WebPush: info\0'), uaPublicBytes, asPublicBytes)
  const ikm = await hkdfDerive(ecdhSecret, authSecretBytes, keyInfo, 32)

  // 4. RFC 8291 Section 3.4: CEK (16 bytes) & NONCE (12 bytes) with random 16-byte salt
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const cekBytes = await hkdfDerive(ikm, salt, ENCODER.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonceBytes = await hkdfDerive(ikm, salt, ENCODER.encode('Content-Encoding: nonce\0'), 12)

  // 5. Pad plaintext with final-record delimiter 0x02 and encrypt with AES-128-GCM
  const paddedPlaintext = concatBytes(plaintext, new Uint8Array([0x02]))
  const aesKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(cekBytes),
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  )
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(nonceBytes), tagLength: 128 },
      aesKey,
      toArrayBuffer(paddedPlaintext)
    )
  )

  // 6. RFC 8188 aes128gcm header: salt(16) || rs(4, BE=4096) || idlen(1=65) || as_public(65)
  const rsBytes = new Uint8Array(4)
  new DataView(rsBytes.buffer).setUint32(0, 4096, false)
  const header = concatBytes(salt, rsBytes, new Uint8Array([asPublicBytes.length]), asPublicBytes)

  return concatBytes(header, ciphertext)
}

export interface WebPushSendResult {
  ok: boolean
  status: number
  host: string
  error?: string
}

export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const parsed = new URL(endpoint)
    if (parsed.protocol !== 'https:') return false
    const h = parsed.hostname.toLowerCase()
    return (
      h === 'web.push.apple.com' ||
      h.endsWith('.push.apple.com') ||
      h === 'fcm.googleapis.com' ||
      h === 'android.googleapis.com' ||
      h === 'updates.push.services.mozilla.com' ||
      h.endsWith('.notify.windows.com')
    )
  } catch {
    return false
  }
}

/**
 * Encrypts and delivers a Web Push notification directly to APNs / FCM / Mozilla push servers.
 */
export async function sendWebPushMessage(
  subscription: WebPushSubscription,
  payloadJson: string,
  vapid: VapidConfig,
  options?: { ttl?: number; urgency?: 'very-low' | 'low' | 'normal' | 'high'; topic?: string }
): Promise<WebPushSendResult> {
  const host = (() => {
    try {
      return new URL(subscription.endpoint).hostname
    } catch {
      return 'unknown'
    }
  })()

  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
    return { ok: false, status: 400, host, error: 'Unvollständige Subscription (keys fehlen).' }
  }

  if (!isAllowedPushEndpoint(subscription.endpoint)) {
    return {
      ok: false,
      status: 400,
      host,
      error: 'Push-Endpoint-Domain nicht erlaubt',
    }
  }

  const [{ authorization }, body] = await Promise.all([
    buildVapidAuthHeader({
      endpoint: subscription.endpoint,
      vapidPublicKey: vapid.publicKey,
      vapidPrivateKey: vapid.privateKey,
      subject: vapid.subject,
    }),
    encryptWebPushPayload(
      ENCODER.encode(payloadJson),
      subscription.keys.p256dh,
      subscription.keys.auth
    ),
  ])

  const headers: Record<string, string> = {
    Authorization: authorization,
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(options?.ttl ?? 3600),
    Urgency: options?.urgency ?? 'high',
  }
  if (options?.topic) {
    // RFC 8030 Topic must be <= 32 base64url characters
    headers.Topic = options.topic.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32)
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  try {
    const res = await fetch(subscription.endpoint, {
      method: 'POST',
      headers,
      body: toArrayBuffer(body),
      signal: controller.signal,
    })

    if (res.status >= 200 && res.status < 300) {
      return { ok: true, status: res.status, host }
    }

    await res.body?.cancel().catch(() => {})
    return {
      ok: false,
      status: res.status,
      host,
      error: `Push-Dienst HTTP ${res.status}`,
    }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      host,
      error: err instanceof Error ? err.message : 'Netzwerkfehler beim Push-Versand',
    }
  } finally {
    clearTimeout(timer)
  }
}
