-- Hosts may write only what the app writes. Check-in times and pass codes are set by the database alone,
-- so a stolen host login cannot rewrite who entered.
revoke insert, update on public.meetings, public.passes from authenticated;
grant insert (title, room, host_name, starts_at, ends_at) on public.meetings to authenticated;
grant update (title, room, host_name, starts_at, ends_at, cancelled_at) on public.meetings to authenticated;
grant insert (meeting_id, name, contact, company) on public.passes to authenticated;
grant update (revoked_at, emailed_at) on public.passes to authenticated;
