// Supabase Edge Function: recipe-proxy (Free Tier, 0 €)
// Lädt Rezept-Webseiten serverseitig ohne Browser-CORS-Blockade für Speisekorb.
// Bereitstellung (optional): supabase functions deploy recipe-proxy --no-verify-jwt

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const reqUrl = new URL(req.url)
    let targetUrl = reqUrl.searchParams.get('url')?.trim() ?? ''
    if (!targetUrl && req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as { url?: string }
      targetUrl = body.url?.trim() ?? ''
    }

    if (!/^https?:\/\//i.test(targetUrl)) {
      return new Response(JSON.stringify({ error: 'Ungültige URL' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const parsedTarget = new URL(targetUrl)
    const host = parsedTarget.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    const isPrivateHost =
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^(fc|fd|fe80)/i.test(host)

    if (isPrivateHost) {
      return new Response(JSON.stringify({ error: 'Ziel nicht erlaubt' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)

    const upstream = await fetch(targetUrl, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; SpeisekorbRecipeReader/3.2; +https://github.com/piwi072/speisekorb)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
        'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7',
      },
    })
    clearTimeout(timer)

    const rawText = await upstream.text()
    const html = rawText.length > 2_000_000 ? rawText.slice(0, 2_000_000) : rawText
    return new Response(JSON.stringify({ ok: upstream.ok, status: upstream.status, html }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Abruf fehlgeschlagen' }),
      { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
