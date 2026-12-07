-- Step 3: anonymous drop-off tracking (run once in Supabase > SQL Editor)
-- One row per phone, per match, per step. "visitor" is a random id, not a person.
create table if not exists public.events (
  id         bigserial primary key,
  visitor    text not null,
  match_id   integer not null,
  step       text not null,
  at         timestamptz not null default now(),
  unique (visitor, match_id, step)
);
alter table public.events enable row level security;
grant select, insert, update, delete on table public.events to service_role;
grant usage, select on sequence public.events_id_seq to service_role;
