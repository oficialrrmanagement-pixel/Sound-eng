const http = require('node:http');
const {randomBytes} = require('node:crypto');
const {networkInterfaces} = require('node:os');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const local = ip => /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip || '');
const allowed = new Set(['prev','next','play','reset','up','down','clear','alert','cue','ltc']);
function createRemote({getState, command}) {
  const keys = {view:randomBytes(24).toString('hex'), control:randomBytes(24).toString('hex')};
  const page = readFileSync(join(__dirname,'remote.html'));
  const locale = readFileSync(join(__dirname,'i18n.js'));
  const script = readFileSync(join(__dirname,'remote.js'));
  const server = http.createServer({requestTimeout:5000,headersTimeout:5000}, async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
    const send = (code,type,body) => {res.writeHead(code,{'Content-Type':type});res.end(body);};
    const json = (code,body) => send(code,'application/json; charset=utf-8',JSON.stringify(body));
    if (!local(req.socket.remoteAddress)) return json(403,{});
    if (req.method==='GET' && req.url==='/') return send(200,'text/html; charset=utf-8',page);
    if (req.method==='GET' && req.url==='/i18n.js') return send(200,'text/javascript; charset=utf-8',locale);
    if (req.method==='GET' && req.url==='/remote.js') return send(200,'text/javascript; charset=utf-8',script);
    const auth = req.headers.authorization;
    const controller = auth === 'Bearer '+keys.control;
    if (!controller && auth !== 'Bearer '+keys.view) return json(401,{});
    if (req.method==='GET' && req.url==='/state') return json(200,{controller,state:getState()});
    if (req.method!=='POST' || req.url!=='/command') return json(404,{});
    if (!controller) return json(403,{});
    if (req.headers['content-type']!=='application/json') return json(415,{});
    try {
      let size=0;
      const chunks=[];
      for await (const chunk of req) {
        size+=chunk.length;
        if(size>2048) return json(413,{});
        chunks.push(chunk);
      }
      const {action,value}=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!allowed.has(action)) return json(400,{});
      if(action==='alert' && (typeof value!=='string' || value.length>160 || !value.trim())) return json(400,{});
      if(action==='cue' && (!Number.isSafeInteger(value) || value<0)) return json(400,{});
      command({action,value});
      return json(202,{});
    } catch { if (!res.headersSent) json(400,{}); }
  });
  server.maxConnections=32;
  async function start() {
    const ips=Object.values(networkInterfaces()).flat().filter(a=>a.family==='IPv4' && !a.internal && local(a.address));
    if (!ips.length) return [];
    await new Promise((resolve,reject)=>{
      server.once('error',reject);
      server.listen(0,'0.0.0.0',()=>{server.removeListener('error',reject);resolve();});
    });
    const port=server.address().port;
    return ips.map(({address})=>({address,view:'http://'+address+':'+port+'/#'+keys.view,
      control:'http://'+address+':'+port+'/#'+keys.control}));
  }
  function stop(){server.close();server.closeAllConnections();}
  return {start,stop};
}
module.exports={createRemote};
