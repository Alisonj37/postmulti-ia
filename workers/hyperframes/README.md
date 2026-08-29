# Renderer do HyperFrames Studio

Worker separado que executa o HyperFrames dentro de um Cloudflare Container.
**Nada aqui roda no projeto Pages** — Pages Functions não hospedam Container
nem Durable Object (documentação da Cloudflare), então o renderer é
obrigatoriamente um Worker próprio.

Contexto e decisões: `docs/hyperframes-auditoria.md`.

## Por que separado do `workers/video-editor`

Os dois poderiam morar no mesmo Worker — um Worker aceita vários containers,
cada um com sua imagem. Não é limitação técnica, é risco: com um Worker só
existe um deploy, e um deploy ruim do renderer derrubaria o editor de vídeo,
que funciona hoje. Separados, o rollback de cada um é independente.

## Pré-requisitos

- Plano **Workers Paid** (Containers não existem no grátis);
- imagem **linux/amd64** — é o que a Cloudflare aceita.

## Deploy

```bash
cd workers/hyperframes
npm install
npx wrangler secret put HYPERFRAMES_SECRET   # o mesmo valor vai no projeto Pages
npx wrangler deploy
```

Antes do primeiro deploy, troque no `wrangler.toml` o `id` do KV e o
`bucket_name` do R2 pelos reais (dashboard → Workers & Pages → projeto Pages →
Settings → Bindings).

No projeto **Pages**, configure:

| Variável | Para quê |
|---|---|
| `HYPERFRAMES_ENABLED` | `false` por padrão. Desliga o módulo inteiro sem deploy. |
| `HYPERFRAMES_WORKER_URL` | URL deste Worker. |
| `HYPERFRAMES_SECRET` | O mesmo segredo do `wrangler secret` acima. |

## Rotas

| Rota | Auth | O que faz |
|---|---|---|
| `GET /health` | aberta | o Worker subiu |
| `POST /render` | segredo | cria o job, responde **202** com `jobId` |
| `POST /jobs/:id/progress` | segredo | o Container avisa a etapa atual |

O **status não é lido por aqui**: fica em `PMIA_KV` na chave `hf_job:<id>`, e a
Pages Function lê direto do mesmo namespace. Menos uma ida e volta a cada
polling.

## Dentro do Container

`GET /health` (processo vivo) e `GET /ready` (confere hyperframes, ffmpeg e
chrome-headless-shell). `POST /render` recebe a composição, renderiza e devolve
o MP4 por streaming — quem grava no R2 é o Durable Object. **O Container não
conhece o R2 nem token de rede social nenhum.**

## Versões

Fixas no `Dockerfile`: `hyperframes@0.8.17`, Node 22.

O `chrome-headless-shell` ainda está em `stable`, que é alvo móvel. A build
grava a versão que realmente baixou em `/app-renderer-version.json` dentro da
imagem:

```bash
docker build -t hf-renderer .
docker run --rm hf-renderer cat /app-renderer-version.json
```

Pegue o número que aparecer e fixe em `ARG CHROME_HEADLESS_SHELL` **antes de
produção** — só aí a imagem passa a ser reproduzível.

## Smoke test

```bash
docker build --platform linux/amd64 -t hf-renderer .
docker run --rm -p 8080:8080 hf-renderer &
curl -s localhost:8080/ready    # {"ok":true,"hyperframes":true,"ffmpeg":true,"chromium":true}
```

`ready` respondendo `503` significa que a imagem subiu sem uma das três peças —
não adianta seguir para o render.
