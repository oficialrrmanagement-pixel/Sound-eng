begin;
create table public.technical_registration_requests (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 created_at timestamptz not null default now(),
 email_confirmed_at timestamptz,
 reviewed_at timestamptz,
 reviewed_by uuid references public.profiles(id) on delete set null,
 notification_attempted_at timestamptz,
 notification_sent_at timestamptz,
 notification_error text,
 notification_provider_id text
);
alter table public.technical_registration_requests enable row level security;
revoke all on public.technical_registration_requests from public,anon,authenticated;
grant select,insert,update,delete on public.technical_registration_requests to service_role;
-- Auth's own signup flow verifies ownership of the e-mail. User-supplied
-- metadata only provides contact details and flags a registration request.
-- Roles and active state are always set by the database, never by metadata.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 insert into public.profiles(id,full_name,email,phone,role,active,permissions)
 values(new.id,left(btrim(coalesce(new.raw_user_meta_data->>'full_name','')),120),new.email,
  case when new.raw_user_meta_data->>'technical_registration'='true' then nullif(left(btrim(coalesce(new.raw_user_meta_data->>'phone','')),40),'') else null end,
  'partner',false,jsonb_build_object('artists_manage',true,'files_manage',true,'concerts_manage',true,'financials_view',true,'documents_manage',true,'team_manage',false))
 on conflict(id) do update set email=excluded.email;
 if new.raw_user_meta_data->>'technical_registration'='true' and new.email is not null then
  insert into public.technical_registration_requests(user_id,email_confirmed_at)
  values(new.id,new.email_confirmed_at) on conflict(user_id) do nothing;
 end if;
 return new;
end$$;
revoke execute on function public.handle_new_user() from public,anon,authenticated;

create function technical_private.sync_registration_confirmation() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update public.technical_registration_requests set email_confirmed_at=new.email_confirmed_at
 where user_id=new.id and status='pending';
 if found and new.email is distinct from old.email then
  update public.profiles set email=new.email where id=new.id and not active;
 end if;
 return new;
end$$;
revoke all on function technical_private.sync_registration_confirmation() from public,anon,authenticated;
create trigger technical_sync_registration_confirmation after update of email_confirmed_at,email on auth.users
 for each row when (old.email_confirmed_at is distinct from new.email_confirmed_at or old.email is distinct from new.email)
 execute function technical_private.sync_registration_confirmation();

-- No generic account-activation action may bypass direct-registration review.
create function technical_private.guard_registration_activation() returns trigger
language plpgsql security invoker set search_path=public,pg_temp as $$
begin
 if new.active and not old.active and exists(
  select 1 from public.technical_registration_requests r where r.user_id=new.id and r.status<>'approved'
 ) then raise exception 'O registo precisa de aprovação'; end if;
 return new;
end$$;
revoke all on function technical_private.guard_registration_activation() from public,anon,authenticated;
create trigger technical_guard_registration_activation before update of active on public.profiles
 for each row execute function technical_private.guard_registration_activation();

create function public.technical_registration_list(p_actor uuid)
returns table(user_id uuid,display_name text,email text,status text,email_confirmed boolean,created_at timestamptz,reviewed_at timestamptz)
language sql stable security invoker set search_path=public,pg_temp as $$
 select r.user_id,p.full_name,p.email,r.status,r.email_confirmed_at is not null,r.created_at,r.reviewed_at
 from public.technical_registration_requests r join public.profiles p on p.id=r.user_id
 where exists(select 1 from public.profiles a where a.id=p_actor and a.active and a.role='admin')
 order by (r.status='pending') desc,r.created_at desc;
$$;
revoke all on function public.technical_registration_list(uuid) from public,anon,authenticated;
grant execute on function public.technical_registration_list(uuid) to service_role;

create function public.technical_registration_review(p_actor uuid,p_user uuid,p_action text)
returns text language plpgsql security invoker set search_path=public,pg_temp as $$
declare request public.technical_registration_requests%rowtype;
begin
 if not exists(select 1 from public.profiles a where a.id=p_actor and a.active and a.role='admin') then raise exception 'Sem permissão'; end if;
 if p_action not in ('approve','reject') then raise exception 'Ação inválida'; end if;
 select * into request from public.technical_registration_requests r where r.user_id=p_user for update;
 if not found or request.status<>'pending' then raise exception 'Pedido indisponível'; end if;
 if p_action='approve' and request.email_confirmed_at is null then raise exception 'E-mail por confirmar'; end if;
 if not exists(select 1 from public.profiles p where p.id=p_user and p.role='partner' and not p.active) then raise exception 'Conta indisponível'; end if;
 update public.technical_registration_requests set status=case when p_action='approve' then 'approved' else 'rejected' end,reviewed_by=p_actor,reviewed_at=now() where user_id=p_user;
 if p_action='approve' then update public.profiles set active=true where id=p_user and role='partner'; return 'approved';end if;
 return 'rejected';
end$$;
revoke all on function public.technical_registration_review(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.technical_registration_review(uuid,uuid,text) to service_role;
-- A durable, service-only outbox. Request validation remains independent of
-- delivery failures. Claims are atomic, so a retry never claims a sent request.
create function public.technical_registration_claim_notification(p_user uuid)
returns table(user_id uuid,display_name text,email text)
language sql security invoker set search_path=public,pg_temp as $$
 with claimed as (
  update public.technical_registration_requests r set notification_attempted_at=now(),notification_error=null
  where r.user_id=p_user and r.email_confirmed_at is not null and r.notification_sent_at is null
  and (r.notification_attempted_at is null or r.notification_attempted_at<now()-interval '10 minutes')
  returning r.user_id
 )
 select c.user_id,p.full_name,p.email from claimed c join public.profiles p on p.id=c.user_id;
$$;
revoke all on function public.technical_registration_claim_notification(uuid) from public,anon,authenticated;
grant execute on function public.technical_registration_claim_notification(uuid) to service_role;
create function technical_private.dispatch_registration_notification() returns trigger
language plpgsql security definer set search_path=public,extensions,pg_temp as $$
declare secret text;
begin
 if new.email_confirmed_at is null then return new; end if;
 if tg_op='UPDATE' and old.email_confirmed_at is not null then return new; end if;
 select value into secret from public.app_secrets where key='push_dispatch_secret';
 if secret is not null then
  perform net.http_post(
   url:='https://fnuchugrbwvmmtfbpboa.supabase.co/functions/v1/technical-registration-mail',
   headers:=jsonb_build_object('Content-Type','application/json','x-teamduck-secret',secret),
   body:=jsonb_build_object('user_id',new.user_id)
  );
 end if;
 return new;
exception when others then
 -- A temporary dispatch failure cannot stop a registration.
 return new;
end$$;
revoke all on function technical_private.dispatch_registration_notification() from public,anon,authenticated;
create trigger technical_dispatch_registration_notification after insert or update of email_confirmed_at on public.technical_registration_requests for each row execute function technical_private.dispatch_registration_notification();
commit;
