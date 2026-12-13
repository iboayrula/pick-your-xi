-- Step 5: new picks from Arsenal v Man Utd (run once in Supabase > SQL Editor, BEFORE pushing the new code)
-- A scorer for each Arsenal goal (goal 1 = first scorer) and a Player of the Match. The bench is no longer used.
alter table public.picks   add column if not exists scorers jsonb not null default '[]'::jsonb;
alter table public.picks   add column if not exists motm    text  not null default '';
alter table public.results add column if not exists motm    text  not null default '';
-- Let the database pick up the new columns straight away
notify pgrst, 'reload schema';
