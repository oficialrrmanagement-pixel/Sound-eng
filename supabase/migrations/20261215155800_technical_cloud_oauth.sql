begin;
create table public.technical_cloud_accounts (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 provider text not null check (provider in ('google')),
 account_key text not null,
 account_email text not null,
 credentials_ciphertext text not null,
 updated_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 unique(user_id, provider, account_key)
);
create table public.technical_google_oauth_pending (
 state_hash text primary key,
 poll_hash text not null unique,
 user_id uuid not null references auth.users(id) on delete cascade,
 verifier text not null,
 status text not null default 'pending' check(status in ('pending','processing','ready','failed')),
 expires_at timestamptz not null,
 sealed_credentials text,
 account_key text,
 account_email text,
 error_code text
);
create index technical_google_oauth_pending_owner_idx on public.technical_google_oauth_pending(user_id);
create index technical_google_oauth_pending_expiry_idx on public.technical_google_oauth_pending(expires_at);
alter table public.technical_cloud_accounts enable row level security;
alter table public.technical_google_oauth_pending enable row level security;
revoke all on public.technical_cloud_accounts,public.technical_google_oauth_pending from public,anon,authenticated;
grant select,insert,update,delete on public.technical_cloud_accounts,public.technical_google_oauth_pending to service_role;
commit;