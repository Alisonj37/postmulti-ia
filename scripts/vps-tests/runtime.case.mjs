import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openStorage } from '../vps/storage.mjs';
import { importFromSource } from '../vps-import.mjs';
import { snapshotHash } from '../../cf-shared/vpsMigration.ts';

const root=fileURLToPath(new URL('../../',import.meta.url));
async function freePort() {
  const server=net.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const port=server.address().port;await new Promise(r=>server.close(r));return port;
}
async function ready(port,child) {
  for(let i=0;i<100;i++){
    if(child.exitCode!==null)throw new Error('Servidor encerrou com '+child.exitCode);
    try {const r=await fetch('http://127.0.0.1:'+port+'/health');if(r.ok)return;}catch{}
    try {const r=await fetch('http://127.0.0.1:'+port+'/_vps/health');if(r.ok)return;}catch{}
    await new Promise(r=>setTimeout(r,50));
  }
  throw new Error('Servidor não iniciou');
}
async function stop(child) {
  if(child.exitCode!==null)return;
  const exited=new Promise(r=>child.once('exit',r));
  child.kill('SIGTERM');
  const kill=setTimeout(()=>child.kill('SIGKILL'),5000);
  await exited;clearTimeout(kill);
}
test('importador copia mídia, valida checksum, remapeia URLs e recusa sobrescrita',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pmia-import-'));
  const session=path.join(dir,'session');fs.writeFileSync(session,'synthetic-owner-session',{mode:0o600});
  const entries={media_library:JSON.stringify([{url:'https://source.test/media/a.mp4'}])};
  const snapshot={version:'3.0-vps',totalKeys:1,entries,expirations:{},sha256:await snapshotHash(entries)};
  const fetcher=async url=>{
    const part=url.searchParams.get('part');
    if(part==='media-list')return Response.json({objects:[{key:'a.mp4',size:4,etag:'version1'}],truncated:false});
    if(part==='media')return new Response(new Uint8Array([1,2,3,4]),{headers:{'content-length':'4','content-type':'video/mp4'}});
    return Response.json({snapshot,readOnly:true});
  };
  const options={sourceUrl:'https://source.test',target:path.join(dir,'target'),sessionFile:session,confirmation:'--source-paused',targetOrigin:'https://target.test',fetcher};
  try{
    await importFromSource(options);
    const store=openStorage(options.target);
    assert.match(await store.kv.get('media_library'),/https:\/\/target.test\/media\/a.mp4/);
    assert.equal((await store.bucket.head('a.mp4')).size,4);
    store.close();
    await assert.rejects(importFromSource(options),/vazio/);
    const bad={...options,target:path.join(dir,'bad'),fetcher:async url=>url.searchParams.get('part')?fetcher(url):Response.json({snapshot:{...snapshot,sha256:'wrong'},readOnly:true})};
    await assert.rejects(importFromSource(bad),/Checksum/);
    assert.equal(fs.existsSync(bad.target),false);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('servidor nativo atende painel, login, MCP, exportação autenticada e Range',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pmia-http-')),port=await freePort();
  const storage=openStorage(dir);await storage.bucket.put('probe.mp4',new Uint8Array([1,2,3,4]));storage.close();
  const password='a'.repeat(40),token='b'.repeat(40);
  const child=spawn(process.execPath,['--import','tsx','scripts/vps-server.mjs'],{cwd:root,
    env:{...process.env,PORT:String(port),VPS_DATA_DIR:dir,APP_PUBLIC_URL:'https://app.test',VPS_CRON_ENABLED:'false',
      APP_PASSWORD:password,MCP_ACCESS_TOKEN:token,CRON_SECRET:'c'.repeat(40),HYPERFRAMES_SECRET:'d'.repeat(40),VIDEO_EDITOR_SECRET:'e'.repeat(40)},stdio:['ignore','pipe','pipe']});
  let log='';child.stderr.on('data',b=>{log+=b;});
  const base='http://127.0.0.1:'+port;
  try{
    await ready(port,child);
    assert.equal((await fetch(base+'/')).status,200);
    assert.equal((await fetch(base+'/api/vps-migration')).status,401);
    const login=await fetch(base+'/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password})});
    assert.equal(login.status,200);
    const signed=(await login.json()).token;
    assert.equal((await fetch(base+'/api/vps-migration',{headers:{authorization:'Bearer '+signed}})).status,200);
    const mcp=await fetch(base+'/mcp-server',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list',params:{}})});
    assert.equal(mcp.status,200);
    assert.match(await mcp.text(),/list_accounts/);
    const media=await fetch(base+'/media/probe.mp4',{headers:{range:'bytes=1-2'}});
    assert.equal(media.status,206);assert.deepEqual([...new Uint8Array(await media.arrayBuffer())],[2,3]);
  }catch(e){e.message+='\n'+log;throw e;}
  finally{await stop(child);fs.rmSync(dir,{recursive:true,force:true});}
});
test('motor de edição nativo produz MP4 real com FFmpeg',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pmia-ffmpeg-')),port=await freePort();
  const input=path.join(dir,'source.mp4'),output=path.join(dir,'output.mp4'),hook=path.join(dir,'fixture.mjs');
  execFileSync('ffmpeg',['-y','-v','error','-f','lavfi','-i','color=c=blue:s=64x64:r=10','-t','1','-c:v','libx264','-pix_fmt','yuv420p',input]);
  fs.writeFileSync(hook,"import fs from 'node:fs'; const original=globalThis.fetch; globalThis.fetch=async (url,options)=>String(url)==='https://example.com/fixture.mp4'?new Response(fs.readFileSync("+JSON.stringify(input)+"),{headers:{'content-type':'video/mp4'}}):original(url,options);");
  const child=spawn(process.execPath,['--import',hook,'workers/video-editor/container/server.mjs'],{cwd:root,env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','pipe']});
  let log='';child.stderr.on('data',b=>{log+=b;});
  try{
    await ready(port,child);
    const response=await fetch('http://127.0.0.1:'+port+'/run',{method:'POST',headers:{'content-type':'application/json','x-pmia-job-id':'smoke'},body:JSON.stringify({jobId:'smoke',sourceUrl:'https://example.com/fixture.mp4',operations:[{type:'trim',start:0,end:0.5}]})});
    assert.equal(response.status,200,await(response.ok?Promise.resolve(''):response.text()));
    fs.writeFileSync(output,Buffer.from(await response.arrayBuffer()));
    const duration=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',output],{encoding:'utf8'}).trim());
    assert.ok(duration>0&&duration<=0.6);
  }catch(e){e.message+='\n'+log;throw e;}
  finally{await stop(child);fs.rmSync(dir,{recursive:true,force:true});}
});
