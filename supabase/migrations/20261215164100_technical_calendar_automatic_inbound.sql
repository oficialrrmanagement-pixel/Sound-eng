CREATE EXTENSION IF NOT EXISTS pg_cron;
ALTER TABLE public.concerts ADD COLUMN IF NOT EXISTS technical_cloud_baseline jsonb;
ALTER TABLE public.concerts ADD COLUMN IF NOT EXISTS technical_cloud_notice text;
CREATE TABLE public.technical_cloud_calendar_links (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 account_id uuid NOT NULL REFERENCES public.technical_cloud_accounts(id) ON DELETE CASCADE,
 artist_id uuid NOT NULL REFERENCES public.artists(id) ON DELETE CASCADE,
 calendar_id text NOT NULL CHECK(length(calendar_id) BETWEEN 1 AND 800),
 calendar_name text NOT NULL,
 timezone text NOT NULL,
 work_position text NOT NULL CHECK(work_position IN ('FOH','ROH','FOH + ROH')),
 enabled boolean NOT NULL DEFAULT true,
 initial_since timestamptz NOT NULL DEFAULT now()-interval '30 days',
 sync_token text, page_token text,
 lease_id uuid, lease_until timestamptz,
 next_sync_at timestamptz NOT NULL DEFAULT now(),
 last_synced_at timestamptz, last_error text,
 imported_count integer NOT NULL DEFAULT 0,
 updated_count integer NOT NULL DEFAULT 0,
 review_count integer NOT NULL DEFAULT 0,
 UNIQUE(user_id,calendar_id)
);
ALTER TABLE public.technical_cloud_calendar_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.technical_cloud_calendar_links FROM public,anon,authenticated;
GRANT ALL ON public.technical_cloud_calendar_links TO service_role;
CREATE INDEX technical_calendar_links_due_idx ON public.technical_cloud_calendar_links(next_sync_at) WHERE enabled;
CREATE TABLE public.technical_calendar_worker_keys (id boolean PRIMARY KEY DEFAULT true CHECK(id), key_hash text NOT NULL);
ALTER TABLE public.technical_calendar_worker_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.technical_calendar_worker_keys FROM public,anon,authenticated;
GRANT SELECT ON public.technical_calendar_worker_keys TO service_role;
DO $$ DECLARE k text := encode(extensions.gen_random_bytes(32),'hex'); BEGIN
 PERFORM vault.create_secret(k,'technical_calendar_worker_key');
 INSERT INTO public.technical_calendar_worker_keys(key_hash) VALUES (encode(extensions.digest(k,'sha256'),'hex'));
END $$;
CREATE FUNCTION public.technical_calendar_link(p_user_id uuid,p_account_id uuid,p_artist_id uuid,p_calendar_id text,p_calendar_name text,p_timezone text,p_position text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE result uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM profiles WHERE id=p_user_id AND active)
 OR NOT EXISTS(SELECT 1 FROM artists WHERE id=p_artist_id AND coalesce(principal_technician_id,created_by)=p_user_id)
 OR NOT EXISTS(SELECT 1 FROM technical_cloud_accounts WHERE id=p_account_id AND user_id=p_user_id AND provider='google') THEN RAISE EXCEPTION 'Sem autorização'; END IF;
 INSERT INTO technical_cloud_calendar_links(user_id,account_id,artist_id,calendar_id,calendar_name,timezone,work_position)
 VALUES(p_user_id,p_account_id,p_artist_id,p_calendar_id,left(p_calendar_name,300),p_timezone,p_position)
 ON CONFLICT(user_id,calendar_id) DO UPDATE SET enabled=true,next_sync_at=now(),last_error=null
 WHERE technical_cloud_calendar_links.artist_id=excluded.artist_id AND technical_cloud_calendar_links.account_id=excluded.account_id
 RETURNING id INTO result;
 IF result IS NULL THEN RAISE EXCEPTION 'Calendário já associado'; END IF;
 UPDATE calendar_connections SET sync_enabled=false WHERE user_id=p_user_id AND provider='google' AND sync_enabled;
 RETURN result;
