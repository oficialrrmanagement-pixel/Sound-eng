CREATE OR REPLACE FUNCTION public.technical_external_link(p_user uuid,p_account uuid,p_artist uuid,p_calendar text,p_name text,p_zone text,p_position text)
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
