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
  source_artist_id uuid not null references public.artists(id) on delete restrict,
  requester_id uuid not null references public.profiles(id) on delete restrict,
  recipient_id uuid not null references public.profiles(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  artist_name text not null,
  venue text,
  city text,
  position text not null check (position in ('FOH','ROH','FOH + ROH')),
  offered_fee numeric(12,2) not null check (offered_fee >= 0 and offered_fee <= 1000000),
  currency text not null default 'EUR' check(currency='EUR'),
  extra_file_ids uuid[] not null default '{}' check(cardinality(extra_file_ids)<=100),
  status text not null default 'pending' check(status in ('pending','accepted','declined','cancelled','expired')),
  recipient_concert_id uuid unique references public.concerts(id) on delete restrict,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check(requester_id <> recipient_id),
  check(ends_at > starts_at),
  check(status <> 'accepted' or recipient_concert_id is not null),
  check(recipient_concert_id is null or status in ('accepted','cancelled'))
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

-- Clear technical categories are shared automatically. Generic documents and
-- other files require explicit selection by the owner; financial file labels
-- are blocked in either case. File names/categories cannot guarantee content,
-- so owners must classify documents correctly and never select finance files.
create function public.technical_workspace_file_safe(p_category text,p_filename text)
returns boolean language sql immutable security invoker set search_path=public,pg_temp as $$
 select lower(coalesce(p_category,'')) not in ('finance','financial','billing','invoice','receipt','payment','cachet','fatura','recibo','contrato-financeiro')
 and lower(coalesce(p_filename,'')) !~ '(fatur[ae]|factur[ae]|invoice|recibo|receipt|payment|pagamento|cachet|cachê|caché|honor.rio|financeir|billing|orçamento|orcamento|budget|iban|nif|contrato)'
$$;
revoke all on function public.technical_workspace_file_safe(text,text) from public,anon,authenticated;
grant execute on function public.technical_workspace_file_safe(text,text) to service_role;
create function public.technical_workspace_proposal_files(p_actor uuid,p_concert uuid)
returns table(id uuid,file_name text,category text,auto_share boolean)
language sql stable security invoker set search_path=public,pg_temp as $$
 select f.id,f.file_name,f.category,
  lower(coalesce(f.category,'')) in ('rider','audio','image','stage_plot','stageplot','technical')
 from public.concerts c join public.artist_files f on f.artist_id=c.artist_id
 join public.profiles p on p.id=p_actor and p.active
 where c.id=p_concert and coalesce(c.owner_id,c.principal_technician_id,c.created_by)=p_actor
 and c.status<>'cancelled' and c.booking_status<>'cancelled' and not c.closed and c.starts_at>now()
 and public.technical_workspace_file_safe(f.category,f.file_name)
 order by f.file_name
$$;
revoke all on function public.technical_workspace_proposal_files(uuid,uuid) from public,anon,authenticated;
grant execute on function public.technical_workspace_proposal_files(uuid,uuid) to service_role;

create function public.technical_workspace_request(p_actor uuid,p_concert uuid,p_recipient uuid,p_offer numeric,p_extra_files uuid[] default '{}')
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare work public.concerts%rowtype; artist_label text; new_id uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_concert::text,0));
 if p_offer is null or p_offer < 0 or p_offer > 1000000 or p_offer <> round(p_offer,2) then raise exception 'Cachet inválido'; end if;
 if p_extra_files is null or cardinality(p_extra_files)>100 or exists (select 1 from unnest(p_extra_files) x(id) where not exists (select 1 from public.technical_workspace_proposal_files(p_actor,p_concert) f where f.id=x.id)) then raise exception 'Materiais inválidos'; end if;
 if not exists(select 1 from public.technical_workspace_candidates(p_actor,p_concert) c where c.user_id=p_recipient and c.available) then raise exception 'O técnico não está disponível nesta data'; end if;
 select * into work from public.concerts c where c.id=p_concert and coalesce(c.owner_id,c.principal_technician_id,c.created_by)=p_actor for update;
 if not found or work.closed or work.status='cancelled' or work.booking_status='cancelled' or work.starts_at<=now() then raise exception 'Trabalho indisponível'; end if;
 if exists(select 1 from public.technical_substitution_requests r where r.source_concert_id=p_concert and r.status='accepted') then raise exception 'Já existe uma substituição aceite'; end if;
 select a.name into artist_label from public.artists a where a.id=work.artist_id;
 insert into public.technical_substitution_requests(source_concert_id,source_artist_id,requester_id,recipient_id,starts_at,ends_at,artist_name,venue,city,position,offered_fee,extra_file_ids)
 values(work.id,work.artist_id,p_actor,p_recipient,work.starts_at,coalesce(work.ends_at,work.starts_at+interval '12 hours'),coalesce(artist_label,'Trabalho'),work.venue,work.city,work.work_position,p_offer,p_extra_files)
 returning id into new_id;
 return new_id;