END $$;
CREATE FUNCTION public.technical_calendar_claim()
RETURNS SETOF public.technical_cloud_calendar_links LANGUAGE sql SECURITY INVOKER SET search_path=public,pg_temp AS $$
 WITH due AS (
 SELECT l.id FROM technical_cloud_calendar_links l
 JOIN profiles p ON p.id=l.user_id AND p.active
 JOIN artists a ON a.id=l.artist_id AND coalesce(a.principal_technician_id,a.created_by)=l.user_id
 JOIN technical_cloud_accounts c ON c.id=l.account_id AND c.user_id=l.user_id AND c.provider='google'
 WHERE l.enabled AND l.next_sync_at<=now() AND (l.lease_until IS NULL OR l.lease_until<now())
 ORDER BY l.next_sync_at LIMIT 4 FOR UPDATE OF l SKIP LOCKED
 )
 UPDATE technical_cloud_calendar_links l SET lease_id=gen_random_uuid(),lease_until=now()+interval '3 minutes' FROM due WHERE l.id=due.id RETURNING l.*;
$$;
CREATE FUNCTION public.technical_calendar_apply(p_id uuid,p_lease uuid,p_events jsonb,p_next_page text,p_next_sync text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE l technical_cloud_calendar_links%ROWTYPE; e jsonb; c concerts%ROWTYPE; st timestamptz; en timestamptz; tz text; all_day boolean; venue_new text; baseline jsonb; actual jsonb; r jsonb; inserted int:=0; updated int:=0; reviews int:=0;
BEGIN
 SELECT * INTO l FROM technical_cloud_calendar_links WHERE id=p_id AND lease_id=p_lease AND enabled AND lease_until>now() FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM profiles WHERE id=l.user_id AND active)
 OR NOT EXISTS(SELECT 1 FROM artists WHERE id=l.artist_id AND coalesce(principal_technician_id,created_by)=l.user_id)
 OR NOT EXISTS(SELECT 1 FROM technical_cloud_accounts WHERE id=l.account_id AND user_id=l.user_id AND provider='google')
 THEN RAISE EXCEPTION 'Ligação inativa'; END IF;
 IF jsonb_typeof(p_events)<>'array' OR jsonb_array_length(p_events)>200 OR (p_next_page IS NULL AND p_next_sync IS NULL) THEN RAISE EXCEPTION 'Página inválida'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('technical-calendar-import:'||l.user_id::text,0));
 FOR e IN SELECT value FROM jsonb_array_elements(p_events) LOOP
 IF coalesce(e->>'key','') !~ '^[A-Za-z0-9_-]{43}$' THEN RAISE EXCEPTION 'Evento inválido'; END IF;
 SELECT * INTO c FROM concerts WHERE owner_id=l.user_id AND artist_id=l.artist_id AND source_calendar_id=l.calendar_id AND technical_cloud_event_key=e->>'key' FOR UPDATE;
 IF coalesce((e->>'cancelled')::boolean,false) THEN
   IF FOUND AND c.technical_cloud_notice IS DISTINCT FROM 'O calendário original removeu ou cancelou esta data. Revê o trabalho.' THEN
     UPDATE concerts SET technical_cloud_notice='O calendário original removeu ou cancelou esta data. Revê o trabalho.' WHERE id=c.id AND owner_id=l.user_id;
     reviews:=reviews+1;
   END IF;
   CONTINUE;
 END IF;
 IF e->>'start' IS NULL THEN CONTINUE; END IF;
 IF c.id IS NULL THEN
   r:=technical_import_google_dates(l.user_id,l.artist_id,l.calendar_id,l.work_position,jsonb_build_array(e));
   inserted:=inserted+(r->>'imported')::int; reviews:=reviews+(r->>'conflicts')::int;
   IF (r->>'imported')::int=1 THEN
     UPDATE concerts SET technical_cloud_baseline=jsonb_build_object('starts_at',starts_at,'ends_at',ends_at,'venue',venue,'all_day',device_calendar_all_day,'title',left(coalesce(e->>'title','Sem título'),500))
     WHERE owner_id=l.user_id AND technical_cloud_event_key=e->>'key';
   END IF;
   CONTINUE;
 END IF;
 tz:=coalesce(nullif(e->>'zone',''),l.timezone,'Europe/Lisbon');
 IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=tz) THEN tz:='Europe/Lisbon'; END IF;
 all_day:=coalesce((e->>'allDay')::boolean,false);
 IF all_day THEN st:=(e->>'start')::date::timestamp AT TIME ZONE tz; en:=(nullif(e->>'end',''))::date::timestamp AT TIME ZONE tz;
 ELSE st:=(e->>'start')::timestamptz; en:=(nullif(e->>'end',''))::timestamptz; END IF;
 IF en<=st THEN en:=NULL; END IF;
 venue_new:=nullif(left(e->>'location',500),'');
 actual:=jsonb_build_object('starts_at',c.starts_at,'ends_at',c.ends_at,'venue',c.venue,'all_day',c.device_calendar_all_day);
 baseline:=jsonb_build_object('starts_at',st,'ends_at',en,'venue',venue_new,'all_day',all_day,'title',left(coalesce(e->>'title','Sem título'),500));
 IF c.technical_cloud_baseline IS NULL AND actual=baseline-'title' THEN
   UPDATE concerts SET technical_cloud_baseline=baseline WHERE id=c.id AND owner_id=l.user_id;
 ELSIF c.technical_cloud_baseline IS NOT NULL AND actual=c.technical_cloud_baseline-'title' AND c.status<>'cancelled' AND NOT coalesce(c.closed,false) AND NOT coalesce(c.receipt_issued,false) AND coalesce(c.amount_received,0)=0 THEN
   IF c.technical_cloud_baseline IS DISTINCT FROM baseline OR c.technical_cloud_notice IS NOT NULL THEN
     UPDATE concerts SET starts_at=st,ends_at=en,venue=venue_new,device_calendar_all_day=all_day,
       notes=CASE WHEN notes='Evento original: '||(c.technical_cloud_baseline->>'title') THEN 'Evento original: '||(baseline->>'title') ELSE notes END,
       technical_cloud_baseline=baseline,technical_cloud_notice=null WHERE id=c.id AND owner_id=l.user_id;
     updated:=updated+1;
   END IF;
 ELSIF actual IS DISTINCT FROM baseline-'title' AND c.technical_cloud_notice IS DISTINCT FROM 'Data original alterada; existem alterações locais ou dados de faturação. Revê o trabalho.' THEN
   UPDATE concerts SET technical_cloud_notice='Data original alterada; existem alterações locais ou dados de faturação. Revê o trabalho.' WHERE id=c.id AND owner_id=l.user_id;
   reviews:=reviews+1;
 END IF;
 END LOOP;
 UPDATE technical_cloud_calendar_links SET
 page_token=p_next_page,sync_token=CASE WHEN p_next_page IS NULL THEN p_next_sync ELSE sync_token END,
 lease_id=null,lease_until=null,next_sync_at=CASE WHEN p_next_page IS NULL THEN now()+interval '5 minutes' ELSE now() END,
 last_synced_at=CASE WHEN p_next_page IS NULL THEN now() ELSE last_synced_at END,last_error=null,
 imported_count=imported_count+inserted,updated_count=updated_count+updated,review_count=review_count+reviews WHERE id=l.id;
 RETURN jsonb_build_object('imported',inserted,'updated',updated,'review',reviews);
