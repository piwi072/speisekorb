// Supabase Edge Function: household-push (Free Tier, 0 €)
// Sendet kostenlose VAPID Web-Push-Benachrichtigungen an alle Geräte eines Haushalts
// (z. B. wenn jemand auf „Losgehen“ tippt: „Max geht gerade zu REWE — braucht noch jemand was?“).
// Bereitstellung (optional):
//   supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:mail@example.com
//   supabase functions deploy household-push --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY')
    const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY')
    const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:speisekorb@example.com'
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

    if (!vapidPublic || !vapidPrivate || !supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ ok: false, reason: 'VAPID not configured' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate)

    const body = (await req.json()) as {
      householdCode?: string
      senderName?: string
      senderEndpoint?: string
      title?: string
      body?: string
      tag?: string
      url?: string
    }
    const cleanCode = (body.householdCode || '').trim().toUpperCase()
    if (cleanCode.length < 8) {
      return new Response(JSON.stringify({ ok: false }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const admin = createClient(supabaseUrl, serviceRoleKey)
    const { data: subs } = await admin
      .from('push_subscriptions')
      .select('endpoint, subscription, member_name')
      .eq('household_code', cleanCode)

    const payloadJson = JSON.stringify({
      title: body.title || 'Speisekorb',
      body: body.body || 'Neues Update im Haushalt',
      tag: body.tag || 'speisekorb-alert',
      url: body.url || './?tab=shopping',
    })

    let sent = 0
    for (const row of subs ?? []) {
      if (body.senderEndpoint) {
        if (row.endpoint === body.senderEndpoint) continue
      } else if (body.senderName && row.member_name === body.senderName) {
        continue
      }
      try {
        await webpush.sendNotification(row.subscription, payloadJson, {
          TTL: 3600,
          urgency: 'high',
        })
        sent++
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode
        if (statusCode === 404 || statusCode === 410) {
          await admin.from('push_subscriptions').delete().eq('endpoint', row.endpoint)
        }
      }
    }

    return new Response(JSON.stringify({ ok: true, sent, total: (subs ?? []).length }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Fehler' }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
