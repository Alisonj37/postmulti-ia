# video-editor-worker

Worker Cloudflare separado (não é uma Pages Function) que roda ffmpeg de verdade dentro de um Container, pra edição de vídeo (legenda `.ass` com karaokê real, corte, marca d'água, transição, faixa de áudio). Chamado pelo projeto principal (Pages Functions, `functions/_middleware.ts` e `cf-shared/videoEditor.ts`) via HTTP autenticado — as ferramentas MCP `add_subtitles_to_video`, `remix_and_publish_video` e `edit_video`/`get_video_job` são os pontos de entrada.

Existe como projeto Cloudflare separado (não Pages) porque Containers exigem um Durable Object + `wrangler.toml` — o projeto principal é 100% configurado pelo dashboard, sem nenhum arquivo de infra, e misturar os dois arriscava quebrar esse deploy que já funciona.

## Configuração (só precisa ser feita uma vez)

1. **Confirme o plano Cloudflare**: precisa ser Workers Paid (US$5/mês) — Containers não existe no plano grátis.
2. **Gere um Cloudflare API Token** (Workers/Containers → Edit) e cadastre como secret `CLOUDFLARE_API_TOKEN` no GitHub (Settings → Secrets → Actions do repositório), junto com `CLOUDFLARE_ACCOUNT_ID`. Isso é o que permite o workflow `.github/workflows/deploy-video-editor.yml` fazer `wrangler deploy` automaticamente.
3. **Preencha os IDs reais em `wrangler.toml`**: os campos `id` (KV) e `bucket_name` (R2) estão como placeholder — pegue os valores reais no dashboard (Workers & Pages → o projeto Pages principal → Settings → Bindings → `PMIA_KV` e `PMIA_MEDIA`). É o MESMO KV/bucket que o projeto principal já usa — os jobs ficam visíveis dos dois lados.
4. **Gere um secret compartilhado** pra autenticar as chamadas do projeto principal pra este Worker:
   ```
   npx wrangler secret put VIDEO_EDITOR_SECRET
   ```
   e cadastre o MESMO valor no projeto Pages principal (dashboard → Settings → Variables and Secrets → `VIDEO_EDITOR_SECRET`), pra `functions/_middleware.ts` conseguir autenticar.

## Deploy manual (antes do CI estar configurado, ou pra testar)

```
cd workers/video-editor
npm install
npx wrangler deploy
```

## Testes

```
npm test
```

Cobre só a lógica pura (montagem do `.ass` com karaokê, montagem dos argumentos do ffmpeg por operação) — não executa ffmpeg de verdade nem faz deploy. Não foi possível testar o Container/Durable Object rodando de verdade neste ambiente de desenvolvimento (sem acesso ao Docker/Cloudflare); validação real precisa acontecer após o primeiro deploy.
