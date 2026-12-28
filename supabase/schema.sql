-- ============================================================
-- Makrot – Supabase schema
-- Run this in the Supabase SQL editor (or use supabase db push).
-- All tables use Row Level Security so each user sees only their data.
-- ============================================================

-- ── Settings (one row per user) ─────────────────────────────
create table if not exists settings (
  user_id uuid primary key references auth.users on delete cascade,
  data    jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

alter table settings enable row level security;

create policy "settings: own row only"
  on settings for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ── Meals ────────────────────────────────────────────────────
create table if not exists meals (
  id      bigint primary key,          -- client timestamp ID
  user_id uuid not null references auth.users on delete cascade,
  date    text not null,               -- YYYY-MM-DD
  kcal    numeric not null,
  protein numeric not null default 0,
  -- Kuvauslisän tulos. Null = käsin kirjattu ateria. Kuvaa ei tallenneta,
  -- vain se teksti joka kertoo mistä luvut tulivat.
  description text,
  items       text[]
);

alter table meals enable row level security;

create policy "meals: own rows only"
  on meals for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists meals_user_date on meals (user_id, date);

-- ── Weight entries ───────────────────────────────────────────
create table if not exists weight_entries (
  id                  bigint primary key,
  user_id             uuid not null references auth.users on delete cascade,
  date                text not null,
  kg                  numeric not null,
  exclude_from_trend  boolean not null default false
);

alter table weight_entries enable row level security;

create policy "weight_entries: own rows only"
  on weight_entries for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists weight_entries_user_date on weight_entries (user_id, date);

-- ── Training burns ────────────────────────────────────────────
create table if not exists training_burns (
  id      bigint primary key,
  user_id uuid not null references auth.users on delete cascade,
  date    text not null,
  kcal    numeric not null,
  note    text not null default ''
);

alter table training_burns enable row level security;

create policy "training_burns: own rows only"
  on training_burns for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ── Special events ────────────────────────────────────────────
create table if not exists special_events (
  id                bigint primary key,
  user_id           uuid not null references auth.users on delete cascade,
  date              text not null,
  name              text not null,
  excess_kcal       numeric not null,
  buffer_days       int not null default 0,
  buffer_direction  text not null default 'before'  -- 'before' | 'after' | 'both'
);

alter table special_events enable row level security;

create policy "special_events: own rows only"
  on special_events for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ── Extra workouts ─────────────────────────────────────────────
create table if not exists extra_workouts (
  id      bigint primary key,
  user_id uuid not null references auth.users on delete cascade,
  date    text not null,
  kcal    numeric not null,
  note    text not null default ''
);

alter table extra_workouts enable row level security;

create policy "extra_workouts: own rows only"
  on extra_workouts for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ── Daily adjustments (signed per-day budget tweaks) ────────────
create table if not exists daily_adjustments (
  id      bigint primary key,
  user_id uuid not null references auth.users on delete cascade,
  date    text not null,
  kcal    numeric not null,
  note    text not null default ''
);

alter table daily_adjustments enable row level security;

create policy "daily_adjustments: own rows only"
  on daily_adjustments for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists daily_adjustments_user_date on daily_adjustments (user_id, date);

-- ── Habits ──────────────────────────────────────────────────────
create table if not exists habits (
  id           bigint primary key,
  user_id      uuid not null references auth.users on delete cascade,
  name         text not null,
  description  text not null default '',
  color        text not null default '#d4b85a',
  habit_type   text not null default 'build',
  goal_period  text not null,                       -- 'day' | 'week'
  goal_value   int  not null default 1,
  goal_unit    text not null,                       -- 'count' | 'binary'
  task_days    jsonb not null default '[0,1,2,3,4,5,6]'::jsonb,
  is_archived  boolean not null default false,
  position     int,                                 -- manual order in the list; null = unsorted
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table habits enable row level security;

create policy "habits: own rows only"
  on habits for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists habits_user on habits (user_id, is_archived);

-- ── Habit entries (daily counters / done flags) ─────────────────
create table if not exists habit_entries (
  id          bigint primary key,
  habit_id    bigint not null references habits on delete cascade,
  user_id     uuid   not null references auth.users on delete cascade,
  entry_date  text   not null,                      -- YYYY-MM-DD
  value       int    not null default 0,
  created_at  timestamptz not null default now()
);

alter table habit_entries enable row level security;

create policy "habit_entries: own rows only"
  on habit_entries for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists habit_entries_habit_date on habit_entries (habit_id, entry_date);
create unique index if not exists habit_entries_uniq on habit_entries (habit_id, entry_date);

-- ── Workout templates (reusable session plans) ──────────────────
create table if not exists workout_templates (
  id         text primary key,                    -- client UUID
  user_id    uuid not null references auth.users on delete cascade,
  name       text not null,
  kind       text not null default 'strength',    -- 'strength' | 'mobility'
  color      text,                                -- hex accent, null = default
  position   int,                                 -- manual order within its kind; null = unsorted
  exercises  jsonb not null default '[]'::jsonb,  -- TemplateExercise[]
  created_at text not null,                       -- ISO timestamp (client format)
  updated_at text not null
);

alter table workout_templates enable row level security;

create policy "workout_templates: own rows only"
  on workout_templates for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists workout_templates_user on workout_templates (user_id);

-- ── Workout history (completed sessions) ────────────────────────
create table if not exists workouts (
  id          text primary key,                    -- client UUID
  user_id     uuid not null references auth.users on delete cascade,
  date        text not null,                       -- YYYY-MM-DD
  name        text not null,
  template_id text,
  color       text,                                -- inherited from the template
  exercises   jsonb not null default '[]'::jsonb,  -- LoggedExercise[]
  completed   boolean not null default true,
  -- Warm-up ticked off at the top of the logger. Just the fact, not the
  -- routine — that lives client-side in lib/warmup.ts.
  warmup_done boolean not null default false,
  created_at  text not null,                       -- ISO timestamp (client format)
  updated_at  text not null
);

alter table workouts add column if not exists warmup_done boolean not null default false;

alter table workouts enable row level security;

create policy "workouts: own rows only"
  on workouts for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists workouts_user_date on workouts (user_id, date);

-- ── Interface preferences (home launcher order, …) ──────────────
create table if not exists ui_prefs (
  user_id    uuid primary key references auth.users on delete cascade,
  data       jsonb not null default '{}'::jsonb,   -- UiPrefs
  updated_at text not null                         -- ISO timestamp (client format)
);

alter table ui_prefs enable row level security;

create policy "ui_prefs: own row only"
  on ui_prefs for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ── Warm-up routine (one editable routine per user) ─────────────
create table if not exists warmups (
  user_id    uuid primary key references auth.users on delete cascade,
  moves      jsonb not null default '[]'::jsonb,  -- WarmupMove[]
  updated_at text not null                        -- ISO timestamp (client format)
);

alter table warmups enable row level security;

create policy "warmups: own row only"
  on warmups for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ── Training blocks (mesocycles shown on the workout calendar) ───
create table if not exists workout_blocks (
  id         text primary key,                    -- client UUID
  user_id    uuid not null references auth.users on delete cascade,
  name       text not null,
  start_date text not null,                       -- YYYY-MM-DD, inclusive
  end_date   text not null,                       -- YYYY-MM-DD, inclusive
  color      text,
  note       text,
  -- What the block is for: base / strength / skill / peak / deload / other.
  -- Drives how much deficit the block tolerates (src/lib/planning.ts).
  -- Nullable — blocks predating intents read as 'other'.
  intent     text,
  created_at text not null,
  updated_at text not null
);

alter table workout_blocks add column if not exists intent text;

alter table workout_blocks enable row level security;

create policy "workout_blocks: own rows only"
  on workout_blocks for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists workout_blocks_user_range
  on workout_blocks (user_id, start_date, end_date);

-- ── Wealth: assets, valuations, goal ────────────────────────────
-- These three were created outside this file and ran with RLS DISABLED, which
-- left every asset, valuation and goal readable and writable by anyone holding
-- the public anon key. They also had no owner column at all, so there was
-- nothing for a policy to compare against — user_id came later, backfilled to
-- the account that had created the rows.
create table if not exists wt_assets (
  id                      uuid primary key default gen_random_uuid(),
  user_id                 uuid not null default auth.uid() references auth.users on delete cascade,
  name                    text not null,
  estimated_annual_return numeric not null,
  monthly_contribution    numeric default 0,
  contribution_start      text,                   -- YYYY-MM-DD, null = from the start
  contribution_end        text,
  position                int,                    -- manual order in the list; null = unsorted
  created_at              timestamptz not null default now()
);

alter table wt_assets enable row level security;

create policy "wt_assets: own rows only"
  on wt_assets for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists wt_assets_user on wt_assets (user_id);

create table if not exists wt_asset_values (
  id          uuid primary key default gen_random_uuid(),
  asset_id    uuid not null references wt_assets on delete cascade,
  value       numeric not null,
  recorded_at date not null,
  created_at  timestamptz not null default now(),
  source      text not null default 'manual' check (source in ('manual', 'op')),
  constraint wt_asset_values_asset_day unique (asset_id, recorded_at)
);

alter table wt_asset_values enable row level security;

-- A valuation carries no owner of its own: it belongs to whoever owns its
-- asset, and the subquery is itself filtered by the policy above, so quoting
-- someone else's asset id gets you nothing.
create policy "wt_asset_values: via own asset"
  on wt_asset_values for all
  using (exists (
    select 1 from wt_assets a where a.id = wt_asset_values.asset_id and a.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from wt_assets a where a.id = wt_asset_values.asset_id and a.user_id = auth.uid()
  ));

create index if not exists wt_asset_values_asset on wt_asset_values (asset_id);

-- One row per account. This used to be a single global row keyed on a
-- hardcoded `id integer default 1`, which meant a second account's first save
-- collided on the primary key. Ownership is the key now.
create table if not exists wt_settings (
  user_id     uuid primary key default auth.uid() references auth.users on delete cascade,
  wealth_goal numeric,
  currency    text not null default 'EUR',
  updated_at  timestamptz not null default now()
);

alter table wt_settings enable row level security;

create policy "wt_settings: own row only"
  on wt_settings for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ══ OP-saldot (migraatio 20261228_bank_sync.sql) ══
-- ── Yhteys pankkiin ───────────────────────────────────────────
create table if not exists bank_connections (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users on delete cascade,
  provider       text not null default 'enablebanking',
  aspsp_name     text not null,
  session_id     text not null,
  status         text not null default 'active' check (status in ('active', 'expired', 'error')),
  valid_until    timestamptz not null,
  -- Viimeisin ajo jossa JOKAINEN synkattava tili onnistui.
  last_synced_at timestamptz,
  -- Pelkkä virhekoodi, ei koskaan vastauksen sisältöä.
  last_error     text,
  -- Milloin last_error syntyi. 429:n jälkeen samana päivänä ei yritetä uudelleen.
  last_error_at  timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists bank_connections_user on bank_connections (user_id);

-- ── Tilit ─────────────────────────────────────────────────────
-- identification_hash on tilin pysyvä tunniste. account_uid vaihtuu aina kun
-- yhteys uusitaan, joten siihen ei saa sitoa mitään.
create table if not exists bank_accounts (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users on delete cascade,
  connection_id       uuid references bank_connections on delete set null,
  identification_hash text not null,
  account_uid         text,
  name                text not null,
  currency            text not null,
  -- Yksi tili per asset, ettei saldo tuplaannu. Assetin poisto irrottaa tilin.
  asset_id            uuid unique references wt_assets on delete set null,
  sync_enabled        boolean not null default false,
  unique (user_id, identification_hash)
);
create index if not exists bank_accounts_connection on bank_accounts (connection_id);

-- ── Kertakäyttöinen state ─────────────────────────────────────
-- Vain tiiviste: taulun lukija ei voi rakentaa toimivaa paluuosoitetta.
create table if not exists bank_auth_states (
  state_hash text primary key,
  user_id    uuid not null references auth.users on delete cascade,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);

-- ── Oikeudet ──────────────────────────────────────────────────
-- Supabase antaa uusille tauluille oletuksena kaikki oikeudet anonille ja
-- kirjautuneelle. RLS ilman politiikkaa riittäisi, mutta oikeudet otetaan pois
-- myös siksi, ettei myöhemmin lisätty politiikka avaa taulua vahingossa.
alter table bank_connections enable row level security;
alter table bank_accounts    enable row level security;
alter table bank_auth_states enable row level security;

revoke all on bank_connections, bank_accounts, bank_auth_states from anon, authenticated;
grant select on bank_accounts to authenticated;

drop policy if exists "bank_accounts: read own rows" on bank_accounts;
create policy "bank_accounts: read own rows"
  on bank_accounts for select to authenticated
  using (auth.uid() = user_id);

-- ── Käyttäjät ja työkaluoikeudet ─────────────────────────────
-- HUOM: nämä kaksi taulua tarvitsevat lisäksi
-- supabase/migrations/20260821_app_users_and_tools.sql — siellä ovat policyt,
-- `is_app_admin()`-funktio, is_admin-lipun vartijatrigger ja admin-siemenrivi.
-- Aja se tämän tiedoston jälkeen. RLS kytketään päälle jo täällä, jotta
-- puolittain tehty asennus (taulut ilman policyja) epäonnistuu kiinni eikä auki:
-- ilman policyja kukaan ei lue mitään, ja appi putoaa roles.ts:n oletuksiin.
create table if not exists app_users (
  user_id      uuid primary key references auth.users on delete cascade,
  display_name text not null default '',
  is_admin     boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table app_users enable row level security;

create table if not exists user_tools (
  user_id    uuid primary key references auth.users on delete cascade,
  tools      text[] not null default '{}',
  updated_at timestamptz not null default now()
);

alter table user_tools enable row level security;

-- ── Tehtävät ─────────────────────────────────────────────────
-- Ei sama asia kuin `habits`: habit toistuu, tehtävä on kertaluontoinen
-- päivätty rivi. Avain on uuid eikä asiakkaan `Date.now()`, koska bigint-avain
-- on globaali ja kaksi käyttäjää voi törmätä siihen.
create table if not exists tasks (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users on delete cascade,
  title          text not null,
  scheduled_date date not null,
  done           boolean not null default false,
  done_at        timestamptz,
  created_at     timestamptz not null default now()
);

alter table tasks enable row level security;

create policy "tasks: own rows only"
  on tasks for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists tasks_user_date on tasks (user_id, scheduled_date);

-- ── LiikkuvuusPuu ────────────────────────────────────────────
-- Motivaatiovisualisointi, ei treenivolyymia. Tarkoituksella erillään
-- `workouts`-taulusta: näiden laskeminen harjoitteluun näyttäisi treeniä jota
-- ei tehty.
create table if not exists mobility_logs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  log_date   date not null,
  upper_body boolean not null default false,
  lower_body boolean not null default false,
  created_at timestamptz not null default now(),
  constraint mobility_logs_something_logged check (upper_body or lower_body)
);

alter table mobility_logs enable row level security;

create policy "mobility_logs: own rows only"
  on mobility_logs for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists mobility_logs_user_date on mobility_logs (user_id, log_date);

-- ── Kutsulinkit ──────────────────────────────────────────────
-- Kertakäyttöinen tunnus jolla uusi ihminen luo itselleen tunnukset. Kutsu
-- kantaa mukanaan sen työkalulistan jonka kutsuttu saa. Lunastus kulkee
-- palvelinfunktion kautta (api/kutsu.ts), joten tätä taulua ei lueta selaimesta
-- muuten kuin adminina.
create table if not exists invites (
  token      uuid primary key default gen_random_uuid(),
  tools      text[] not null default '{}',
  label      text not null default '',
  created_by uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at    timestamptz,
  used_by    uuid references auth.users on delete set null
);

alter table invites enable row level security;

create policy "invites: admin only"
  on invites for all
  using (is_app_admin())
  with check (is_app_admin());

create index if not exists invites_open on invites (expires_at) where used_at is null;

-- ── Talouden kuukausikirjaus (ks. migrations/20261222_finance.sql) ──
create table if not exists fin_plans (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  data       jsonb not null check (jsonb_typeof(data) = 'object'),
  rev        integer not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists fin_ledgers (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  data       jsonb not null check (jsonb_typeof(data) = 'object'),
  rev        integer not null default 1,
  updated_at timestamptz not null default now()
);

alter table fin_plans enable row level security;
alter table fin_ledgers enable row level security;

drop policy if exists "fin_plans: own row only" on fin_plans;
create policy "fin_plans: own row only"
  on fin_plans for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "fin_ledgers: own row only" on fin_ledgers;
create policy "fin_ledgers: own row only"
  on fin_ledgers for all
  using  (auth.uid() = user_id)
  with check (auth.uid() = user_id);
