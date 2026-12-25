-- Run this script in the Supabase SQL Editor before using the app.
create extension if not exists pgcrypto;

create table if not exists public.app_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  role text not null default 'staff' check (role in ('admin', 'staff')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) <= 160),
  phone text not null check (char_length(phone) between 5 and 40),
  hotel text not null default '' check (char_length(hotel) <= 240),
  coords text not null default '' check (char_length(coords) <= 500),
  status text not null default 'below'
    check (status in ('blocked', 'suspicious', 'below', 'trusted')),
  behavior text not null default 'ask_cancel'
    check (behavior in ('cancel_after_dispatch', 'gender_request', 'time_waster', 'ask_cancel', 'normal')),
  visits integer not null default 0 check (visits >= 0),
  cancels integer not null default 0 check (cancels >= 0),
  notes text not null default '' check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.clients
  add column if not exists cancels integer not null default 0;

create index if not exists clients_owner_updated_idx
  on public.clients (owner_id, updated_at desc);
create index if not exists clients_owner_phone_idx
  on public.clients (owner_id, phone);

create or replace function public.is_active_app_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_users
    where user_id = (select auth.uid())
      and is_active = true
  );
$$;

create or replace function public.touch_client_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists clients_touch_updated_at on public.clients;
create trigger clients_touch_updated_at
before update on public.clients
for each row execute function public.touch_client_updated_at();

alter table public.app_users enable row level security;
alter table public.clients enable row level security;

drop policy if exists "active app users can read their own access record" on public.app_users;
create policy "active app users can read their own access record"
  on public.app_users for select to authenticated
  using (user_id = (select auth.uid()) and is_active = true);

drop policy if exists "active app users can read clients" on public.clients;
create policy "active app users can read clients"
  on public.clients for select to authenticated
  using (public.is_active_app_user());

drop policy if exists "active app users can add clients" on public.clients;
create policy "active app users can add clients"
  on public.clients for insert to authenticated
  with check (public.is_active_app_user() and owner_id = (select auth.uid()));

drop policy if exists "active app users can update clients" on public.clients;
create policy "active app users can update clients"
  on public.clients for update to authenticated
  using (public.is_active_app_user())
  with check (public.is_active_app_user());

drop policy if exists "active app users can delete clients" on public.clients;
create policy "active app users can delete clients"
  on public.clients for delete to authenticated
  using (public.is_active_app_user());

revoke all on public.app_users from anon, authenticated;
grant select on public.app_users to authenticated;
revoke all on public.clients from anon;
grant select, insert, update, delete on public.clients to authenticated;
revoke all on function public.is_active_app_user() from public, anon;
grant execute on function public.is_active_app_user() to authenticated;
revoke all on function public.touch_client_updated_at() from public, anon, authenticated;
