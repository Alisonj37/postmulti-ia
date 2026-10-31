import { AsyncLocalStorage } from 'node:async_hooks';
const context = new AsyncLocalStorage();
let active = null;
export const executionSignal = () => context.getStore();
export function controlled(handler) {
  return async (req,res) => {
    if(req.method==='GET' && req.url==='/executor-state') {
      res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({busy:!!active}));return;
    }
    if(req.method==='POST' && req.url==='/cancel') {
      const target=active;
      if(target && req.headers['x-pmia-job-id']===target.id) {
        target.controller.abort(); await target.finished;
      }
      res.writeHead(204);res.end();return;
    }
    const heavy=req.method==='POST' && ['/run','/render'].includes(req.url);
    if(heavy && active) {res.writeHead(409);res.end('Executor ocupado');return;}
    const controller=new AbortController();
    let release;
    const job={id:req.headers['x-pmia-job-id']||'',controller,finished:new Promise(r=>{release=r;})};
    if(heavy)active=job;
    res.on('close',()=>{if(!res.writableEnded)controller.abort();});
    try {await context.run(controller.signal,()=>handler(req,res));}
    finally {if(heavy && active===job)active=null;release();}
  };
}
