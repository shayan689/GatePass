create table public.staff (
  id uuid primary key references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 100),
  role text not null check (role in ('host', 'guard'))
);

create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 200),
  room text not null check (length(room) between 1 and 100),
  host_name text not null check (length(host_name) between 1 and 100),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

-- One row per visitor per meeting: the visitor and their pass.
create table public.passes (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings on delete cascade,
  name text not null check (length(name) between 1 and 100),
  contact text not null check (length(contact) between 3 and 200),
  company text not null default '' check (length(company) <= 100),
  -- 122 random bits; the only thing the QR code and the public link carry.
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  revoked_at timestamptz,
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.passes (meeting_id);
create index on public.meetings (starts_at);

create function public.my_role() returns text
language sql stable security definer set search_path = ''
as $$ select role from public.staff where id = auth.uid() $$;

alter table public.staff enable row level security;
alter table public.meetings enable row level security;
alter table public.passes enable row level security;

revoke all on public.staff, public.meetings, public.passes from anon, authenticated;
grant select on public.staff to authenticated;
grant select, insert, update on public.meetings, public.passes to authenticated;
grant all on public.staff, public.meetings, public.passes to service_role;

create policy staff_read on public.staff for select to authenticated using (public.my_role() is not null);
create policy meetings_read on public.meetings for select to authenticated using (public.my_role() is not null);
create policy meetings_insert on public.meetings for insert to authenticated with check (public.my_role() = 'host');
create policy meetings_update on public.meetings for update to authenticated using (public.my_role() = 'host');
create policy passes_read on public.passes for select to authenticated using (public.my_role() is not null);
create policy passes_insert on public.passes for insert to authenticated with check (public.my_role() = 'host');
create policy passes_update on public.passes for update to authenticated using (public.my_role() = 'host');

-- The single source of the gate rules.
create function public.pass_status(p public.passes, m public.meetings) returns text
language sql stable set search_path = ''
as $$
  select case
    when p.checked_out_at is not null then 'used'
    when p.checked_in_at is not null then 'inside'
    when p.revoked_at is not null then 'revoked'
    when m.cancelled_at is not null then 'cancelled'
    when now() > m.ends_at then 'expired'
    when now() < m.starts_at - interval '30 minutes' then 'too_early'
    else 'valid'
  end
$$;

-- Computed column, so lists use the same rules as the gate: select('*, status').
create function public.status(public.passes) returns text
language sql stable set search_path = ''
as $$ select public.pass_status($1, m) from public.meetings m where m.id = $1.meeting_id $$;

create function public.pass_details(p_token text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'status', public.pass_status(p, m), 'name', p.name, 'company', p.company,
    'title', m.title, 'host_name', m.host_name, 'room', m.room,
    'starts_at', m.starts_at, 'ends_at', m.ends_at, 'checked_in_at', p.checked_in_at)
  from public.passes p join public.meetings m on m.id = p.meeting_id
  where p.token = p_token
$$;

-- p_action: 'look', 'in' or 'out'. The row lock makes a double scan admit only once.
create function public.gate(p_token text, p_action text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  p public.passes;
  m public.meetings;
  s text;
begin
  if public.my_role() is null then
    raise exception 'not allowed';
  end if;
  select * into p from public.passes where token = p_token for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  select * into m from public.meetings where id = p.meeting_id;
  s := public.pass_status(p, m);
  if p_action = 'in' and s = 'valid' then
    update public.passes set checked_in_at = now() where id = p.id;
    return public.pass_details(p_token) || jsonb_build_object('status', 'checked_in');
  end if;
  if p_action = 'out' and s = 'inside' then
    update public.passes set checked_out_at = now() where id = p.id;
  end if;
  return public.pass_details(p_token);
end
$$;

create function public.gate_status(p_token text) returns jsonb
language sql security definer set search_path = '' as $$ select public.gate(p_token, 'look') $$;
create function public.gate_check_in(p_token text) returns jsonb
language sql security definer set search_path = '' as $$ select public.gate(p_token, 'in') $$;
create function public.gate_check_out(p_token text) returns jsonb
language sql security definer set search_path = '' as $$ select public.gate(p_token, 'out') $$;

-- What the visitor's link shows. No contact details.
create function public.public_pass(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$ select public.pass_details(p_token) $$;

-- Deletes old visitor data. Not scheduled until a retention period is agreed.
create function public.purge_visits(p_days int) returns int
language sql security definer set search_path = ''
as $$
  with gone as (delete from public.meetings where ends_at < now() - make_interval(days => p_days) returning 1)
  select count(*)::int from gone
$$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.my_role(), public.status(public.passes),
  public.pass_status(public.passes, public.meetings), public.gate_status(text), public.gate_check_in(text),
  public.gate_check_out(text) to authenticated;
grant execute on function public.public_pass(text) to anon, authenticated;
grant execute on function public.purge_visits(int) to service_role;
