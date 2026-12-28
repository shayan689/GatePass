-- A cancelled or ended meeting takes no new visitors, even from a page opened before it closed.
drop policy passes_insert on public.passes;
create policy passes_insert on public.passes for insert to authenticated with check (
  public.my_role() = 'host'
  and exists (select 1 from public.meetings m where m.id = meeting_id and m.cancelled_at is null and m.ends_at > now())
);
