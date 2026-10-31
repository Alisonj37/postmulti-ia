import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { onRequest } from '../../functions/_middleware.ts';
import { controlled, executionSignal } from '../../workers/video-editor/container/executionControl.mjs';
test('manutenção bloqueia gravação web e MCP antes de executar ferramenta',async()=>{
  for(const route of ['/api/keys','/mcp-server']){
    const response=await onRequest({request:new Request('https://app.test'+route,{method:'POST',body:'{}'}),env:{PMIA_READ_ONLY:'true'},next:()=>{throw new Error('Não deve executar');}});
    assert.equal(response.status,503);
  }
  const response=await onRequest({request:new Request('https://app.test/api/health'),env:{PMIA_READ_ONLY:'true'},next:async()=>new Response('ok')});
  assert.equal(response.status,200);
});
test('cancelamento encerra o subprocesso e libera o executor',async()=>{
  let started;
  const begun=new Promise(r=>{started=r;});
  const run=promisify(execFile);
  const server=http.createServer(controlled(async(req,res)=>{
    started();
    try{await run(process.execPath,['-e','setInterval(()=>{},1000)'],{signal:executionSignal()});res.end('done');}
    catch{res.writeHead(499);res.end('cancelled');}
  }));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  try{
    const pending=fetch(origin+'/run',{method:'POST',headers:{'x-pmia-job-id':'cancel-test'}});
    await begun;
    const cancelled=await fetch(origin+'/cancel',{method:'POST',headers:{'x-pmia-job-id':'cancel-test'}});
    assert.equal(cancelled.status,204);
    assert.equal((await pending).status,499);
    assert.equal((await(await fetch(origin+'/executor-state')).json()).busy,false);
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
