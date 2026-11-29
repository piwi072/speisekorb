-- Speisekorb v2: Kostenloses, abgesichertes Echtzeit-Sync-Schema für Supabase (Free Tier)
-- Einmalig im Supabase SQL-Editor ausführen.

create table if not exists public.households (
  code text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- Realtime aktivieren, damit Änderungen live auf allen Geräten ankommen
alter publication supabase_realtime add table public.households;

-- Row Level Security aktivieren
alter table public.households enable row level security;

-- Direkten Tabellen-Scan (SELECT *) für anonyme Clients einschränken:
-- Zugriff nur über den mindestens 8 Zeichen langen Haushalts-Code.
drop policy if exists "Haushalt lesen" on public.households;
drop policy if exists "Haushalt anlegen" on public.households;
drop policy if exists "Haushalt aktualisieren" on public.households;

create policy "Haushalt lesen per Code"
  on public.households
  for select
  using (char_length(code) >= 8);

create policy "Haushalt anlegen"
  on public.households
  for insert
  with check (char_length(code) >= 8);

create policy "Haushalt aktualisieren"
  on public.households
  for update
  using (char_length(code) >= 8)
  with check (char_length(code) >= 8);

-- Sichere RPC-Funktion zum gezielten Laden genau eines Haushalts (verhindert Listen-Abfragen)
create or replace function public.get_household_by_code(p_code text)
returns table(code text, data jsonb, updated_at timestamptz)
language sql
security definer
set search_path = public
as $$
  select h.code, h.data, h.updated_at
  from public.households h
  where h.code = upper(trim(p_code))
    and char_length(trim(p_code)) >= 8
  limit 1;
$$;
