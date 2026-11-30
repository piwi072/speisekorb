import type { ReminderSetting } from '../types'
import { getSupabaseConfig } from './sync'

const DISMISSED_PINGS_KEY = 'speisekorb_dismissed_pings_v1'
const DISMISSED_REMINDERS_KEY = 'speisekorb_dismissed_reminders_v1'
const MAX_STORED_DISMISSED = 30

let cachedPushEndpoint: string | null = null

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!notificationsSupported()) return 'unsupported'
  return Notification.permission
}

export interface PushDiagnostics {
  supported: boolean
  permission: NotificationPermission | 'unsupported'
  isIos: boolean
  isStandalonePwa: boolean
  vapidConfigured: boolean
}

export interface PushSubscribeResult {
  ok: boolean
  step:
    | 'ok'
    | 'unsupported'
    | 'no_vapid'
    | 'no_supabase'
    | 'permission'
    | 'sw_subscribe'
    | 'rpc_save'
  detail: string
  host?: string
  endpoint?: string
}

export interface PushDispatchResult {
  ok: boolean
  status: number
  sent: number
  total: number
  skippedSelf?: number
  deliveredHosts?: string[]
  reason?: string
  errors?: Array<{ host: string; status: number; message: string }>
}

let lastSubscribeResult: PushSubscribeResult | null = null

export function getLastPushSubscribeResult(): PushSubscribeResult | null {
  return lastSubscribeResult
}

export function getPushDiagnostics(): PushDiagnostics {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (ua.includes('Macintosh') && typeof document !== 'undefined' && 'ontouchend' in document)
  const isStandalonePwa =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true)
  const vapidPublicKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim()

  return {
    supported: notificationsSupported(),
    permission: getNotificationPermission(),
    isIos,
    isStandalonePwa,
    vapidConfigured: Boolean(vapidPublicKey),
  }
}

