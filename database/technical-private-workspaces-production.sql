begin;
-- Staged migration. Apply only during the private-workspace cutover, after
-- reviewing legacy policies, views, storage and service-role endpoints.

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

-- Production migration: transactional backup retained in an unexposed schema.
-- No data is sent outside the database, and no existing source row is deleted.
create schema technical_cutover_backup_20261215;
revoke all on schema technical_cutover_backup_20261215 from public,anon,authenticated,service_role;
lock table public.concerts,public.artists,public.profiles in share row exclusive mode;
create table technical_cutover_backup_20261215.concerts as table public.concerts;
create table technical_cutover_backup_20261215.artists as table public.artists;
create table technical_cutover_backup_20261215.profiles as table public.profiles;
create table technical_cutover_backup_20261215.concert_assignments as table public.concert_assignments;
create table technical_cutover_backup_20261215.assignments as table public.assignments;
create table technical_cutover_backup_20261215.team_invitations as table public.team_invitations;
create table technical_cutover_backup_20261215.policy_snapshot as select * from pg_policies where schemaname in ('public','storage');
create table technical_cutover_backup_20261215.view_snapshot as select schemaname,viewname,definition from pg_views where schemaname='public';
create table technical_cutover_backup_20261215.artist_remap(source_artist_id uuid,owner_id uuid,private_artist_id uuid,primary key(source_artist_id,owner_id));
create table technical_cutover_backup_20261215.substitution_remap(source_concert_id uuid primary key,substitution_request_id uuid,recipient_concert_id uuid);
revoke all on all tables in schema technical_cutover_backup_20261215 from public,anon,authenticated,service_role;

-- Fix only explicitly authorised secondary-owner work links, leaving the
-- original artist and all source fees, documents, and contacts intact.
do $$
declare r record; new_artist uuid; changed integer;
begin
 for r in select distinct c.artist_id,coalesce(c.owner_id,c.principal_technician_id,c.created_by) owner_id,a.name,a.secondary_technician_id
 from public.concerts c join public.artists a on a.id=c.artist_id
 where coalesce(c.owner_id,c.principal_technician_id,c.created_by) is distinct from coalesce(a.principal_technician_id,a.created_by)
 loop
  if r.owner_id is null or r.owner_id is distinct from r.secondary_technician_id then raise exception 'Unexpected unresolved artist ownership'; end if;
  -- Use an existing same-named artist owned by that technician, if available.
  select id into new_artist from public.artists where principal_technician_id=r.owner_id and name=r.name order by created_at limit 1;
  if new_artist is null then insert into public.artists(name,created_by,principal_technician_id) values(r.name,r.owner_id,r.owner_id) returning id into new_artist; end if;
  insert into technical_cutover_backup_20261215.artist_remap values(r.artist_id,r.owner_id,new_artist);
  update public.concerts set artist_id=new_artist,owner_id=r.owner_id,principal_technician_id=r.owner_id
  where artist_id=r.artist_id and coalesce(owner_id,principal_technician_id,created_by)=r.owner_id;
 end loop;
