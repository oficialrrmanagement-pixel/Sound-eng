-- A decision may be recorded before email confirmation, without granting access.
-- Pending requests with reviewed_by and reviewed_at set are preapproved.
create or replace function public.technical_registration_list(p_actor uuid)
returns table(user_id uuid,display_name text,email text,status text,email_confirmed boolean,created_at timestamptz,reviewed_at timestamptz)
language sql stable set search_path to 'public','pg_temp' as $$
 select r.user_id,p.full_name,p.email,
 case when r.status='pending' and r.reviewed_by is not null and r.reviewed_at is not null and r.email_confirmed_at is null then 'awaiting_email' else r.status end,
 r.email_confirmed_at is not null,r.created_at,r.reviewed_at
 from public.technical_registration_requests r join public.profiles p on p.id=r.user_id
 where exists(select 1 from public.profiles a where a.id=p_actor and a.active and a.role='admin')
 order by (r.status='pending') desc,r.created_at desc;
$$;

create or replace function public.technical_registration_review(p_actor uuid,p_user uuid,p_action text)
returns text language plpgsql set search_path to 'public','pg_temp' as $$
declare request public.technical_registration_requests%rowtype;
begin
 if not exists(select 1 from public.profiles a where a.id=p_actor and a.active and a.role='admin') then raise exception 'Sem permissão'; end if;
 if p_action not in ('approve','reject') then raise exception 'Ação inválida'; end if;
 select * into request from public.technical_registration_requests r where r.user_id=p_user for update;
 if not found or request.status<>'pending' then raise exception 'Pedido indisponível'; end if;
 if not exists(select 1 from public.profiles p where p.id=p_user and p.role='partner' and not p.active) then raise exception 'Conta indisponível'; end if;
 if p_action='approve' and request.email_confirmed_at is null then
  update public.technical_registration_requests set reviewed_by=p_actor,reviewed_at=now() where user_id=p_user;
  return 'awaiting_email';
 end if;
 update public.technical_registration_requests set status=case when p_action='approve' then 'approved' else 'rejected' end,reviewed_by=p_actor,reviewed_at=now() where user_id=p_user;
 if p_action='approve' then update public.profiles set active=true where id=p_user and role='partner'; return 'approved';end if;
 return 'rejected';
end$$;

create or replace function technical_private.sync_registration_confirmation()
returns trigger language plpgsql security definer set search_path to 'public','pg_temp' as $$
declare request public.technical_registration_requests%rowtype;
begin
 update public.technical_registration_requests
 set email_confirmed_at=new.email_confirmed_at,
 reviewed_at=case when new.email is distinct from old.email then null else reviewed_at end,
 reviewed_by=case when new.email is distinct from old.email then null else reviewed_by end
 where user_id=new.id and status='pending'
 returning * into request;
 if not found then return new; end if;
 if new.email is distinct from old.email then
  update public.profiles set email=new.email where id=new.id and not active;
 end if;
 -- This only activates after Auth confirms email ownership and a real administrator
 -- has recorded approval. Old email changes invalidate the prior decision.
 if request.email_confirmed_at is not null and request.reviewed_by is not null
 and request.reviewed_at is not null
 and exists(select 1 from public.profiles a where a.id=request.reviewed_by and a.active and a.role='admin')
 and exists(select 1 from public.profiles p where p.id=new.id and not p.active and p.role='partner') then
  update public.technical_registration_requests set status='approved' where user_id=new.id and status='pending';
  update public.profiles set active=true where id=new.id and role='partner' and not active;
 end if;
 return new;
end$$;

-- Existing access guard remains in force. Reassert explicit function privileges.
revoke all on function public.technical_registration_list(uuid) from public,anon,authenticated;
revoke all on function public.technical_registration_review(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.technical_registration_list(uuid) to service_role;
grant execute on function public.technical_registration_review(uuid,uuid,text) to service_role;
revoke all on function technical_private.sync_registration_confirmation() from public,anon,authenticated,service_role;
