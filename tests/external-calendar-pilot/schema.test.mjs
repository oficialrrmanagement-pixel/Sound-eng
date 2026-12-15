import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {PGlite} from '@electric-sql/pglite';
const sql=readFileSync(new URL('./schema.sql',import.meta.url),'utf8');
test('transactional pilot: isolated account, duplicate prevention, source changes, protected booking, missing review and access checks',async()=>{
 const db=new PGlite();try{
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
 CREATE TABLE profiles(id uuid PRIMARY KEY,active boolean,role text);
 CREATE TABLE artists(id uuid PRIMARY KEY,name text,principal_technician_id uuid,created_by uuid);
 CREATE TABLE calendar_connections(user_id uuid,provider text,sync_enabled boolean);
 CREATE TABLE concerts(id uuid DEFAULT gen_random_uuid() PRIMARY KEY,artist_id uuid,starts_at timestamptz,ends_at timestamptz,venue text,notes text,status text,booking_status text,work_position text,fee_override numeric,created_by uuid,owner_id uuid,principal_technician_id uuid,technician_id uuid,substitute_technician_id uuid,calendar_source text,source_calendar_id text,sync_status text,device_calendar_all_day boolean,technical_cloud_event_key text,technical_cloud_event_id text,technical_cloud_baseline jsonb,technical_cloud_notice text,concert_type text,closed boolean,receipt_issued boolean,amount_received numeric,CONSTRAINT concerts_calendar_source_check CHECK(calendar_source IN ('app','google')));
 CREATE UNIQUE INDEX uq ON concerts(owner_id,technical_cloud_event_key) WHERE technical_cloud_event_key IS NOT NULL;
 CREATE FUNCTION technical_calendar_concert_type(text,text) RETURNS text LANGUAGE sql AS 'SELECT $2';
 `);
 await db.exec(sql);
 const user='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',artist='33333333-3333-4333-8333-333333333333',account='44444444-4444-4444-8444-444444444444';
 await db.query('INSERT INTO auth.users VALUES ($1),($2)',[user,other]);
 await db.query("INSERT INTO profiles VALUES ($1,true,'admin'),($2,true,'technician')",[user,other]);
 await db.query("INSERT INTO artists VALUES($1,'Artista',$2,$2)",[artist,user]);
 await db.query("INSERT INTO technical_external_calendar_accounts(id,user_id,provider,account_key,account_email,credentials_ciphertext) VALUES($1,$2,'icloud','key','test@example.test','encrypted')",[account,user]);
 await assert.rejects(db.query("SELECT technical_external_link($1,$2,$3,'shared','A','Europe/Lisbon','FOH')",[other,account,artist]),/Sem autorização/);
 const id=(await db.query("SELECT technical_external_link($1,$2,$3,'shared','A','Europe/Lisbon','FOH') id",[user,account,artist])).rows[0].id;
 const importEvent={id:'one',key:'a'.repeat(43),title:'Evento',start:'2027-07-03T19:00:00Z',end:'2027-07-03T20:00:00Z',allDay:false,zone:'UTC',location:'Palco'};
 async function apply(events){await db.query('UPDATE technical_external_calendar_links SET next_sync_at=now() WHERE id=$1',[id]);const lease=(await db.query('SELECT * FROM technical_external_claim()')).rows[0].lease_id;return (await db.query("SELECT technical_external_apply($1,$2,'2027-01-01','2028-01-01',$3::jsonb) result",[id,lease,JSON.stringify(events)])).rows[0].result;}
 assert.equal((await apply([importEvent])).imported,1);
 assert.equal((await apply([importEvent])).imported,0);
 assert.equal((await apply([{...importEvent,location:'Outro'}])).updated,1);
 await db.query("UPDATE concerts SET booking_status='confirmed',fee_override=500 WHERE owner_id=$1",[user]);
 assert.equal((await apply([{...importEvent,location:'Terceiro'}])).review,1);
 const current=(await db.query('SELECT * FROM concerts')).rows;assert.equal(current.length,1);assert.equal(current[0].venue,'Outro');assert.equal(Number(current[0].fee_override),500);
 assert.ok((await apply([])).review>=1);assert.equal((await db.query('SELECT count(*)::int n FROM concerts')).rows[0].n,1);
 const access=(await db.query("select has_table_privilege('authenticated','public.technical_external_calendar_accounts','SELECT') as allowed,has_function_privilege('authenticated','public.technical_external_apply(uuid,uuid,timestamptz,timestamptz,jsonb)','EXECUTE') as invoke")).rows[0];assert.deepEqual(access,{allowed:false,invoke:false});
 }finally{await db.close()}
});
