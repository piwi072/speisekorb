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

export function getPushDiagnostics(): PushDiagnostics {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (ua.includes('Macintosh') && typeof document !== 'undefined' && 'ontouchend' in document)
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
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

export async function subscribeDeviceForWebPush(
  householdCode: string,
  memberName: string
): Promise<boolean> {
  const vapidPublicKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim()
  const cfg = getSupabaseConfig()
  if (!vapidPublicKey || !cfg || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return false
  }

  try {
    const reg = await navigator.serviceWorker.ready
    let sub = await reg.pushManager.getSubscription()
    if (!sub) {
      const appServerKey = urlBase64ToUint8Array(vapidPublicKey)
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer,
      })
    }

    cachedPushEndpoint = sub.endpoint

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
    return res.ok
  } catch {
    return false
  }
}

export async function triggerHouseholdWebPush(payload: {
  householdCode: string
  senderName: string
  title: string
  body: string
  tag?: string
  url?: string
}): Promise<{ ok: boolean; sent: number }> {
  const cfg = getSupabaseConfig()
  if (!cfg) return { ok: false, sent: 0 }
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
    const timer = setTimeout(() => controller.abort(), 4500)
    const res = await fetch(`${baseUrl}/functions/v1/household-push`, {
      method: 'POST',
      signal: controller.signal,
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
    if (!res.ok) return { ok: false, sent: 0 }
    const data = (await res.json()) as { ok?: boolean; sent?: number }
    return { ok: Boolean(data.ok), sent: Number(data.sent) || 0 }
  } catch {
    // Optional Edge Function — Realtime notification fallback handles connected devices seamlessly
    return { ok: false, sent: 0 }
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
