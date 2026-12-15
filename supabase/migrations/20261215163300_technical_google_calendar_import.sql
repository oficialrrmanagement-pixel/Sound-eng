ALTER TABLE public.concerts ADD COLUMN IF NOT EXISTS technical_cloud_event_key text;
ALTER TABLE public.concerts ADD COLUMN IF NOT EXISTS technical_cloud_event_id text;
CREATE UNIQUE INDEX IF NOT EXISTS concerts_cloud_import_owner_event_uidx
  ON public.concerts(owner_id,technical_cloud_event_key)
  WHERE technical_cloud_event_key IS NOT NULL;

-- Only the new read-only calendar import skips the normal new-work notification.
CREATE OR REPLACE FUNCTION public.notify_team_duck_new_concert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions' AS $$
DECLARE secret text;
BEGIN
  IF NEW.owner_id IS NULL OR NEW.technical_cloud_event_key IS NOT NULL THEN RETURN NEW; END IF;
  SELECT value INTO secret FROM public.app_secrets WHERE key='push_dispatch_secret';
  PERFORM net.http_post(
    url := 'https://fnuchugrbwvmmtfbpboa.supabase.co/functions/v1/push-new-date',
    headers := jsonb_build_object('Content-Type','application/json','x-teamduck-secret',secret),
    body := jsonb_build_object('concert_id',NEW.id)
  );
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.technical_import_google_dates(
  p_user_id uuid, p_artist_id uuid, p_calendar_id text, p_work_position text, p_events jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public','pg_temp' AS $$
DECLARE
  ev jsonb; st timestamptz; en timestamptz; tz text; all_day boolean;
  n_inserted integer := 0; n_duplicate integer := 0; n_conflict integer := 0; n integer;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=p_user_id AND active AND role='admin')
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
      device_calendar_all_day,technical_cloud_event_key,technical_cloud_event_id)
    VALUES(p_artist_id,st,en,nullif(left(ev->>'location',500),''),'Evento original: '||left(coalesce(ev->>'title','Sem título'),500),
      'confirmed','reserved',p_work_position,0,p_user_id,p_user_id,p_user_id,p_user_id,'google',p_calendar_id,'local',all_day,ev->>'key',ev->>'id')
    ON CONFLICT (owner_id,technical_cloud_event_key) WHERE technical_cloud_event_key IS NOT NULL DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT;
    IF n=1 THEN n_inserted:=n_inserted+1; ELSE n_duplicate:=n_duplicate+1; END IF;
  END LOOP;
  RETURN jsonb_build_object('imported',n_inserted,'duplicates',n_duplicate,'conflicts',n_conflict);
END $$;
REVOKE ALL ON FUNCTION public.technical_import_google_dates(uuid,uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technical_import_google_dates(uuid,uuid,text,text,jsonb) TO service_role;
