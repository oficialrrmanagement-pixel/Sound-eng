"""Read-only SHOUT display on a network chosen by the operator."""
from languages import tr
import base64
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import ipaddress
import json
import secrets
import socket
import threading
import tkinter as tk
from tkinter import ttk
import psutil
import segno

NETWORKS = [ipaddress.ip_network(cidr) for cidr in
            ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16")]


def interfaces():
    result = {}
    for name, entries in psutil.net_if_addrs().items():
        for entry in entries:
            if entry.family == socket.AF_INET and any(ipaddress.ip_address(entry.address) in net for net in NETWORKS):
                result[f"{name} · {entry.address}"] = entry.address
    return result


class Viewer(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(4)

    def do_GET(self):
        server = self.server
        if self.headers.get("Host") != server.host or not server.key:
            return self.send_error(403)
        if self.path == "/":
            data = server.page
            mime = "text/html"
        elif self.path == "/state":
            supplied = self.headers.get("X-Shout", "").encode()
            if not secrets.compare_digest(supplied, server.key):
                return self.send_error(403)
            data, etag = server.snapshot
            if self.headers.get("If-None-Match") == etag:
                self.send_response(304)
                self.end_headers()
                return
            mime = "application/json"
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        if self.path == "/state":
            self.send_header("ETag", etag)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)


class Online:
    base = "https://team-duck-audio.vxk8qps786.chatgpt.site/shout-link"

    def __init__(self):
        import hashlib
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
        self.token = secrets.token_hex(32)
        room = hashlib.sha256(self.token.encode()).hexdigest()
        key = AESGCM.generate_key(bit_length=256)
        self.cipher = AESGCM(key)
        self.endpoint = self.base + "/" + room
        self.url = self.base + "#" + room + "." + base64.urlsafe_b64encode(key).decode().rstrip("=")
        self.snapshot = (b'{}', '"0"')
        self.done = threading.Event()
        self.status = tr('A estabelecer ligação…')
        threading.Thread(target=self.upload, daemon=True).start()

    def send(self, body=None):
        import urllib.request
        import ssl
        import certifi
        req = urllib.request.Request(self.endpoint, data=body, method="DELETE" if body is None else "PUT",
            headers={"X-Shout-Write": self.token, "Content-Type": "application/octet-stream"})
        with urllib.request.urlopen(req, timeout=10, context=ssl.create_default_context(cafile=certifi.where())) as response:
            if response.status != 204:
                raise ValueError("Falhou a partilha")

    def upload(self):
        import time
        sent = None
        deadline = time.monotonic() + 8 * 3600
        refresh = 0
        while not self.done.wait(.8) and time.monotonic() < deadline:
            data, revision = self.snapshot
            if data == b'{}' or revision == sent and time.monotonic() < refresh:
                continue
            if len(data) > 130000:
                payload = json.loads(data)
                while len(data) > 130000 and payload["rows"]:
                    payload["rows"].pop(0)
                    data = json.dumps(payload).encode()
            try:
                nonce = secrets.token_bytes(12)
                self.send(nonce + self.cipher.encrypt(nonce, data, None))
                self.status = tr('Internet ativa · Partilha o link apenas com a equipa.')
                sent = revision
                refresh = time.monotonic() + 18
            except Exception:
                self.status = tr('Sem ligação ao servidor. A tentar novamente…')
                self.done.wait(3)
        self.status = tr('Link expirado. Desliga e volta a ativar para criar outro.')
        try:
            self.send()
        except Exception:
            pass


class Remote:
    def __init__(self, mascots=()):
        self.mascots = mascots
        self.server = None
        self.window = None
        self.rows = deque(maxlen=200)
        self.sequence = 0
        self.epoch = 0
        self.metadata = None
        self.revision = 0

    def add(self, clock, index, label, color, text, alert=False):
        self.sequence += 1
        self.rows.append([self.sequence, clock, index, label, color, text, alert])
        self.metadata = None

    def clear(self):
        self.rows.clear()
        self.epoch += 1
        self.metadata = None
        if self.server:
            self.server.snapshot = (b'{}', '"0"')

    def publish(self, channels, running):
        if not self.server:
            return
        names = [[name.get(), color.get(), enabled.get()] for enabled, name, color in channels]
        if self.metadata != (names, running):
            self.metadata = (names, running)
            self.revision += 1
            self.server.snapshot = json.dumps(dict(channels=names, running=running,
                epoch=self.epoch, rev=self.revision, rows=list(self.rows))).encode(), f'"{self.revision}"'

    def start(self, ip):
        server = ThreadingHTTPServer((ip, 0), Viewer)
        artwork = [image for _, image in self.mascots if isinstance(image, str) and image.startswith("iVBOR")]
        server.page = PAGE.replace("const ducks=[]", "const ducks=" + json.dumps(artwork)).encode()
        server.host = f"{ip}:{server.server_port}"
        server.key = secrets.token_urlsafe(24).encode()
        server.snapshot = (b'{}', '"0"')
        self.server = server
        self.metadata = None
        threading.Thread(target=server.serve_forever, kwargs={"poll_interval": .1}, daemon=True).start()
        return "http://" + server.host + "/#" + server.key.decode()

    def stop(self):
        if isinstance(self.server, Online):
            self.server.done.set()
            self.server = None
        if self.server:
            server, self.server = self.server, None
            server.key = b""
            server.snapshot = (b'{}', '"0"')
            server.shutdown()
            server.server_close()

    def show(self, root):
        if self.window and self.window.winfo_exists():
            self.window.lift()
            return
        window = self.window = tk.Toplevel(root)
        window.title("SHOUT Remote")
        frame = ttk.Frame(window, padding=18)
        frame.pack()
        ttk.Label(frame, text="SHOUT Remote · iPad", style="Heading.TLabel").pack()
        ttk.Label(frame, text="Escolhe a rede do iPad. Usa uma rede privada de confiança.\nQuem tiver o link pode ler as últimas 200 mensagens.").pack(pady=10)
        options = interfaces()
        options[tr('Internet · link cifrado (8 horas)')] = "online"
        selector = ttk.Combobox(frame, values=list(options), width=48, state="readonly")
        selector.pack()
        if len(options) > 1:
            selector.current(0)
        qr = ttk.Label(frame)
        qr.pack(pady=8)
        link = tk.StringVar()
        ttk.Entry(frame, textvariable=link, width=58, state="readonly").pack()
        status = ttk.Label(frame, wraplength=430)
        status.pack(pady=8)

        def display(url):
            buffer = io.BytesIO()
            segno.make_qr(url).save(buffer, kind="png", scale=6)
            qr.image = tk.PhotoImage(data=base64.b64encode(buffer.getvalue()).decode())
            qr.configure(image=qr.image)
            link.set(url)
            selector.configure(state="disabled")
            action.configure(text=tr('Desligar Remote'))
            status.configure(text="Lê o QR Code com a câmara do iPad. Podes fechar esta janela.")

        def toggle():
            if self.server:
                self.stop()
                qr.configure(image="")
                link.set("")
                selector.configure(state="readonly")
                action.configure(text=tr('Ativar Remote'))
                status.configure(text=tr('Desligado. O próximo acesso terá um novo código.'))
            elif selector.get() in options:
                try:
                    if options[selector.get()] == "online":
                        self.metadata = None
                        self.server = Online()
                        display(self.server.url)
                    else:
                        display(self.start(options[selector.get()]))
                except Exception as error:
                    self.stop()
                    status.configure(text=str(error))
            else:
                status.configure(text=tr('Liga o computador à rede local e volta a abrir esta janela.'))

        action = ttk.Button(frame, text=tr('Ativar Remote'), command=toggle, style="Accent.TButton")
        action.pack()
        def copy_link():
            if link.get():
                root.clipboard_clear()
                root.clipboard_append(link.get())

        ttk.Button(frame, text=tr('Copiar link'), command=copy_link).pack(pady=5)

        def monitor():
            if isinstance(self.server, Online):
                status.configure(text=self.server.status)
            window.after(1000, monitor)

        monitor()
        if isinstance(self.server, Online):
            display(self.server.url)
        elif self.server:
            display("http://" + self.server.host + "/#" + self.server.key.decode())


PAGE = r"""<!doctype html><html lang="pt-PT"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<title>SHOUT Remote</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#151614;color:#f6f2e9;font:17px -apple-system,system-ui,sans-serif;--size:26px}
header{position:sticky;top:0;background:#22231f;border-bottom:1px solid #49483f;padding:14px 4vw;z-index:1}
nav{display:flex;align-items:center;gap:8px;flex-wrap:wrap}strong{font-size:23px;margin-right:auto}small{color:#edcd92;display:block;font:bold 11px system-ui;letter-spacing:1px}
select,button,input{color:inherit;background:#161714;border:1px solid #554f43;border-radius:8px;padding:11px;font-size:16px}
input{width:100%;margin:8px 0}#status{font-size:15px;color:#99eca9;margin-top:8px}
#filters{max-height:50vh;overflow:auto}#channels{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}
button[aria-pressed=false]{opacity:.47;text-decoration:line-through}main{padding:0 4vw 50px}
article{border-bottom:1px solid #363630;padding:17px 0;font-size:var(--size);overflow-wrap:anywhere}
article b{display:block;font-size:17px;margin-bottom:6px}aside{background:#a52a32;font-weight:700;font-size:clamp(22px,4vw,48px);padding:16px;border-radius:10px;margin-top:12px;max-height:40vh;overflow:auto;animation:flash 1.2s ease infinite}
@keyframes dance{to{transform:translateY(6px) rotate(8deg)}}@keyframes flash{50%{background:#652326}}@media(prefers-reduced-motion:reduce){aside{animation:none}}
</style>
<header><nav><strong><small>TEAM DUCK</small>SHOUT</strong><select id="language" aria-label="Idioma"><option>Português</option><option>English</option><option>Español</option><option>Français</option></select><button id="options">Canais e alertas</button><button id="smaller">A−</button><button id="larger">A+</button><button id="full">Ecrã inteiro</button></nav>
<div id="status">A ligar…</div>
<div hidden id="filters"><div id="channels"></div><button id="all">Todos</button> <button id="none">Nenhum</button>
<p><label>Alertas pessoais<input id="terms" placeholder="FOH, rosas, line check"></label>
<label><input style="width:auto" type="checkbox" checked id="shared"> Receber também os alertas do computador</label></p></div>
<aside hidden role="alert"></aside></header><main></main>
<script>
const ducks=[]
const $=s=>document.querySelector(s), key=location.hash.slice(1), feed=$('main'), banner=$('aside')
let state, last=0, size=26, timer, visible=new Set(Array.from({length:24},(_,i)=>i))
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim()
function matches(text){
 const words=' '+norm(text)+' '
 return $('#terms').value.split(/[,|]/).map(norm).some(t=>t&&words.includes(' '+t+' '))
}
function draw(){
 const follow=window.scrollY+innerHeight>=document.documentElement.scrollHeight-100
 feed.replaceChildren()
 for(const [id,time,i,name,color,text,alarm] of state.rows){
  if(i>=0&&!visible.has(i))continue
  const row=document.createElement('article'),title=document.createElement('b')
  title.style.color=color;title.textContent=time+'   ·   '+name
  row.append(title,document.createTextNode(text));feed.append(row)
  if(id>last&&(matches(text)||alarm&&$('#shared').checked)){
   banner.textContent=name+' · '+text;if(ducks.length){
    const pic=document.createElement('img')
    pic.src='data:image/png;base64,'+ducks[id%ducks.length]
    pic.style.cssText='float:right;width:84px;animation:dance .7s ease infinite alternate'
    banner.prepend(pic)
   }
   banner.hidden=false;clearTimeout(timer)
   timer=setTimeout(()=>banner.hidden=true,5000)
  }
 }
 if(!feed.children.length)feed.textContent=t('A aguardar mensagens dos canais selecionados.')
 last=state.rows.at(-1)?.[0]||last
 if(follow&&!feed.hidden)window.scrollTo(0,document.documentElement.scrollHeight)
}
function filters(){
 const box=$('#channels');box.replaceChildren()
 state.channels.forEach(([name,color,on],i)=>{
  let b=document.createElement('button');b.style.color=color
  b.textContent=(i+1)+' · '+name+(on?' ●':'')
  b.setAttribute('aria-pressed', visible.has(i))
  b.onclick=()=>{visible.has(i)?visible.delete(i):visible.add(i);filters();draw()}
  box.append(b)
 })
}
$('#options').onclick=()=>$('#filters').hidden=!$('#filters').hidden
$('#all').onclick=()=>{if(state){visible=new Set(state.channels.map((_,i)=>i));filters();draw()}}
$('#none').onclick=()=>{visible.clear();if(state){filters();draw()}}
for(const [id,delta] of [['#larger',3],['#smaller',-3]])$(id).onclick=()=>{size=Math.min(60,Math.max(17,size+delta));document.body.style.setProperty('--size',size+'px')}
const page=document.documentElement
if(!page.requestFullscreen&&!page.webkitRequestFullscreen)$('#full').hidden=true
$('#full').onclick=()=>{if(document.fullscreenElement||document.webkitFullscreenElement)(document.exitFullscreen||document.webkitExitFullscreen).call(document);else(page.requestFullscreen||page.webkitRequestFullscreen).call(page)}
async function poll(){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),3500)
 try{
  const res=await fetch('/state',{headers:{'X-Shout':key,'If-None-Match':state?'"'+state.rev+'"':'-'},cache:'no-store',signal:controller.signal})
  if(res.status===304)return
  if(!res.ok)throw Error()
  const next=await res.json()
  if(!next.channels)throw Error()
  $('#status').textContent=next.running?t('● Ligado · Captação ativa'):t('● Ligado · Captação parada')
  $('#status').style.color='#99eca9'
  if(!state||next.rev!==state.rev){
   if(!state)last=next.rows.at(-1)?.[0]||0
   if(state&&next.epoch!==state.epoch)banner.hidden=true
   state=next;filters();draw()
  }
 }catch{
  $('#status').style.color='#ffada2';$('#status').textContent=t('Sem ligação · A tentar novamente. Se o Remote reiniciou, lê o novo código.')
  feed.replaceChildren();banner.hidden=true;state=null
 }finally{clearTimeout(timeout);setTimeout(poll,650)}
}
const wordsUI={"De": ["De", "From", "De", "De"], "Para": ["Para", "To", "Para", "À"], "Todos": ["Todos", "Everyone", "Todos", "Tous"], "Mensagem": ["Mensagem", "Message", "Mensaje", "Message"], "Enviar": ["Enviar", "Send", "Enviar", "Envoyer"], "Idioma": ["Idioma", "Language", "Idioma", "Langue"], "Canais e palavras-chave": ["Canais e palavras-chave", "Channels and keywords", "Canales y palabras clave", "Canaux et mots-clés"], "Ecrã inteiro": ["Ecrã inteiro", "Full screen", "Pantalla completa", "Plein écran"], "A ligar…": ["A ligar…", "Connecting…", "Conectando…", "Connexion…"], "Nenhum": ["Nenhum", "None", "Ninguno", "Aucun"], "Palavras-chave pessoais · separa por vírgulas": ["Palavras-chave pessoais · separa por vírgulas", "Personal keywords · separate with commas", "Palabras clave personales · separa con comas", "Mots-clés personnels · sépare par des virgules"], "Só neste navegador": ["Só neste navegador", "Only in this browser", "Solo en este navegador", "Dans ce navigateur uniquement"], "Receber também os alertas do computador": ["Receber também os alertas do computador", "Also receive alerts from the computer", "Recibir también las alertas del ordenador", "Recevoir aussi les alertes de l’ordinateur"], "O teu nome": ["O teu nome", "Your name", "Tu nombre", "Ton nom"], "Destinatário": ["Destinatário", "Recipient", "Destinatario", "Destinataire"], "Escreve uma mensagem": ["Escreve uma mensagem", "Write a message", "Escribe un mensaje", "Écris un message"], "Visível a todos": ["Visível a todos", "Visible to everyone", "Visible para todos", "Visible par tous"], "Guardado neste navegador": ["Guardado neste navegador", "Saved in this browser", "Guardado en este navegador", "Enregistré dans ce navigateur"], "Apenas nesta página": ["Apenas nesta página", "Only on this page", "Solo en esta página", "Sur cette page uniquement"], "A aguardar mensagens dos canais selecionados.": ["A aguardar mensagens dos canais selecionados.", "Waiting for messages from the selected channels.", "Esperando mensajes de los canales seleccionados.", "En attente des messages des canaux sélectionnés."], "A enviar…": ["A enviar…", "Sending…", "Enviando…", "Envoi…"], "Em fila · Confirma no chat · Visível a todos": ["Em fila · Confirma no chat · Visível a todos", "Queued · Check chat · Visible to everyone", "En cola · Comprueba el chat · Visible para todos", "En attente · Vérifie le chat · Visible par tous"], "Envio por confirmar · Verifica o chat antes de repetir": ["Envio por confirmar · Verifica o chat antes de repetir", "Not confirmed · Check chat before resending", "Sin confirmar · Comprueba el chat antes de repetir", "Envoi à confirmer · Vérifie le chat avant de renvoyer"], "● Ligado · Captação ativa": ["● Ligado · Captação ativa", "● Connected · Capturing", "● Conectado · Captura activa", "● Connecté · Capture active"], "● Ligado · Captação parada": ["● Ligado · Captação parada", "● Connected · Capture off", "● Conectado · Captura parada", "● Connecté · Capture arrêtée"], "Sem ligação · A tentar novamente. Se o Remote reiniciou, lê o novo código.": ["Sem ligação · A tentar novamente. Se o Remote reiniciou, lê o novo código.", "Disconnected · Retrying. If Remote restarted, scan the new code.", "Sin conexión · Reintentando. Si Remote se reinició, escanea el código nuevo.", "Déconnecté · Nouvelle tentative. Si Remote a redémarré, scanne le nouveau code."], "Canais e alertas": ["Canais e alertas", "Channels and alerts", "Canales y alertas", "Canaux et alertes"], "Alertas pessoais": ["Alertas pessoais", "Personal alerts", "Alertas personales", "Alertes personnelles"]}
const codes=['pt','en','es','fr'],picker=document.querySelector('#language')
let lng=0
function t(s){return wordsUI[s]?.[lng]||s}
const staticLabels=[]
for(const el of document.querySelectorAll('header *,form *,form')){
 for(const node of el.childNodes){
  if(node.nodeType!==3)continue
  const key=node.data.trim()
  if(wordsUI[key])staticLabels.push([node,key,node.data])
 }
}
function selectLanguage(){
 const prev=lng
 lng=picker.selectedIndex
 document.documentElement.lang=codes[lng]
 for(const [node,key,original] of staticLabels){
  if(node.isConnected)node.data=original.replace(key,t(key))
 }
 for(const element of document.querySelectorAll('input,select')){
  for(const a of ['placeholder','aria-label']){
   const s=element.getAttribute(a)
   const row=Object.values(wordsUI).find(r=>r[prev]===s)
   if(row)element.setAttribute(a,row[lng])
  }
 }
 for(const el of document.querySelectorAll('#status,output')){
  const row=Object.values(wordsUI).find(r=>r[prev]===el.textContent)
  if(row)el.textContent=row[lng]
 }
 if(state){draw()}
}
try{const i=codes.indexOf(localStorage.getItem('teamduck.shout.lang'));if(i>=0)picker.selectedIndex=i}catch{}
picker.onchange=()=>{selectLanguage();try{localStorage.setItem('teamduck.shout.lang',codes[lng])}catch{}}
selectLanguage()

poll()
</script></html>"""

