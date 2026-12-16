-- Calendar removal: owner-scoped, source-scoped, no provider write.
create or replace function public.technical_reset_protected(c public.concerts)
returns boolean language sql stable set search_path=public,pg_temp as $$
 select coalesce(c.booking_status,'reserved') <> 'reserved'
 or coalesce(c.closed,false) or coalesce(c.receipt_issued,false)
 or nullif(c.receipt_number,'') is not null or c.receipt_issued_at is not null
 or coalesce(c.amount_received,0) <> 0 or c.payment_received_at is not null
 or coalesce(c.fee_override,0) <> 0
 or c.substitute_technician_id is not null or coalesce(c.substitute_fee,0) <> 0
 or coalesce(c.principal_commission,0) <> 0 or coalesce(c.substitute_paid,false)
 or coalesce(c.substitute_invoice_received,false)
 or c.invite_created_at is not null or c.invite_sent_at is not null
 or coalesce(c.technician_response,'pending') <> 'pending'
 or exists(select 1 from assignments x where x.concert_id=c.id)
 or exists(select 1 from concert_assignments x where x.concert_id=c.id)
 or exists(select 1 from technical_substitution_requests x where x.source_concert_id=c.id or x.recipient_concert_id=c.id)
 or exists(select 1 from google_calendar_event_links x where x.concert_id=c.id and x.last_pushed_at is not null);
$$;
create or replace function public.technical_reset_imports(p_user uuid)
returns table(id uuid,artist_id uuid,provider text,source_id text,protected boolean)
language sql stable set search_path=public,pg_temp as $$
 select c.id,c.artist_id,c.calendar_source,c.source_calendar_id,technical_reset_protected(c)
 from concerts c join artists a on a.id=c.artist_id
 where c.owner_id=p_user and coalesce(a.principal_technician_id,a.created_by)=p_user
 and c.calendar_source in ('google','icloud','outlook') and nullif(c.source_calendar_id,'') is not null
 and (c.technical_cloud_event_key is not null or
 (c.calendar_source='google' and c.google_event_id is not null and exists(
 select 1 from google_calendar_event_links g where g.concert_id=c.id and g.user_id=p_user
 and g.calendar_id=c.source_calendar_id and g.google_event_id=c.google_event_id and g.last_pushed_at is null)))
 and exists(select 1 from profiles p where p.id=p_user and p.active);
$$;
create or replace function public.technical_calendar_reset_list(p_user uuid)
returns jsonb language sql stable set search_path=public,pg_temp as $$
 with imports as (
 select artist_id,provider,source_id,count(*) filter(where not protected)::int removable_count,
 count(*) filter(where protected)::int protected_count from technical_reset_imports(p_user)
 group by artist_id,provider,source_id
 ), links as (
 select l.artist_id,'google'::text provider,l.calendar_id source_id,l.calendar_name,l.id link_id,1 priority
 from technical_cloud_calendar_links l where l.user_id=p_user
 union all
 select l.artist_id,a.provider,'external:'||l.id::text,l.calendar_name,l.id,1
 from technical_external_calendar_links l join technical_external_calendar_accounts a on a.id=l.account_id and a.user_id=p_user where l.user_id=p_user
 union all
 select m.artist_id,'google',m.calendar_id,m.calendar_name,m.id,2
 from google_calendar_artist_mappings m where m.user_id=p_user and m.enabled
 ), selected as (
 select distinct on (artist_id,provider,source_id) * from links order by artist_id,provider,source_id,priority
 ), groups as (
 select coalesce(l.artist_id,i.artist_id) artist_id,coalesce(l.provider,i.provider) provider,
 coalesce(l.source_id,i.source_id) source_id,l.link_id,coalesce(l.calendar_name, 
 (select m.calendar_name from google_calendar_artist_mappings m where m.user_id=p_user and m.artist_id=i.artist_id and m.calendar_id=i.source_id limit 1), i.source_id) calendar_name,
 coalesce(i.removable_count,0) removable_count,coalesce(i.protected_count,0) protected_count
 from selected l full join imports i using(artist_id,provider,source_id)
 where l.link_id is not null or i.removable_count>0
 )
 select coalesce(jsonb_agg(to_jsonb(g)||jsonb_build_object('artist_name',a.name) order by a.name,g.calendar_name),'[]'::jsonb)
 from groups g join artists a on a.id=g.artist_id and coalesce(a.principal_technician_id,a.created_by)=p_user
 where exists(select 1 from profiles p where p.id=p_user and p.active);
