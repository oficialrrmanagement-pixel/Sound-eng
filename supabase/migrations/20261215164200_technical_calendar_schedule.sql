SELECT cron.schedule('team-duck-calendar-inbound','* * * * *',$job$
SELECT net.http_post(
 url:='https://fnuchugrbwvmmtfbpboa.supabase.co/functions/v1/technical-calendar-autosync',
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='technical_calendar_worker_key')),
 body:='{}'::jsonb,timeout_milliseconds:=60000)
WHERE EXISTS (SELECT 1 FROM public.technical_cloud_calendar_links l JOIN public.profiles p ON p.id=l.user_id AND p.active WHERE l.enabled AND l.next_sync_at<=now() AND (l.lease_until IS NULL OR l.lease_until<now()));
$job$);