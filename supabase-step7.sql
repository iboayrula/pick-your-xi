-- AZMM Red Prophet: step 7, transfer votes without a Prophet name
-- Paste all of this into Supabase: SQL Editor -> New query -> Run. Safe to run more than once.
-- Fans who haven't picked a name vote with their phone's random id (one vote per player per phone).

create table if not exists transfer_anon_votes (
  vid         text not null check (vid ~ '^[a-f0-9]{16,32}$'),
  player_id   bigint not null references transfer_players(id) on delete cascade,
  sign        boolean not null,
  updated_at  timestamptz not null default now(),
  primary key (vid, player_id)
);
create index if not exists transfer_anon_votes_player on transfer_anon_votes (player_id);

alter table transfer_anon_votes enable row level security;
grant all on transfer_anon_votes to service_role;

notify pgrst, 'reload schema';
