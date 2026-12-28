-- OP-saldot Wealthiin Enable Bankingin kautta.
--
-- Kolme uutta taulua ja kaksi muutosta wt_asset_values-tauluun. Selain ei
-- kirjoita yhteenkään uuteen tauluun: kaikki kulkee palvelimen kautta
-- (api/pankki*.ts), joka käyttää service-roolia ja tarkistaa omistajan itse.
--
-- TÄMÄ KAATUU TAHALLAAN, jos samalla assetilla on kaksi arvoa samalle päivälle:
-- unique-rajoite ei mene läpi, ja koko migraatio peruuntuu. Mikä arvo jää, on
-- omistajan päätös eikä migraation, joten rivejä ei poisteta täällä.
--
-- Repo on julkinen: ei tilinumeroita, saldoja eikä tunnisteita tähän.

begin;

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

-- ── Arvot: yksi per asset per päivä, ja mistä se tuli ─────────
alter table wt_asset_values
  add column if not exists source text not null default 'manual'
  check (source in ('manual', 'op'));

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'wt_asset_values_asset_day') then
    alter table wt_asset_values
      add constraint wt_asset_values_asset_day unique (asset_id, recorded_at);
  end if;
end $$;

commit;