end;
$$;
revoke all on function public.technical_workspace_request(uuid,uuid,uuid,numeric,uuid[]) from public,anon,authenticated;
grant execute on function public.technical_workspace_request(uuid,uuid,uuid,numeric,uuid[]) to service_role;

-- Acceptance creates a private copy with the explicitly offered fee only.
-- Never copies the source fee, billing details, calendar IDs or private notes.
create function public.technical_workspace_respond(p_actor uuid,p_request uuid,p_action text)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare req public.technical_substitution_requests%rowtype; work public.concerts%rowtype; a_id uuid; c_id uuid; artist_label text;
begin
 if p_action not in ('accept','decline','cancel','withdraw') then raise exception 'Ação inválida'; end if;
 if not exists(select 1 from public.profiles p where p.id=p_actor and p.active) then raise exception 'Conta inativa'; end if;
 select * into req from public.technical_substitution_requests r where r.id=p_request and ((p_action='cancel' and r.requester_id=p_actor) or (p_action in ('accept','decline','withdraw') and r.recipient_id=p_actor));
 if not found then raise exception 'Pedido indisponível'; end if;
 perform pg_advisory_xact_lock(hashtextextended(req.source_concert_id::text,0));
 select * into req from public.technical_substitution_requests r where r.id=p_request for update;
 if req.starts_at<=now() then raise exception 'O trabalho já começou'; end if;
 if p_action in ('cancel','withdraw') and req.status='accepted' then
  -- Cancel the recipient's operational record, never delete it or its accounting.
  update public.technical_substitution_requests set status='cancelled',responded_at=now() where id=req.id;
  update public.concerts set status='cancelled',booking_status='cancelled'
    where id=req.recipient_concert_id and coalesce(owner_id,principal_technician_id,created_by)=req.recipient_id and not closed;
  return req.recipient_concert_id;
 end if;
 if req.status<>'pending' or p_action='withdraw' then raise exception 'Pedido já não está pendente'; end if;
 if p_action in ('decline','cancel') then
  update public.technical_substitution_requests set status=case when p_action='cancel' then 'cancelled' else 'declined' end,responded_at=now() where id=req.id; return null;
 end if;
 -- Serialise accepts for the same recipient and verify their availability again.
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text,1));
 select * into work from public.concerts c where c.id=req.source_concert_id and coalesce(c.owner_id,c.principal_technician_id,c.created_by)=req.requester_id for update;
 if not found or work.closed or work.status='cancelled' or work.booking_status='cancelled' then raise exception 'O trabalho já não está disponível'; end if;
 select a.name into artist_label from public.artists a where a.id=work.artist_id;
 if work.artist_id is distinct from req.source_artist_id or work.starts_at is distinct from req.starts_at or coalesce(work.ends_at,work.starts_at+interval '12 hours') is distinct from req.ends_at or work.venue is distinct from req.venue or work.city is distinct from req.city or work.work_position is distinct from req.position or coalesce(artist_label,'Trabalho') is distinct from req.artist_name then raise exception 'O trabalho foi alterado; pede novo convite'; end if;
 if exists(select 1 from public.technical_substitution_requests r where r.source_concert_id=req.source_concert_id and r.status='accepted') then raise exception 'Já existe uma substituição aceite'; end if;
 if public.technical_workspace_busy(p_actor,req.starts_at,req.ends_at) then raise exception 'A agenda deixou de estar disponível'; end if;
 select id into a_id from public.artists a where a.principal_technician_id=p_actor and a.name=req.artist_name order by a.created_at limit 1;
 if a_id is null then insert into public.artists(name,created_by,principal_technician_id) values(req.artist_name,p_actor,p_actor) returning id into a_id; end if;
 insert into public.concerts(artist_id,starts_at,ends_at,venue,city,status,booking_status,work_position,owner_id,created_by,principal_technician_id,technician_id,technician_response,fee_override)
 values(a_id,req.starts_at,req.ends_at,req.venue,req.city,'confirmed','confirmed',req.position,p_actor,p_actor,p_actor,p_actor,'accepted',req.offered_fee) returning id into c_id;
 update public.technical_substitution_requests set status='accepted',responded_at=now(),recipient_concert_id=c_id where id=req.id;
 update public.technical_substitution_requests set status='cancelled',responded_at=now() where source_concert_id=req.source_concert_id and id<>req.id and status='pending';
 return c_id;
