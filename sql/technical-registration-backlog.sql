-- Contact requests accepted when the email delivery service is rate limited.
-- This is NOT a user account, email confirmation, or approval.
create table public.technical_registration_backlog (
 id uuid primary key default gen_random_uuid(),
 email text not null unique check (length(email) between 5 and 254 and email=lower(btrim(email))),
 display_name text not null check(length(display_name) between 1 and 120),
 phone text check(length(phone)<=40),
 network_bucket text not null check(length(network_bucket)=64),
 created_at timestamptz not null default now()
);
create index technical_registration_backlog_bucket_time on public.technical_registration_backlog(network_bucket,created_at desc);
alter table public.technical_registration_backlog enable row level security;
revoke all on table public.technical_registration_backlog from public,anon,authenticated;
grant select,insert on table public.technical_registration_backlog to service_role;
-- A network-scoped throttle protects against flooding; there is no shared email
-- quota here. Duplicate requests acknowledge receipt without replacing data.
create or replace function public.technical_registration_backlog_enqueue(p_email text,p_name text,p_phone text,p_bucket text)
returns boolean language plpgsql set search_path to 'public','pg_temp' as $$
begin
 p_email:=lower(btrim(p_email));p_name:=btrim(p_name);p_phone:=nullif(btrim(p_phone),'');
 if p_email is null or length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 or p_name is null or length(p_name) not between 1 and 120 or coalesce(length(p_phone),0)>40
 or p_bucket is null or p_bucket !~ '^[0-9a-f]{64}$' then raise exception 'Pedido inválido';end if;
 perform pg_advisory_xact_lock(hashtextextended('technical-reg-backlog:'||p_bucket,0));
 if exists(select 1 from public.technical_registration_backlog where email=p_email) then return true;end if;
 if (select count(*) from public.technical_registration_backlog where network_bucket=p_bucket and created_at>now()-interval '1 hour')>=60 then return false;end if;
 insert into public.technical_registration_backlog(email,display_name,phone,network_bucket)
 values(p_email,p_name,p_phone,p_bucket) on conflict(email) do nothing;
 return true;
end$$;
revoke all on function public.technical_registration_backlog_enqueue(text,text,text,text) from public,anon,authenticated;
grant execute on function public.technical_registration_backlog_enqueue(text,text,text,text) to service_role;
-- Existing account requests take priority. Neither the network fingerprint
-- nor any other private workspace data is returned to the administrator.
create or replace function public.technical_registration_backlog_list(p_actor uuid)
returns table(id uuid,email text,display_name text,phone text,created_at timestamptz)
language sql stable set search_path to 'public','pg_temp' as $$
 select b.id,b.email,b.display_name,b.phone,b.created_at from public.technical_registration_backlog b
 where exists(select 1 from public.profiles a where a.id=p_actor and a.active and a.role='admin')
 and not exists(select 1 from public.profiles p where lower(p.email)=b.email)
 order by b.created_at desc;
$$;
revoke all on function public.technical_registration_backlog_list(uuid) from public,anon,authenticated;
grant execute on function public.technical_registration_backlog_list(uuid) to service_role;
