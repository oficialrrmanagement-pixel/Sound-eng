alter table public.technical_devices add column if not exists calendar_mode text not null default 'legacy' check (calendar_mode in ('legacy','artists'));
alter table public.concerts add column if not exists device_calendar_uid text;
alter table public.concerts add column if not exists device_calendar_resource text;
alter table public.concerts add column if not exists device_calendar_all_day boolean not null default false;
create unique index if not exists concerts_device_calendar_uid_idx on public.concerts(owner_id,device_calendar_uid) where device_calendar_uid is not null;
create unique index if not exists concerts_device_calendar_resource_idx on public.concerts(owner_id,artist_id,device_calendar_resource) where device_calendar_resource is not null;
create table if not exists public.technical_calendar_setup (
 token_hash text primary key, device_id uuid not null references public.technical_devices(id) on delete cascade,
 encrypted_secret text not null, iv text not null, expires_at timestamptz not null
);
alter table public.technical_calendar_setup enable row level security;
revoke all on public.technical_calendar_setup from public,anon,authenticated;
grant select,insert,delete on public.technical_calendar_setup to service_role;
create index if not exists technical_calendar_setup_expires_idx on public.technical_calendar_setup(expires_at);

-- A device may only change its owner's schedule. Accounting, files, invitations
-- and technician details are never accepted from a calendar client.
create or replace function public.technical_caldav_write(
 p_actor uuid,p_device uuid,p_artist uuid,p_resource text,p_uid text,
 p_expected uuid,p_updated timestamptz,p_start timestamptz,p_end timestamptz,
 p_location text,p_all_day boolean,p_action text
) returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare c public.concerts%rowtype; a uuid; target uuid;
begin
 if not exists(select 1 from public.technical_devices d join public.profiles p on p.id=d.user_id
   where d.id=p_device and d.user_id=p_actor and d.revoked_at is null and d.calendar_mode='artists' and p.active) then
  raise exception 'DEVICE' using errcode='42501';
 end if;
 select id into a from public.artists where id=p_artist and principal_technician_id=p_actor;
 if a is null then raise exception 'ARTIST' using errcode='42501'; end if;
 if p_action not in ('put','delete') or p_resource is null or p_resource !~ '^[A-Za-z0-9_@.+-]+[.]ics$' or length(p_resource)>180 then raise exception 'BAD_RESOURCE' using errcode='22023'; end if;
 if p_action='put' and (p_uid is null or length(p_uid)>255 or length(p_uid)=0 or p_start is null or p_end is null or p_end<=p_start or length(coalesce(p_location,''))>500) then raise exception 'BAD_EVENT' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text,0));
 if p_expected is not null then
  select * into c from public.concerts where id=p_expected and owner_id=p_actor and artist_id=p_artist for update;
  if not found or c.updated_at is distinct from p_updated or coalesce(c.device_calendar_resource,c.id::text||'.ics')<>p_resource then raise exception 'STALE' using errcode='40001'; end if;
  if c.closed then raise exception 'CLOSED' using errcode='42501'; end if;
  if p_action='delete' then
   update public.concerts set status='cancelled',booking_status='cancelled',updated_at=clock_timestamp() where id=c.id;
  else
   if coalesce(c.device_calendar_uid,c.id::text||'@technical.teamduck.pt')<>p_uid then raise exception 'UID' using errcode='23505'; end if;
   if c.status='cancelled' or c.booking_status='cancelled' then raise exception 'CANCELLED' using errcode='42501'; end if;
   update public.concerts set
    starts_at=p_start,ends_at=p_end,device_calendar_all_day=coalesce(p_all_day,false),
    venue=case when coalesce(p_location,'')=concat_ws(' · ',nullif(c.venue,''),nullif(c.city,'')) then c.venue else nullif(p_location,'') end,
    city=case when coalesce(p_location,'')=concat_ws(' · ',nullif(c.venue,''),nullif(c.city,'')) then c.city else null end,
    updated_at=clock_timestamp()
   where id=c.id;
  end if;
  return c.id;
 end if;
 if p_action='delete' then raise exception 'STALE' using errcode='40001'; end if;
 if exists(select 1 from public.concerts where owner_id=p_actor and
  (coalesce(device_calendar_uid,id::text||'@technical.teamduck.pt')=p_uid or (artist_id=p_artist and coalesce(device_calendar_resource,id::text||'.ics')=p_resource)))
 then raise exception 'EXISTS' using errcode='23505'; end if;
 insert into public.concerts(artist_id,owner_id,principal_technician_id,created_by,technician_id,starts_at,ends_at,venue,city,status,booking_status,work_position,device_calendar_resource,device_calendar_uid,device_calendar_all_day)
 values(p_artist,p_actor,p_actor,p_actor,p_actor,p_start,p_end,nullif(p_location,''),null,'tentative','reserved','FOH',p_resource,p_uid,coalesce(p_all_day,false))
 returning id into target;
 return target;
end
$$;
revoke all on function public.technical_caldav_write(uuid,uuid,uuid,text,text,uuid,timestamptz,timestamptz,timestamptz,text,boolean,text) from public,anon,authenticated;
grant execute on function public.technical_caldav_write(uuid,uuid,uuid,text,text,uuid,timestamptz,timestamptz,timestamptz,text,boolean,text) to service_role;
