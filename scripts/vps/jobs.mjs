import { randomUUID, timingSafeEqual } from 'node:crypto';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const finalStates = new Set(['done', 'error', 'completed', 'failed', 'cancelled']);
export function createJobQueue(storage, config, { fetcher = fetch } = {}) {
  const { db, kv, bucket } = storage;
  let active = null, stopped = false;
  const keyFor = (kind, id, tenantId) => (tenantId ? 'c:' + tenantId + ':' : '') + (kind === 'render' ? 'hf_job:' : 'video_job:') + id;
  const read = async (kind, payload) => JSON.parse(await kv.get(keyFor(kind, payload.jobId, payload.tenantId)) || '{}');
  async function status(kind, payload, patch, force = false) {
    const previous = await read(kind, payload);
    if (!force && finalStates.has(previous.status)) return;
    await kv.put(keyFor(kind, payload.jobId, payload.tenantId), JSON.stringify({
      ...previous, jobId: payload.jobId, tenantId: payload.tenantId,
      createdAt: previous.createdAt || Date.now(), ...patch, updatedAt: Date.now(),
    }), { expirationTtl: 604800 });
  }
  async function enqueue(kind, input) {
    if (stopped) throw new Error('Fila em encerramento.');
    if (!['render','video'].includes(kind)) throw new Error('Tipo de tarefa inválido.');
    if (kind === 'render' && !input.html?.trim()) throw new Error('Composição vazia.');
    if (kind === 'video' && (!input.sourceUrl || !Array.isArray(input.operations) || !input.operations.length)) throw new Error('Vídeo e operações são obrigatórios.');
    const payload = { ...input, jobId: input.jobId || randomUUID() };
    if (!/^[a-zA-Z0-9_-]{1,150}$/.test(payload.jobId)) throw new Error('Identificador inválido.');
    if (payload.tenantId && !/^[a-zA-Z0-9_-]{1,150}$/.test(payload.tenantId)) throw new Error('Conta inválida.');
    if (db.prepare("SELECT count(*) AS n FROM jobs WHERE state IN ('queued','running')").get().n >= 100) throw new Error('Fila cheia; aguarde as tarefas atuais.');
    const inserted = db.prepare("INSERT OR IGNORE INTO jobs VALUES (?,?,?,'queued',?)").run(payload.jobId, kind, JSON.stringify(payload), Date.now());
    if (inserted.changes) await status(kind, payload, { status: 'queued', progress: 1, stage: 'na fila', projectId: payload.projectId, title: payload.title });
    void pump();
    return payload.jobId;
  }
  async function pump() {
    if (active || stopped) return;
    const row = db.prepare("SELECT * FROM jobs WHERE state='queued' ORDER BY created,id LIMIT 1").get();
    if (!row) return;
    db.prepare("UPDATE jobs SET state='running' WHERE id=?").run(row.id);
    const controller = new AbortController();
    active = { id: row.id, kind: row.kind, controller };
    const payload = JSON.parse(row.payload);
    const timer = setTimeout(() => controller.abort(new Error('Tempo máximo do job atingido.')), config.timeoutMs || 20 * 60 * 1000);
    try {
      await execute(row.kind, payload, controller.signal);
      db.prepare("UPDATE jobs SET state='completed',payload='{}' WHERE id=?").run(row.id);
    } catch (error) {
      const cancelled = db.prepare('SELECT state FROM jobs WHERE id=?').get(row.id)?.state === 'cancelled';
      await status(row.kind, payload, row.kind === 'render'
        ? { status: cancelled ? 'cancelled' : 'failed', stage: cancelled ? 'cancelado' : 'falhou', errorMessage: String(error.message || error) }
        : { status: 'error', error: cancelled ? 'Cancelado pelo usuário.' : String(error.message || error) }, true);
      db.prepare("UPDATE jobs SET state=?,payload='{}' WHERE id=?").run(cancelled ? 'cancelled' : 'failed', row.id);
    } finally {
      clearTimeout(timer);
      if(controller.signal.aborted) {
        const engine=row.kind==='render'?config.renderEngine:config.videoEngine;
        try {
          await fetcher(engine+'/cancel',{method:'POST',headers:{'x-pmia-job-id':row.id},signal:AbortSignal.timeout(60000)});
        } catch { stopped=true; console.error('[vps-queue] Executor não confirmou cancelamento; fila pausada. Reinicie após verificar o executor.'); }
      }
      active = null;
      db.prepare("DELETE FROM jobs WHERE state NOT IN ('queued','running') AND created<?").run(Date.now() - 604800000);
      if (!stopped) queueMicrotask(() => void pump());
    }
  }
  async function execute(kind, payload, signal) {
    const engine = kind === 'render' ? config.renderEngine : config.videoEngine;
    const secret = kind === 'render' ? config.renderSecret : config.videoSecret;
    const callback = config.internalOrigin + '/_vps/' + kind + '/jobs/' + payload.jobId + '/progress';
    await status(kind, payload, { status: kind === 'render' ? 'rendering' : 'processing', stage: 'processando', progress: 10 });
    const result = await fetcher(engine + (kind === 'render' ? '/render' : '/run'), {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-pmia-job-id': payload.jobId }, signal,
      body: JSON.stringify({ ...payload, attempt: 1, progressCallbackUrl: callback, progressCallbackSecret: secret }),
    });
    if (!result.ok || !result.body) throw new Error('Motor de vídeo respondeu ' + result.status + ': ' + (await result.text()).slice(0,400));
    const base = kind === 'render'
      ? 'hyperframes/tenants/' + (payload.tenantId || 'owner') + '/projects/' + (payload.projectId || 'avulso') + '/renders/' + payload.jobId
      : 'video-editor/' + payload.jobId;
    const resultKey = base + '/output.mp4';
    await status(kind, payload, { stage: 'salvando o vídeo', progress: 95 });
    const saved = await bucket.put(resultKey, result.body, { httpMetadata: { contentType: 'video/mp4' } });
    if (signal.aborted) { await bucket.delete(resultKey); throw signal.reason; }
    const declared = Number(result.headers.get('content-length'));
    if (declared && saved.size !== declared) { await bucket.delete(resultKey); throw new Error('Vídeo incompleto.'); }
    let coverKey;
    if (kind === 'render') {
      const cover = await fetcher(engine + '/cover/' + payload.jobId, { signal }).catch(error => {if(signal.aborted)throw error; return new Response(null,{status:404});});
      if (cover.ok && cover.body) {
        coverKey = base + '/cover.jpg';
        await bucket.put(coverKey, cover.body, { httpMetadata: { contentType: 'image/jpeg' } });
      }
    }
    const publicUrl = config.publicOrigin + '/media/' + resultKey;
    const prefix = payload.tenantId ? 'c:' + payload.tenantId + ':' : '';
    await kv.put(prefix + 'media_journal:' + payload.jobId, JSON.stringify({
      id: payload.jobId, kind: 'video', url: publicUrl, storedUrl: publicUrl,
      storedKey: resultKey, bytes: saved.size, title: payload.title || 'Vídeo editado',
      source: kind === 'render' ? 'hyperframes' : 'video-editor', folder: kind === 'render' ? 'HyperFrames' : 'Editor',
      createdAt: new Date().toISOString(), ...(coverKey ? { thumbnailUrl: config.publicOrigin + '/media/' + coverKey } : {}),
    }), { expirationTtl: 604800 });
    await status(kind, payload, kind === 'render'
      ? { status: 'completed', progress: 100, stage: 'concluído', outputKey: resultKey,
          outputUrl: '/media/' + resultKey, downloadUrl: '/media/' + resultKey + '?download=1',
          ...(coverKey ? { coverKey, coverUrl: '/media/' + coverKey } : {}),
          width: Number(result.headers.get('x-render-width')) || payload.width,
          height: Number(result.headers.get('x-render-height')) || payload.height, fps: payload.fps }
      : { status: 'done', resultKey, stage: 'completed', step: 'concluído' });
  }
  async function recover() {
    // Never silently repeat interrupted transcription, publishing or paid generation.
    for (const row of db.prepare("SELECT * FROM jobs WHERE state='running'").all()) {
      const p = JSON.parse(row.payload);
      await status(row.kind,p,row.kind==='render'
        ? {status:'failed',errorMessage:'Interrompido por reinício. Envie novamente.'}
        : {status:'error',error:'Interrompido por reinício. Envie novamente.'},true);
    }
    db.prepare("UPDATE jobs SET state='failed',payload='{}' WHERE state='running'").run();
    void pump();
  }
  async function handle(request) {
    const url = new URL(request.url);
    const route = url.pathname.match(/^\/_vps\/(render|video)(\/.*)?$/);
    if (!route) return null;
    const kind = route[1], rest = route[2] || '/';
    const expected = 'Bearer ' + (kind === 'render' ? config.renderSecret : config.videoSecret);
    const given = request.headers.get('authorization') || '';
    if (!given || Buffer.byteLength(given) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return json({error:'Não autorizado'},401);
    if (kind === 'render' && rest === '/tts' && request.method === 'POST') {
      return fetcher(config.renderEngine + '/tts', {method:'POST',headers:{'content-type':'application/json'},body:await request.text(),signal:AbortSignal.timeout(120000)});
    }
    if (request.method === 'POST' && (rest === '/render' || rest === '/jobs')) {
      const jobId=await enqueue(kind,await request.json()); return json({jobId,status:'queued'},202);
    }
    const match=rest.match(/^\/jobs\/([^/]+)\/(progress|cancel)$/);
    if (match && request.method === 'POST') {
      const row=db.prepare('SELECT * FROM jobs WHERE id=? AND kind=?').get(match[1],kind);
      if(!row) return json({error:'Job não encontrado'},404);
      const payload=JSON.parse(row.payload);
      if(match[2]==='progress') {
        if(row.state!=='running') return new Response(null,{status:204});
        const body=await request.json();
        const previous=await read(kind,payload);
        await status(kind,payload,{stage:body.stage||previous.stage,step:body.step,
          ...(body.transcription?{transcription:body.transcription}:{}),
          progress:Math.max(previous.progress||0,Math.min(94,Number(body.progress)||0))});
      } else {
        if(!['running','queued'].includes(row.state)) return json({ok:true});
        db.prepare("UPDATE jobs SET state='cancelled' WHERE id=?").run(row.id);
        if(active?.id===row.id) active.controller.abort(new Error('Cancelado.'));
        await status(kind,payload,kind==='render'?{status:'cancelled',stage:'cancelado'}:{status:'error',error:'Cancelado pelo usuário.'},true);
      }
      return json({ok:true});
    }
    return json({error:'Rota de job não encontrada'},404);
  }
  return { enqueue, handle, recover, async stop() {
    stopped=true; active?.controller.abort(new Error('Servidor em encerramento.'));
    while(active) await new Promise(r=>setTimeout(r,20));
  }, state() { return {active:active?.id || null, queued:db.prepare("SELECT count(*) AS n FROM jobs WHERE state='queued'").get().n}; } };
}
