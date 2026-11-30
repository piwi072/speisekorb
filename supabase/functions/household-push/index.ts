// Supabase Edge Function: household-push (Free Tier, 0 €)
// Sendet echte RFC 8291/8292 VAPID Web-Push-Benachrichtigungen per nativer Web Crypto API
// (ohne npm:web-push Node-Compat-Bugs — funktioniert direkt mit Apple APNs, Google FCM & Mozilla).
//
// Einmalige Einrichtung:
//   supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=...
//   supabase functions deploy household-push --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { sendWebPushMessage, type WebPushSubscription } from './webpush.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function jsonResponse(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function resolveVapidSubject(raw?: string): string {
  const cleaned = (raw || '').trim().replace(/^["']|["']$/g, '')
  if (cleaned && /^(?:mailto:|https:\/\/)/i.test(cleaned) && !/example\.com/i.test(cleaned)) {
    return cleaned
  }
  // Real HTTPS origin URL — strictly accepted by Apple APNs (unlike example.com or localhost!)
  return 'https://piwi072.github.io/speisekorb/'
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const vapidPublic = (Deno.env.get('VAPID_PUBLIC_KEY') || '').trim().replace(/^["']|["']$/g, '')
    const vapidPrivate = (Deno.env.get('VAPID_PRIVATE_KEY') || '').trim().replace(/^["']|["']$/g, '')
    const vapidSubject = resolveVapidSubject(Deno.env.get('VAPID_SUBJECT'))
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

    if (!vapidPublic || !vapidPrivate || !supabaseUrl || !serviceRoleKey) {
      return jsonResponse({
        ok: false,
        sent: 0,
        total: 0,
        reason: 'VAPID_PUBLIC_KEY oder VAPID_PRIVATE_KEY fehlt in den Supabase Secrets.',
      })
    }

    const body = (await req.json()) as {
      householdCode?: string
      senderName?: string
      senderEndpoint?: string
      title?: string
      body?: string
      tag?: string
      url?: string
      includeSelf?: boolean
      delayMs?: number
    }

    const cleanCode = (body.householdCode || '').trim().toUpperCase()
    if (cleanCode.length < 8) {
      return jsonResponse({ ok: false, sent: 0, total: 0, reason: 'Ungültiger Haushalts-Code.' }, 400)
    }

    // Optional short server-side delay (max 6s) for 1-phone lock-screen push tests
    const delayMs = Math.max(0, Math.min(6000, Math.round(Number(body.delayMs) || 0)))
    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }

    const admin = createClient(supabaseUrl, serviceRoleKey)
    const { data: subs, error: dbErr } = await admin
      .from('push_subscriptions')
      .select('endpoint, subscription, member_name')
      .eq('household_code', cleanCode)

    if (dbErr) {
      return jsonResponse({
        ok: false,
        sent: 0,
        total: 0,
        reason: `Datenbankfehler (push_subscriptions): ${dbErr.message}`,
      })
    }

    const rows = subs ?? []
    const payloadJson = JSON.stringify({
      title: body.title || 'Speisekorb',
      body: body.body || 'Neues Update im Haushalt',
      tag: body.tag || `speisekorb-${Date.now()}`,
      url: body.url || './?tab=shopping',
    })

    let sent = 0
    let skippedSelf = 0
    let removedExpired = 0
    const errors: Array<{ host: string; status: number; message: string }> = []
    const deliveredHosts: string[] = []

    for (const row of rows) {
      if (!body.includeSelf) {
        if (body.senderEndpoint) {
          if (row.endpoint === body.senderEndpoint) {
            skippedSelf++
            continue
          }
        } else if (body.senderName && row.member_name === body.senderName) {
          skippedSelf++
          continue
        }
      }

      const result = await sendWebPushMessage(
        row.subscription as WebPushSubscription,
        payloadJson,
        {
          publicKey: vapidPublic,
          privateKey: vapidPrivate,
          subject: vapidSubject,
        },
        { ttl: 3600, urgency: 'high' }
      )

      if (result.ok) {
        sent++
        deliveredHosts.push(result.host)
      } else {
        errors.push({
          host: result.host,
          status: result.status,
          message: result.error || `HTTP ${result.status}`,
        })
        if (result.status === 404 || result.status === 410) {
          await admin.from('push_subscriptions').delete().eq('endpoint', row.endpoint)
          removedExpired++
        }
      }
    }

    return jsonResponse({
      ok: errors.length === 0 || sent > 0,
      sent,
      total: rows.length,
      skippedSelf,
      removedExpired,
      deliveredHosts,
      errors,
    })
  } catch (err) {
    return jsonResponse({
      ok: false,
      sent: 0,
      total: 0,
      reason: err instanceof Error ? err.message : 'Unbekannter Server-Fehler',
    })
  }
})
