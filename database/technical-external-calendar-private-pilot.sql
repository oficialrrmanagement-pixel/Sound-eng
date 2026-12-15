-- Additive, service-only pilot for external calendar providers.
-- Google tables, endpoints and job are unchanged.
CREATE TABLE public.technical_external_calendar_accounts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 provider text NOT NULL CHECK(provider IN ('icloud','outlook')),
 account_key text NOT NULL, account_email text NOT NULL,
 credentials_ciphertext text, updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,provider,account_key)
);
CREATE TABLE public.technical_external_calendar_links(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 account_id uuid NOT NULL REFERENCES public.technical_external_calendar_accounts(id) ON DELETE CASCADE,
 artist_id uuid NOT NULL REFERENCES public.artists(id) ON DELETE CASCADE,
 calendar_id text NOT NULL CHECK(length(calendar_id) BETWEEN 1 AND 800),
 calendar_name text NOT NULL CHECK(length(calendar_name) BETWEEN 1 AND 300),
 timezone text NOT NULL DEFAULT 'Europe/Lisbon',
 work_position text NOT NULL CHECK(work_position IN ('FOH','ROH','FOH + ROH')),
 enabled boolean NOT NULL DEFAULT true, next_sync_at timestamptz NOT NULL DEFAULT now(),
 last_synced_at timestamptz, last_error text,lease_id uuid,lease_until timestamptz,
 imported_count integer NOT NULL DEFAULT 0,updated_count integer NOT NULL DEFAULT 0,
 review_count integer NOT NULL DEFAULT 0,
 UNIQUE(account_id,calendar_id)
);
CREATE TABLE public.technical_external_calendar_reviews(
 link_id uuid NOT NULL REFERENCES public.technical_external_calendar_links(id) ON DELETE CASCADE,
 event_key text NOT NULL, event_title text, event_start text, reason text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(link_id,event_key)
);
CREATE TABLE public.technical_external_oauth_pending(
 state_hash text PRIMARY KEY, poll_hash text UNIQUE NOT NULL, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 verifier text NOT NULL,status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','ready','failed')),
 expires_at timestamptz NOT NULL, account_key text,account_email text, sealed_credentials text
);
ALTER TABLE public.technical_external_calendar_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technical_external_calendar_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technical_external_calendar_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.technical_external_oauth_pending ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.technical_external_calendar_accounts,public.technical_external_calendar_links,public.technical_external_calendar_reviews,public.technical_external_oauth_pending FROM public,anon,authenticated;
GRANT ALL ON public.technical_external_calendar_accounts,public.technical_external_calendar_links,public.technical_external_calendar_reviews,public.technical_external_oauth_pending TO service_role;
CREATE INDEX technical_external_links_due_idx ON public.technical_external_calendar_links(next_sync_at) WHERE enabled;
-- Keep provider provenance explicit without changing existing values.
ALTER TABLE public.concerts DROP CONSTRAINT concerts_calendar_source_check;
ALTER TABLE public.concerts ADD CONSTRAINT concerts_calendar_source_check CHECK(calendar_source IN ('app','google','icloud','outlook')) NOT VALID;
ALTER TABLE public.concerts VALIDATE CONSTRAINT concerts_calendar_source_check;
CREATE FUNCTION public.technical_external_link(p_user uuid,p_account uuid,p_artist uuid,p_calendar text,p_name text,p_zone text,p_position text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE result uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM profiles WHERE id=p_user AND active AND role='admin')
 OR NOT EXISTS(SELECT 1 FROM artists WHERE id=p_artist AND coalesce(principal_technician_id,created_by)=p_user)
 OR NOT EXISTS(SELECT 1 FROM technical_external_calendar_accounts WHERE id=p_account AND user_id=p_user AND credentials_ciphertext IS NOT NULL)
 THEN RAISE EXCEPTION 'Sem autorização'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=p_zone) THEN RAISE EXCEPTION 'Fuso horário inválido'; END IF;
 INSERT INTO technical_external_calendar_links(user_id,account_id,artist_id,calendar_id,calendar_name,timezone,work_position)
 VALUES(p_user,p_account,p_artist,p_calendar,left(p_name,300),p_zone,p_position)
 ON CONFLICT(account_id,calendar_id) DO UPDATE SET enabled=true,next_sync_at=now(),last_error=null
 WHERE technical_external_calendar_links.user_id=excluded.user_id AND technical_external_calendar_links.artist_id=excluded.artist_id
 RETURNING id INTO result;
 IF result IS NULL THEN RAISE EXCEPTION 'Calendário já associado a outro artista'; END IF;
 -- Do not modify the technician's other calendar settings.
 IF EXISTS(SELECT 1 FROM calendar_connections WHERE user_id=p_user AND provider='google' AND sync_enabled) THEN RAISE EXCEPTION 'Desativa a escrita Google antiga antes de iniciar a validação privada'; END IF;
 RETURN result;
