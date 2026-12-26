-- Polara: run this once in Supabase → SQL Editor → New query → Run.

create table if not exists public.accounts (
  user_id uuid primary key references auth.users on delete cascade,
  email text,
  plan text not null default 'free',
  founding boolean not null default false,
  pro_until timestamptz,
  stripe_customer text,
  stripe_subscription text,
  ai_month text,
  ai_used int not null default 0,
  parse_used int not null default 0,
  created_at timestamptz not null default now()
);
-- Only the server (service role) reads and writes accounts.
alter table public.accounts enable row level security;

create table if not exists public.planner_state (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.planner_state enable row level security;

drop policy if exists "own planner read" on public.planner_state;
drop policy if exists "own planner insert" on public.planner_state;
drop policy if exists "own planner update" on public.planner_state;
create policy "own planner read" on public.planner_state for select using (auth.uid() = user_id);
create policy "own planner insert" on public.planner_state for insert with check (auth.uid() = user_id);
create policy "own planner update" on public.planner_state for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- AI token budget per plan (added Dec 25). Safe to run again.
alter table public.accounts add column if not exists tokens_used bigint not null default 0;
