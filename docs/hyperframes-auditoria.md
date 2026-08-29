# HyperFrames no PostMulti IA — Auditoria e relatório de impacto

**Fase 1 do plano. Nenhum código do aplicativo foi alterado.**

Este documento responde à pergunta que o plano manda responder antes de
programar: *o que já existe, e onde o plano bate ou não bate com a realidade
deste repositório?*

A conclusão curta: **o plano é viável, mas quatro premissas dele não valem
aqui.** Duas delas mudam a arquitetura, e uma evitaria construir do zero uma
infraestrutura que já está pronta e funcionando.

---

## 1. O que existe hoje

### Frontend
React 18 + TypeScript + Vite, Tailwind e shadcn/ui. Rotas em `src/App.tsx`,
telas em `src/pages/` (28 telas), serviços de browser em `src/services/`.

### Backend
**Cloudflare Pages Functions** — 54 arquivos em `functions/api/`, mais o
`functions/_middleware.ts`, que acumula duas funções: o servidor MCP (84
ferramentas) e o servidor de autorização OAuth 2.1.

### Autenticação
`cf-shared/session.ts`. **Uma senha só** (`APP_PASSWORD`) e um token de sessão
assinado com HMAC. Sem banco, sem tabela de usuários.

> **Não existe conceito de usuário nem de workspace.** O aplicativo tem um
> dono. Isto invalida `user_id`, `workspace_id` e o caminho
> `hyperframes/users/{userId}/` do plano — ver desvio 4.

### Banco de dados e ORM
**Não existem.** Nem SQL, nem D1, nem Prisma/Drizzle/Knex — confirmado no
`package.json`. A persistência é:

- **Cloudflare KV** (`PMIA_KV`) — um array JSON por chave (`meta_accounts`,
  `api_keys`, `media_library`, `max_conv:<id>`…), com os utilitários em
  `cf-shared/kvStore.ts`;
- **Cloudflare R2** (`PMIA_MEDIA`) — arquivos, servidos por `/media/<chave>`.

> **Não há sistema de migrations.** As "migrations 001/002" do plano não têm
> onde existir — ver desvio 1.

### R2 e uploads
`cf-shared/mediaStore.ts` grava no R2 e devolve `{origin}/media/<chave>`. As
chaves hoje são planas (`2026-08-26/<hash>.mp4`), sem hierarquia por projeto.

### Biblioteca de mídia
`cf-shared/mediaLibrary.ts` + `functions/api/media-library.ts` +
`src/services/mediaLibraryService.ts`. Tem pastas, tipo deduzido da extensão
(`inferKind`), cópia para o bucket e o componente `MediaLibraryPicker`.
`rememberMedia()` é o ponto de entrada — é por aqui que o HyperFrames deve
entregar o MP4 pronto (Fase 22 do plano).

### Filas
**Nenhuma Cloudflare Queue existe no projeto.** O único "queue" no código é
uma lista de DMs pendentes no KV (`cf-shared/commentAutomations.ts`), sem
relação com filas da plataforma.

### Editor de vídeo — o achado principal
`workers/video-editor/` é um **Worker separado, com `wrangler.toml` próprio**,
e já contém quase toda a infraestrutura que o plano manda criar:

| Peça | Estado |
|---|---|
| Cloudflare Container | **existe** (`[[containers]]`, `instance_type = "standard-4"`, 4 vCPU / 12 GiB) |
| Durable Object orquestrador | **existe** (`VideoJob`, com `new_sqlite_classes`) |
| Dockerfile | **existe** — Node 22 bookworm-slim, FFmpeg, fontes (Liberation/DejaVu/Noto) |
| Servidor no container | **existe** (`container/server.mjs`), com `GET /health` e `POST /run` |
| Estados do job | **existe** — `queued → downloading → processing → uploading → done/error`, com `failedStage` |
| Status que sobrevive a reload | **existe** — gravado no KV, não no frontend |
| Progresso real por etapa | **existe** — o container chama de volta `/jobs/:jobId/progress` com segredo |
| Auth Worker → Container | **existe** — `VIDEO_EDITOR_SECRET` |
| Upload do resultado no R2 | **existe** |
| `max_instances` | **existe** — 5 |
| Testes | **existem** — 8 arquivos de teste |