export async function checkActiveWebPushSubscription(): Promise<boolean> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return false
  }
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (sub?.endpoint) {
      cachedPushEndpoint = sub.endpoint
      return true
    }
    return false
  } catch {
    return false
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const clean = base64String.trim().replace(/^["']|["']$/g, '')
  const padding = '='.repeat((4 - (clean.length % 4)) % 4)
  const base64 = (clean + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

function endpointHost(endpoint?: string): string | undefined {
  if (!endpoint) return undefined
  try {
    return new URL(endpoint).hostname
  } catch {
    return undefined
  }
}

/**
 * Subscribes the current browser/PWA to Web Push (auto-renewing if the VAPID key changed!)
 * and persists the subscription via the `upsert_push_subscription` Supabase RPC.
 */
export async function subscribeDeviceForWebPush(
  householdCode: string,
  memberName: string
): Promise<PushSubscribeResult> {
  const vapidPublicKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)
    ?.trim()
    .replace(/^["']|["']$/g, '')
  const cfg = getSupabaseConfig()

  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    lastSubscribeResult = {
      ok: false,
      step: 'unsupported',
      detail: 'Dieser Browser unterstützt kein Web Push (auf iPhone bitte über Home-Bildschirm öffnen).',
    }
    return lastSubscribeResult
  }
  if (!vapidPublicKey) {
    lastSubscribeResult = {
      ok: false,
      step: 'no_vapid',
      detail: 'VITE_VAPID_PUBLIC_KEY fehlt im App-Build (GitHub Actions neu bauen & App aktualisieren).',
    }
    return lastSubscribeResult
  }
  if (!cfg) {
    lastSubscribeResult = {
      ok: false,
      step: 'no_supabase',
      detail: 'Cloud-Sync (Supabase) ist nicht verbunden.',
    }
    return lastSubscribeResult
  }
  if (notificationsSupported() && Notification.permission !== 'granted') {
    lastSubscribeResult = {
      ok: false,
      step: 'permission',
      detail: 'Mitteilungen sind im Browser noch nicht erlaubt.',
    }
    return lastSubscribeResult
  }

  let sub: PushSubscription | null = null
  try {
    const reg = await navigator.serviceWorker.ready
    const expectedKey = urlBase64ToUint8Array(vapidPublicKey)
    sub = await reg.pushManager.getSubscription()

    // If the device was subscribed with an older/different VAPID key, unsubscribe and re-subscribe!
    if (sub) {
      const existingKeyBuf = sub.options?.applicationServerKey
      const keyMismatch =
        existingKeyBuf !== null &&
        existingKeyBuf !== undefined &&
        !bytesEqual(new Uint8Array(existingKeyBuf), expectedKey)
      if (keyMismatch) {
        try {
          await sub.unsubscribe()
        } catch {
          // ignore
        }
        sub = null
      }
    }

    if (!sub) {
      const keyCopy = new Uint8Array(expectedKey.byteLength)
      keyCopy.set(expectedKey)
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyCopy.buffer,
      })
    }
  } catch (err) {
    lastSubscribeResult = {
      ok: false,
      step: 'sw_subscribe',
      detail: `Push-Abo im Browser fehlgeschlagen: ${err instanceof Error ? err.message : 'Unbekannter Fehler'}`,
    }
    return lastSubscribeResult
  }

  cachedPushEndpoint = sub.endpoint
  const host = endpointHost(sub.endpoint)

  try {
    const baseUrl = cfg.url.replace(/\/+$/, '')
    const res = await fetch(`${baseUrl}/rest/v1/rpc/upsert_push_subscription`, {
      method: 'POST',
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${cfg.anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        p_code: householdCode.toUpperCase(),
        p_endpoint: sub.endpoint,
        p_subscription: sub.toJSON(),
        p_member_name: memberName,
      }),
    })

    if (!res.ok) {
      let errMsg = `HTTP ${res.status}`
      try {
        const errText = await res.text()
        if (res.status === 404 || /upsert_push_subscription|push_subscriptions/i.test(errText)) {
          errMsg =
            'Supabase-Tabelle push_subscriptions / RPC fehlt — bitte supabase/schema.sql (ab Zeile 111) einmal im Supabase SQL-Editor ausführen!'
        } else if (errText.trim()) {
          errMsg = `${errMsg}: ${errText.trim().slice(0, 140)}`
        }
      } catch {
        // ignore
      }
      lastSubscribeResult = {
        ok: false,
        step: 'rpc_save',
        detail: errMsg,
        host,
        endpoint: sub.endpoint,
      }
      return lastSubscribeResult
    }

    lastSubscribeResult = {
      ok: true,
      step: 'ok',
      detail: `Gerät aktiv registriert (${host ?? 'Push-Server'})`,
      host,
      endpoint: sub.endpoint,
    }
    return lastSubscribeResult
  } catch (err) {
    lastSubscribeResult = {
      ok: false,
      step: 'rpc_save',
      detail: `Verbindung zu Supabase fehlgeschlagen: ${err instanceof Error ? err.message : 'Offline'}`,
      host,
      endpoint: sub.endpoint,
    }
    return lastSubscribeResult
  }
}

export async function triggerHouseholdWebPush(payload: {
  householdCode: string
  senderName: string
  title: string
  body: string
  tag?: string
  url?: string
  includeSelf?: boolean
  delayMs?: number
}): Promise<PushDispatchResult> {
  const cfg = getSupabaseConfig()
  if (!cfg) {
    return { ok: false, status: 0, sent: 0, total: 0, reason: 'Supabase nicht konfiguriert.' }
  }
  try {
    let senderEndpoint = cachedPushEndpoint
    if (!senderEndpoint && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration()
        const sub = await reg?.pushManager?.getSubscription()
        if (sub?.endpoint) {
          senderEndpoint = sub.endpoint
          cachedPushEndpoint = sub.endpoint
        }
      } catch {
        // ignore
      }
    }

    const baseUrl = cfg.url.replace(/\/+$/, '')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 16_000)
    const res = await fetch(`${baseUrl}/functions/v1/household-push`, {
      method: 'POST',
      signal: controller.signal,
      keepalive: true,
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${cfg.anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...payload,
        senderEndpoint: senderEndpoint || undefined,
      }),
    })
    clearTimeout(timer)

    if (!res.ok) {
      let errText = ''
      try {
        errText = (await res.text()).trim().slice(0, 160)
      } catch {
        // ignore
      }
      const hint =
        res.status === 401
          ? 'Edge Function blockiert Anfragen (HTTP 401) — bitte mit `--no-verify-jwt` neu deployen!'
          : res.status === 404
            ? 'Edge Function `household-push` nicht gefunden (HTTP 404).'
            : errText || `HTTP ${res.status}`
      return { ok: false, status: res.status, sent: 0, total: 0, reason: hint }
    }

    const data = (await res.json()) as Partial<PushDispatchResult>
    return {
      ok: Boolean(data.ok),
      status: res.status,
      sent: Number(data.sent) || 0,
      total: Number(data.total) || 0,
      skippedSelf: Number(data.skippedSelf) || 0,
      deliveredHosts: Array.isArray(data.deliveredHosts) ? data.deliveredHosts : undefined,
      reason: data.reason,
      errors: Array.isArray(data.errors) ? data.errors : undefined,
    }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      sent: 0,
      total: 0,
      reason: err instanceof Error ? err.message : 'Verbindung zu household-push fehlgeschlagen.',
    }
  }
}

