-- AZMM Red Prophet: step 2, results and points
-- Paste all of this into Supabase: SQL Editor -> New query -> Run.

-- Results: what really happened in each scored match.
create table if not exists results (
  match_id      integer primary key,
  home          text not null,
  away          text not null,
  home_goals    smallint not null,
  away_goals    smallint not null,
  kickoff       timestamptz not null, -- when the match started (used for the monthly table)
  first_scorer  text not null,        -- a player name, or 'none'
  starters      jsonb not null,       -- the real starting XI
  subs_on       jsonb not null,       -- substitutes who came on
  scored_at     timestamptz not null default now()
);

-- Scores: each fan's points for each match, with a breakdown of where they came from.
create table if not exists scores (
  fan_id     uuid not null references fans(id) on delete cascade,
  match_id   integer not null,
  points     smallint not null,
  breakdown  jsonb not null,
  primary key (fan_id, match_id)
);

-- Locked to the public, open to our backend only (same as fans and picks).
alter table results enable row level security;
alter table scores  enable row level security;
grant select, insert, update, delete on table public.results, public.scores to service_role;
