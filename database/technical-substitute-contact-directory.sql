begin;
alter table public.technical_substitute_settings add column share_phone boolean not null default false;
-- Restore the pre-existing substitute roster. Unknown roles remain unclassified;
-- the technician may set positions and turn off contact sharing at any time.
-- No previously saved choice is overwritten.
insert into public.technical_substitute_settings(user_id,available_for_substitutions,positions,share_phone)
select p.id,true,'{}'::text[],nullif(btrim(p.phone),'') is not null
from technical_cutover_backup_20261215.profiles b
join public.profiles p on p.id=b.id
where b.role='substitute' and p.active
on conflict(user_id) do nothing;

create function public.technical_workspace_substitute_directory(p_actor uuid)
returns table(user_id uuid,display_name text,positions text[],phone text)
language sql stable security invoker set search_path=public,pg_temp as $$
 select p.id,coalesce(nullif(btrim(p.full_name),''),'Técnico'),s.positions,
        case when s.share_phone then nullif(btrim(p.phone),'') else null end
 from public.technical_substitute_settings s join public.profiles p on p.id=s.user_id
 where p.active and s.available_for_substitutions and p.id<>p_actor
 and exists(select 1 from public.profiles caller where caller.id=p_actor and caller.active)
 order by p.full_name nulls last,p.id;
$$;
revoke all on function public.technical_workspace_substitute_directory(uuid) from public,anon,authenticated;
grant execute on function public.technical_workspace_substitute_directory(uuid) to service_role;
create or replace function public.technical_workspace_candidates(p_actor uuid,p_concert uuid)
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
   and (cardinality(s.positions)=0 or work.work_position=any(s.positions) or 'FOH + ROH'=any(s.positions) or (work.work_position='FOH + ROH' and array['FOH','ROH']::text[] <@ s.positions))
 order by 4 desc,2 asc limit 250;
end;
$$;
revoke all on function public.technical_workspace_candidates(uuid,uuid) from public,anon,authenticated;
grant execute on function public.technical_workspace_candidates(uuid,uuid) to service_role;


commit;