export async function requestNotificationPermission(
  householdCode?: string,
  memberName?: string
): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported'
  const perm =
    Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
  if (perm === 'granted' && householdCode && memberName) {
    await subscribeDeviceForWebPush(householdCode, memberName)
  }
  return perm
}

/**
 * Displays a native system notification using ServiceWorkerRegistration.showNotification
 * (required on Android Chrome & iOS Home-Screen PWAs where `new Notification()` is blocked),
 * with graceful fallback to `new Notification()` on desktop browsers.
 */
export function sendLocalNotification(
  title: string,
  body: string,
  opts?: { tag?: string; url?: string }
): boolean {
  if (!notificationsSupported() || Notification.permission !== 'granted') return false

  const notifOptions = {
    body,
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: opts?.tag || 'speisekorb-alert',
    renotify: true,
    data: { url: opts?.url || './?tab=shopping' },
  } as NotificationOptions

  if ('serviceWorker' in navigator) {
    const readyWithFallback = Promise.race([
      navigator.serviceWorker.ready,
      new Promise<ServiceWorkerRegistration | undefined>((resolve) => {
        window.setTimeout(() => {
          navigator.serviceWorker
            .getRegistration()
            .then(resolve)
            .catch(() => resolve(undefined))
        }, 1200)
      }),
    ])

    readyWithFallback
      .then((reg) => {
        if (reg && typeof reg.showNotification === 'function') {
          return reg.showNotification(title, notifOptions)
        }
        try {
          new Notification(title, {
            body,
            icon: './icon-192.png',
            tag: opts?.tag,
          })
        } catch {
          // ignore
        }
        return undefined
      })
      .catch(() => {
        try {
          new Notification(title, { body, icon: './icon-192.png', tag: opts?.tag })
        } catch {
          // ignore
        }
      })
    return true
  }

  try {
    new Notification(title, {
      body,
      icon: './icon-192.png',
      badge: './icon-192.png',
      tag: opts?.tag,
    })
    return true
  } catch {
    return false
  }
}

export function loadDismissedPingIds(): string[] {
  try {
    const raw = localStorage.getItem(DISMISSED_PINGS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function dismissPingId(pingId: string): string[] {
  const clean = pingId.trim()
  const existing = loadDismissedPingIds()
  if (!clean) return existing
  const next = [clean, ...existing.filter((id) => id !== clean)].slice(0, MAX_STORED_DISMISSED)
  try {
    localStorage.setItem(DISMISSED_PINGS_KEY, JSON.stringify(next))
  } catch {
    // ignore storage quota
  }
  return next
}

function getLocalDayKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function isReminderDismissedToday(reminderId: string, now = new Date()): boolean {
  const token = `${reminderId}:${getLocalDayKey(now)}`
  try {
    const raw = localStorage.getItem(DISMISSED_REMINDERS_KEY)
    if (!raw) return false
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) && parsed.includes(token)
  } catch {
    return false
  }
}

export function dismissReminderForToday(reminderId: string, now = new Date()): void {
  const token = `${reminderId}:${getLocalDayKey(now)}`
  try {
    const raw = localStorage.getItem(DISMISSED_REMINDERS_KEY)
    const existing = raw ? JSON.parse(raw) : []
    const list = Array.isArray(existing) ? existing.filter((x): x is string => typeof x === 'string') : []
    const next = [token, ...list.filter((x) => x !== token)].slice(0, MAX_STORED_DISMISSED)
    localStorage.setItem(DISMISSED_REMINDERS_KEY, JSON.stringify(next))
  } catch {
    // ignore storage quota
  }
}

export function getActiveReminderNow(
  reminders: ReminderSetting[],
  now = new Date()
): ReminderSetting | null {
  const day = now.getDay()
  const nowMinutes = now.getHours() * 60 + now.getMinutes()

  for (const r of reminders) {
    if (!r.enabled || !r.days.includes(day)) continue
    const [hh, mm] = r.time.split(':').map(Number)
    if (Number.isNaN(hh) || Number.isNaN(mm)) continue
    const targetMinutes = hh * 60 + mm
    // Show in-app reminder banner within 60 minutes after reminder time
    const diff = nowMinutes - targetMinutes
    if (diff >= 0 && diff <= 60) {
      return r
    }
  }
  return null
}

export async function shareTextOrCopy(
  title: string,
  text: string,
  url?: string
): Promise<'shared' | 'copied'> {
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url })
      return 'shared'
    } catch {
      // Fall through to clipboard
    }
  }
  const full = url ? `${text}\n${url}` : text
  try {
    await navigator.clipboard.writeText(full)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = full
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    document.body.removeChild(ta)
  }
  return 'copied'
}
