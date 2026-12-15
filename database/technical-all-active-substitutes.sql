begin;
alter table public.technical_substitute_settings alter column available_for_substitutions set default true;
-- Every current active account is enrolled by default. Previous explicit
-- settings, including contact privacy and opt-outs, are preserved.
insert into public.technical_substitute_settings(user_id,available_for_substitutions)
select id,true from public.profiles where active
on conflict(user_id) do nothing;
-- An active account without a settings row (e.g. a newly approved account)
-- is already visible and eligible, without a separate registration step.
create function public.technical_workspace_team_directory(p_actor uuid)
returns table(user_id uuid,display_name text,positions text[],phone text,photo_path text,accepts_requests boolean)
language sql stable security invoker set search_path=public,pg_temp as $$
 select p.id,coalesce(nullif(btrim(p.full_name),''),'Técnico'),
        coalesce(s.positions,'{}'::text[]),
        case when coalesce(s.share_phone,false) then nullif(btrim(p.phone),'') else null end,
        case when p.photo_path like 'profiles/'||p.id::text||'/%' then p.photo_path else null end,
        coalesce(s.available_for_substitutions,true)
 from public.profiles p left join public.technical_substitute_settings s on s.user_id=p.id
 where p.active
 and exists(select 1 from public.profiles caller where caller.id=p_actor and caller.active)
 order by p.full_name nulls last,p.id;
$$;
revoke all on function public.technical_workspace_team_directory(uuid) from public,anon,authenticated;
grant execute on function public.technical_workspace_team_directory(uuid) to service_role;
create or replace function public.technical_workspace_candidates(p_actor uuid,p_concert uuid)
returns table(user_id uuid,display_name text,positions text[],available boolean)
language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare work public.concerts%rowtype;
begin
 if not exists(select 1 from public.profiles p where p.id=p_actor and p.active) then raise exception 'Conta inativa'; end if;
 select * into work from public.concerts c where c.id=p_concert and coalesce(c.owner_id,c.principal_technician_id,c.created_by)=p_actor and c.status<>'cancelled' and c.booking_status<>'cancelled' and not c.closed and c.starts_at>now();
 if not found then raise exception 'Trabalho indisponível'; end if;
 return query select p.id,p.full_name,coalesce(s.positions,'{}'::text[]),
   not public.technical_workspace_busy(p.id,work.starts_at,coalesce(work.ends_at,work.starts_at+interval '12 hours'))
 from public.profiles p left join public.technical_substitute_settings s on s.user_id=p.id
 where p.active and p.id<>p_actor and coalesce(s.available_for_substitutions,true)
   and (cardinality(coalesce(s.positions,'{}'::text[]))=0 or work.work_position=any(s.positions) or 'FOH + ROH'=any(s.positions) or (work.work_position='FOH + ROH' and array['FOH','ROH']::text[] <@ s.positions))
 order by 4 desc,2 asc limit 250;
end;
$$;
revoke all on function public.technical_workspace_candidates(uuid,uuid) from public,anon,authenticated;
grant execute on function public.technical_workspace_candidates(uuid,uuid) to service_role;



commit;