**O que falta para o HyperFrames: Chromium.** O container tem FFmpeg e fontes,
mas nenhum navegador — e o HyperFrames renderiza HTML em Chrome headless.

### Publicação
`src/services/directPublish.ts` (Meta/YouTube/LinkedIn direto, com resultado
conta a conta) e o caminho Zernio (`lateService`). Telas: `/compose` e
`/publicar-direto`. Credenciais ficam no KV, longe do renderer — como o plano
exige.

### Central Scraper, Review, IA, MCP
- Scraper: `cf-shared/scraping.ts` (Jina, Firecrawl, Tavily, Exa) + `/scraping`.
- Review: `cf-shared/contentStudio.ts`, `reviewBlocks.ts`, `longForm.ts`, `affiliate.ts`.
- IA: `cf-shared/serverAi.ts` + `aiModels.ts`. **Já existe a abstração de
  provider e a regra de custo do dono** — padrão Luna, e Terra/Sol só com
  autorização explícita. O provider de vídeo do plano (Fase 15) deve entrar
  aqui, não como camada nova.
- TTS: `functions/api/text-to-speech.ts` já existe.
- MCP: `functions/_middleware.ts`, com `TOOLS` e `callTool` já exportados.

---

## 2. Os quatro desvios que mudam o plano

### Desvio 1 — Não há banco relacional, ORM nem migrations

O plano pede `video_projects` e `video_render_jobs` em SQL, com migrations
numeradas. Aqui não existe nada disso.

**Adaptação proposta:** manter os MESMOS campos, mas como registros no KV
(`hf_project:<id>`, `hf_job:<id>`, mais índices `hf_projects` / `hf_jobs`),
seguindo o padrão de `cf-shared/kvStore.ts` — que é como todo o resto do
aplicativo guarda estado.

Cuidado obrigatório: o KV aceita **uma escrita por segundo por chave**.
Progresso de render atualiza com frequência. O `cf-shared/kvWriter.ts`, criado
esta semana justamente por causa desse limite, precisa ser usado aqui — sem
ele o job perde atualizações em silêncio.

Alternativa mais forte para o job: o `VideoJob` já usa **SQLite do Durable
Object**, que não tem esse limite. Recomendo o estado quente do render no DO e
só o registro final no KV.

### Desvio 2 — O aplicativo é Pages, e Pages não consome Queue nem hospeda Container

Verificado na documentação da Cloudflare:

> *"You cannot currently configure a queues consumer with Pages Functions."*
>
> *"You cannot create and deploy a Durable Object within a Pages project."*

Ou seja: `functions/api/hyperframes/*` pode **criar** o job e até produzir para
uma Queue, mas **não pode** consumi-la, nem falar com um Container, nem
hospedar um DO.

**Consequência:** o renderer é obrigatoriamente um Worker separado. Que é
exatamente o que `workers/video-editor` já é.

### Desvio 3 — A Queue provavelmente é infraestrutura duplicada

O plano pede `postmulti-video-render`. Mas:

1. o desacoplamento que a Queue traria **já é feito** pelo Durable Object;
2. como Pages não consome, a Queue exigiria um **terceiro** Worker só para ser
   consumidor;
3. o próprio template Cloudflare do HyperFrames usa **"RenderContainer Durable
   Object"** — não uma Queue.

**Recomendação:** começar sem Queue, reusando o padrão DO já em produção. A
Queue vira necessária quando houver disputa por instâncias (fila de espera com
prioridade e retry gerenciado pela plataforma) — e aí entra como melhoria
medida, não como suposição.

Isto é um desvio consciente do documento. Registro aqui para a decisão ser sua.

### Desvio 4 — Não existe usuário; existe o dono

`user_id`, `workspace_id` e `hyperframes/users/{userId}/` pressupõem
multi-inquilino. Aqui há uma senha e um dono.