END $$;
REVOKE ALL ON FUNCTION public.technical_calendar_link(uuid,uuid,uuid,text,text,text,text),public.technical_calendar_claim(),public.technical_calendar_apply(uuid,uuid,jsonb,text,text) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technical_calendar_link(uuid,uuid,uuid,text,text,text,text),public.technical_calendar_claim(),public.technical_calendar_apply(uuid,uuid,jsonb,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.technical_import_google_dates(
  p_user_id uuid, p_artist_id uuid, p_calendar_id text, p_work_position text, p_events jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public','pg_temp' AS $$
DECLARE
  ev jsonb; st timestamptz; en timestamptz; tz text; all_day boolean;
  n_inserted integer := 0; n_duplicate integer := 0; n_conflict integer := 0; n integer;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_user_id AND active)
    OR NOT EXISTS(SELECT 1 FROM public.artists WHERE id=p_artist_id AND coalesce(principal_technician_id,created_by)=p_user_id)
  THEN RAISE EXCEPTION 'Sem autorização para este artista'; END IF;
  IF p_work_position NOT IN ('FOH','ROH','FOH + ROH') OR length(p_calendar_id) NOT BETWEEN 1 AND 800
    OR jsonb_typeof(p_events) <> 'array' OR jsonb_array_length(p_events) NOT BETWEEN 1 AND 200
  THEN RAISE EXCEPTION 'Pedido de importação inválido'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('technical-calendar-import:'||p_user_id::text,0));
  -- The old Google sync is not the independent, read-only connection.
  UPDATE public.calendar_connections SET sync_enabled=false WHERE user_id=p_user_id AND provider='google' AND sync_enabled;
  FOR ev IN SELECT value FROM jsonb_array_elements(p_events) LOOP
    IF coalesce(ev->>'key','') !~ '^[A-Za-z0-9_-]{43}$' OR coalesce(length(ev->>'id'),0) NOT BETWEEN 1 AND 1024
    THEN RAISE EXCEPTION 'Evento inválido'; END IF;
    IF EXISTS(SELECT 1 FROM public.concerts WHERE owner_id=p_user_id AND technical_cloud_event_key=ev->>'key') THEN
      n_duplicate := n_duplicate+1; CONTINUE;
    END IF;
    -- Avoid re-importing events previously linked by the legacy integration.
    IF EXISTS(SELECT 1 FROM public.google_calendar_event_links WHERE user_id=p_user_id AND calendar_id=p_calendar_id AND google_event_id=ev->>'id') THEN
      n_duplicate := n_duplicate+1; CONTINUE;
    END IF;
    all_day := coalesce((ev->>'allDay')::boolean,false);
    tz := coalesce(nullif(ev->>'zone',''),'Europe/Lisbon');
    IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=tz) THEN tz := 'Europe/Lisbon'; END IF;
    IF all_day THEN
      st := (ev->>'start')::date::timestamp AT TIME ZONE tz;
      en := (nullif(ev->>'end',''))::date::timestamp AT TIME ZONE tz;
    ELSE
      st := (ev->>'start')::timestamptz;
      en := (nullif(ev->>'end',''))::timestamptz;
    END IF;
    IF st IS NULL THEN RAISE EXCEPTION 'Data inválida'; END IF;
    IF en <= st THEN en := NULL; END IF;
    -- A pre-existing work with the same artist/time (or same date for an
    -- all-day event) is not overwritten or duplicated; report it to the user.
    IF EXISTS(SELECT 1 FROM public.concerts c WHERE c.artist_id=p_artist_id AND c.owner_id=p_user_id
      AND c.status<>'cancelled' AND (c.starts_at=st OR ((all_day OR c.device_calendar_all_day) AND (c.starts_at AT TIME ZONE tz)::date=(st AT TIME ZONE tz)::date))
      AND c.technical_cloud_event_key IS NULL)
    THEN n_conflict := n_conflict+1; CONTINUE; END IF;
    INSERT INTO public.concerts(artist_id,starts_at,ends_at,venue,notes,status,booking_status,work_position,fee_override,
      created_by,owner_id,principal_technician_id,technician_id,calendar_source,source_calendar_id,sync_status,
      device_calendar_all_day,technical_cloud_event_key,technical_cloud_event_id,technical_cloud_baseline)
    VALUES(p_artist_id,st,en,nullif(left(ev->>'location',500),''),'Evento original: '||left(coalesce(ev->>'title','Sem título'),500),
      'confirmed','reserved',p_work_position,0,p_user_id,p_user_id,p_user_id,p_user_id,'google',p_calendar_id,'local',all_day,ev->>'key',ev->>'id',jsonb_build_object('starts_at',st,'ends_at',en,'venue',nullif(left(ev->>'location',500),''),'all_day',all_day,'title',left(coalesce(ev->>'title','Sem título'),500)))
    ON CONFLICT (owner_id,technical_cloud_event_key) WHERE technical_cloud_event_key IS NOT NULL DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT;
    IF n=1 THEN n_inserted:=n_inserted+1; ELSE n_duplicate:=n_duplicate+1; END IF;
  END LOOP;
  RETURN jsonb_build_object('imported',n_inserted,'duplicates',n_duplicate,'conflicts',n_conflict);
END $$;
REVOKE ALL ON FUNCTION public.technical_import_google_dates(uuid,uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technical_import_google_dates(uuid,uuid,text,text,jsonb) TO service_role;
