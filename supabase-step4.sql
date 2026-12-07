-- Step 4: Prophet names in any language, not case-sensitive (run once in Supabase > SQL Editor)
-- 1. Allow any letters, numbers, spaces and emoji (2–20 characters, no invisible control characters)
alter table public.fans drop constraint if exists fans_username_check;
alter table public.fans add constraint fans_username_check
  check (char_length(username) between 2 and 20 and username = btrim(username) and username !~ '[[:cntrl:]]');
-- 2. "Ibo" and "ibo" count as the same name
create unique index if not exists fans_username_lower_key on public.fans (lower(username));