end$$;
-- Existing technical materials stay with the original artist account; a
-- historical cross-owner job remains private, without importing billing.
-- Preserve old co-owner relationships in backup; new access comes from offers.
update public.artists set secondary_technician_id=null where secondary_technician_id is not null;
-- A historical copy is not a new job announcement.
alter table public.concerts disable trigger trg_team_duck_new_concert_push;
do $$
declare r record; a_id uuid; c_id uuid; req_id uuid; final_state text; deadline timestamptz;
begin
 for r in select c.*,a.name artist_name from public.concerts c join public.artists a on a.id=c.artist_id where c.substitute_technician_id is not null
 loop
  if r.substitute_technician_id=coalesce(r.owner_id,r.principal_technician_id,r.created_by) then raise exception 'Invalid historical substitute'; end if;
  deadline:=coalesce(r.ends_at,r.starts_at+interval '12 hours');
  final_state:=case when r.status='cancelled' or r.booking_status='cancelled' then 'cancelled'
   when r.technician_response='accepted' then 'accepted'
   when r.technician_response='declined' then 'declined'
   when deadline<now() then 'expired' else 'pending' end;
  c_id:=null;
  if final_state='accepted' then
   -- Keep existing substitute records if a previously independent copy exists.
   select c.id into c_id from public.concerts c join public.artists a on a.id=c.artist_id
   where c.id<>r.id and coalesce(c.owner_id,c.principal_technician_id,c.created_by)=r.substitute_technician_id
   and c.starts_at=r.starts_at and a.name=r.artist_name order by c.created_at limit 1;
   if c_id is null then
    select a.id into a_id from public.artists a where a.principal_technician_id=r.substitute_technician_id and a.name=r.artist_name order by a.created_at limit 1;
    if a_id is null then insert into public.artists(name,created_by,principal_technician_id) values(r.artist_name,r.substitute_technician_id,r.substitute_technician_id) returning id into a_id; end if;
    insert into public.concerts(artist_id,starts_at,ends_at,venue,city,status,booking_status,work_position,owner_id,created_by,principal_technician_id,technician_id,technician_response,fee_override,amount_received,receipt_issued,receipt_issued_at,payment_received_at,closed,progress_percent)
    values(a_id,r.starts_at,deadline,r.venue,r.city,'confirmed','confirmed',r.work_position,r.substitute_technician_id,r.substitute_technician_id,r.substitute_technician_id,r.substitute_technician_id,'accepted',r.substitute_fee,case when r.substitute_paid then r.substitute_fee else 0 end,r.substitute_invoice_received,r.substitute_invoice_received_at,r.substitute_paid_at,r.substitute_paid,case when r.substitute_paid then 100 else 50 end)
    returning id into c_id;
   end if;
  end if;
  insert into public.technical_substitution_requests(source_concert_id,source_artist_id,requester_id,recipient_id,starts_at,ends_at,artist_name,venue,city,position,offered_fee,status,recipient_concert_id,created_at,responded_at)
  values(r.id,r.artist_id,coalesce(r.owner_id,r.principal_technician_id,r.created_by),r.substitute_technician_id,r.starts_at,deadline,r.artist_name,r.venue,r.city,r.work_position,r.substitute_fee,final_state,c_id,coalesce(r.invite_sent_at,r.created_at),r.technician_response_at)
  returning id into req_id;
  insert into technical_cutover_backup_20261215.substitution_remap values(r.id,req_id,c_id);
 end loop;
end$$;
alter table public.concerts enable trigger trg_team_duck_new_concert_push;

-- Preserve IDs, logins, and active states. Internal partner role retains
-- compatibility with the current app, but all regular accounts display Técnico.
update public.profiles set role=case when role='admin' then 'admin' else 'partner' end,
permissions=jsonb_build_object('artists_manage',true,'files_manage',true,'concerts_manage',true,'financials_view',true,'documents_manage',true,'team_manage',role='admin'), owner_partner_id=null;
update public.team_invitations set role='partner',permissions=jsonb_build_object('artists_manage',true,'files_manage',true,'concerts_manage',true,'financials_view',true,'documents_manage',true,'team_manage',false),owner_partner_id=null
where accepted_at is null and revoked_at is null;
-- New sign-ups always require explicit approval; do not activate uninvited accounts.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 insert into public.profiles(id,full_name,email,role,active,permissions)
 values(new.id,coalesce(new.raw_user_meta_data->>'full_name',''),new.email,'partner',false,jsonb_build_object('artists_manage',true,'files_manage',true,'concerts_manage',true,'financials_view',true,'documents_manage',true,'team_manage',false))
 on conflict(id) do update set email=excluded.email;
 return new;
end$$;

-- STAGED, NOT LIVE. Run only after ownership reconciliation and legacy
-- service-role function/storage audit, in a coordinated release. This is the
-- owner-isolation policy layer; it is not a data migration.

-- Never apply while an existing work references another workspace's artist.
do $$
begin
 if exists(select 1 from public.concerts c join public.artists a on a.id=c.artist_id
  where coalesce(c.owner_id,c.principal_technician_id,c.created_by) is distinct from coalesce(a.principal_technician_id,a.created_by))
 then raise exception 'Reconcile cross-workspace artist links before cutover'; end if;
 if exists(select 1 from public.concerts c where coalesce(c.owner_id,c.principal_technician_id,c.created_by) is null)
 or exists(select 1 from public.artists a where coalesce(a.principal_technician_id,a.created_by) is null)
 then raise exception 'Reconcile ownerless records before cutover'; end if;
end;
$$;

create schema if not exists technical_private;
revoke all on schema technical_private from public,anon;
grant usage on schema technical_private to authenticated;
create function technical_private.active_session() returns boolean language sql stable security definer
set search_path=public,pg_temp as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and p.active)
$$;
revoke all on function technical_private.active_session() from public,anon;
grant execute on function technical_private.active_session() to authenticated;
-- All app-private tables, except legacy invitation records retained for account
-- administration, are reduced to owner access. Preserve rules on unrelated
-- products and service-only tables.
do $$
declare v record;
begin
 for v in select schemaname,tablename,policyname from pg_policies where schemaname='public' and tablename in (
 'profiles','concerts','artists','artist_files','assignments','concert_assignments','billing_details','calendar_connections','concert_calendar_events','google_calendar_artist_mappings','google_calendar_event_links','google_calendar_events','google_calendar_inbox','profile_documents','team_travel_documents','concert_delete_archive','document_share_audit','push_notification_log','push_subscriptions'
 ) loop execute format('drop policy %I on %I.%I',v.policyname,v.schemaname,v.tablename); end loop;