**Adaptação:** manter a hierarquia de pastas do plano (ela é boa e evita
arquivo solto na raiz), mas sem o nível de usuário:

```
hyperframes/projects/{projectId}/source|audio|images|video/
hyperframes/projects/{projectId}/renders/{jobId}/composition.json|output.mp4|thumbnail.jpg|render.json
```

O critério de aceite 18 do plano ("outro usuário não acessa o arquivo") não se
aplica hoje. O que se aplica: o R2 **não pode ser público**, e o acesso passa
pela sessão do PostMulti, como já acontece em `/media/<chave>`.

---

## 3. Verificação das premissas externas

| Afirmação do plano | Verificado |
|---|---|
| HyperFrames existe, Apache 2.0, `heygen-com/hyperframes` | **confirmado** |
| Pacote npm `hyperframes`, `npx hyperframes init` | **confirmado** |
| Requisitos: Node.js 22+ e FFmpeg | **confirmado no README** |
| Existe caminho documentado para Cloudflare | **confirmado** — TanStack Start em Workers + RenderContainer Durable Object |
| Containers exigem Workers Paid | **confirmado** — e o projeto já usa (video-editor) |
| Dockerfile do plano instala `chromium` do Debian | **NÃO verificado** — o README não fixa versão nem nomeia o navegador. Antes do Dockerfile é preciso ler o renderer instalado e ver se ele espera Chrome do sistema, Puppeteer ou Playwright. O plano manda não copiar dependência de tutorial: vale para o próprio plano. |

---

## 4. O que reusar, e o que é realmente novo

**Reusar (não recriar):**
`workers/video-editor` como base do renderer · `PMIA_KV` e `PMIA_MEDIA` ·
`cf-shared/kvStore.ts` e `kvWriter.ts` · `cf-shared/session.ts` ·
`cf-shared/timeout.ts` (prazo em toda espera — criado esta semana) ·
`mediaLibrary`/`rememberMedia` para a entrega final · `serverAi`/`aiModels`
para o roteiro · `text-to-speech` para narração · `directPublish` para publicar.

**Construir de fato:**
1. Chromium no container e o binário do HyperFrames (a lacuna real);
2. `hf_project` / `hf_job` no KV, com máquina de estados explícita;
3. `functions/api/hyperframes/*` — criar, editar, renderizar (202), status,
   resultado, cancelar, repetir;
4. idempotência por hash de `projectId + versão da composição + settings`;
5. templates versionados (`news-vertical-v1` etc.);
6. tela HyperFrames Studio, **ao lado** do editor atual;
7. flag `HYPERFRAMES_ENABLED`, desligada por padrão.

---

## 5. Decisão: Worker novo — e a correção de um argumento errado

**Decidido: `workers/hyperframes`, Worker novo com container novo.**

### Correção

A primeira versão deste relatório argumentou contra estender o Worker do editor
dizendo que *"a imagem cresce muito com o Chromium e piora a partida a frio
dele"*. **Isso estava errado.** Um Worker aceita VÁRIOS containers, cada um com
`class_name`, `image` e `max_instances` próprios — as duas imagens ficariam
separadas e a do editor continuaria pequena.

Container novo é inevitável nas duas opções: o que falta é o Chromium, e ele
mora na imagem.

### O motivo verdadeiro

**Deploy e rollback.** Com um Worker só existe um `wrangler.toml` e um deploy:
um deploy ruim do renderer derruba o editor junto, e o rollback de versão do
renderer (Fase 29) arrasta o editor com ele.

E `HYPERFRAMES_ENABLED` não protege disso — a flag desliga a funcionalidade
para o usuário, mas não impede uma imagem que não constrói ou um deploy que
falha. Contra isso só existe separação.

O peso extra dessa decisão vem do histórico: as primeiras semanas do renderer
vão ser uma sequência de containers estourando memória até acertar o tamanho da
instância. O comentário sobre OOM no `wrangler.toml` do editor é a cicatriz
dessa mesma descoberta, feita com ffmpeg — Chromium é mais faminto. Essas
quedas não podem alcançar o editor.

