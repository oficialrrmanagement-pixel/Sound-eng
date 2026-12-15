-- Staged migration. Apply only during the private-workspace cutover, after
-- reviewing legacy policies, views, storage and service-role endpoints.
begin;

create table public.technical_substitute_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  available_for_substitutions boolean not null default false,
  positions text[] not null default '{}' check (positions <@ array['FOH','ROH','FOH + ROH']::text[]),
  updated_at timestamptz not null default now()
);
create table public.technical_presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);
create table public.technical_substitution_requests (
  id uuid primary key default gen_random_uuid(),
  source_concert_id uuid not null references public.concerts(id) on delete restrict,
  requester_id uuid not null references public.profiles(id) on delete restrict,
  recipient_id uuid not null references public.profiles(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  artist_name text not null,
  venue text,
  city text,
  position text not null check (position in ('FOH','ROH','FOH + ROH')),
  status text not null default 'pending' check(status in ('pending','accepted','declined','cancelled','expired')),
  recipient_concert_id uuid unique references public.concerts(id) on delete restrict,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check(requester_id <> recipient_id),
  check(ends_at > starts_at),
  check((status = 'accepted') = (recipient_concert_id is not null))
);
create unique index technical_sub_one_pending_pair on public.technical_substitution_requests(source_concert_id,recipient_id) where status='pending';
create unique index technical_sub_one_accepted_work on public.technical_substitution_requests(source_concert_id) where status='accepted';
create index technical_sub_recipient_status on public.technical_substitution_requests(recipient_id,status,starts_at);
create index technical_sub_requester_status on public.technical_substitution_requests(requester_id,status,starts_at);

alter table public.technical_substitute_settings enable row level security;
alter table public.technical_presence enable row level security;
alter table public.technical_substitution_requests enable row level security;
revoke all on public.technical_substitute_settings,public.technical_presence,public.technical_substitution_requests from public,anon,authenticated;
grant select,insert,update,delete on public.technical_substitute_settings,public.technical_presence,public.technical_substitution_requests to service_role;

-- Internal comparison returns only a boolean; callable by trusted backend only.
-- A missing work end time is conservatively considered twelve hours.
create function public.technical_workspace_busy(p_user uuid,p_start timestamptz,p_end timestamptz)
returns boolean language sql stable security invoker set search_path=public,pg_temp as $$
 select exists(
  select 1 from public.concerts c
  where c.status <> 'cancelled' and c.booking_status <> 'cancelled'
    and c.starts_at < p_end
    and coalesce(c.ends_at,c.starts_at + interval '12 hours') > p_start
    and (
      coalesce(c.owner_id,c.principal_technician_id,c.created_by)=p_user or c.technician_id=p_user or c.substitute_technician_id=p_user
      or exists(select 1 from public.concert_assignments a where a.concert_id=c.id and a.technician_id=p_user and coalesce(a.technician_response,'pending') not in ('declined','rejected'))
    )
 ) or exists(
  select 1 from public.technical_device_events e
  where e.user_id=p_user and e.starts_at<p_end and e.ends_at>p_start
 ) or exists(
  select 1 from public.google_calendar_events g
  where g.user_id=p_user and coalesce(g.transparency,'opaque')<>'transparent'
    and g.starts_at<p_end and g.ends_at>p_start
 );
$$;
revoke all on function public.technical_workspace_busy(uuid,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.technical_workspace_busy(uuid,timestamptz,timestamptz) to service_role;

-- Candidates require a real, upcoming work belonging to the caller. No raw
-- calendar entries, unrelated dates, payment amounts, notes or billing metadata.
create function public.technical_workspace_candidates(p_actor uuid,p_concert uuid)
returns table(user_id uuid,display_name text,positions text[],available boolean)
language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare work public.concerts%rowtype;
begin
 if not exists(select 1 from public.profiles p where p.id=p_actor and p.active) then raise exception 'Conta inativa'; end if;
 select * into work from public.concerts c where c.id=p_concert and coalesce(c.owner_id,c.principal_technician_id,c.created_by)=p_actor and c.status<>'cancelled' and c.booking_status<>'cancelled' and not c.closed and c.starts_at>now();
 if not found then raise exception 'Trabalho indisponível'; end if;
 return query select p.id,p.full_name,s.positions,
   not public.technical_workspace_busy(p.id,work.starts_at,coalesce(work.ends_at,work.starts_at+interval '12 hours'))
 from public.technical_substitute_settings s join public.profiles p on p.id=s.user_id
 where p.active and p.id<>p_actor and s.available_for_substitutions
   and (work.work_position=any(s.positions) or 'FOH + ROH'=any(s.positions))
 order by 4 desc,2 asc limit 250;
end;
$$;
revoke all on function public.technical_workspace_candidates(uuid,uuid) from public,anon,authenticated;
grant execute on function public.technical_workspace_candidates(uuid,uuid) to service_role;

create function public.technical_workspace_request(p_actor uuid,p_concert uuid,p_recipient uuid)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare work public.concerts%rowtype; artist_label text; new_id uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_concert::text,0));
 if not exists(select 1 from public.technical_workspace_candidates(p_actor,p_concert) c where c.user_id=p_recipient and c.available) then raise exception 'O técnico não está disponível nesta data'; end if;
 select * into work from public.concerts c where c.id=p_concert and coalesce(c.owner_id,c.principal_technician_id,c.created_by)=p_actor for update;
 if not found or work.closed or work.status='cancelled' or work.booking_status='cancelled' or work.starts_at<=now() then raise exception 'Trabalho indisponível'; end if;
 if exists(select 1 from public.technical_substitution_requests r where r.source_concert_id=p_concert and r.status='accepted') then raise exception 'Já existe uma substituição aceite'; end if;
 select a.name into artist_label from public.artists a where a.id=work.artist_id;
 insert into public.technical_substitution_requests(source_concert_id,requester_id,recipient_id,starts_at,ends_at,artist_name,venue,city,position)
 values(work.id,p_actor,p_recipient,work.starts_at,coalesce(work.ends_at,work.starts_at+interval '12 hours'),coalesce(artist_label,'Trabalho'),work.venue,work.city,work.work_position)
 returning id into new_id;
 return new_id;
