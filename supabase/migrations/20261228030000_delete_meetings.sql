-- A host may delete a meeting made by mistake, but never one that is part of the entry record.
grant delete on public.meetings to authenticated;
create policy meetings_delete on public.meetings for delete to authenticated using (
  public.my_role() = 'host'
  and not exists (select 1 from public.passes p where p.meeting_id = meetings.id and p.checked_in_at is not null)
);
