-- Recipe bank: one small table in the same project as Habits.
-- Paste all of this into Supabase > SQL Editor and press Run. It is safe to run again.
create table if not exists public.recipes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 120),
  link       text not null default '' check (link = '' or link ~* '^https?://'),
  created_at timestamptz not null default now()
);
-- An emoji of your own choice. Empty means the app picks one from the name.
alter table public.recipes add column if not exists emoji text not null default '' check (char_length(emoji) <= 20);
-- Your own mark for good values.
alter table public.recipes add column if not exists star boolean not null default false;
alter table public.recipes enable row level security;
revoke all on public.recipes from anon, authenticated;
grant select, insert, update, delete on public.recipes to authenticated;
drop policy if exists "own recipes" on public.recipes;
create policy "own recipes" on public.recipes for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
