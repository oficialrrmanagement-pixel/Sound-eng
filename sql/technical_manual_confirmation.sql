-- One-time, manually delivered confirmation for an existing unconfirmed registration.
-- No account is created, approved, or activated when a token is issued.
create table public.technical_manual_confirmations (
 user_id uuid primary key references public.technical_registration_requests(user_id) on delete cascade,
 email text not null,
 token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
 issued_by uuid not null references public.profiles(id),
 issued_at timestamptz not null default now(),
 expires_at timestamptz not null,
 claimed_at timestamptz
);
alter table public.technical_manual_confirmations enable row level security;
revoke all on table public.technical_manual_confirmations from public,anon,authenticated;
grant select,insert,update on table public.technical_manual_confirmations to service_role;
create or replace function public.technical_manual_confirmation_issue(p_actor uuid,p_user uuid,p_email text,p_hash text)
returns boolean language plpgsql set search_path to 'public','pg_temp' as $$
begin
 if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' or p_email is null then return false;end if;
 if not exists(select 1 from public.profiles a where a.id=p_actor and a.active and a.role='admin') then return false;end if;
 perform 1 from public.technical_registration_requests r join public.profiles p on p.id=r.user_id
 where r.user_id=p_user and r.status='pending' and r.email_confirmed_at is null
 and p.role='partner' and not p.active and lower(p.email)=lower(p_email) for update of r;
 if not found then return false;end if;
 -- A simultaneous redemption must finish before another token can be issued.
 if exists(select 1 from public.technical_manual_confirmations c where c.user_id=p_user and c.claimed_at>now()-interval '5 minutes') then return false;end if;
 insert into public.technical_manual_confirmations(user_id,email,token_hash,issued_by,issued_at,expires_at,claimed_at)
 values(p_user,lower(p_email),p_hash,p_actor,now(),now()+interval '24 hours',null)
 on conflict(user_id) do update set email=excluded.email,token_hash=excluded.token_hash,issued_by=excluded.issued_by,issued_at=excluded.issued_at,expires_at=excluded.expires_at,claimed_at=null
 where technical_manual_confirmations.claimed_at is null or technical_manual_confirmations.claimed_at<=now()-interval '5 minutes';
 return found;
end$$;
create or replace function public.technical_manual_confirmation_claim(p_hash text)
returns table(user_id uuid,email text) language sql set search_path to 'public','pg_temp' as $$
 update public.technical_manual_confirmations c set claimed_at=now()
 where c.token_hash=p_hash and c.claimed_at is null and c.expires_at>now()
 and exists(select 1 from public.technical_registration_requests r join public.profiles p on p.id=r.user_id
 where r.user_id=c.user_id and r.status='pending' and r.email_confirmed_at is null and p.role='partner' and not p.active and lower(p.email)=c.email)
 and exists(select 1 from public.profiles a where a.id=c.issued_by and a.active and a.role='admin')
 returning c.user_id,c.email;
$$;
revoke all on function public.technical_manual_confirmation_issue(uuid,uuid,text,text) from public,anon,authenticated;
revoke all on function public.technical_manual_confirmation_claim(text) from public,anon,authenticated;
grant execute on function public.technical_manual_confirmation_issue(uuid,uuid,text,text) to service_role;
grant execute on function public.technical_manual_confirmation_claim(text) to service_role;