end$$;

alter table public.profiles enable row level security;
revoke all on public.profiles from public,anon,authenticated;
grant select on public.profiles to authenticated;
grant update(full_name,phone,nif,identification_number,photo_path,base_city) on public.profiles to authenticated;
create policy technical_profile_self on public.profiles for select to authenticated using (id=(select auth.uid()));
create policy technical_profile_edit on public.profiles for update to authenticated using (id=(select auth.uid()) and (select technical_private.active_session())) with check(id=(select auth.uid()) and (select technical_private.active_session()));

create policy technical_artist_self on public.artists for all to authenticated
using (coalesce(principal_technician_id,created_by)=(select auth.uid()) and (select technical_private.active_session()))
with check (coalesce(principal_technician_id,created_by)=(select auth.uid()) and (select technical_private.active_session()));
create policy technical_concert_self on public.concerts for all to authenticated
using (coalesce(owner_id,principal_technician_id,created_by)=(select auth.uid()) and (select technical_private.active_session()))
with check (
 coalesce(owner_id,principal_technician_id,created_by)=(select auth.uid()) and principal_technician_id=(select auth.uid())
 and (select technical_private.active_session())
 and exists(select 1 from public.artists a where a.id=artist_id and coalesce(a.principal_technician_id,a.created_by)=(select auth.uid()))
);

-- Guard against changes to the old manual team assignment and shared owner
-- fields by a cached client. Keep existing historical accounting fields on
-- legacy records editable by their rightful owner, not their legacy recipient.
create function technical_private.guard_artist_ownership() returns trigger language plpgsql
security invoker set search_path=public,pg_temp as $$
begin
 if auth.uid() is not null then
  if new.principal_technician_id is distinct from auth.uid() then raise exception 'Invalid owner'; end if;
  if tg_op='INSERT' and new.secondary_technician_id is not null then raise exception 'Shared owners no longer supported'; end if;
  if tg_op='UPDATE' and new.secondary_technician_id is distinct from old.secondary_technician_id then raise exception 'Shared owners no longer supported'; end if;
 end if;
 return new;
end$$;
revoke all on function technical_private.guard_artist_ownership() from public,anon,authenticated;
create trigger technical_private_guard_artist before insert or update on public.artists for each row execute function technical_private.guard_artist_ownership();
create function technical_private.guard_concert_assignment() returns trigger language plpgsql
security invoker set search_path=public,pg_temp as $$
begin
 if auth.uid() is not null then
  if tg_op='INSERT' then
   if new.substitute_technician_id is not null or (new.technician_id is not null and new.technician_id<>auth.uid()) then raise exception 'Use substitution requests'; end if;
  elsif new.substitute_technician_id is distinct from old.substitute_technician_id or (new.technician_id is distinct from old.technician_id and new.technician_id is not null and new.technician_id<>auth.uid()) then
   raise exception 'Use substitution requests';
  end if;
 end if;
 return new;
end$$;
revoke all on function technical_private.guard_concert_assignment() from public,anon,authenticated;
create trigger technical_private_guard_concert before insert or update on public.concerts for each row execute function technical_private.guard_concert_assignment();

create policy technical_artist_files_owner on public.artist_files for all to authenticated
using ((select technical_private.active_session()) and exists(select 1 from public.artists a where a.id=artist_id and coalesce(a.principal_technician_id,a.created_by)=(select auth.uid())))
with check ((select technical_private.active_session()) and exists(select 1 from public.artists a where a.id=artist_id and coalesce(a.principal_technician_id,a.created_by)=(select auth.uid())) and storage_path like artist_id::text||'/%');

-- Legacy assignments remain available only to the work owner. New requests
-- reside in the service-only table; never read the original concert as substitute.
create policy technical_legacy_assignment_owner on public.assignments for select to authenticated
using ((select technical_private.active_session()) and exists(select 1 from public.concerts c where c.id=concert_id and coalesce(c.owner_id,c.principal_technician_id,c.created_by)=(select auth.uid())));
create policy technical_concert_assignment_owner on public.concert_assignments for select to authenticated
using ((select technical_private.active_session()) and exists(select 1 from public.concerts c where c.id=concert_id and coalesce(c.owner_id,c.principal_technician_id,c.created_by)=(select auth.uid())));
create policy technical_concert_assignment_self_insert on public.concert_assignments for insert to authenticated
with check (technician_id=(select auth.uid()) and (select technical_private.active_session()) and exists(select 1 from public.concerts c where c.id=concert_id and coalesce(c.owner_id,c.principal_technician_id,c.created_by)=(select auth.uid())));
-- Self-only data; metadata ownership cannot be reassigned.
do $$
declare t text;
begin
 foreach t in array array['billing_details','calendar_connections','google_calendar_artist_mappings','google_calendar_event_links','google_calendar_events','google_calendar_inbox','concert_calendar_events','team_travel_documents','push_notification_log','push_subscriptions']
 loop
  execute format('create policy technical_self_only on public.%I for all to authenticated using (user_id=(select auth.uid()) and (select technical_private.active_session())) with check (user_id=(select auth.uid()) and (select technical_private.active_session()))',t);
 end loop;