Custo: um `wrangler.toml` e um deploy a mais. Cobrança de Container é por uso,
então declarar o segundo não cria custo fixo.

Risco assumido: código comum ao editor (download, tipos) pode divergir se for
copiado. Tratar importando de `cf-shared/`, e avisar antes de duplicar.

---

## 6. Bindings, variáveis e segredos necessários

No Worker novo (`workers/hyperframes/wrangler.toml`):

- `[[containers]]` com `class_name = "RenderJob"` e `instance_type` a definir
  por benchmark (Chromium + FFmpeg pede mais que o editor atual);
- `[[durable_objects.bindings]]` → `RENDER_JOB`;
- `[[kv_namespaces]]` → `PMIA_KV` (mesmo namespace do Pages);
- `[[r2_buckets]]` → `PMIA_MEDIA` (mesmo bucket);
- segredo `HYPERFRAMES_SECRET` (Worker → Container).

No projeto Pages:

- `HYPERFRAMES_ENABLED` — `false` por padrão;
- `HYPERFRAMES_WORKER_URL` — URL do Worker do renderer;
- `HYPERFRAMES_SECRET` — o mesmo segredo, para as chamadas Pages → Worker.

Sem migrations: não há banco.

---

## 7. Fase 2 — o que a leitura do pacote revelou

O passo 1 ("ler o renderer antes de escrever o Dockerfile") valeu o esforço: o
Dockerfile do plano teria quebrado de três formas.

O pacote `hyperframes@0.8.17` **traz o próprio Dockerfile oficial** em
`dist/docker/Dockerfile.render`. Comparado ao "Dockerfile conceitual" do plano:

| Plano | Realidade |
|---|---|
| `ENV CHROME_PATH=/usr/bin/chromium` | a variável é `PUPPETEER_EXECUTABLE_PATH` — o pacote usa `puppeteer-core`, que não embute navegador |
| instala só `chromium` | faltam `libnss3`, `libgbm1`, `libgtk-3-0` e mais dez: sem elas o Chrome nem sobe |
| — | falta o `chrome-headless-shell`, que é o que destrava a captura determinística por BeginFrame. Sem ele renderiza, mas perde o "mesma entrada, mesma saída" que é a razão de existir do HyperFrames |

Outras dependências relevantes: `sharp` e `onnxruntime-node` são nativas, então
a base tem de ser glibc (bookworm), nunca musl/alpine. `engines: node >= 22`
bate com a imagem que o editor já usa.

**A Cloudflare só aceita imagem `linux/amd64`** (verificado). Isso elimina todo
o galho arm64 do Dockerfile oficial — que existe porque o chromium arm64 do
Debian trava com SIGTRAP. Para nós é código morto, e código morto em Dockerfile
é armadilha para quem for mexer depois.

**Pendência honesta:** não consegui fixar a versão exata do
`chrome-headless-shell` — `googlechromelabs.github.io` está bloqueado pelo
proxy de saída deste ambiente. Ficou como `ARG` em `stable`, e a build grava em
`/app-renderer-version.json` a versão que realmente baixou. O README diz como
ler e fixar antes de produção. Enquanto isso não for feito, a imagem **não é
reproduzível**.

## 8. Ordem a partir daqui

1. ~~Ler o renderer e confirmar o navegador~~ — **feito**.
2. ~~Criar `workers/hyperframes` com Container + DO e `/health` + `/ready`~~ — **feito**.
3. Smoke test do plano: 3–5 s, 720p, texto + imagem → R2. Sem IA, sem TTS.
4. Estado do job, API com 202, polling, cancelar, repetir, idempotência.
5. Flag e tela Studio mínima.
6. Templates iniciais, depois IA estruturada, TTS/captions.
7. Entrega na biblioteca de mídia; publicação pelo publisher atual.
8. MCP por último, chamando a API — nunca o Container.

Regressão do PostMulti a cada etapa: `npm run typecheck`, `npx vitest run`,
`npm run lint`, `npm run build`.
