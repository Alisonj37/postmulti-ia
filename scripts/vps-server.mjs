import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { openStorage } from './vps/storage.mjs';
import { createJobQueue } from './vps/jobs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3000);
const publicOrigin = (process.env.APP_PUBLIC_URL || '').replace(/\/+$/, '');
for (const key of ['APP_PASSWORD','MCP_ACCESS_TOKEN','CRON_SECRET','HYPERFRAMES_SECRET','VIDEO_EDITOR_SECRET']) {
  if ((process.env[key] || '').length < 32) throw new Error('Configure ' + key + ' com pelo menos 32 caracteres.');
}
if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(publicOrigin)) throw new Error('APP_PUBLIC_URL deve ser a origem HTTPS pública.');
const storage = openStorage(process.env.VPS_DATA_DIR || path.join(ROOT,'vps-data'));
const internalOrigin = 'http://127.0.0.1:' + PORT;
const jobs = createJobQueue(storage, {
  internalOrigin, publicOrigin,
  renderEngine: process.env.VPS_RENDER_ENGINE || 'http://hyperframes:8080',
  videoEngine: process.env.VPS_VIDEO_ENGINE || 'http://video-editor:8080',
  renderSecret: process.env.HYPERFRAMES_SECRET, videoSecret: process.env.VIDEO_EDITOR_SECRET,
});
const env = {
  ...process.env, PMIA_KV: storage.kv, PMIA_MEDIA: storage.bucket,
  HYPERFRAMES_ENABLED: 'true',
  HYPERFRAMES_WORKER_URL: internalOrigin + '/_vps/render',
  VIDEO_EDITOR_URL: internalOrigin + '/_vps/video',
  HYPERFRAMES_QUEUE: { send: payload => jobs.enqueue('render',payload) },
  MCP_URL: internalOrigin + '/mcp-server', APP_URL: publicOrigin,
};
// Optional provider: Workers AI is external inference, not a local GPU.
// It can be retained through its HTTP API or omitted in favor of existing providers.
if (process.env.CF_AI_ACCOUNT_ID && process.env.CF_AI_API_TOKEN) {
  env.AI = { async run(model, inputs) {
    const response = await fetch('https://api.cloudflare.com/client/v4/accounts/' +
      encodeURIComponent(process.env.CF_AI_ACCOUNT_ID) + '/ai/run/' + model, {
      method:'POST', headers:{authorization:'Bearer '+process.env.CF_AI_API_TOKEN,'content-type':'application/json'},
      body:JSON.stringify(inputs), signal:AbortSignal.timeout(120000),
    });
    if(!response.ok) throw new Error('Provedor de imagens respondeu '+response.status);
    if((response.headers.get('content-type')||'').includes('json')) {
      const value=await response.json();
      if(value.success===false) throw new Error('Provedor de imagens recusou a geração.');
      return value.result ?? value;
    }
    return response.body;
  } };
}
const cache = new Map();
async function moduleAt(relative) {
  const file = path.resolve(ROOT,relative);
  if (!file.startsWith(ROOT+path.sep) || !fs.existsSync(file)) return null;
  if (!cache.has(file)) cache.set(file,await import(pathToFileURL(file).href));
  return cache.get(file);
}
const mime = {'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css',
  '.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg',
  '.webp':'image/webp','.ico':'image/x-icon','.woff2':'font/woff2','.txt':'text/plain'};