end$$;
create policy technical_documents_self on public.profile_documents for all to authenticated using (profile_id=(select auth.uid()) and (select technical_private.active_session())) with check (profile_id=(select auth.uid()) and (select technical_private.active_session()));
-- Archives and old document share audit remain service-only until legacy
-- snapshots (which may contain mixed/private fields) have been reconciled.
revoke all on public.concert_delete_archive,public.document_share_audit from public,anon,authenticated;

-- Views must not bypass base table RLS. Revoke the ones that can infer other
-- people's finances or schedules until replaced by explicit own-work reports.
alter view public.artist_directory set(security_invoker=true);
alter view public.concert_financial_access set(security_invoker=true);
alter view public.concert_financial_allocations set(security_invoker=true);
alter view public.schedule_conflicts set(security_invoker=true);
revoke all on public.schedule_conflicts from public,anon,authenticated;
-- Own financial reports may continue through these invoker views, with the
-- underlying RLS limited to the caller's own source records.

-- Eliminate direct access to older security-definer directory/assignment
-- shortcuts. Trigger functions themselves are not a public API.
revoke execute on function public.artist_owner_candidates(),public.partner_team_picker(),public.has_active_artist_assignment(uuid),public.can_manage_artist(uuid) from public,anon,authenticated;

-- Storage paths are tied to the owner of the source artist or the user's own
-- profile. Substitutes use the authenticated service endpoint for signed
-- access to the permitted files, never a broad storage-listing grant.
do $$
declare v record;
begin
 for v in select schemaname,tablename,policyname from pg_policies where schemaname='storage' and tablename='objects'
 and (policyname like 'artist files storage %' or policyname like 'artist storage %' or policyname like 'artist_storage_admin_%'
 or policyname like 'profile_storage_%' or policyname like 'travel storage %' or policyname like 'team images %')
 loop execute format('drop policy %I on %I.%I',v.policyname,v.schemaname,v.tablename);end loop;
end$$;
create policy technical_artist_storage_owner on storage.objects for all to authenticated
using (bucket_id='artist-files' and (select technical_private.active_session()) and exists (select 1 from public.artists a where a.id::text=(storage.foldername(objects.name))[1] and coalesce(a.principal_technician_id,a.created_by)=(select auth.uid())))
with check (bucket_id='artist-files' and (select technical_private.active_session()) and exists (select 1 from public.artists a where a.id::text=(storage.foldername(objects.name))[1] and coalesce(a.principal_technician_id,a.created_by)=(select auth.uid())));
create policy technical_private_docs_storage on storage.objects for all to authenticated
using (bucket_id in ('profile-documents','team-travel-documents') and (storage.foldername(objects.name))[1]=(select auth.uid())::text and (select technical_private.active_session()))
with check (bucket_id in ('profile-documents','team-travel-documents') and (storage.foldername(objects.name))[1]=(select auth.uid())::text and (select technical_private.active_session()));
create policy technical_image_owner on storage.objects for all to authenticated
using (bucket_id='team-images' and (select technical_private.active_session()) and (
 ((storage.foldername(objects.name))[1]='profiles' and (storage.foldername(objects.name))[2]=(select auth.uid())::text)
 or ((storage.foldername(objects.name))[1]='artists' and exists(select 1 from public.artists a where a.id::text=(storage.foldername(objects.name))[2] and coalesce(a.principal_technician_id,a.created_by)=(select auth.uid())))))
with check (bucket_id='team-images' and (select technical_private.active_session()) and (
 ((storage.foldername(objects.name))[1]='profiles' and (storage.foldername(objects.name))[2]=(select auth.uid())::text)
 or ((storage.foldername(objects.name))[1]='artists' and exists(select 1 from public.artists a where a.id::text=(storage.foldername(objects.name))[2] and coalesce(a.principal_technician_id,a.created_by)=(select auth.uid())))));


alter table public.concerts drop constraint concerts_work_position_check;
alter table public.concerts add constraint concerts_work_position_check check (work_position in ('FOH','ROH','FOH + ROH'));
grant select,insert,update,delete on public.profiles to service_role;
revoke insert,update,delete on public.team_invitations from anon,authenticated,public;

commit;
