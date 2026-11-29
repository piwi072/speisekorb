-- Speisekorb: Kostenloses Echtzeit-Sync-Schema für Supabase (Free Tier)
-- Einmalig im Supabase SQL-Editor ausführen.

create table if not exists public.households (
  code text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- Realtime aktivieren, damit alle verbundenen Geräte Änderungen sofort erhalten
alter publication supabase_realtime add table public.households;

-- Row Level Security aktivieren
alter table public.households enable row level security;

-- Zugriff über den gemeinsamen Haushalts-Code ermöglichen
-- (Tipp: Wähle einen nicht erratbaren Haushalts-Code mit z. B. 8–12 Zeichen)
create policy "Haushalt lesen"
  on public.households
  for select
  using (true);

create policy "Haushalt anlegen"
  on public.households
  for insert
  with check (char_length(code) >= 4);

create policy "Haushalt aktualisieren"
  on public.households
  for update
  using (true)
  with check (char_length(code) >= 4);
