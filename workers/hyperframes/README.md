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

**Sem terminal, pela aba Actions** — é o caminho normal aqui:

1. no repositório, **Actions → Deploy do Worker HyperFrames → Run workflow**;
2. o resumo do job termina com a **URL do Worker** e a tabela das variáveis
   para colar no Pages.

Antes de publicar, o workflow constrói a imagem e confere o `/ready`. Uma
imagem que nem sobe não chega a ser publicada — sem esse portão, a falha só
apareceria no primeiro vídeo que você tentasse gerar.

Ele precisa de dois secrets do repositório (**Settings → Secrets and variables
→ Actions**), que só você pode cadastrar:

| secret | para quê |
|---|---|
| `CLOUDFLARE_API_TOKEN` | publicar na sua conta |
| `CLOUDFLARE_ACCOUNT_ID` | idem |
| `HYPERFRAMES_SECRET` | opcional — se estiver aqui, o workflow o envia ao Worker sozinho |

Com terminal, o equivalente é:

```bash
cd workers/hyperframes
npm install
npx wrangler secret put HYPERFRAMES_SECRET   # o mesmo valor vai no projeto Pages
npx wrangler deploy
```

### Preview isolado

`npx wrangler deploy --env preview` publica
`postmulti-ia-hyperframes-preview`, sem substituir o Worker de produção. O
workflow `preview-hyperframes.yml` faz essa publicação somente na branch de
correção e executa o fluxo Worker → Durable Object → Container → R2 com uma
narração TTS de teste. O job e o objeto usam o prefixo
`preview-validation`, embora KV e R2 sejam os mesmos do aplicativo, para que a
validação exercite os bindings reais sem colidir com renders de usuários.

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

Fixas no `Dockerfile`: `hyperframes@0.8.31`, Node 22.

O `chrome-headless-shell` ainda está em `stable`, que é alvo móvel. A build
grava a versão que realmente baixou em `/app-renderer-version.json` dentro da
imagem:

```bash
docker build -t hf-renderer .
docker run --rm hf-renderer cat /app-renderer-version.json
```

O `ARG CHROME_HEADLESS_SHELL` está fixado na versão validada pelo smoke test;
este comando confirma que a build continua usando a mesma versão.

## Smoke test

**Sem Docker na mão? Rode pelo GitHub.** É o caminho normal aqui — o workflow
`.github/workflows/smoke-hyperframes.yml` constrói a imagem, sobe o container e
renderiza no runner. Ele dispara sozinho a cada push que mexa neste diretório.

Na aba **Actions** do repositório, abra a execução mais recente de *Smoke test
do renderer HyperFrames*. O resumo traz, em tabela:

- as **versões dentro da imagem** — inclusive o número do `chrome-headless-shell`
  para fixar no Dockerfile;
- a resposta do `/ready`;
- duração, resolução, FPS, codecs, pixel format, bitrates, áudio e tamanho do MP4.

E o vídeo fica em **Artifacts → `smoke-video`**, para baixar e assistir.

Com Docker local, o mesmo teste roda assim:

```bash
./smoke/run.sh
```

Constrói a imagem, sobe o container, espera o `/ready` e renderiza
`smoke/composition.html` (9:16, exatamente 10 s, três cenas e áudio de teste a
48 kHz). O perfil Final usa CRF 18 e o script registra o resultado completo do
`ffprobe` no fim.

`ready` respondendo `503` significa que a imagem subiu sem uma das três peças
(hyperframes, ffmpeg, chrome-headless-shell) — não adianta seguir para o render.

### O que já foi verificado, e o que não foi

A composição foi validada de verdade com `hyperframes check` na versão 0.8.31:
**0 erros, 0 avisos, 9 amostras de layout, 12/12 de contraste**. Duas correções
saíram dessa verificação, e as duas valem para qualquer composição futura:

1. **nada de biblioteca por CDN.** Com o GSAP do template oficial, o check
   falhou com `ERR_TUNNEL_CONNECTION_FAILED` → `gsap is not defined` →
   `Timeline did not advance under seek`. A animação virou CSS puro;
2. **`data-no-timeline` no `#root`** quando não há `window.__timelines`. Sem
   ele o motor **espera 45 segundos** por uma timeline que nunca chega, em
   TODO render.

**Não verificado:** a imagem Docker em si — não há daemon de Docker no ambiente
onde ela foi escrita. O `smoke/run.sh` existe justamente para isso ser provado
antes do deploy.

### Rede em tempo de render — pendência

O compilador busca fontes no Google Fonts durante o render e guarda em
`/root/.cache/hyperframes/fonts`:

```
[Compiler] Fetched 11 font face(s) for "Inter" from Google Fonts
```

Isso apareceu mesmo numa composição que pede Liberation/Arial, então parece ser
comportamento padrão, não algo que a composição pediu. Consequência prática: o
Container provavelmente precisa de saída para `fonts.googleapis.com`, ou o
cache precisa ser preenchido durante a build.

**Confirme isso no primeiro render real.** Se aparecer lentidão ou fonte
errada, este é o primeiro suspeito — e a solução é aquecer o cache no
Dockerfile, não desistir da fonte.