END $$;
CREATE FUNCTION public.technical_external_claim()
RETURNS SETOF public.technical_external_calendar_links LANGUAGE sql SECURITY INVOKER SET search_path=public,pg_temp AS $$
 WITH due AS (
 SELECT l.id FROM technical_external_calendar_links l
 JOIN profiles p ON p.id=l.user_id AND p.active AND p.role='admin'
 JOIN artists a ON a.id=l.artist_id AND coalesce(a.principal_technician_id,a.created_by)=l.user_id
 JOIN technical_external_calendar_accounts c ON c.id=l.account_id AND c.user_id=l.user_id AND c.credentials_ciphertext IS NOT NULL
 WHERE l.enabled AND l.next_sync_at<=now() AND (l.lease_until IS NULL OR l.lease_until<now())
 ORDER BY l.next_sync_at LIMIT 2 FOR UPDATE OF l SKIP LOCKED)
 UPDATE technical_external_calendar_links l SET lease_id=gen_random_uuid(),lease_until=now()+interval '3 minutes' FROM due WHERE l.id=due.id RETURNING l.*;
$$;
CREATE FUNCTION public.technical_external_apply(p_id uuid,p_lease uuid,p_start timestamptz,p_end timestamptz,p_events jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE l technical_external_calendar_links%ROWTYPE; prov text; e jsonb; c concerts%ROWTYPE; st timestamptz; en timestamptz; tz text; all_day boolean; venue_new text; baseline jsonb; actual jsonb; src text; inserted integer:=0; updated integer:=0; reviews integer:=0; keys text[]:=ARRAY[]::text[]; k text; reason text; title text; n integer;
BEGIN
 SELECT * INTO l FROM technical_external_calendar_links WHERE id=p_id AND lease_id=p_lease AND enabled AND lease_until>now() FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM profiles WHERE id=l.user_id AND active AND role='admin')
 OR NOT EXISTS(SELECT 1 FROM artists WHERE id=l.artist_id AND coalesce(principal_technician_id,created_by)=l.user_id) THEN RAISE EXCEPTION 'Ligação inativa'; END IF;
 SELECT provider INTO prov FROM technical_external_calendar_accounts WHERE id=l.account_id AND user_id=l.user_id AND credentials_ciphertext IS NOT NULL FOR SHARE;
 IF prov IS NULL THEN RAISE EXCEPTION 'Conta inativa'; END IF;
 IF jsonb_typeof(p_events)<>'array' OR jsonb_array_length(p_events)>2000 OR p_start IS NULL OR p_end IS NULL OR p_end<=p_start OR p_end-p_start>interval '400 days' THEN RAISE EXCEPTION 'Consulta incompleta ou inválida'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('technical-calendar-import:'||l.user_id::text,0));
 src:='external:'||l.id::text;
 FOR e IN SELECT value FROM jsonb_array_elements(p_events) LOOP
  k:=e->>'key'; IF coalesce(k,'') !~ '^[A-Za-z0-9_-]{43}$' OR coalesce(length(e->>'id'),0) NOT BETWEEN 1 AND 1024 OR k=ANY(keys) THEN RAISE EXCEPTION 'Evento inválido ou duplicado'; END IF;
  keys:=array_append(keys,k); reason:=NULL; title:=left(coalesce(e->>'title','Sem título'),500);
  SELECT * INTO c FROM concerts WHERE owner_id=l.user_id AND artist_id=l.artist_id AND source_calendar_id=src AND technical_cloud_event_key=k FOR UPDATE;
  IF coalesce((e->>'cancelled')::boolean,false) THEN
    IF c.id IS NOT NULL THEN UPDATE concerts SET technical_cloud_notice='O calendário original removeu ou cancelou esta data. Revê o trabalho.' WHERE id=c.id AND owner_id=l.user_id AND technical_cloud_notice IS DISTINCT FROM 'O calendário original removeu ou cancelou esta data. Revê o trabalho.'; END IF;
    DELETE FROM technical_external_calendar_reviews WHERE link_id=l.id AND event_key=k;
    CONTINUE;
  END IF;
  all_day:=coalesce((e->>'allDay')::boolean,false); tz:=coalesce(nullif(e->>'zone',''),l.timezone);
  IF all_day THEN
    IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=tz) THEN RAISE EXCEPTION 'Fuso horário desconhecido'; END IF;
    st:=(e->>'start')::date::timestamp AT TIME ZONE tz; en:=(nullif(e->>'end',''))::date::timestamp AT TIME ZONE tz;
  ELSE
    IF coalesce(e->>'start','') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' OR (e->>'end' IS NOT NULL AND e->>'end' !~ '(Z|[+-][0-9]{2}:[0-9]{2})$') THEN RAISE EXCEPTION 'Hora sem fuso'; END IF;
    st:=(e->>'start')::timestamptz; en:=(nullif(e->>'end',''))::timestamptz;
  END IF;
  IF st IS NULL THEN RAISE EXCEPTION 'Data inválida'; END IF;
  IF en<=st THEN en:=NULL; END IF;
  venue_new:=nullif(left(e->>'location',500),'');
  baseline:=jsonb_build_object('starts_at',st,'ends_at',en,'venue',venue_new,'all_day',all_day,'title',title);
  IF c.id IS NULL THEN
   IF EXISTS(SELECT 1 FROM concerts x WHERE x.owner_id=l.user_id AND x.artist_id=l.artist_id AND x.status<>'cancelled'
       AND (x.starts_at=st OR ((all_day OR x.device_calendar_all_day) AND (x.starts_at AT TIME ZONE l.timezone)::date=(st AT TIME ZONE l.timezone)::date))) THEN
    reason:='Possível duplicado: verifica o trabalho existente antes de importar.';
   ELSE
    INSERT INTO concerts(artist_id,starts_at,ends_at,venue,notes,status,booking_status,work_position,fee_override,created_by,owner_id,principal_technician_id,technician_id,calendar_source,source_calendar_id,sync_status,device_calendar_all_day,technical_cloud_event_key,technical_cloud_event_id,technical_cloud_baseline,concert_type)
    VALUES(l.artist_id,st,en,venue_new,'Evento original: '||title,'confirmed','reserved',l.work_position,0,l.user_id,l.user_id,l.user_id,l.user_id,prov,src,'local',all_day,k,e->>'id',baseline,technical_calendar_concert_type((SELECT name FROM artists WHERE id=l.artist_id),l.calendar_name))
    ON CONFLICT (owner_id,technical_cloud_event_key) WHERE technical_cloud_event_key IS NOT NULL DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT;inserted:=inserted+n;
   END IF;
  ELSE
   actual:=jsonb_build_object('starts_at',c.starts_at,'ends_at',c.ends_at,'venue',c.venue,'all_day',c.device_calendar_all_day);
   IF c.technical_cloud_baseline=baseline AND actual=baseline-'title' THEN
    IF c.technical_cloud_notice IS NOT NULL THEN UPDATE concerts SET technical_cloud_notice=NULL WHERE id=c.id AND owner_id=l.user_id; END IF;
   ELSIF c.technical_cloud_baseline IS NOT NULL AND actual=c.technical_cloud_baseline-'title'
    AND c.status<>'cancelled' AND NOT coalesce(c.closed,false) AND NOT coalesce(c.receipt_issued,false) AND coalesce(c.amount_received,0)=0
    AND c.booking_status='reserved' AND coalesce(c.fee_override,0)=0 AND c.substitute_technician_id IS NULL THEN
    UPDATE concerts SET starts_at=st,ends_at=en,venue=venue_new,device_calendar_all_day=all_day,
      notes=CASE WHEN notes='Evento original: '||(c.technical_cloud_baseline->>'title') THEN 'Evento original: '||title ELSE notes END,
      technical_cloud_baseline=baseline,technical_cloud_notice=NULL WHERE id=c.id AND owner_id=l.user_id;
    updated:=updated+1;
   ELSE
    reason:='Data original mudou; existem alterações locais, confirmação ou valores protegidos. Revê o trabalho.';
    UPDATE concerts SET technical_cloud_notice=reason WHERE id=c.id AND owner_id=l.user_id AND technical_cloud_notice IS DISTINCT FROM reason;
   END IF;
  END IF;
  IF reason IS NULL THEN DELETE FROM technical_external_calendar_reviews WHERE link_id=l.id AND event_key=k;
  ELSE INSERT INTO technical_external_calendar_reviews(link_id,event_key,event_title,event_start,reason) VALUES(l.id,k,title,e->>'start',reason)
   ON CONFLICT(link_id,event_key) DO UPDATE SET event_title=excluded.event_title,event_start=excluded.event_start,reason=excluded.reason,updated_at=now(); END IF;
 END LOOP;
 -- Missing in a bounded window can mean moved or access changed. No deletion.
 UPDATE concerts SET technical_cloud_notice='Data não encontrada na última consulta ao calendário original. Revê o trabalho.'
 WHERE owner_id=l.user_id AND artist_id=l.artist_id AND source_calendar_id=src AND technical_cloud_event_key IS NOT NULL
 AND NOT (technical_cloud_event_key=ANY(keys)) AND starts_at>=p_start AND starts_at<p_end
 AND technical_cloud_notice IS DISTINCT FROM 'Data não encontrada na última consulta ao calendário original. Revê o trabalho.';
 SELECT count(*) INTO reviews FROM technical_external_calendar_reviews WHERE link_id=l.id;
 reviews:=reviews+(SELECT count(*) FROM concerts WHERE owner_id=l.user_id AND source_calendar_id=src AND technical_cloud_notice IS NOT NULL AND NOT EXISTS(SELECT 1 FROM technical_external_calendar_reviews r WHERE r.link_id=l.id AND r.event_key=concerts.technical_cloud_event_key));
 UPDATE technical_external_calendar_links SET last_synced_at=now(),last_error=NULL,next_sync_at=now()+interval '5 minutes',lease_id=NULL,lease_until=NULL,imported_count=imported_count+inserted,updated_count=updated_count+updated,review_count=reviews WHERE id=l.id;
 RETURN jsonb_build_object('imported',inserted,'updated',updated,'review',reviews);
END $$;
REVOKE ALL ON FUNCTION public.technical_external_link(uuid,uuid,uuid,text,text,text,text),public.technical_external_claim(),public.technical_external_apply(uuid,uuid,timestamptz,timestamptz,jsonb) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technical_external_link(uuid,uuid,uuid,text,text,text,text),public.technical_external_claim(),public.technical_external_apply(uuid,uuid,timestamptz,timestamptz,jsonb) TO service_role;
