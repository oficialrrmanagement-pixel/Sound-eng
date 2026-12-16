do $test$
declare u uuid; other_u uuid; a uuid; b uuid; acc uuid; l uuid; eacc uuid; el uuid; src text:='test-reset-'||gen_random_uuid(); c1 uuid; c2 uuid; c3 uuid; c4 uuid; c5 uuid; c6 uuid; r jsonb; q jsonb;
begin
 select id into u from profiles where active and role='admin' limit 1;
 select id into other_u from profiles where active and id<>u limit 1;
 if u is null or other_u is null then raise exception 'test actors missing'; end if;
 begin
 insert into artists(name,created_by,principal_technician_id) values ('TEST RESET '||src,u,u) returning id into a;
 insert into artists(name,created_by,principal_technician_id) values ('TEST OTHER '||src,other_u,other_u) returning id into b;
 insert into technical_cloud_accounts(user_id,provider,account_key,account_email,credentials_ciphertext) values(u,'google',src,'reset-test@example.invalid','synthetic') returning id into acc;
 insert into technical_cloud_calendar_links(user_id,account_id,artist_id,calendar_id,calendar_name,timezone,work_position,lease_id,lease_until)
 values(u,acc,a,src,'TEST RESET','Europe/Lisbon','FOH',gen_random_uuid(),now()+interval '10 minutes') returning id into l;
 insert into concerts(artist_id,starts_at,owner_id,created_by,principal_technician_id,calendar_source,source_calendar_id,technical_cloud_event_key,technical_cloud_event_id,booking_status) values
 (a,now()+interval '111 days',u,u,u,'google',src,repeat('a',32)||left(md5(src),11),'test1','reserved') returning id into c1;
 insert into concerts(artist_id,starts_at,owner_id,created_by,principal_technician_id,calendar_source,source_calendar_id,booking_status) values
 (a,now()+interval '112 days',u,u,u,'app',src,'reserved') returning id into c2;
 insert into concerts(artist_id,starts_at,owner_id,created_by,principal_technician_id,calendar_source,source_calendar_id,technical_cloud_event_key,technical_cloud_event_id,booking_status,fee_override) values
 (a,now()+interval '113 days',u,u,u,'google',src,repeat('b',32)||left(md5(src),11),'test3','reserved',50) returning id into c3;
 insert into concerts(artist_id,starts_at,owner_id,created_by,principal_technician_id,calendar_source,source_calendar_id,technical_cloud_event_key,technical_cloud_event_id,booking_status) values
 (b,now()+interval '114 days',other_u,other_u,other_u,'google',src,repeat('c',32)||left(md5(src),11),'test4','reserved') returning id into c4;
 insert into concerts(artist_id,starts_at,owner_id,created_by,principal_technician_id,calendar_source,source_calendar_id,google_event_id,booking_status) values
 (a,now()+interval '115 days',u,u,u,'google',src,'legacy-'||src,'reserved') returning id into c5;
 insert into google_calendar_event_links(user_id,concert_id,calendar_id,google_event_id,last_pulled_at) values(u,c5,src,'legacy-'||src,now());
 select x into q from jsonb_array_elements(technical_calendar_reset_list(u)) x where x->>'source_id'=src;
 if (q->>'removable_count')::int is distinct from 2 or (q->>'protected_count')::int is distinct from 1 then raise exception 'Incorrect list %',q;end if;
 if exists(select 1 from jsonb_array_elements(technical_calendar_reset_list(other_u)) x where x->>'artist_id'=a::text) then raise exception 'ownership leak';end if;
 begin
 perform technical_calendar_reset(u,a,'google',src,1,1,l);
 raise exception 'Stale count accepted';
 exception when raise_exception then if sqlerrm<>'RESET_CHANGED' then raise;end if; end;
 begin
 perform technical_calendar_reset(other_u,a,'google',src,2,1,l);
 raise exception 'Wrong owner accepted';
 exception when raise_exception then if sqlerrm<>'RESET_INVALID' then raise;end if; end;
 r:=technical_calendar_reset(u,a,'google',src,2,1,l);
 if (r->>'removed')::int<>2 or (r->>'kept')::int<>1 or exists(select 1 from concerts where id in(c1,c5)) or (select count(*) from concerts where id in(c2,c3,c4))<>3 or exists(select 1 from technical_cloud_calendar_links where id=l) then raise exception 'reset failed %',r;end if;
 insert into technical_external_calendar_accounts(user_id,provider,account_key,account_email,credentials_ciphertext) values(u,'icloud',src,'reset-test@example.invalid','synthetic') returning id into eacc;
 insert into technical_external_calendar_links(user_id,account_id,artist_id,calendar_id,calendar_name,work_position) values(u,eacc,a,src,'TEST ICLOUD','FOH') returning id into el;
 insert into concerts(artist_id,starts_at,owner_id,created_by,principal_technician_id,calendar_source,source_calendar_id,technical_cloud_event_key,technical_cloud_event_id,booking_status) values
 (a,now()+interval '116 days',u,u,u,'icloud','external:'||el::text,repeat('e',32)||left(md5(src),11),'test6','reserved') returning id into c6;
 r:=technical_calendar_reset(u,a,'icloud','external:'||el::text,1,0,el);
 if (r->>'removed')::int<>1 or exists(select 1 from concerts where id=c6) or exists(select 1 from technical_external_calendar_links where id=el) or not exists(select 1 from technical_external_calendar_accounts where id=eacc) then raise exception 'external reset failed %',r;end if;
 raise sqlstate 'P1234' using message='rollback successful fixtures';
 exception when sqlstate 'P1234' then null;
 end;
end $test$;
