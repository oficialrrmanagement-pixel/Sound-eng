-- STAGED, NOT LIVE. Run only after ownership reconciliation and legacy
-- service-role function/storage audit, in a coordinated release. This is the
-- owner-isolation policy layer; it is not a data migration.
begin;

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
commit;