$$;
create or replace function public.technical_calendar_reset(p_user uuid,p_artist uuid,p_provider text,p_source text,p_expected_remove int,p_expected_keep int,p_expected_link uuid)
returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare
 current_link uuid; legacy_link uuid; external_link uuid;
 n_remove int; n_keep int; removed int;
 safe_ids uuid[];
begin
 if p_provider not in ('google','icloud','outlook') or p_source is null or length(p_source) not between 1 and 900
 or p_expected_remove is null or p_expected_keep is null or p_expected_remove<0 or p_expected_keep<0
 or not exists(select 1 from profiles where id=p_user and active)
 or not exists(select 1 from artists where id=p_artist and coalesce(principal_technician_id,created_by)=p_user)
 then raise exception 'RESET_INVALID'; end if;
 -- Lock link before the shared import lock, in the same order as calendar workers.
 if p_provider='google' then
 select id into current_link from technical_cloud_calendar_links where user_id=p_user and artist_id=p_artist and calendar_id=p_source for update;
 select id into legacy_link from google_calendar_artist_mappings where user_id=p_user and artist_id=p_artist and calendar_id=p_source and enabled order by id limit 1 for update;
 else
 select l.id into external_link from technical_external_calendar_links l join technical_external_calendar_accounts a on a.id=l.account_id and a.user_id=p_user and a.provider=p_provider
 where l.user_id=p_user and l.artist_id=p_artist and 'external:'||l.id::text=p_source for update of l;
 end if;
 if coalesce(current_link,legacy_link,external_link) is distinct from p_expected_link then raise exception 'RESET_CHANGED'; end if;
 perform pg_advisory_xact_lock(hashtextextended('technical-calendar-import:'||p_user::text,0));
 -- Lock every candidate before checking its current protected work and counts.
 perform c.id from concerts c join technical_reset_imports(p_user) i on i.id=c.id
 where i.artist_id=p_artist and i.provider=p_provider and i.source_id=p_source order by c.id for update of c;
 select count(*) filter(where not protected),count(*) filter(where protected),array_agg(id) filter(where not protected)
 into n_remove,n_keep,safe_ids from technical_reset_imports(p_user) i
 where i.artist_id=p_artist and i.provider=p_provider and i.source_id=p_source;
 if n_remove<>p_expected_remove or n_keep<>p_expected_keep then raise exception 'RESET_CHANGED'; end if;
 if n_remove=0 and coalesce(current_link,legacy_link,external_link) is null then raise exception 'RESET_CHANGED'; end if;
 if p_provider='google' then
 delete from technical_cloud_calendar_links where id=current_link and user_id=p_user;
 update google_calendar_artist_mappings set enabled=false where user_id=p_user and artist_id=p_artist and calendar_id=p_source and enabled;
 else
 delete from technical_external_calendar_links where id=external_link and user_id=p_user;
 end if;
 delete from concerts c where c.id=any(coalesce(safe_ids,array[]::uuid[]))
 and c.owner_id=p_user and c.artist_id=p_artist and c.calendar_source=p_provider and c.source_calendar_id=p_source
 and not technical_reset_protected(c);
 get diagnostics removed=row_count;
 if removed<>n_remove then raise exception 'RESET_CHANGED'; end if;
 update concerts c set technical_cloud_notice='Agenda desligada. Trabalho conservado para proteger os dados existentes.'
 where c.id in (select i.id from technical_reset_imports(p_user) i where i.artist_id=p_artist and i.provider=p_provider and i.source_id=p_source and i.protected);
 return jsonb_build_object('removed',removed,'kept',n_keep,'unlinked',coalesce(current_link,legacy_link,external_link) is not null);
end;
$$;
revoke all on function public.technical_reset_protected(public.concerts),public.technical_reset_imports(uuid),public.technical_calendar_reset_list(uuid),public.technical_calendar_reset(uuid,uuid,text,text,int,int,uuid) from public,anon,authenticated;
grant execute on function public.technical_reset_protected(public.concerts),public.technical_reset_imports(uuid),public.technical_calendar_reset_list(uuid),public.technical_calendar_reset(uuid,uuid,text,text,int,int,uuid) to service_role;
