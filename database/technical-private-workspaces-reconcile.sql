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
