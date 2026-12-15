begin;
create or replace function public.technical_workspace_team_directory(p_actor uuid)
returns table(user_id uuid,display_name text,positions text[],phone text,photo_path text,accepts_requests boolean)
language sql stable security invoker set search_path=public,pg_temp as $$
 select p.id,coalesce(nullif(btrim(p.full_name),''),'Técnico'),
        coalesce(s.positions,'{}'::text[]),
        case when coalesce(s.share_phone,false) then nullif(btrim(p.phone),'') else null end,
        case when p.photo_path like 'profiles/'||p.id::text||'/%' and exists(select 1 from storage.objects o where o.bucket_id='team-images' and o.name=p.photo_path) then p.photo_path else null end,
        coalesce(s.available_for_substitutions,true)
 from public.profiles p left join public.technical_substitute_settings s on s.user_id=p.id
 where p.active
 and exists(select 1 from public.profiles caller where caller.id=p_actor and caller.active)
 order by p.full_name nulls last,p.id;
$$;
revoke all on function public.technical_workspace_team_directory(uuid) from public,anon,authenticated;
grant execute on function public.technical_workspace_team_directory(uuid) to service_role;
commit;
