// Supabase Edge Function: recipe-proxy (Free Tier, 0 €)
// Lädt Rezept-Webseiten serverseitig ohne Browser-CORS-Blockade für Speisekorb.
// Bereitstellung (optional): supabase functions deploy recipe-proxy --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-household-code',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}

const MAX_RESPONSE_BYTES = 2_000_000
const MAX_REDIRECTS = 4

function jsonResponse(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true
  }
  const [a, b] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT / container internals
  if (a >= 224) return true // multicast / reserved
  return false
}

function isBlockedIpOrHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '').trim()
  if (!host) return true
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    return isBlockedIpv4(host)
  }
  // IPv6-mapped IPv4 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1) & ULA / link-local
  if (host.includes(':')) {
    const mappedV4 = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)
    if (mappedV4) return isBlockedIpv4(mappedV4[1])
    if (
      host.startsWith('::ffff:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe8') ||
      host.startsWith('fe9') ||
      host.startsWith('fea') ||
      host.startsWith('feb') ||
      host.startsWith('ff') ||
      host === '0:0:0:0:0:0:0:1' ||
      host === '0:0:0:0:0:0:0:0'
    ) {
      return true
    }
  }
  return false
}

async function assertSafeUrl(rawUrl: string): Promise<URL> {
  if (!/^https?:\/\//i.test(rawUrl)) {
    throw new Error('Ungültige URL')
  }
  const parsed = new URL(rawUrl)
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Ungültiges Protokoll')
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL-Zugangsdaten nicht erlaubt')
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (isBlockedIpOrHost(host)) {
    throw new Error('Ziel nicht erlaubt')
  }

  // DNS-Auflösung prüfen, um DNS-Rebinding / nip.io auf interne IPs zu blocken
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host) && !host.includes(':')) {
    const resolvedIps: string[] = []
    for (const recordType of ['A', 'AAAA'] as const) {
      try {
        const records = await Deno.resolveDns(host, recordType)
        for (const r of records) {
          if (typeof r === 'string') resolvedIps.push(r)
        }
      } catch {
        // Record type may not exist
      }
    }
    if (resolvedIps.length > 0 && resolvedIps.some((ip) => isBlockedIpOrHost(ip))) {
      throw new Error('Ziel-IP nicht erlaubt')
    }
  }

  return parsed
}

async function readTextWithByteLimit(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      const remaining = maxBytes - total
      if (remaining <= 0) {
        await reader.cancel().catch(() => {})
        break
      }
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining))
        total += remaining
        await reader.cancel().catch(() => {})
        break
      }
      chunks.push(value)
      total += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
  const combined = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(combined)
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)

  try {
    const reqUrl = new URL(req.url)
    let targetUrl = reqUrl.searchParams.get('url')?.trim() ?? ''
    let householdCode =
      req.headers.get('x-household-code')?.trim() ||
      reqUrl.searchParams.get('code')?.trim() ||
      ''

    if (req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as { url?: string; code?: string }
      if (!targetUrl && typeof body.url === 'string') targetUrl = body.url.trim()
      if (!householdCode && typeof body.code === 'string') householdCode = body.code.trim()
    }

    // Haushalts-Prüfung verhindert Missbrauch als offener Internet-Proxy
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (supabaseUrl && serviceRoleKey) {
      const cleanCode = householdCode.toUpperCase()
      if (cleanCode.length < 8 || cleanCode.length > 32) {
        return jsonResponse({ error: 'Haushalts-Code erforderlich' }, 401)
      }
      const admin = createClient(supabaseUrl, serviceRoleKey)
      const { data: exists } = await admin
        .from('households')
        .select('code')
        .eq('code', cleanCode)
        .maybeSingle()
      if (!exists) {
        return jsonResponse({ error: 'Unbekannter Haushalts-Code' }, 403)
      }
    }

    let currentUrl = (await assertSafeUrl(targetUrl)).toString()
    let upstream: Response | null = null

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetch(currentUrl, {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; SpeisekorbRecipeReader/3.7; +https://github.com/piwi072/speisekorb)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
          'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7',
        },
      })

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location')
        await res.body?.cancel().catch(() => {})
        if (!location || hop === MAX_REDIRECTS) {
          return jsonResponse({ error: 'Zu viele Weiterleitungen' }, 502)
        }
        const nextUrl = new URL(location, currentUrl).toString()
        currentUrl = (await assertSafeUrl(nextUrl)).toString()
        continue
      }

      upstream = res
      break
    }

    if (!upstream) {
      return jsonResponse({ error: 'Abruf fehlgeschlagen' }, 502)
    }

    const html = await readTextWithByteLimit(upstream, MAX_RESPONSE_BYTES)
    return jsonResponse({ ok: upstream.ok, status: upstream.status, html }, 200)
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Abruf fehlgeschlagen'
    const status = /nicht erlaubt|Ungültig/i.test(msg) ? 403 : 502
    return jsonResponse({ error: msg }, status)
  } finally {
    clearTimeout(timer)
  }
})
