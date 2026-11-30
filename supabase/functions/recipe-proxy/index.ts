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
    if (
      parsedTarget.hostname === 'localhost' ||
      parsedTarget.hostname.startsWith('127.') ||
      parsedTarget.hostname.startsWith('10.') ||
      parsedTarget.hostname.startsWith('192.168.')
    ) {
      return new Response(JSON.stringify({ error: 'Ziel nicht erlaubt' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const upstream = await fetch(targetUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; SpeisekorbRecipeReader/3.0; +https://github.com/piwi072/speisekorb)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
        'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7',
      },
    })

    const html = await upstream.text()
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