async function route(request) {
  const pathname = new URL(request.url).pathname;
  if (pathname.startsWith('/media/')) {
    return (await moduleAt('functions/media/[[path]].ts')).onRequest({
      request,env,params:{path:decodeURIComponent(pathname.slice(7)).split('/')} });
  }
  if (pathname.startsWith('/story/')) {
    const mod=await moduleAt('functions/story/[id].ts');
    return (mod.onRequest||mod.onRequestGet)({request,env,params:{id:pathname.slice(7).split('/')[0]}});
  }
  if(pathname.startsWith('/api/')) {
    let mod,params={};
    if(pathname==='/api/hyperframes'||pathname.startsWith('/api/hyperframes/')) {
      mod=await moduleAt('functions/api/hyperframes/[[path]].ts');
      params={path:pathname.replace(/^\/api\/hyperframes\/?/,'').split('/').filter(Boolean)};
    } else if(/^\/api\/[a-zA-Z0-9_/-]+$/.test(pathname)) mod=await moduleAt('functions'+pathname+'.ts');
    const handler=mod?.['onRequest'+request.method[0]+request.method.slice(1).toLowerCase()]||mod?.onRequest;
    return handler ? handler({request,env,params}) : new Response('Rota não encontrada',{status:404});
  }
  if(!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405});
  const dist=path.join(ROOT,'dist');
  const file=path.resolve(dist,'.'+decodeURIComponent(pathname));
  if(!file.startsWith(dist+path.sep)&&file!==dist) return new Response(null,{status:404});
  const target=fs.existsSync(file)&&fs.statSync(file).isFile()?file:path.join(dist,'index.html');
  if(!fs.existsSync(target)) return new Response('Frontend não compilado',{status:503});
  const bytes=fs.statSync(target).size;
  return new Response(request.method==='HEAD'?null:Readable.toWeb(fs.createReadStream(target)),{
    headers:{'content-type':mime[path.extname(target)]||'application/octet-stream','content-length':String(bytes)}});
}
let shuttingDown=false, cronBusy=false, cronLastSuccess=null;
const server=http.createServer(async (req,res)=>{
  const controller=new AbortController();
  res.on('close',()=>{if(!res.writableEnded) controller.abort();});
  try {
    if(req.url==='/_vps/health') {
      res.writeHead(shuttingDown?503:200,{'content-type':'application/json'});
      return res.end(JSON.stringify({ok:!shuttingDown,queue:jobs.state(),cronBusy,cronLastSuccess}));
    }
    const headers=new Headers();
    for(const [key,value] of Object.entries(req.headers)) {
      for(const v of Array.isArray(value)?value:[value]) if(v!==undefined) headers.append(key,v);
    }
    const hasBody=!['GET','HEAD'].includes(req.method);
    let size=0;
    const limiter=new Transform({transform(chunk,encoding,done){
      size+=chunk.length;
      if(size>Number(process.env.VPS_MAX_REQUEST_BYTES||134217728)) return done(new Error('Requisição grande demais.'));
      done(null,chunk);
    }});
    if(hasBody) req.pipe(limiter);
    const request=new Request(publicOrigin+(req.url||'/'),{method:req.method,headers,
      ...(hasBody?{body:Readable.toWeb(limiter),duplex:'half'}:{}),signal:controller.signal});
    let response=await jobs.handle(request);
    if(!response) {
      const middleware=await moduleAt('functions/_middleware.ts');
      response=await middleware.onRequest({request,env,next:()=>route(request)});
    }
    res.statusCode=response.status;
    response.headers.forEach((value,key)=>{if(key!=='set-cookie')res.setHeader(key,value);});
    const cookies=response.headers.getSetCookie();
    if(cookies.length)res.setHeader('set-cookie',cookies);
    if(response.body && req.method!=='HEAD') await pipeline(Readable.fromWeb(response.body),res);
    else res.end();
  } catch(error) {
    if(!res.headersSent){res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({error:'Falha no servidor. Consulte o diagnóstico da VPS.'}));}
    else res.destroy();
    console.error('[vps-request]',error?.name || 'Error',error?.message?.replace(/Bearer\s+\S+/g,'Bearer [redacted]'));
  }
});
server.requestTimeout=300000;
server.headersTimeout=30000;
async function cron() {
  if(cronBusy||shuttingDown||env.PMIA_READ_ONLY==='true') return;
  cronBusy=true;
  try {
    const {runContentAutomationTick}=await moduleAt('workers/content-automation/src/index.ts');
    const {varrerEAvisar}=await moduleAt('cf-shared/avisoDeVencimento.ts');
    const {baterOTick}=await moduleAt('cf-shared/tickAgendado.ts');
    const errors=[];
    const auxiliary=await Promise.allSettled([varrerEAvisar(storage.kv,env),baterOTick(env)]);
    for(const result of auxiliary)if(result.status==='rejected')errors.push('Rotina auxiliar falhou.');
    const {passadasPorConta}=await moduleAt('cf-shared/varredura.ts');
    const {gerarToken,impressaoDo}=await moduleAt('cf-shared/mcpDaConta.ts');
    const {ehDono,lerConta}=await moduleAt('cf-shared/contas.ts');
    const {kvDaConta}=await moduleAt('cf-shared/kvDaConta.ts');
    const passes=await passadasPorConta(env);
    let ownerIncluded=false;
    for(const pass of passes) {
      let scoped=pass.kv, token=env.MCP_ACCESS_TOKEN, fingerprint;
      if(pass.contaId) {
        const account=await lerConta(storage.kv,pass.contaId);
        if(!account) continue;
        const owner=ehDono(account,env);
        if(owner) {ownerIncluded=true;scoped=kvDaConta(storage.kv,pass.contaId,{herdarGlobais:true});}
        token=gerarToken(); fingerprint=await impressaoDo(token);
        await storage.kv.put('mcp_token:'+fingerprint,JSON.stringify({contaId:pass.contaId,criadoEm:Date.now(),prefixo:'scheduler'}),{expirationTtl:3600});
      } else ownerIncluded=true;
      try {
        await runContentAutomationTick({...env,PMIA_KV:scoped,MCP_ACCESS_TOKEN:token});
      } catch(error) {errors.push('Conta '+(pass.contaId||'owner')+': '+error.message);}
      finally { if(fingerprint) await storage.kv.delete('mcp_token:'+fingerprint); }
    }
    // Before the owner's account is created, global automations must still run.
    if(!ownerIncluded) {
      try {await runContentAutomationTick(env);}catch(error){errors.push(error.message);}
    }
    if(errors.length)throw new Error(errors.join('; '));
    cronLastSuccess=new Date().toISOString();
  } catch(error) {console.error('[vps-cron]',error.message);}
  finally {cronBusy=false;}
}
const interval=Math.max(15,Number(process.env.VPS_CRON_INTERVAL_SECONDS)||60)*1000;
let timer;
await moduleAt('functions/_middleware.ts');
await moduleAt('workers/content-automation/src/index.ts');
server.listen(PORT,'0.0.0.0',async ()=>{
  await jobs.recover();
  timer=setInterval(()=>void cron(),interval);
  if(process.env.VPS_CRON_ENABLED!=='false') void cron();
  else clearInterval(timer);
  console.log('PostMulti IA VPS ativo na porta '+PORT);
});
async function shutdown() {
  if(shuttingDown)return;
  shuttingDown=true;clearInterval(timer);server.close();server.closeIdleConnections();
  await jobs.stop();
  // Leave storage open until background work settles; Docker has a finite grace period.
  while(cronBusy) await new Promise(r=>setTimeout(r,50));
  storage.close();process.exit(0);
}
process.on('SIGTERM',()=>void shutdown());
process.on('SIGINT',()=>void shutdown());
