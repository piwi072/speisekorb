-- Speisekorb v2.3: Abgesichertes Echtzeit-Sync-Schema für Supabase (Free Tier, 0 €)
-- Einmalig (oder als Sicherheits-Upgrade) im Supabase SQL-Editor ausführen.
--
-- Sicherheitsmodell:
-- 1. Direkter Tabellen-Zugriff (SELECT *, INSERT, UPDATE, DELETE) ist für anon/authenticated KOMPLETT gesperrt.
--    Niemand kann Haushalte auflisten oder fremde Haushalte erraten/überschreiben.
-- 2. Lesen & Speichern laufen ausschließlich über zwei gehärtete SECURITY-DEFINER-RPC-Funktionen,
--    die exakt den geheimen Haushalts-Code (mind. 8 Zeichen) verlangen.
-- 3. Live-Updates zwischen Handys laufen über einen privaten Supabase-Realtime-Broadcast-Kanal
--    (abgeleitet aus dem Haushalts-Code) statt über offene Tabellen-Änderungsstreams.

create table if not exists public.households (
  code text primary key check (char_length(code) >= 8),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- Row Level Security aktivieren & alte offene Policies restlos entfernen
alter table public.households enable row level security;

drop policy if exists "Haushalt lesen" on public.households;
drop policy if exists "Haushalt lesen per Code" on public.households;
drop policy if exists "Haushalt anlegen" on public.households;
drop policy if exists "Haushalt aktualisieren" on public.households;

-- Direkten Zugriff auf die Tabelle entziehen (verhindert SELECT * und fremde Schreibzugriffe)
revoke all on table public.households from public, anon, authenticated;

-- Falls aus älteren Versionen noch in der Realtime-Tabellen-Publication enthalten, sicher entfernen
do $$
begin
  if exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'households'
  ) then
    alter publication supabase_realtime drop table public.households;
  end if;
end $$;

-- 1. Gezieltes Laden genau eines Haushalts über den geheimen Code
create or replace function public.get_household_by_code(p_code text)
returns table(code text, data jsonb, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
begin
  if char_length(v_code) < 8 or char_length(v_code) > 32 then
    return;
  end if;

  return query
  select h.code, h.data, h.updated_at
  from public.households h
  where h.code = v_code
  limit 1;
end;
$$;

-- 2. Gezieltes Anlegen/Aktualisieren genau eines Haushalts über den geheimen Code
create or replace function public.upsert_household_by_code(
  p_code text,
  p_data jsonb,
  p_updated_at timestamptz default now(),
  p_updated_by text default 'Haushalt'
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_ts timestamptz := coalesce(p_updated_at, now());
begin
  if char_length(v_code) < 8 or char_length(v_code) > 32 then
    raise exception 'Ungültiger Haushalts-Code (mindestens 8 Zeichen erforderlich).';
  end if;

  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'Ungültige Haushaltsdaten.';
  end if;

  if octet_length(p_data::text) > 4194304 then
    raise exception 'Haushaltsdaten überschreiten das 4-MB-Limit.';
  end if;

  insert into public.households as h (code, data, updated_at, updated_by)
  values (v_code, p_data, v_ts, left(coalesce(p_updated_by, 'Haushalt'), 64))
  on conflict (code) do update
    set data = excluded.data,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by;

  return v_ts;
end;
$$;

revoke all on function public.get_household_by_code(text) from public;
revoke all on function public.upsert_household_by_code(text, jsonb, timestamptz, text) from public;

grant execute on function public.get_household_by_code(text) to anon, authenticated;
grant execute on function public.upsert_household_by_code(text, jsonb, timestamptz, text) to anon, authenticated;

-- ============================================================================
-- Optional v3.0+ Erweiterung: Abgesicherte Web-Push-Abos & Foto-Storage-Bucket
-- ============================================================================

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  household_code text not null check (char_length(household_code) >= 8),
  member_name text,
  subscription jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from public, anon, authenticated;

create or replace function public.upsert_push_subscription(
  p_code text,
  p_endpoint text,
  p_subscription jsonb,
  p_member_name text default 'Mitglied'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_endpoint text := trim(coalesce(p_endpoint, ''));
  v_sub_endpoint text := trim(coalesce(p_subscription->>'endpoint', ''));
  v_p256dh text := trim(coalesce(p_subscription->'keys'->>'p256dh', ''));
  v_auth text := trim(coalesce(p_subscription->'keys'->>'auth', ''));
begin
  if char_length(v_code) < 8 or char_length(v_code) > 32 then
    raise exception 'Ungültiger Haushalts-Code für Push-Abo.';
  end if;

  if char_length(v_endpoint) < 20 or char_length(v_endpoint) > 2048 or v_endpoint <> v_sub_endpoint then
    raise exception 'Ungültiger Push-Endpoint.';
  end if;

  if v_p256dh = '' or v_auth = '' then
    raise exception 'Unvollständige Push-Verschlüsselungsschlüssel.';
  end if;

  -- SSRF-Schutz: Nur echte HTTPS-Push-Dienste (Apple APNs, Google FCM, Mozilla, Windows WNS) zulassen
  if v_endpoint !~* '^https://(([a-z0-9-]+\.)*push\.apple\.com|fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)/' then
    raise exception 'Push-Endpoint-Domain nicht erlaubt.';
  end if;

  insert into public.push_subscriptions (endpoint, household_code, member_name, subscription, updated_at)
  values (v_endpoint, v_code, left(coalesce(p_member_name, 'Mitglied'), 64), p_subscription, now())
  on conflict (endpoint) do update
    set household_code = excluded.household_code,
        member_name = excluded.member_name,
        subscription = excluded.subscription,
        updated_at = now();
end;
$$;

revoke all on function public.upsert_push_subscription(text, text, jsonb, text) from public;
grant execute on function public.upsert_push_subscription(text, text, jsonb, text) to anon, authenticated;

-- Optionaler Storage-Bucket für eigene Fotos (entlastet das Haushalts-JSON):
-- WICHTIG: Kein SELECT-Listing auf storage.objects! Direkte Public-Bild-URLs funktionieren
-- weiterhin über /storage/v1/object/public/recipe-photos/..., aber list() kann keine Ordner auflisten.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'recipe-photos',
  'recipe-photos',
  true,
  524288,
  array['image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Rezeptfotos lesen" on storage.objects;

drop policy if exists "Rezeptfotos hochladen" on storage.objects;
create policy "Rezeptfotos hochladen"
  on storage.objects for insert
  to anon, authenticated
  with check (
    bucket_id = 'recipe-photos'
    and array_length(storage.foldername(name), 1) >= 1
  );
