begin;
create table if not exists public.technical_devices (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 label text not null check (char_length(label) between 1 and 80),
 platform text not null check (platform in ('mac','iphone','ipad','android','windows','other')),
 secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default now(),
 last_seen_at timestamptz,
 revoked_at timestamptz
);
create index if not exists technical_devices_user_idx on public.technical_devices(user_id);
create table if not exists public.technical_device_events (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 resource_name text not null check (char_length(resource_name) between 5 and 180),
 uid text not null check (char_length(uid) between 1 and 255),
 title text not null check (char_length(title) between 1 and 250),
 starts_at timestamptz not null,
 ends_at timestamptz not null check (ends_at > starts_at),
 location text not null default '' check (char_length(location)<=500),
 ical text not null check (octet_length(ical) <= 65536),
 etag text not null check (etag ~ '^[0-9a-f]{64}$'),
 updated_at timestamptz not null default now(),
 unique(user_id, resource_name),
 unique(user_id, uid)
);
create index if not exists technical_device_events_user_start_idx on public.technical_device_events(user_id,starts_at);
alter table public.technical_devices enable row level security;
alter table public.technical_device_events enable row level security;
revoke all on public.technical_devices,public.technical_device_events from public,anon,authenticated;
grant select,insert,update,delete on public.technical_devices,public.technical_device_events to service_role;
commit;