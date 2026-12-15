-- Technical-specific approval: Auth's email gate is unlocked only following
-- an authenticated admin's approval; the app retains actual email-verification state.
alter table public.technical_registration_requests add column if not exists approval_mode text not null default 'email' check(approval_mode in ('email','administration'));
create table if not exists technical_private.registration_attempts (
 bucket text not null check(bucket ~ '^[0-9a-f]{64}$'),
 attempted_at timestamptz not null default now()
);
create index if not exists registration_attempts_network_time on technical_private.registration_attempts(bucket,attempted_at);
create index if not exists registration_attempts_time on technical_private.registration_attempts(attempted_at);
alter table technical_private.registration_attempts enable row level security;
revoke all on technical_private.registration_attempts from public,anon,authenticated;
create or replace function public.technical_registration_allow_attempt(p_bucket text)
returns boolean language plpgsql security definer set search_path to 'public','technical_private','pg_temp' as $$
begin
 if p_bucket is null or p_bucket !~ '^[0-9a-f]{64}$' then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended('technical-reg-direct:'||p_bucket,0));
 delete from technical_private.registration_attempts where attempted_at<now()-interval '1 hour';
 if (select count(*) from technical_private.registration_attempts where bucket=p_bucket and attempted_at>now()-interval '5 minutes')>=30 or
 (select count(*) from technical_private.registration_attempts where bucket=p_bucket)>=100 then return false; end if;
 insert into technical_private.registration_attempts(bucket) values(p_bucket);
 return true;
end$$;
revoke all on function public.technical_registration_allow_attempt(text) from public,anon,authenticated;
grant execute on function public.technical_registration_allow_attempt(text) to service_role;
-- Existing API returns same status type; reserve approval prior to the Auth API call.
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
  update public.technical_registration_requests set reviewed_by=p_actor,reviewed_at=now(),approval_mode='administration' where user_id=p_user;
  return 'unlock_required';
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
 set email_confirmed_at=case when approval_mode='administration' and new.email is not distinct from old.email then email_confirmed_at else new.email_confirmed_at end,
 approval_mode=case when new.email is distinct from old.email then 'email' else approval_mode end,
 reviewed_at=case when new.email is distinct from old.email then null else reviewed_at end,
 reviewed_by=case when new.email is distinct from old.email then null else reviewed_by end
 where user_id=new.id and status='pending'
 returning * into request;
 if not found then return new; end if;
 if new.email is distinct from old.email then
  update public.profiles set email=new.email where id=new.id and not active;
 end if;
 -- For admin approval the Auth flag is only an auth login gate, not evidence of mailbox ownership.
 if new.email_confirmed_at is not null and request.reviewed_by is not null and request.reviewed_at is not null
 and exists(select 1 from public.profiles a where a.id=request.reviewed_by and a.active and a.role='admin')
 and exists(select 1 from public.profiles p where p.id=new.id and not p.active and p.role='partner') then
  update public.technical_registration_requests set status='approved' where user_id=new.id and status='pending';
  update public.profiles set active=true where id=new.id and role='partner' and not active;
 end if;
 return new;
end$$;
-- Existing preapproved accounts are presented for completing approval rather than email confirmation.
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
-- One admin-only notification per actual new request, not contingent on confirmation.
create or replace function public.technical_registration_claim_notification(p_user uuid)
returns table(user_id uuid,display_name text,email text)
language sql set search_path to 'public','pg_temp' as $$
 with claimed as (
  update public.technical_registration_requests r set notification_attempted_at=now(),notification_error=null
  where r.user_id=p_user and r.notification_sent_at is null
  and (r.notification_attempted_at is null or r.notification_attempted_at<now()-interval '10 minutes')
  returning r.user_id
 )
 select c.user_id,p.full_name,p.email from claimed c join public.profiles p on p.id=c.user_id;
$$;
create or replace function technical_private.dispatch_registration_notification()
returns trigger language plpgsql security definer set search_path to 'public','extensions','pg_temp' as $$
declare secret text;
begin
 if tg_op='UPDATE' then
  if old.email_confirmed_at is not null or new.email_confirmed_at is null then return new; end if;
 end if;
 select value into secret from public.app_secrets where key='push_dispatch_secret';
 if secret is not null then
  perform net.http_post(
   url:='https://fnuchugrbwvmmtfbpboa.supabase.co/functions/v1/technical-registration-mail',
   headers:=jsonb_build_object('Content-Type','application/json','x-teamduck-secret',secret),
   body:=jsonb_build_object('user_id',new.user_id)
  );
 end if;
 return new;
exception when others then return new;
end$$;
revoke all on function public.technical_registration_review(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.technical_registration_review(uuid,uuid,text) to service_role;
revoke all on function technical_private.sync_registration_confirmation() from public,anon,authenticated,service_role;
revoke all on function public.technical_registration_claim_notification(uuid) from public,anon,authenticated;
grant execute on function public.technical_registration_claim_notification(uuid) to service_role;
-- A retry can complete a saved approval even if the Auth flag is already set.
create or replace function public.technical_registration_finalize_admin(p_actor uuid,p_user uuid)
returns text language plpgsql security definer set search_path to 'public','pg_temp' as $$
declare request public.technical_registration_requests%rowtype;
begin
 if not exists(select 1 from public.profiles a where a.id=p_actor and a.active and a.role='admin') then raise exception 'Sem permissão'; end if;
 select * into request from public.technical_registration_requests r where r.user_id=p_user for update;
 if not found or request.reviewed_by is distinct from p_actor or request.reviewed_at is null or request.approval_mode<>'administration' then raise exception 'Pedido indisponível'; end if;
 if not exists(select 1 from auth.users u join public.profiles p on p.id=u.id where u.id=p_user and u.email_confirmed_at is not null and lower(u.email)=lower(p.email) and p.role='partner') then raise exception 'Conta indisponível'; end if;
 if request.status='pending' then
  update public.technical_registration_requests set status='approved' where user_id=p_user;
  update public.profiles set active=true where id=p_user and role='partner' and not active;
 elsif request.status<>'approved' then raise exception 'Pedido indisponível';end if;
 if not exists(select 1 from public.profiles where id=p_user and active and role='partner') then raise exception 'Conta indisponível'; end if;
 return 'approved';
end$$;
revoke all on function public.technical_registration_finalize_admin(uuid,uuid) from public,anon,authenticated;
grant execute on function public.technical_registration_finalize_admin(uuid,uuid) to service_role;
