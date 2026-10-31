// Run INSIDE postmulti-app after the Docker images are built on the target VPS.
const origin='http://127.0.0.1:'+ (process.env.PORT||3000);
const secret=process.env.HYPERFRAMES_SECRET;
if(!secret)throw new Error('Configure HYPERFRAMES_SECRET.');
const id=crypto.randomUUID();
const html='<html><body><div id="root" data-duration="2" style="width:360px;height:640px;background:#163f56;color:white;display:flex;align-items:center;justify-content:center;font:40px Arial">PostMulti IA</div></body></html>';
const response=await fetch(origin+'/_vps/render/render',{method:'POST',headers:{authorization:'Bearer '+secret,'content-type':'application/json'},body:JSON.stringify({jobId:id,projectId:'vps-smoke',title:'Validação VPS',html,width:360,height:640,fps:15,quality:'draft'})});
if(response.status!==202)throw new Error('Render não admitido: '+response.status);
const {openStorage}=await import('./vps/storage.mjs');
const storage=openStorage(process.env.VPS_DATA_DIR||'/data/app');
try{
  for(let i=0;i<240;i++){
    const job=JSON.parse(await storage.kv.get('hf_job:'+id)||'{}');
    if(job.status==='failed'||job.status==='cancelled')throw new Error(job.errorMessage||job.status);
    if(job.status==='completed'){
      const object=await storage.bucket.head(job.outputKey);
      if(!object?.size)throw new Error('MP4 não foi persistido.');
      console.log('HyperFrames concluiu e persistiu '+object.size+' bytes. Confira o vídeo de validação na biblioteca.');
      process.exitCode=0;break;
    }
    if(i===239)throw new Error('Smoke test excedeu 8 minutos.');
    await new Promise(r=>setTimeout(r,2000));
  }
}finally{storage.close();}