end;
$$;
revoke all on function public.technical_workspace_respond(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.technical_workspace_respond(uuid,uuid,text) to service_role;

-- Active recipient grant is scoped to the source artist and the accepted job.
-- It expires at end of job and fails closed if either account or either work
-- becomes invalid. No administrative exception. Only the service API sees
-- source storage paths; the client gets short-lived URLs.
create function public.technical_workspace_shared_artist(p_actor uuid,p_request uuid)
returns table(artist_id uuid,artist_name text,photo_path text,extra_file_ids uuid[])
language sql stable security invoker set search_path=public,pg_temp as $$
 select a.id,a.name,a.photo_path,r.extra_file_ids
 from public.technical_substitution_requests r
 join public.profiles recipient on recipient.id=r.recipient_id and recipient.active
 join public.profiles requester on requester.id=r.requester_id and requester.active
 join public.concerts c on c.id=r.source_concert_id
 join public.concerts copy on copy.id=r.recipient_concert_id
 join public.artists a on a.id=r.source_artist_id and a.id=c.artist_id
 where r.id=p_request and r.recipient_id=p_actor and r.status='accepted'
 and now()<=r.ends_at
 and coalesce(c.owner_id,c.principal_technician_id,c.created_by)=r.requester_id
 and c.starts_at=r.starts_at and coalesce(c.ends_at,c.starts_at+interval '12 hours')=r.ends_at
 and c.status<>'cancelled' and c.booking_status<>'cancelled'
 and coalesce(copy.owner_id,copy.principal_technician_id,copy.created_by)=p_actor
 and copy.status<>'cancelled' and copy.booking_status<>'cancelled'
$$;
revoke all on function public.technical_workspace_shared_artist(uuid,uuid) from public,anon,authenticated;
grant execute on function public.technical_workspace_shared_artist(uuid,uuid) to service_role;

create function public.technical_workspace_shared_files(p_actor uuid,p_request uuid)
returns table(id uuid,file_name text,category text,mime_type text,size_bytes bigint,storage_path text,chunks jsonb,artist_id uuid)
language sql stable security invoker set search_path=public,pg_temp as $$
 select f.id,f.file_name,f.category,f.mime_type,f.size_bytes,f.storage_path,f.chunks,f.artist_id
 from public.technical_workspace_shared_artist(p_actor,p_request) g
 join public.artist_files f on f.artist_id=g.artist_id
 where public.technical_workspace_file_safe(f.category,f.file_name)
 and (lower(coalesce(f.category,'')) in ('rider','audio','image','stage_plot','stageplot','technical') or f.id=any(g.extra_file_ids))
 order by f.file_name
$$;
revoke all on function public.technical_workspace_shared_files(uuid,uuid) from public,anon,authenticated;
grant execute on function public.technical_workspace_shared_files(uuid,uuid) to service_role;

-- A material change invalidates pending/accepted offers. The recipient is not
-- silently booked at a changed time/stage: they must accept the new proposal.
-- Closed/past historical accounting stays untouched.
create function public.technical_workspace_invalidate_changed_work()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.status='cancelled' or new.booking_status='cancelled'
   or new.artist_id is distinct from old.artist_id
   or new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
   or new.venue is distinct from old.venue or new.city is distinct from old.city
   or new.work_position is distinct from old.work_position
   or new.owner_id is distinct from old.owner_id
   or new.principal_technician_id is distinct from old.principal_technician_id
 then
   -- Mark the requests first so recursive concert triggers cannot reopen access.
   with invalid as (
    update public.technical_substitution_requests r set status='cancelled',responded_at=now()
    where r.source_concert_id=new.id and r.status in ('pending','accepted') and r.starts_at>now()
    returning r.recipient_concert_id,r.recipient_id
   )
   update public.concerts c set status='cancelled',booking_status='cancelled'
   from invalid i where c.id=i.recipient_concert_id and coalesce(c.owner_id,c.principal_technician_id,c.created_by)=i.recipient_id and not c.closed;
   -- Revocation also applies when the recipient cancels their own copy.
   if new.status='cancelled' or new.booking_status='cancelled' then
    update public.technical_substitution_requests set status='cancelled',responded_at=now()
    where recipient_concert_id=new.id and status='accepted' and starts_at>now();
   end if;
 end if;
 return new;
end;
$$;
revoke all on function public.technical_workspace_invalidate_changed_work() from public,anon,authenticated;
create trigger technical_workspace_revoke_changed_work after update of status,booking_status,artist_id,starts_at,ends_at,venue,city,work_position,owner_id,principal_technician_id on public.concerts for each row execute function public.technical_workspace_invalidate_changed_work();

commit;
