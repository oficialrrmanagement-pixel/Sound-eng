const pointTeleSessions = (() => {
  const {t}=pointTeleI18n;
  const key = 'teamduck-point-tele-sessions-v1';
  const legacy = 'teamduck-point-tele-v1';
  const nameLimit = 100;
  const name = value => String(value ?? '').trim().slice(0,nameLimit);
  function validateSongs(songs) {
    if (!Array.isArray(songs) || !songs.length) throw Error(t('A sessão não contém um alinhamento válido.'));
    let lastDepth = -1;
    return songs.map(song => {
      if (!song || typeof song.title !== 'string' || typeof song.lyrics !== 'string') throw Error(t('Há um ponto inválido no alinhamento.'));
      const depth = song.depth ?? 0;
      if (!Number.isSafeInteger(depth) || depth < 0 || depth > lastDepth + 1) throw Error(t('A hierarquia do alinhamento é inválida.'));
      lastDepth = depth;
      return {title:song.title,lyrics:song.lyrics,depth,
        mode:['manual','auto','marks','ltc'].includes(song.mode) ? song.mode : 'manual',
        duration:Number.isFinite(song.duration) && song.duration>0 ? song.duration : 180,
        size:Number.isFinite(song.size) ? Math.min(9,Math.max(3,song.size)) : 5,
        ltcStart:typeof song.ltcStart==='string' ? song.ltcStart : ''};
    });
  }
  function entry(title,songs) {
    return {id:crypto.randomUUID(),name:name(title),songs:validateSongs(songs)};
  }
  function read(storage, defaults) {
    try {
      const library = JSON.parse(storage.getItem(key));
      if (library?.version === 1 && Array.isArray(library.sessions) &&
          library.sessions.some(item=>item.id===library.activeId)) {
        return {...library,sessions:library.sessions.map(item=>({...item,songs:validateSongs(item.songs)}))};
      }
    } catch {}
    let previous;
    try {
      const saved = JSON.parse(storage.getItem(legacy));
      if (Array.isArray(saved) && saved.length) previous = validateSongs(saved);
    } catch {}
    const first = entry(previous ? 'Alinhamento anterior' : 'Sessão de exemplo',previous ?? defaults);
    return {version:1,activeId:first.id,sessions:[first]};
  }
  function write(storage,library) {
    storage.setItem(key,JSON.stringify(library));
  }
  function importSession(content) {
    const data=JSON.parse(content);
    if(data?.format!=='teamduck-point-tele-session' || data.version!==1 || !name(data.name)) {
      throw Error(t('O ficheiro não é uma sessão do Point Tele.'));
    }
    return entry(data.name,data.songs);
  }
  function exportSession(session) {
    return JSON.stringify({format:'teamduck-point-tele-session',version:1,name:session.name,songs:session.songs},null,2);
  }
  return {read,write,name,entry,importSession,exportSession};
})();
