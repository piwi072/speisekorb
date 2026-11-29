import type { ReminderSetting } from '../types'

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported'
  if (Notification.permission === 'granted') return 'granted'
  return Notification.requestPermission()
}

export function sendLocalNotification(title: string, body: string): boolean {
  if (!notificationsSupported() || Notification.permission !== 'granted') return false
  try {
    new Notification(title, {
      body,
      icon: './icon-192.png',
      badge: './icon-192.png',
    })
    return true
  } catch {
    return false
  }
}

export function getActiveReminderNow(reminders: ReminderSetting[], now = new Date()): ReminderSetting | null {
  const day = now.getDay()
  const nowMinutes = now.getHours() * 60 + now.getMinutes()

  for (const r of reminders) {
    if (!r.enabled || !r.days.includes(day)) continue
    const [hh, mm] = r.time.split(':').map(Number)
    if (Number.isNaN(hh) || Number.isNaN(mm)) continue
    const targetMinutes = hh * 60 + mm
    // Show banner within 45 minutes after reminder time
    const diff = nowMinutes - targetMinutes
    if (diff >= 0 && diff <= 45) {
      return r
    }
  }
  return null
}

/**
 * Exports a recurring .ics calendar reminder so iOS & Android fire native alerts
 * reliably even when the browser app is closed.
 */
export function downloadReminderIcs(reminder: ReminderSetting): void {
  const dayMap = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
  const byDay = reminder.days.map((d) => dayMap[d]).filter(Boolean).join(',') || 'TU,TH'
  const [hh, mm] = reminder.time.split(':').map((x) => x.padStart(2, '0'))
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')

  const dtStart = `${y}${m}${d}T${hh}${mm}00`
  const dtEndHour = String((Number(hh) + 1) % 24).padStart(2, '0')
  const dtEnd = `${y}${m}${d}T${dtEndHour}${mm}00`

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Speisekorb//Einkaufs-Reminder//DE',
    'BEGIN:VEVENT',
    `UID:speisekorb-${reminder.id}@speisekorb.app`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `RRULE:FREQ=WEEKLY;BYDAY=${byDay}`,
    `SUMMARY:🛒 ${reminder.label}`,
    `DESCRIPTION:${reminder.hint || 'Kurz in Speisekorb schauen, was auf der Einkaufsliste steht.'}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT5M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${reminder.label}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `speisekorb-reminder-${reminder.id}.ics`
  a.click()
  URL.revokeObjectURL(url)
}

export async function shareTextOrCopy(title: string, text: string, url?: string): Promise<'shared' | 'copied'> {
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url })
      return 'shared'
    } catch {
      // Fall through to clipboard
    }
  }
  const full = url ? `${text}\n${url}` : text
  await navigator.clipboard.writeText(full)
  return 'copied'
}
