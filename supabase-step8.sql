-- AZMM Red Prophet: step 8, card order for the transfer cards
-- Paste all of this into Supabase: SQL Editor -> New query -> Run. Safe to run more than once.
-- The admin sets the order by dragging. Cards that have never been placed (new ones) show first.

alter table transfer_players add column if not exists sort_order integer;

-- Keep today's order (oldest first) as the starting point
update transfer_players t set sort_order = o.n
from (select id, row_number() over (order by created_at) as n from transfer_players) o
where t.id = o.id and t.sort_order is null;

notify pgrst, 'reload schema';
