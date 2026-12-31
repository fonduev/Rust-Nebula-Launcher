-- Documented migration for optional social user reports.
-- Apply in Supabase SQL Editor if you want server-side report storage.
-- Nebula Launcher never simulates server submission before this table exists.

create table if not exists public.nebula_social_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reported_user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  created_at timestamptz not null default now()
);

alter table public.nebula_social_reports enable row level security;

-- Authenticated users can only insert reports authored by themselves.
create policy "social_reports_insert_own"
  on public.nebula_social_reports
  for insert
  to authenticated
  with check (auth.uid() = reporter_id);

-- No public SELECT/UPDATE/DELETE policies: review is restricted to moderators/service role.
