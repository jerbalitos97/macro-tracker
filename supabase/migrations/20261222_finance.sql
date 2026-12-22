-- Talouden kuukausikirjaus.
--
-- Kaksi taulua, yksi rivi käyttäjää kohti kummassakin, ja jako on sama kuin
-- muuallakin Fridayssa: suunnitelma ja toteuma ovat eri asia.
--   fin_plans    mitä on tarkoitus: palkan jako, yleiskulut, kassat, säännöt
--   fin_ledgers  mitä tapahtui: kuukaudet, korttiostot, kassojen liikkeet
-- Kumpikin on kokonainen dokumentti, koska yksi teko (viikon sulkeminen,
-- oston kattaminen) muuttaa monta kohtaa kerralla ja niiden on tallennuttava
-- yhdessä tai ei ollenkaan.
--
-- `rev` on optimistinen lukko. Asiakas päivittää vain sen version jonka se on
-- lukenut; jos toinen laite ehti väliin, päivitys osuu nollaan riviin ja
-- asiakas toistaa tekonsa tuoreen version päälle (src/lib/finance/store.ts).
--
-- Repo on julkinen: tähän tiedostoon ei koskaan henkilökohtaista sisältöä.
-- Rivit syntyvät sovelluksessa tai viedään kantaan repon ulkopuolelta.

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
