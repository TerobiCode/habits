-- Habit tracker: database setup.
-- Paste all of this into Supabase > SQL Editor and press Run. It is safe to run again.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- One row per day -----------------------------------------------------------
create table if not exists public.days (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day          date not null,
  water        smallint check (water between 0 and 20),
  workout      text check (workout in ('gym', 'dance', 'other', 'rest')),
  workout_note text not null default '' check (char_length(workout_note) <= 2000),
  mood         smallint check (mood between 0 and 5), -- 0 No., 1 Over it, 2 Fine, 3 Cute, 4 Serving, 5 Iconic
  mood_note    text not null default '' check (char_length(mood_note) <= 2000),
  period       boolean not null default false,
  ovulation    boolean not null default false,
  spicy        boolean not null default false,
  updated_at   timestamptz not null default now(),
  primary key (user_id, day)
);

-- Goals, theme and reminder times ---------------------------------------------
create table if not exists public.settings (
  user_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  water_goal   smallint not null default 8 check (water_goal between 1 and 12),
  workout_goal smallint not null default 4 check (workout_goal between 1 and 7),
  theme        text not null default 'auto' check (theme in ('auto', 'light', 'dark')),
  timezone     text not null default 'Europe/Stockholm',
  reminders    jsonb not null default '{"water":{"on":true,"time":"14:00"},"workout":{"on":true,"time":"17:30","days":[0,1,3,5]},"evening":{"on":true,"time":"21:00"}}'::jsonb
);

-- Phones that have said yes to notifications ----------------------------------
create table if not exists public.push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);

-- Used only by the reminder function -------------------------------------------
create table if not exists public.reminder_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  kind    text not null,
  primary key (user_id, day, kind)
);
create table if not exists public.private_config (
  key   text primary key,
  value text not null
);
insert into public.private_config (key, value)
values ('cron_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

-- Access rules: you can reach only your own rows, and only when logged in ------
alter table public.days               enable row level security;
alter table public.settings           enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.reminder_log       enable row level security;
alter table public.private_config     enable row level security;

revoke all on public.days, public.settings, public.push_subscriptions,
              public.reminder_log, public.private_config from anon, authenticated;
grant select, insert, update, delete on public.days, public.settings, public.push_subscriptions to authenticated;
grant select, insert, update, delete on public.days, public.settings, public.push_subscriptions,
              public.reminder_log, public.private_config to service_role;

drop policy if exists "own days" on public.days;
create policy "own days" on public.days for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "own settings" on public.settings;
create policy "own settings" on public.settings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "own phones" on public.push_subscriptions;
create policy "own phones" on public.push_subscriptions for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Every five minutes, ask the reminder function whether anything is due.
-- Nothing is sent until you turn on notifications in the app. -------------------
select cron.schedule('habit-reminders', '*/5 * * * *', $job$
  select net.http_post(
    url     := u.value || '/functions/v1/reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-region', 'eu-central-1', 'x-cron-secret', s.value),
    body    := '{"action":"run"}'::jsonb
  )
  from public.private_config u, public.private_config s
  where u.key = 'project_url' and s.key = 'cron_secret'
$job$);

-- Once a week, clear out old bookkeeping.
select cron.schedule('habit-cleanup', '17 3 * * 1', $job$
  delete from cron.job_run_details where end_time < now() - interval '7 days';
  delete from public.reminder_log where day < current_date - 14;
$job$);