end;
$$;
revoke all on function public.technical_workspace_request(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.technical_workspace_request(uuid,uuid,uuid) to service_role;

-- Acceptance creates a private copy for the recipient. Never copies fees,
-- financial details, Google event identifiers, documents or private notes.
create function public.technical_workspace_respond(p_actor uuid,p_request uuid,p_action text)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare req public.technical_substitution_requests%rowtype; work public.concerts%rowtype; a_id uuid; c_id uuid; artist_label text;
begin
 if p_action not in ('accept','decline','cancel') then raise exception 'Ação inválida'; end if;
 if not exists(select 1 from public.profiles p where p.id=p_actor and p.active) then raise exception 'Conta inativa'; end if;
 select * into req from public.technical_substitution_requests r where r.id=p_request and ((p_action='cancel' and r.requester_id=p_actor) or (p_action in ('accept','decline') and r.recipient_id=p_actor));
 if not found then raise exception 'Pedido indisponível'; end if;
 perform pg_advisory_xact_lock(hashtextextended(req.source_concert_id::text,0));
 select * into req from public.technical_substitution_requests r where r.id=p_request for update;
 if req.status<>'pending' or req.starts_at<=now() then raise exception 'Pedido já não está pendente'; end if;
 if p_action in ('decline','cancel') then
  update public.technical_substitution_requests set status=case when p_action='cancel' then 'cancelled' else 'declined' end,responded_at=now() where id=req.id; return null;
 end if;
 -- Serialise accepts for the same recipient and verify their availability again.
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text,1));
 select * into work from public.concerts c where c.id=req.source_concert_id and coalesce(c.owner_id,c.principal_technician_id,c.created_by)=req.requester_id for update;
 if not found or work.closed or work.status='cancelled' or work.booking_status='cancelled' then raise exception 'O trabalho já não está disponível'; end if;
 select a.name into artist_label from public.artists a where a.id=work.artist_id;
 if work.starts_at is distinct from req.starts_at or coalesce(work.ends_at,work.starts_at+interval '12 hours') is distinct from req.ends_at or work.venue is distinct from req.venue or work.city is distinct from req.city or work.work_position is distinct from req.position or coalesce(artist_label,'Trabalho') is distinct from req.artist_name then raise exception 'O trabalho foi alterado; pede novo convite'; end if;
 if exists(select 1 from public.technical_substitution_requests r where r.source_concert_id=req.source_concert_id and r.status='accepted') then raise exception 'Já existe uma substituição aceite'; end if;
 if public.technical_workspace_busy(p_actor,req.starts_at,req.ends_at) then raise exception 'A agenda deixou de estar disponível'; end if;
 select id into a_id from public.artists a where a.principal_technician_id=p_actor and a.name=req.artist_name order by a.created_at limit 1;
 if a_id is null then insert into public.artists(name,created_by,principal_technician_id) values(req.artist_name,p_actor,p_actor) returning id into a_id; end if;
 insert into public.concerts(artist_id,starts_at,ends_at,venue,city,status,booking_status,work_position,owner_id,created_by,principal_technician_id,technician_id,technician_response)
 values(a_id,req.starts_at,req.ends_at,req.venue,req.city,'confirmed','confirmed',req.position,p_actor,p_actor,p_actor,p_actor,'accepted') returning id into c_id;
 update public.technical_substitution_requests set status='accepted',responded_at=now(),recipient_concert_id=c_id where id=req.id;
 update public.technical_substitution_requests set status='cancelled',responded_at=now() where source_concert_id=req.source_concert_id and id<>req.id and status='pending';
 return c_id;
end;
$$;
revoke all on function public.technical_workspace_respond(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.technical_workspace_respond(uuid,uuid,text) to service_role;

commit;
