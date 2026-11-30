import type { ReminderSetting } from '../types'
import { getSupabaseConfig } from './sync'

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!notificationsSupported()) return 'unsupported'
  return Notification.permission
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

    const baseUrl = cfg.url.replace(/\/+$/, '')
    await fetch(`${baseUrl}/rest/v1/rpc/upsert_push_subscription`, {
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
    return true
  } catch {
    return false
  }
}

export async function triggerHouseholdWebPush(payload: {
  householdCode: string
  senderName: string
  title: string
  body: string
  url?: string
}): Promise<void> {
  const cfg = getSupabaseConfig()
  if (!cfg) return
  try {
    const baseUrl = cfg.url.replace(/\/+$/, '')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 4000)
    await fetch(`${baseUrl}/functions/v1/household-push`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${cfg.anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
    clearTimeout(timer)
  } catch {
    // Optional Edge Function — Realtime notification fallback handles connected devices seamlessly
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
    void subscribeDeviceForWebPush(householdCode, memberName)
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

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (reg && typeof reg.showNotification === 'function') {
          return reg.showNotification(title, {
            body,
            icon: './icon-192.png',
            badge: './icon-192.png',
            tag: opts?.tag || 'speisekorb-alert',
            data: { url: opts?.url || './?tab=shopping' },
          })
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
