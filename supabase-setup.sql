-- AZMM Red Prophet: database setup
-- Paste all of this into Supabase: SQL Editor -> New query -> Run.

-- Fans: one row per username. We store only a scrambled (hashed) version of each
-- phone's secret code, never the code itself.
create table if not exists fans (
  id          uuid primary key default gen_random_uuid(),
  username    text not null unique
              check (char_length(username) between 3 and 20 and username ~ '^[A-Za-z0-9_.]+$'),
  token_hash  text not null,
  created_at  timestamptz not null default now()
);

-- Picks: one row per fan per match (they can update it until the lock time).
create table if not exists picks (
  id            bigint generated always as identity primary key,
  fan_id        uuid not null references fans(id) on delete cascade,
  match_id      integer not null,
  formation     text not null,
  xi            jsonb not null,      -- 11 player names, in formation order
  bench         jsonb not null,      -- up to 9 player names
  home_goals    smallint not null check (home_goals between 0 and 15),
  away_goals    smallint not null check (away_goals between 0 and 15),
  first_scorer  text not null,       -- a player name, or 'none'
  updated_at    timestamptz not null default now(),
  unique (fan_id, match_id)
);

-- Lock both tables: Row Level Security on, with no public policies.
-- Only our Vercel backend (using the secret key) can read or write them.
alter table fans  enable row level security;
alter table picks enable row level security;
