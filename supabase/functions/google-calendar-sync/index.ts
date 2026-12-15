import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors={
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods':'POST, OPTIONS'
}
const json=(body:any,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}})
const enc=(s:string)=>encodeURIComponent(s)
const api=(token:string,path:string,init:RequestInit={})=>fetch('https://www.googleapis.com/calendar/v3'+path,{...init,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',...(init.headers||{})}})
const iso=(v:any)=>{if(!v)return null;const d=new Date(v);return Number.isNaN(d.getTime())?null:d.toISOString()}
const startOf=(e:any)=>iso(e?.start?.dateTime||(e?.start?.date?e.start.date+'T12:00:00Z':null))
const endOf=(e:any)=>iso(e?.end?.dateTime||(e?.end?.date?e.end.date+'T12:00:00Z':null))
const dayPT=(v:any)=>{
  if(!v)return ''
  const d=new Date(v)
  if(Number.isNaN(d.getTime()))return ''
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Lisbon',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d)
  const o:any={};for(const p of parts)o[p.type]=p.value
  return `${o.year}-${o.month}-${o.day}`
}
const eventBody=(c:any)=>({
  summary:[c?.artists?.name||'Trabalho',c?.city].filter(Boolean).join(' · '),
  location:[c?.venue,c?.city].filter(Boolean).join(', '),
  description:['Team Duck',c?.work_position?`Função: ${c.work_position}`:'',c?.notes||''].filter(Boolean).join('\n'),
  start:{dateTime:c.starts_at},
  end:{dateTime:c.ends_at||new Date(new Date(c.starts_at).getTime()+2*3600000).toISOString()},
  extendedProperties:{private:{teamduck_concert_id:c.id,teamduck_managed:'1'}}
})

async function remoteManaged(token:string,calendarId:string,eventId:string){
  try{const r=await api(token,`/calendars/${enc(calendarId)}/events/${enc(eventId)}`);if(!r.ok)return null;return await r.json()}catch{return null}
}
async function deleteIfManaged(token:string,calendarId:string,eventId:string){
  const ev=await remoteManaged(token,calendarId,eventId)
  if(ev?.extendedProperties?.private?.teamduck_managed==='1')await api(token,`/calendars/${enc(calendarId)}/events/${enc(eventId)}`,{method:'DELETE'})
}
async function findManagedForConcert(token:string,calendarId:string,concertId:string,min:string,max:string){
  const prop=enc(`teamduck_concert_id=${concertId}`)
  const r=await api(token,`/calendars/${enc(calendarId)}/events?singleEvents=true&showDeleted=false&maxResults=20&timeMin=${enc(min)}&timeMax=${enc(max)}&privateExtendedProperty=${prop}`)
  if(!r.ok)return []
  const j=await r.json();return Array.isArray(j.items)?j.items:[]
}

Deno.serve(async(req)=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers:cors})
  try{
    const auth=req.headers.get('Authorization');if(!auth)return json({ok:false,error:'Sessão em falta'},401)
    const url=Deno.env.get('SUPABASE_URL')!,anon=Deno.env.get('SUPABASE_ANON_KEY')!,service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const caller=createClient(url,anon,{global:{headers:{Authorization:auth}}})
    const {data:{user},error:ue}=await caller.auth.getUser();if(ue||!user)return json({ok:false,error:'Sessão inválida'},401)
    const admin=createClient(url,service)
    const {data:account}=await admin.from('profiles').select('active').eq('id',user.id).maybeSingle();if(!account?.active)return json({ok:false,error:'Conta inativa'},403)
    const body=await req.json().catch(()=>({}));const action=String(body?.action||'settings')
    const {data:conn,error:ce}=await admin.from('calendar_connections').select('*').eq('user_id',user.id).eq('provider','google').maybeSingle();if(ce)throw ce
    if(!conn?.access_token)return json({ok:false,error:'Google Calendar não está ligado',reconnect_required:true},400)
    const token=String(conn.access_token)
    const expires=conn.token_expires_at?new Date(conn.token_expires_at).getTime():0
    if(expires&&expires<Date.now()+30000)return json({ok:false,error:'A autorização Google precisa de ser renovada.',reconnect_required:true},401)

    if(action==='settings'){
      const {data:mappings}=await admin.from('google_calendar_artist_mappings').select('artist_id,calendar_id,calendar_name,enabled,sync_direction').eq('user_id',user.id).eq('enabled',true)
      return json({ok:true,general_calendar_id:conn.calendar_id||'primary',mappings:mappings||[]})
    }
    if(action==='list_calendars'){
      const r=await api(token,'/users/me/calendarList?minAccessRole=reader&showHidden=false&maxResults=250');const t=await r.text()
      if(!r.ok){if(r.status===401||r.status===403)return json({ok:false,error:'É necessário voltar a autorizar o Google para ler a lista de calendários.',reconnect_required:true,google:t},401);throw new Error('Google Calendar: '+t)}
      const j=JSON.parse(t);const calendars=(j.items||[]).map((c:any)=>({id:c.id,summary:c.summary||c.summaryOverride||c.id,primary:!!c.primary,accessRole:c.accessRole,backgroundColor:c.backgroundColor||null}))
      const {data:mappings}=await admin.from('google_calendar_artist_mappings').select('artist_id,calendar_id,calendar_name,enabled,sync_direction').eq('user_id',user.id).eq('enabled',true)
      return json({ok:true,calendars,general_calendar_id:conn.calendar_id||'primary',mappings:mappings||[]})
    }
    if(action==='set_general'){
      const calendar_id=String(body?.calendar_id||'primary');const {error}=await admin.from('calendar_connections').update({calendar_id,updated_at:new Date().toISOString()}).eq('user_id',user.id).eq('provider','google');if(error)throw error;return json({ok:true})
    }
    if(action==='save_mapping'){
      const artist_id=String(body?.artist_id||''),calendar_id=String(body?.calendar_id||''),calendar_name=String(body?.calendar_name||'')||null
      if(!artist_id)return json({ok:false,error:'Artista em falta'},400);const {data:ownedArtist}=await caller.from('artists').select('id,principal_technician_id,created_by').eq('id',artist_id).maybeSingle();if(!ownedArtist||(ownedArtist.principal_technician_id||ownedArtist.created_by)!==user.id)return json({ok:false,error:'Artista indisponível'},403)
      if(!calendar_id){const {error}=await admin.from('google_calendar_artist_mappings').delete().eq('user_id',user.id).eq('artist_id',artist_id);if(error)throw error;return json({ok:true})}
      const {error}=await admin.from('google_calendar_artist_mappings').upsert({user_id:user.id,artist_id,calendar_id,calendar_name,enabled:true,sync_direction:'both',updated_at:new Date().toISOString()},{onConflict:'user_id,artist_id'});if(error)throw error
      return json({ok:true})
    }
    if(action!=='sync')return json({ok:false,error:'Ação inválida'},400)
    if(!conn?.sync_enabled)return json({ok:false,error:'Sincronização temporariamente pausada.'},409)

    const now=new Date(),min=new Date(now.getTime()-180*86400000).toISOString(),max=new Date(now.getTime()+1095*86400000).toISOString()
    const {data:mappings}=await admin.from('google_calendar_artist_mappings').select('artist_id,calendar_id,calendar_name,sync_direction').eq('user_id',user.id).eq('enabled',true)
    const byArtist=new Map((mappings||[]).map((m:any)=>[String(m.artist_id),m]))
    const {data:profile}=await admin.from('profiles').select('role').eq('id',user.id).maybeSingle()
    const {data:rows,error:re}=await caller.from('concerts').select('id,artist_id,starts_at,ends_at,venue,city,notes,work_position,owner_id,technician_id,principal_technician_id,substitute_technician_id,updated_at,google_updated_at,sync_status,calendar_source,created_at,artists(name,principal_technician_id)').gte('starts_at',min).lte('starts_at',max);if(re)throw re
    const relevant=(rows||[]).filter((c:any)=>(c.owner_id||c.principal_technician_id)===user.id)
    const canonicalByDay=new Map<string,any>()
    for(const c of relevant){const k=`${c.artist_id}|${dayPT(c.starts_at)}`;const prev=canonicalByDay.get(k);if(!prev||((prev.calendar_source==='google')&&(c.calendar_source!=='google')))canonicalByDay.set(k,c)}
    const canonical=[...canonicalByDay.values()]
    const {data:links}=await admin.from('google_calendar_event_links').select('*').eq('user_id',user.id)
    const linkByConcert=new Map((links||[]).map((l:any)=>[String(l.concert_id),l]))
    let pushed=0,created=0,updated=0,imported=0,pulled=0,inbox=0,merged=0,remoteDuplicatesRemoved=0

    for(const c of canonical){
      const mapping:any=byArtist.get(String(c.artist_id));if(mapping?.sync_direction==='from_google')continue
      const calendarId=mapping?.calendar_id||conn.calendar_id||'primary';let current:any=linkByConcert.get(String(c.id))
      const matches=await findManagedForConcert(token,calendarId,c.id,min,max)
      if(matches.length){
        const keep=matches[0]
        for(const extra of matches.slice(1)){await api(token,`/calendars/${enc(calendarId)}/events/${enc(extra.id)}`,{method:'DELETE'});remoteDuplicatesRemoved++}
        current={...(current||{}),calendar_id:calendarId,google_event_id:keep.id,google_updated_at:keep.updated||current?.google_updated_at}
      }
      const gu=current?.google_updated_at?new Date(current.google_updated_at).getTime():0,lu=c.updated_at?new Date(c.updated_at).getTime():0
      if(current&&current.calendar_id===calendarId&&gu&&lu<=gu)continue
      let r:Response
      if(current&&current.calendar_id===calendarId&&current.google_event_id){r=await api(token,`/calendars/${enc(calendarId)}/events/${enc(current.google_event_id)}`,{method:'PATCH',body:JSON.stringify(eventBody(c))})}
      else{r=await api(token,`/calendars/${enc(calendarId)}/events`,{method:'POST',body:JSON.stringify(eventBody(c))})}
      const tx=await r.text();if(!r.ok)continue
      const gj=JSON.parse(tx),stamp=gj.updated||new Date().toISOString()
      if(current&&current.calendar_id!==calendarId&&current.google_event_id)await deleteIfManaged(token,current.calendar_id,current.google_event_id)
      await admin.from('google_calendar_event_links').delete().eq('user_id',user.id).eq('concert_id',c.id)
      const {error:le}=await admin.from('google_calendar_event_links').insert({user_id:user.id,concert_id:c.id,calendar_id:calendarId,google_event_id:gj.id,google_updated_at:stamp,last_pushed_at:new Date().toISOString(),updated_at:new Date().toISOString()})
      if(!le){await caller.from('concerts').update({google_event_id:gj.id,source_calendar_id:calendarId,google_updated_at:stamp,sync_status:'synced'}).eq('id',c.id);pushed++;if(current)updated++;else created++}
    }

    for(const m of (mappings||[])){
      if((m as any).sync_direction==='to_google')continue
      const calendarId=(m as any).calendar_id
      const r=await api(token,`/calendars/${enc(calendarId)}/events?singleEvents=true&showDeleted=false&maxResults=2500&timeMin=${enc(min)}&timeMax=${enc(max)}&orderBy=startTime`);const tx=await r.text();if(!r.ok)continue
      const j=JSON.parse(tx);const {data:artist}=await caller.from('artists').select('id,name,principal_technician_id').eq('id',(m as any).artist_id).maybeSingle();if(!artist||artist.principal_technician_id!==user.id)continue
      const seenDays=new Set<string>()
      for(const ev of (j.items||[])){
        if(ev.status==='cancelled')continue
        const s=startOf(ev);if(!s)continue
        const dkey=dayPT(s)
        const embedded=ev.extendedProperties?.private?.teamduck_concert_id||null
        const {data:link}=await admin.from('google_calendar_event_links').select('*').eq('user_id',user.id).eq('calendar_id',calendarId).eq('google_event_id',ev.id).maybeSingle()
        let concertId=link?.concert_id||embedded;if(concertId){const {data:owned}=await caller.from('concerts').select('id,owner_id,principal_technician_id').eq('id',concertId).maybeSingle();if(!owned||(owned.owner_id||owned.principal_technician_id)!==user.id)continue}
        if(!concertId&&seenDays.has(dkey)){merged++;continue}
        seenDays.add(dkey)
        const e=endOf(ev),stamp=ev.updated||null
        if(!concertId){
          const sMs=new Date(s).getTime();const qMin=new Date(sMs-36*3600000).toISOString(),qMax=new Date(sMs+36*3600000).toISOString()
          const {data:cands}=await caller.from('concerts').select('id,artist_id,starts_at,ends_at,venue,city,notes,work_position,calendar_source,updated_at,google_updated_at,artists(name)').eq('artist_id',artist.id).gte('starts_at',qMin).lte('starts_at',qMax)
          const same=(cands||[]).filter((x:any)=>dayPT(x.starts_at)===dkey).sort((a:any,b:any)=>(a.calendar_source==='google'?1:0)-(b.calendar_source==='google'?1:0))
          if(same.length){
            const c=same[0];concertId=c.id;merged++
            const {data:oldLink}=await admin.from('google_calendar_event_links').select('*').eq('user_id',user.id).eq('concert_id',concertId).maybeSingle()
            if(oldLink&&oldLink.calendar_id!==calendarId&&oldLink.google_event_id)await deleteIfManaged(token,oldLink.calendar_id,oldLink.google_event_id)
            await admin.from('google_calendar_event_links').delete().eq('user_id',user.id).eq('concert_id',concertId)
            await admin.from('google_calendar_event_links').insert({user_id:user.id,concert_id:concertId,calendar_id:calendarId,google_event_id:ev.id,google_updated_at:stamp,last_pulled_at:new Date().toISOString(),updated_at:new Date().toISOString()})
            if(c.calendar_source!=='google'){
              await api(token,`/calendars/${enc(calendarId)}/events/${enc(ev.id)}`,{method:'PATCH',body:JSON.stringify(eventBody(c))})
              await caller.from('concerts').update({google_event_id:ev.id,source_calendar_id:calendarId,google_updated_at:stamp,sync_status:'synced'}).eq('id',concertId)
            }else{
              await caller.from('concerts').update({starts_at:s,ends_at:e,venue:ev.location||ev.summary||c.venue||null,notes:ev.description||c.notes||null,calendar_source:'google',source_calendar_id:calendarId,google_event_id:ev.id,google_updated_at:stamp,sync_status:'synced',updated_at:new Date().toISOString()}).eq('id',concertId);pulled++
            }
            continue
          }
        }
        if(concertId){
          const {data:concert}=await caller.from('concerts').select('updated_at,google_updated_at,calendar_source').eq('id',concertId).maybeSingle();const old=concert?.google_updated_at?new Date(concert.google_updated_at).getTime():0,remote=stamp?new Date(stamp).getTime():0
          if(concert&&remote>old&&concert.calendar_source==='google'){await caller.from('concerts').update({starts_at:s,ends_at:e,venue:ev.location||ev.summary||null,notes:ev.description||null,calendar_source:'google',source_calendar_id:calendarId,google_event_id:ev.id,google_updated_at:stamp,sync_status:'synced',updated_at:new Date().toISOString()}).eq('id',concertId);pulled++}
          await admin.from('google_calendar_event_links').upsert({user_id:user.id,concert_id:concertId,calendar_id:calendarId,google_event_id:ev.id,google_updated_at:stamp,last_pulled_at:new Date().toISOString(),updated_at:new Date().toISOString()},{onConflict:'user_id,concert_id'})
        }else{
          const principal=user.id
          const {data:nc,error:ie}=await caller.from('concerts').insert({artist_id:artist.id,starts_at:s,ends_at:e,venue:ev.location||ev.summary||null,notes:ev.description||null,created_by:user.id,owner_id:user.id,principal_technician_id:principal,calendar_source:'google',source_calendar_id:calendarId,google_event_id:ev.id,google_updated_at:stamp,sync_status:'synced'}).select('id').single()
          if(!ie&&nc){await admin.from('google_calendar_event_links').insert({user_id:user.id,concert_id:nc.id,calendar_id:calendarId,google_event_id:ev.id,google_updated_at:stamp,last_pulled_at:new Date().toISOString()});imported++}
        }
      }
    }

    const general=conn.calendar_id||'primary'
    if(general&&!(mappings||[]).some((m:any)=>m.calendar_id===general)){
      const r=await api(token,`/calendars/${enc(general)}/events?singleEvents=true&showDeleted=false&maxResults=500&timeMin=${enc(min)}&timeMax=${enc(max)}&orderBy=startTime`)
      if(r.ok){const j=await r.json();for(const ev of (j.items||[])){if(ev.status==='cancelled'||ev.extendedProperties?.private?.teamduck_managed==='1')continue;const s=startOf(ev);if(!s)continue;await admin.from('google_calendar_inbox').upsert({user_id:user.id,calendar_id:general,google_event_id:ev.id,calendar_name:'Geral',summary:ev.summary||null,starts_at:s,ends_at:endOf(ev),location:ev.location||null,description:ev.description||null,google_updated_at:ev.updated||null,updated_at:new Date().toISOString()},{onConflict:'user_id,calendar_id,google_event_id'});inbox++}}
    }
    await admin.from('calendar_connections').update({last_synced_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('user_id',user.id).eq('provider','google')
    return json({ok:true,pushed,created,updated,imported,pulled,inbox,merged,remote_duplicates_removed:remoteDuplicatesRemoved})
  }catch(e){return json({ok:false,error:(e as any)?.message||String(e)},400)}
})