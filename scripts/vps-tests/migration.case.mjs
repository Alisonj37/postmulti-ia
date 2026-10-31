import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStorage } from '../vps/storage.mjs';
import { createJobQueue } from '../vps/jobs.mjs';
import { exportKvSnapshot, snapshotHash, buildVpsDockerComposeYaml } from '../../cf-shared/vpsMigration.ts';
import { onRequest as migration } from '../../functions/api/vps-migration.ts';
import { onRequest as mediaRoute } from '../../functions/media/[[path]].ts';
import { signSession } from '../../cf-shared/session.ts';

function fixture(options) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pmia-vps-'));
  const store=openStorage(dir,options);
  return {dir,store,close(){store.close();fs.rmSync(dir,{recursive:true,force:true});}};
}
const eventually=async fn=>{
  for(let i=0;i<200;i++){if(await fn())return;await new Promise(r=>setTimeout(r,10));}
  throw new Error('Condição não atingida');
};
test('SQLite respeita TTL, persiste e coordena instâncias',async()=>{
  let now=10000;const f=fixture({now:()=>now});let second;
  try{
    await f.store.kv.put('temporary','x',{expirationTtl:1});
    now+=1001;assert.equal(await f.store.kv.get('temporary'),null);
    second=openStorage(f.dir,{now:()=>now});
    await f.store.kv.put('a','one');await second.kv.put('b','two');
    assert.equal(await f.store.kv.get('b'),'two');assert.equal(await second.kv.get('a'),'one');
    await assert.rejects(f.store.kv.restore({valid:'x',invalid:null}));
    assert.equal(await f.store.kv.get('valid'),null);
  }finally{second?.close();f.close();}
});
test('KV legado corrompido não é substituído silenciosamente',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pmia-corrupt-'));
  try{fs.writeFileSync(path.join(dir,'kv-store.json'),'{broken');assert.throws(()=>openStorage(dir));assert.equal(fs.readFileSync(path.join(dir,'kv-store.json'),'utf8'),'{broken');}
  finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('backup percorre 1001 chaves, preserva TTL e detecta cursor e leitura inválidos',async()=>{
  const f=fixture();
  try{
    for(let i=0;i<1001;i++)await f.store.kv.put('k:'+i,'v'+i);
    await f.store.kv.put('expiring','value',{expirationTtl:60});
    const snapshot=await exportKvSnapshot(f.store.kv);
    assert.equal(snapshot.totalKeys,1002);
    assert.equal(snapshot.entries['k:1000'],'v1000');
    assert.ok(snapshot.expirations.expiring);
    assert.equal(snapshot.sha256,await snapshotHash(snapshot.entries,snapshot.expirations));
    await assert.rejects(exportKvSnapshot({list:async()=>({keys:[],list_complete:false,cursor:'same'}),get:async()=>null}),/Cursor/);
    await assert.rejects(exportKvSnapshot({list:async()=>({keys:[{name:'missing'}]}),get:async()=>null}),/mudaram/);
  }finally{f.close();}
});
test('exportação exige proprietário e nunca inclui token mestre nos instaladores',async()=>{
  const f=fixture(),secret='a'.repeat(40),master='MASTER-DO-NOT-EXPORT';
  const env={APP_PASSWORD:secret,MCP_ACCESS_TOKEN:master,PMIA_KV:f.store.kv,PMIA_MEDIA:f.store.bucket};
  try{
    for(const PMIA_CONTAS of ['true','false']){
      assert.equal((await migration({request:new Request('https://app.test/api/vps-migration'),env:{...env,PMIA_CONTAS}})).status,401);
    }
    await f.store.kv.put('conta:client',JSON.stringify({id:'client',email:'client@test.invalid',nome:'Cliente',estado:'ativa',criadaEm:Date.now()}));
    const client=await signSession(secret,60,'client');
    assert.equal((await migration({request:new Request('https://app.test/api/vps-migration',{headers:{authorization:'Bearer '+client}}),env:{...env,PMIA_CONTAS:'true'}})).status,403);
    const owner=await signSession(secret,60);
    const headers={authorization:'Bearer '+owner};
    const response=await migration({request:new Request('https://app.test/api/vps-migration',{headers}),env});
    assert.equal(response.status,200);
    const body=await response.json();
    assert.equal(body.dockerComposeYaml.includes(master),false);
    assert.equal(body.dockerComposeYaml,fs.readFileSync(new URL('../../docker-compose.vps.yml',import.meta.url),'utf8'));
    assert.match(body.dockerComposeYaml,/openbot:/);
    assert.equal((await migration({request:new Request('https://app.test/api/vps-migration',{method:'POST',headers,body:'{}'}),env})).status,409);
  }finally{f.close();}
});
test('mídia usa streaming, range, HEAD e nomes isolados do filesystem',async()=>{
  const f=fixture({maxMediaBytes:1024});
  try{
    const saved=await f.store.bucket.put('../../not-a-host-file',new Uint8Array([0,1,2,3,4,5]),{httpMetadata:{contentType:'video/mp4'}});
    assert.equal(saved.size,6);assert.equal(saved.sha256.length,64);
    const ctx={env:{PMIA_MEDIA:f.store.bucket},params:{path:'../../not-a-host-file'}};
    const partial=await mediaRoute({...ctx,request:new Request('https://app.test/media/x',{headers:{range:'bytes=2-4'}})});
    assert.equal(partial.status,206);assert.deepEqual([...new Uint8Array(await partial.arrayBuffer())],[2,3,4]);
    const head=await mediaRoute({...ctx,request:new Request('https://app.test/media/x',{method:'HEAD'})});
    assert.equal(head.headers.get('content-length'),'6');assert.equal((await head.arrayBuffer()).byteLength,0);
    const invalid=await mediaRoute({...ctx,request:new Request('https://app.test/media/x',{headers:{range:'bytes=99-'}})});
    assert.equal(invalid.status,416);
    await assert.rejects(f.store.bucket.put('too-big',new Uint8Array(2048)),/limite/);
    assert.equal(await f.store.bucket.head('too-big'),null);
  }finally{f.close();}
});
test('uma fila persistente para os dois motores, com isolamento de conta',async()=>{
  const f=fixture();let inFlight=0,max=0,calls=0,release;
  const gate=new Promise(r=>{release=r;});
  const fetcher=async url=>{
    if(url.includes('/cover/'))return new Response(null,{status:404});
    inFlight++;max=Math.max(max,inFlight);calls++;
    if(calls===1)await gate;
    inFlight--;
    return new Response(new Uint8Array([0,1,2,3]),{headers:{'content-type':'video/mp4','content-length':'4'}});
  };
  const queue=createJobQueue(f.store,{renderEngine:'https://render',videoEngine:'https://editor',internalOrigin:'https://internal',publicOrigin:'https://app.test',renderSecret:'r',videoSecret:'v'},{fetcher});
  try{
    await queue.enqueue('render',{jobId:'render-1',tenantId:'customer',html:'<html>test</html>'});
    await queue.enqueue('video',{jobId:'video-1',sourceUrl:'https://example.com/video.mp4',operations:[{type:'trim'}]});
    assert.equal(calls,1);release();
    await eventually(async()=>JSON.parse(await f.store.kv.get('video_job:video-1')||'{}').status==='done');
    assert.equal(max,1);
    assert.equal(JSON.parse(await f.store.kv.get('c:customer:hf_job:render-1')).status,'completed');
    assert.equal(await f.store.kv.get('hf_job:render-1'),null);
    assert.ok(await f.store.kv.get('c:customer:media_journal:render-1'));
  }finally{await queue.stop();f.close();}
});
test('reinício sinaliza trabalho interrompido sem repetir cobranças',async()=>{
  const f=fixture();
  try{
    f.store.db.prepare("INSERT INTO jobs VALUES (?,?,?,'running',?)").run('old','render',JSON.stringify({jobId:'old'}),Date.now());
    const queue=createJobQueue(f.store,{},{fetcher:async()=>{throw new Error('Não deve executar');}});
    await queue.recover();
    assert.equal(JSON.parse(await f.store.kv.get('hf_job:old')).status,'failed');
    await queue.stop();
  }finally{f.close();}
});
