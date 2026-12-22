-- AZMM Red Prophet: step 6, "Who should Arsenal sign?" transfer cards
-- Paste all of this into Supabase: SQL Editor -> New query -> Run. Safe to run more than once.

-- The players on the transfer cards. Ibo manages them from the Transfers tab in admin.
create table if not exists transfer_players (
  id          bigint generated always as identity primary key,
  name        text not null,
  club        text not null default '',
  pos         text not null default '',           -- GK, DEF, MID, LW, RW, ST
  nat         text not null default '',           -- short nation code, e.g. NOR
  age         smallint,
  heat        text not null default 'Interest'
              check (heat in ('Hot', 'Dream', 'Talks', 'Interest', 'Cooling')),
  status      text not null default 'rumour'
              check (status in ('rumour', 'done', 'gone')),   -- done = Arsenal announced it; gone = joined another club
  gone_club   text not null default '',
  line        text not null default '',           -- one short line about his season
  rumour      text not null default '',           -- one short line about the rumour
  stats       jsonb not null default '{}'::jsonb, -- optional numbers for the back of the card
  photo       text,                               -- the photo, already shrunk by the admin page (data URL)
  photo_v     bigint not null default 0,          -- changes every time the photo changes, so phones load the new one
  hidden      boolean not null default false,     -- removed from the cards (kept so old votes stay safe)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- One vote per fan per player: true = "Sign him", false = "Pass". Fans can change it.
create table if not exists transfer_votes (
  fan_id      uuid not null references fans(id) on delete cascade,
  player_id   bigint not null references transfer_players(id) on delete cascade,
  sign        boolean not null,
  updated_at  timestamptz not null default now(),
  primary key (fan_id, player_id)
);
create index if not exists transfer_votes_player on transfer_votes(player_id);

-- Locked to the public, open to our backend only (same as the other tables).
alter table transfer_players enable row level security;
alter table transfer_votes   enable row level security;
grant select, insert, update, delete on table public.transfer_players, public.transfer_votes to service_role;

-- The first four cards (photos are added from admin). Only added if the table is still empty.
insert into transfer_players (name, club, pos, nat, age, heat, line, rumour)
select * from (values
  ('Antonio Nusa',     'RB Leipzig',      'LW', 'NOR', 21, 'Hot',      '5 goals, 7 assists in 13 Bundesliga games', 'German reports say Arsenal agreed terms in principle. ESPN says Leipzig won’t sell in January.'),
  ('Julián Álvarez',   'Atlético Madrid', 'ST', 'ARG', 26, 'Dream',    'World Cup winner and ex-Man City striker',  'A Spanish journalist says Arsenal are preparing a winter push. ESPN calls January a remote chance.'),
  ('Junior Kroupi',    'Bournemouth',     'ST', 'FRA', 20, 'Interest', '13 league goals last season',               'Interest is called “very real”, but Bournemouth say he is not for sale in January.'),
  ('Abde Ezzalzouli',  'Real Betis',      'LW', 'MAR', 25, 'Talks',    'Direct, left-sided winger',                 'On ESPN’s five-man winger shortlist after the Nusa setback.')
) as v(name, club, pos, nat, age, heat, line, rumour)
where not exists (select 1 from transfer_players);

notify pgrst, 'reload schema';
