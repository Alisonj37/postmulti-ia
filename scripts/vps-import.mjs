import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { openStorage } from './vps/storage.mjs';
import { snapshotHash, importKvSnapshot } from '../cf-shared/vpsMigration.ts';

export async function importFromSource({sourceUrl,target,sessionFile,confirmation,targetOrigin,fetcher=fetch}) {
if(!sourceUrl || !target || !sessionFile || confirmation!=='--source-paused' || !targetOrigin) {
  throw new Error('Uso: node --import tsx scripts/vps-import.mjs https://origem pasta-vazia arquivo-sessao --source-paused https://destino. Pause antes usuários, cron e jobs da origem.');
}
const origin=new URL(sourceUrl);
if(origin.protocol!=='https:' || origin.username || origin.password) throw new Error('Informe origem HTTPS sem credenciais na URL.');
const destinationOrigin=new URL(targetOrigin);
if(destinationOrigin.protocol!=='https:' || destinationOrigin.username || destinationOrigin.password || destinationOrigin.pathname!=='/')throw new Error('Destino deve ser uma origem HTTPS.');
const token=fs.readFileSync(sessionFile==='-'?0:sessionFile,'utf8').trim();
if(!token || token.length<16)throw new Error('Arquivo de sessão inválido.');
const destination=path.resolve(target);
if(fs.existsSync(destination)&&fs.readdirSync(destination).length)throw new Error('O destino precisa estar vazio.');
const staging=destination+'.importing-'+Date.now();
const storage=openStorage(staging);
let succeeded=false;
const request=async (part,extra={})=>{
  const url=new URL('/api/vps-migration',origin);
  if(part)url.searchParams.set('part',part);
  for(const [key,value]of Object.entries(extra))url.searchParams.set(key,value);
  const response=await fetcher(url,{headers:{authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(300000)});
  if(!response.ok)throw new Error('Origem respondeu '+response.status+'. Confira sessão de proprietário e versão da origem.');
  return response;
};
const inventory=async()=>{
  const objects=[];let cursor;const seen=new Set();
  do{
    const page=await (await request('media-list',cursor?{cursor}:{})).json();
    if(!Array.isArray(page.objects))throw new Error('Inventário inválido.');
    objects.push(...page.objects);
    cursor=page.truncated?page.cursor:undefined;
    if(page.truncated&&(!cursor||seen.has(cursor)))throw new Error('Cursor inválido nas mídias.');
    if(cursor)seen.add(cursor);
  }while(cursor);
  return objects.sort((a,b)=>a.key.localeCompare(b.key));
};
try{
  const exportResult=await(await request()).json();
  if(exportResult.readOnly!==true)throw new Error('A origem precisa estar em PMIA_READ_ONLY=true.');
  const {snapshot}=exportResult;
  if(snapshot?.version!=='3.0-vps'||snapshot.totalKeys!==Object.keys(snapshot.entries).length)throw new Error('Atualize o exportador na origem antes de migrar.');
  if(snapshot.sha256!==await snapshotHash(snapshot.entries,snapshot.expirations))throw new Error('Checksum do snapshot não confere.');
  for(const [key,value]of Object.entries(snapshot.entries)) {
    if(/(?:^|:)(?:hf_job:|video_job:)/.test(key)) {
      const job=JSON.parse(value);
      if(['queued','preparing','rendering','uploading','processing'].includes(job.status))throw new Error('Finalize ou cancele os trabalhos de vídeo antes de migrar.');
    }
    if(!key||key.length>4096||typeof value!=='string')throw new Error('Entrada KV inválida.');
  }
  for(const expiration of Object.values(snapshot.expirations||{})) {
    if(!Number.isFinite(expiration)||expiration<=0)throw new Error('Expiração inválida no backup.');
  }
  const rewrite=value=>{
    if(typeof value==='string')return value.replaceAll(origin.origin+'/media/',destinationOrigin.origin+'/media/');
    if(Array.isArray(value))return value.map(rewrite);
    if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,rewrite(v)]));
    return value;
  };
  const imported=Object.fromEntries(Object.entries(snapshot.entries).map(([key,value])=>{
    try{return [key,JSON.stringify(rewrite(JSON.parse(value)))];}catch{return [key,rewrite(value)];}
  }));
  await importKvSnapshot(storage.kv,imported,{expirations:snapshot.expirations,totalKeys:snapshot.totalKeys,sha256:await snapshotHash(imported,snapshot.expirations)});
  const before=await inventory(),manifest=[];
  for(const item of before){
    const response=await request('media',{key:item.key});
    if(Number(response.headers.get('content-length'))!==item.size)throw new Error('Tamanho mudou: '+item.key);
    const saved=await storage.bucket.put(item.key,response.body,{httpMetadata:{contentType:response.headers.get('content-type')||'application/octet-stream'}});
    if(saved.size!==item.size)throw new Error('Arquivo incompleto: '+item.key);
    manifest.push({key:item.key,size:saved.size,sha256:saved.sha256});
  }
  const after=await inventory(),again=(await(await request()).json()).snapshot;
  const identity=list=>JSON.stringify(list.map(x=>[x.key,x.size,x.etag||null]));
  if(identity(before)!==identity(after)||snapshot.sha256!==again.sha256)throw new Error('A origem mudou durante a cópia. Não faça o corte.');
  fs.writeFileSync(path.join(staging,'migration-manifest.json'),JSON.stringify({
    source:origin.origin,completedAt:new Date().toISOString(),snapshotHash:snapshot.sha256,keys:snapshot.totalKeys,media:manifest,
    target:destinationOrigin.origin,targetSnapshotHash:await snapshotHash(imported,snapshot.expirations),manifestHash:createHash('sha256').update(JSON.stringify(manifest)).digest('hex'),
  },null,2),{mode:0o600});
  storage.close();
  if(fs.existsSync(destination))fs.rmdirSync(destination);
  fs.renameSync(staging,destination);succeeded=true;
  console.log('Cópia concluída e conferida: '+snapshot.totalKeys+' chaves, '+manifest.length+' arquivos. Valide a aplicação antes do corte.');
}finally{
  if(!succeeded){try{storage.close();}catch{}console.error('Importação incompleta preservada para diagnóstico em '+staging);}
}

}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) {
  const [sourceUrl,target,sessionFile,confirmation,targetOrigin]=process.argv.slice(2);
  await importFromSource({sourceUrl,target,sessionFile,confirmation,targetOrigin});
}
