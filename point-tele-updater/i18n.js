const pointTeleI18n = (() => {
  const phrases = [
    ['Idioma','Language','Idioma'],['Sessões','Sessions','Sesiones'],['Remoto','Remote','Remoto'],
    ['Atualizar','Update','Actualizar'],['Abrir saída TV','Open stage display','Abrir pantalla de escenario'],
    ['Sessões guardadas','Saved sessions','Sesiones guardadas'],['Abrir sessão','Open session','Abrir sesión'],
    ['Guardar','Save','Guardar'],['Nome da sessão','Session name','Nombre de sesión'],['Ex. AMARA Quartet','E.g. AMARA Quartet','P. ej. AMARA Quartet'],
    ['Nova sessão','New session','Nueva sesión'],['Guardar como','Save as','Guardar como'],
    ['Importar ficheiro','Import file','Importar archivo'],['Exportar sessão','Export session','Exportar sesión'],
    ['Fechar','Close','Cerrar'],['Ligação remota','Remote connection','Conexión remota'],
    ['Abre um dos endereços no Safari do iPad ou no navegador de outro computador ligado à mesma rede.','Open one of the addresses in Safari on the iPad or a browser on another computer on the same network.','Abre una de las direcciones en Safari en el iPad o en el navegador de otro ordenador conectado a la misma red.'],
    ['Ativa esta ligação numa rede de confiança. Os endereços dão acesso até desligares o remoto.','Enable remote access on a trusted network. The links work until you turn remote access off.','Activa el acceso remoto en una red de confianza. Los enlaces funcionan hasta que lo desactives.'],
    ['Remoto desligado.','Remote access is off.','Acceso remoto desactivado.'],['Ligar remoto','Enable remote access','Activar acceso remoto'],
    ['Desligar remoto','Disable remote access','Desactivar acceso remoto'],['Remoto ativo.','Remote access is on.','Acceso remoto activado.'],
    ['Nenhuma ligação IPv4 local encontrada.','No local IPv4 connection found.','No se encontró una conexión IPv4 local.'],
    ['Rede · ','Network · ','Red · '],['Só visão','View only','Solo visualización'],['Operador','Operator','Operador'],
    ['Atualizações','Updates','Actualizaciones'],['Descarregar atualização','Download update','Descargar actualización'],
    ['Reiniciar e aplicar','Restart and apply','Reiniciar y aplicar'],['A verificar novas versões…','Checking for updates…','Buscando actualizaciones…'],
    ['A descarregar atualização…','Downloading update…','Descargando actualización…'],
    ['Atualização pronta.','Update ready.','Actualización lista.'],
    ['{version} disponível.','{version} available.','{version} disponible.'],
    ['A versão {version} está atualizada.','Version {version} is up to date.','La versión {version} está actualizada.'],
    ['O canal de atualizações está indisponível.','The update channel is unavailable.','El canal de actualizaciones no está disponible.'],
    ['Não foi possível descarregar a atualização.','Could not download the update.','No se pudo descargar la actualización.'],
    ['Não foi possível aplicar a atualização.','Could not apply the update.','No se pudo aplicar la actualización.'],
    ['A verificação está disponível na aplicação de computador.','Update checks are available in the desktop app.','La búsqueda de actualizaciones está disponible en la aplicación de escritorio.'],
    ['A aplicação vai reiniciar para aplicar a atualização. Continuar?','The app will restart to apply the update. Continue?','La aplicación se reiniciará para aplicar la actualización. ¿Continuar?'],
    ['Alinhamento','Setlist','Repertorio'],['+ A seguir','+ After','+ Después'],['+ Subponto','+ Sub-cue','+ Subpunto'],
    ['Subir na ordem','Move up','Subir en el orden'],['Descer na ordem','Move down','Bajar en el orden'],
    ['Subir nível','Outdent','Subir nivel'],['Tornar subponto','Indent','Convertir en subpunto'],
    ['Remover','Remove','Eliminar'],['← / → mudam de snapshot. ↑ / ↓ fazem scroll. Espaço inicia ou pausa.','← / → change cues. ↑ / ↓ scroll. Space starts or pauses.','← / → cambian de punto. ↑ / ↓ desplazan el texto. Espacio inicia o pausa.'],
    ['Clica no ponto para o pôr no ar ou em Editar para o preparar.','Select a cue to take it live, or choose Edit to prepare it.','Selecciona un punto para emitirlo o pulsa Editar para prepararlo.'],
    ['Em direto','Live','En directo'],['A seguir','Next','Siguiente'],['A seguir · ','Next · ','Siguiente · '],
    ['Fim do alinhamento','End of setlist','Fin del repertorio'],['← Anterior','← Previous','← Anterior'],
    ['Seguinte →','Next →','Siguiente →'],['Iniciar','Start','Iniciar'],['Pausar','Pause','Pausar'],['Retomar','Resume','Reanudar'],
    ['Voltar ao início','Back to start','Volver al inicio'],['Rolar para cima','Scroll up','Desplazar hacia arriba'],['Rolar para baixo','Scroll down','Desplazar hacia abajo'],
    ['Aviso de palco','Stage alert','Aviso de escenario'],['Mensagem do aviso','Alert message','Mensaje del aviso'],
    ['Ex. Atenção, falta apresentar a banda','E.g. Remember to introduce the band','P. ej. Recuerda presentar a la banda'],
    ['Duração do aviso','Alert duration','Duración del aviso'],['Até retirar','Until cleared','Hasta retirar'],
    ['5 segundos','5 seconds','5 segundos'],['10 segundos','10 seconds','10 segundos'],['20 segundos','20 seconds','20 segundos'],
    ['Enviar aviso','Send alert','Enviar aviso'],['Retirar','Clear','Retirar'],
    ['Sincronização LTC','LTC synchronisation','Sincronización LTC'],['Interface de áudio','Audio interface','Interfaz de audio'],
    ['Entrada predefinida','Default input','Entrada predeterminada'],['Canal','Channel','Canal'],['Cadência','Frame rate','Frecuencia de fotogramas'],
    ['Automática','Automatic','Automática'],['Seleção','Selection','Selección'],['Snapshot selecionado','Selected cue','Punto seleccionado'],
    ['Por intervalo LTC','By LTC range','Por intervalo LTC'],['Ligar entrada LTC','Connect LTC input','Conectar entrada LTC'],
    ['Desligar entrada LTC','Disconnect LTC input','Desconectar entrada LTC'],['Seguir LTC','Follow LTC','Seguir LTC'],
    ['Assumir controlo manual','Switch to manual control','Pasar a control manual'],['Entrada desligada','Input disconnected','Entrada desconectada'],
    ['Sem LTC válido · posição mantida','No valid LTC · holding position','Sin LTC válido · posición mantenida'],
    ['Entrada indisponível · ','Input unavailable · ','Entrada no disponible · '],['Entrada ','Input ','Entrada '],
    ['Editar ponto','Edit cue','Editar punto'],['Editar ponto ','Edit cue ','Editar punto '],['Editar','Edit','Editar'],['Editar ','Edit ','Editar '],
    ['Título','Title','Título'],['Modo','Mode','Modo'],['Automático contínuo','Continuous auto-scroll','Desplazamiento automático continuo'],
    ['Marcas de tempo','Time markers','Marcas de tiempo'],['Duração (segundos)','Duration (seconds)','Duración (segundos)'],
    ['Início LTC','LTC start','Inicio LTC'],['Tamanho da letra','Text size','Tamaño de letra'],
    ['Letra ou texto','Lyrics or text','Letra o texto'],
    ['Em Marcas de tempo, escreve [00:12] antes de uma linha para a trazer para a zona de leitura aos 12 segundos.','In Time markers mode, put [00:12] before a line to move it to the reading area at 12 seconds.','En Marcas de tiempo, escribe [00:12] antes de una línea para llevarla a la zona de lectura a los 12 segundos.'],
    ['Sem título','Untitled','Sin título'],['Novo snapshot','New cue','Nuevo punto'],['Novo subponto','New sub-cue','Nuevo subpunto'],['Novo ponto','New cue','Nuevo punto'],
    ['Primeiro ponto','First cue','Primer punto'],['Remover este ponto e os seus subpontos?','Remove this cue and its sub-cues?','¿Eliminar este punto y sus subpuntos?'],
    ['Não foi possível guardar a sessão neste computador.','Could not save the session on this computer.','No se pudo guardar la sesión en este ordenador.'],
    ['Não foi possível guardar neste computador.','Could not save on this computer.','No se pudo guardar en este ordenador.'],
    ['Trocar de sessão em direto e parar a reprodução atual?','Switch sessions live and stop current playback?','¿Cambiar de sesión en directo y detener la reproducción actual?'],
    ['Sessão aberta.','Session opened.','Sesión abierta.'],['Sessão guardada.','Session saved.','Sesión guardada.'],
    ['Escreve um nome para a sessão.','Enter a session name.','Escribe un nombre para la sesión.'],
    ['O ficheiro de sessão excede 20 MB.','The session file exceeds 20 MB.','El archivo de sesión supera los 20 MB.'],
    ['O ficheiro de sessão é inválido.','The session file is invalid.','El archivo de sesión no es válido.'],
    ['O ficheiro não é uma sessão do Point Tele.','The file is not a Point Tele session.','El archivo no es una sesión de Point Tele.'],
    ['A sessão não contém um alinhamento válido.','The session does not contain a valid setlist.','La sesión no contiene un repertorio válido.'],
    ['Há um ponto inválido no alinhamento.','There is an invalid cue in the setlist.','Hay un punto no válido en el repertorio.'],
    ['A hierarquia do alinhamento é inválida.','The setlist hierarchy is invalid.','La jerarquía del repertorio no es válida.'],
    ['Disponível na aplicação de computador.','Available in the desktop app.','Disponible en la aplicación de escritorio.'],
    ['A saída abre automaticamente no segundo ecrã, se estiver ligado. Duplo clique para alternar o ecrã inteiro.','The stage display opens on the second screen when connected. Double-click to toggle full screen.','La pantalla de escenario se abre en el segundo monitor si está conectado. Haz doble clic para alternar la pantalla completa.'],
    ['Permite janelas pop-up e volta a abrir a saída TV.','Allow pop-ups and reopen the stage display.','Permite las ventanas emergentes y vuelve a abrir la pantalla de escenario.'],
    ['Usa o comando de ecrã inteiro do navegador na janela da TV.','Use your browser’s full-screen control in the stage window.','Usa el control de pantalla completa del navegador en la ventana de escenario.'],
    ['Move a janela para a TV e faz duplo clique para entrar em ecrã inteiro.','Move the window to the TV and double-click to go full screen.','Mueve la ventana a la TV y haz doble clic para usar pantalla completa.'],
    ['A ligar…','Connecting…','Conectando…'],['Abre uma ligação criada na régie.','Open a link created at the control desk.','Abre un enlace creado en el puesto de control.'],
    ['Ligação expirada. Abre o novo endereço da régie.','Link expired. Open the new link from the control desk.','Enlace caducado. Abre el nuevo enlace del puesto de control.'],
    ['Controlo remoto','Remote control','Control remoto'],['Vista remota','Remote view','Vista remota'],
    ['Sem ligação à régie','Disconnected from control desk','Sin conexión al puesto de control'],
    ['Comando não enviado','Command not sent','Comando no enviado'],['◀ Anterior','◀ Previous','◀ Anterior'],
    ['Seguinte ▶','Next ▶','Siguiente ▶'],['Iniciar / Pausar','Start / Pause','Iniciar / Pausar'],
    ['Subir texto','Scroll up','Subir texto'],['Descer texto','Scroll down','Bajar texto'],
    ['Ponto do alinhamento','Setlist cue','Punto del repertorio'],['Pôr no ar','Take live','Emitir'],
    ['Retirar aviso','Clear alert','Retirar aviso']
  ];
  const dictionary = new Map(phrases.map(([pt,en,es])=>[pt,{en,es}]));
  const locales = ['pt-PT','en','es'];
  function getLanguage() {
    try {const value=localStorage.getItem('teamduck-point-tele-language');if(locales.includes(value))return value;}catch{}
    return 'pt-PT';
  }
  let language=getLanguage();
  function t(text,values={}) {
    return (dictionary.get(text)?.[language] ?? text).replace(/\{(\w+)\}/g,(token,key)=>values[key] ?? token);
  }
  function apply(root=document.body) {
    document.documentElement.lang=language;
    root.querySelectorAll('[data-i18n]').forEach(element=>{element.textContent=t(element.dataset.i18n);});
    for(const attr of ['title','placeholder','aria-label']){
      for(const element of root.querySelectorAll('[data-i18n-'+attr+']')){
        element.setAttribute(attr,t(element.getAttribute('data-i18n-'+attr)));
      }
    }
  }
  function setLanguage(value){
    if(!locales.includes(value))return;
    language=value;
    try{localStorage.setItem('teamduck-point-tele-language',value);}catch{}
    apply();
  }
  return {t,apply,setLanguage,get language(){return language;}};
})();
