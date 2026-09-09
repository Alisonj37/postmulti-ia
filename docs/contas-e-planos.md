# PostMulti IA com contas de cliente

O aplicativo passa a funcionar como qualquer serviço com assinatura: **uma
produção só**, o cliente cria conta, o dono libera o acesso, o plano vence
sozinho. Cada cliente cadastra as **próprias** chaves de API e as próprias
contas de rede social. O dono não entrega chave nenhuma — entrega acesso.

```
  cliente cria conta ──► estado AGUARDANDO ──► dono libera ──► ATIVA (com prazo)
        │                      │                                    │
        │                entra e vê a tela,                    usa tudo: posts,
        │                não usa nada                          vídeo, artigos, MCP
        │                                                            │
        └──────────────── painel do dono ◄──────────────────── vence sozinho
                     (quem entrou, quem pagou, liberar/suspender)
```

## O que o dono controla, e só isso

Ver quem se cadastrou, liberar o acesso quando o plano for pago, renovar,
suspender. Nada mais precisa de intervenção: o vencimento chega sozinho e o
bloqueio é automático.

## O que é do cliente

Tudo o que faz o aplicativo funcionar para ele:

- chaves de API — Zernio, BytePlus, Kie.ai, OpenAI, o que ele usar;
- contas conectadas — Meta Business, LinkedIn, YouTube/Google Cloud, TikTok;
- o site WordPress dele;
- o conteúdo que ele produz: posts, vídeos, artigos, biblioteca de mídia.

Nada disso é do dono, e nada disso é compartilhado entre clientes.

## Isolamento: a parte que não pode falhar

Hoje o dado do dono mora em chaves globais do KV — `api_keys`, `profiles`,
`video_job:<id>`. Com dois clientes, isso seria o dado de um aparecendo para o
outro.

A partir de agora **toda** chave de dado de cliente passa por
`chaveDaConta(contaId, chave)` → `c:<id>:<chave>`, e todo arquivo no R2 por
`pastaDaConta(contaId)` → `contas/<id>/`. A regra vale sem exceção, e o motivo
de existir uma função em vez de cada rota montar a string é justamente que o
erro seria **silencioso**: nada quebra, só aparece o dado errado para a pessoa
errada.

## Estados de uma conta

| estado | o que significa | usa o aplicativo? |
|---|---|---|
| `aguardando` | cadastrou-se, o dono ainda não liberou | não |
| `ativa` | liberada, com data de vencimento | sim, até vencer |
| *vencida* | passou da data (calculado, não guardado) | não |
| `suspensa` | o dono travou — atraso, abuso | não |

**"Vencida" é calculado, não guardado.** Um estado guardado dependeria de
alguém rodar uma varredura no horário certo, e a conta ficaria aberta até a
varredura passar.

**Renovar cedo soma ao que resta**, em vez de recomeçar de hoje — senão renovar
antes de vencer custaria dias ao cliente, e ninguém renovaria antes de vencer.

## Senha

PBKDF2-SHA256 com 100 mil iterações e sal por conta. Senha em texto puro é
indefensável e hash rápido cai em minutos numa placa de vídeo.

Isso custa CPU: **no plano gratuito da Cloudflare o limite é 10 ms de CPU por
requisição e este cálculo estoura sozinho; no plano pago o padrão é 30
segundos.** O PostMulti IA já roda em plano pago por causa dos contêineres do
HyperFrames, então cabe com folga — mas num eventual plano gratuito o login
quebraria.

## O dono

É o e-mail em `PMIA_DONO_EMAIL`. **Sem essa variável, ninguém é dono** — nem o
primeiro que se cadastrar. Um painel que se abre para quem chegar primeiro seria
pior que não ter painel.

## Fases

| # | o que | estado |
|---|---|---|
| 1 | Contas: cadastro, senha, planos, liberação, painel (núcleo) | **pronto** |
| 2 | Sessão com identidade (`uid` dentro do token) | **pronto** |
| 3 | Rotas: `/api/cadastrar`, `/api/entrar`, `/api/minha-conta`, `/api/admin/contas` | **pronto** |
| 4 | **Isolamento**: todas as rotas, inclusive as que rodam sem sessão | **pronto** |
| 5 | Bloqueio no middleware: conta não liberada não usa módulo nenhum | **pronto** |
| 6 | Telas: cadastro, "aguardando liberação", "plano venceu", painel do dono | **pronto** |
| 7 | MCP por conta: cada cliente com o token dele | **pronto** |
| 8 | Pagamento (opcional — hoje quem libera é o dono, na mão) | falta |

A **Fase 4 é a arriscada**, e por isso vai em pedaços. O mecanismo está pronto
e testado (`cf-shared/kvDaConta.ts`): a rota continua pedindo `"api_keys"` e o
embrulho traduz para `c:<conta>:api_keys`. Já foram convertidas as três rotas
mais sensíveis — `keys.ts`, `profiles.ts` e `media-library.ts`.

Hoje são **37 rotas isoladas**: contas de rede social, publicações, históricos,
automações, links de afiliado, geração de imagem e vídeo, WordPress, o Max.
Onde a rota espalha o `env` por várias funções — Max, BytePlus, OAuth da Meta —
o escopo entra **uma vez**, no `env` que segue adiante, em vez de em cada função
que ele atravessa.

As três últimas — `instagram-webhook`, `process-comment-queue` e
`watch-instagram` — rodam **sem sessão**: o webhook chega da Meta, o agendador
dispara de fora. Não havia de quem herdar o escopo, e por isso ficaram para o
fim. A solução foi a mais simples que funciona: **passar por todas as contas
liberadas**, uma de cada vez (`cf-shared/varredura.ts`). Quem tiver regra para
aquele evento age; quem não tiver, não faz nada. Não existe índice para manter
em dia — e índice desatualizado é automação que silenciosamente para de
responder, pior que uma volta a mais.

Duas consequências que valem por si:

**Suspender também para as automações.** Só conta liberada entra na varredura.
Se o suspenso continuasse respondendo comentário sozinho, o bloqueio seria só da
tela — e a automação é justamente a parte que trabalha sem ninguém olhando.

**Erro numa conta não derruba as outras.** São clientes diferentes: a fila de um
não pode ficar parada porque a de outro tem um dado torto.

O **placar** vive em `src/test/isolamento.test.ts` e agora está **zerado**: de
placar de dívida virou alarme para rota nova — qualquer uma que mexa no KV sem
escopo quebra o teste. E há um segundo teste contra o conserto preguiçoso:
apagar nomes da lista sem converter rota nenhuma faria o primeiro passar.

**A conta do dono herda as chaves globais antigas** — leitura cai na chave
velha quando a nova ainda não existe, e cada dado migra sozinho no primeiro
salvamento. Nenhuma outra conta herda nada: se herdasse, o cliente novo abriria
o aplicativo enxergando (e gastando) a chave de API do dono.

## A trava do plano

Fica em `functions/_middleware.ts`, por onde **toda** requisição de `/api/`
passa antes de chegar na rota. Copiar a trava em cinquenta rotas faria a rota
número cinquenta e uma nascer destravada — e ninguém repararia, porque
destravado é o estado que funciona.

Três coisas que a trava **não** pega, cada uma por um motivo:

- **As rotas que explicam o bloqueio** (`/api/minha-conta`, `/api/entrar`,
  `/api/cadastrar`, `/api/auth-status`, `/api/login`, saúde). Se a trava
  pegasse a rota que conta o motivo, a tela mostraria um erro seco.
- **O dono**, nem pela própria conta. Um dono trancado pelo sistema não teria
  como destrancar ninguém.
- **Requisição sem sessão**, que segue para a rota decidir. Do contrário a
  trava quebraria o webhook do Instagram e a checagem de saúde, que não têm
  nada a ver com plano.

A resposta é **403 com o motivo em português** — 402 "Payment Required"
descreveria só um dos casos, e nenhum cliente HTTP faz nada útil com ele.

## As rotas

| rota | quem usa | o que faz |
|---|---|---|
| `POST /api/cadastrar` | qualquer um | cria a conta (nasce aguardando) e já devolve sessão |
| `POST /api/entrar` | cliente | entra e recebe sessão **e** o veredito |
| `GET /api/minha-conta` | cliente | o que a tela usa para decidir o que mostrar |
| `POST /api/minha-conta` | cliente | troca a própria senha (exige a senha atual) |
| `GET /api/admin/contas` | **dono** | lista todas as contas com o veredito de cada uma |
| `POST /api/admin/contas` | **dono** | `liberar` (com dias), `suspender`, `reativar` |

Três decisões dessas rotas que parecem detalhe e não são:

**Quem ainda não foi liberado entra mesmo assim.** Recusar a entrada deixaria a
pessoa sem ter onde ler o que está faltando, e o suporte viraria adivinhação.
Ela entra, e a tela mostra "aguardando liberação".

**Senha errada e e-mail inexistente dão a mesma resposta.** Mensagens diferentes
entregariam de graça a lista de quem é cliente.

**Trocar a senha exige a senha atual, mesmo com sessão válida.** Um token
roubado não pode virar troca de senha — é assim que se perde a conta de vez.

E o painel responde a mesma coisa para "não entrou" e "entrou mas não é dono": a
existência do painel não é informação que um cliente precise confirmar.

## As telas

| tela | onde | para quem |
|---|---|---|
| Entrar / Criar conta | `/login` | cliente. Só aparece com o regime ligado; sem ele, continua a senha do dono |
| Acesso bloqueado | qualquer página protegida | cliente aguardando, vencido ou suspenso |
| Clientes | `/clientes` | **dono**, e o item de menu só aparece para ele |

A tela de bloqueio traz um botão **"Já paguei, conferir"**. Quando o dono
libera, nada avisa a tela do cliente — sem esse botão, a pessoa teria de
descobrir sozinha que precisa recarregar. E ela sempre diz o que fazer: no caso
do plano vencido, avisa que **os dados continuam guardados**, que é a primeira
pergunta de quem vê aquela tela.

No painel, liberar tem três botões (7, 30 e 365 dias). Quando a conta já tem
prazo, eles viram `+7d`, `+30d`, `+365d` — porque **renovar soma ao que resta**,
e o rótulo precisa dizer a verdade sobre o que o clique faz.

## O MCP de cada cliente

O servidor MCP tem 84 ferramentas — publicar, apagar vídeo, editar site — e era
aberto por **um** token só, o `MCP_ACCESS_TOKEN` do dono. Com clientes, isso
seria cada um trabalhando sobre os dados de todos.

Agora cada conta gera o próprio token em `/meu-mcp`. Quando ele chega, o
servidor descobre de quem é e **troca o KV uma única vez**, antes de despachar a
ferramenta: as 84 passam a enxergar só aquela conta sem que nenhuma delas
precise saber que contas existem.

- **O token não fica guardado** — só a impressão SHA-256 dele. Vazar a base não
  dá acesso a ninguém, e por isso o token aparece **uma vez só**, na criação.
- **Gerar de novo revoga o anterior.** Dois tokens vivos para a mesma conta
  seriam um deles esquecido em algum lugar, valendo para sempre.
- **O plano vale aqui também**: conta suspensa ou vencida não usa o MCP, e ouve
  o motivo. Sem isso, bloquear alguém pela tela deixaria aberta justamente a
  porta com 84 ferramentas.
- **O token do dono continua enxergando tudo**, como sempre enxergou.

## Variáveis de ambiente

| variável | o que faz |
|---|---|
| `PMIA_CONTAS` | `"true"` liga o regime de contas. Ausente = aplicativo de dono único, como hoje. |
| `PMIA_DONO_EMAIL` | quem é o dono. **Sem ela, ninguém é.** |
| `APP_PASSWORD` | continua sendo a chave que assina as sessões, e a entrada do dono. |

## Pagamento

O dono continua podendo liberar na mão pelo painel. O que mudou é que **o
cliente também consegue se liberar sozinho, pagando** — que é o que torna
possível anunciar o produto sem alguém de plantão para liberar cada venda.

### O modelo é um só

O aplicativo já sabia liberar conta por N dias, e o vencimento é **calculado** a
partir de `expiraEm`. Isso continua sendo a única verdade sobre quem pode usar o
produto. Os dois provedores alimentam esse mesmo campo — nenhum deles vira dono
da resposta "esta conta pode usar?", porque duas fontes de verdade sobre acesso
é como se acaba com um cliente que pagou e está trancado.

| provedor | como cobra | por que está aqui |
|---|---|---|
| **Mercado Pago** | Checkout Pro **avulso**: Pix, boleto e cartão. Soma um ciclo de dias. | Pix converte no Brasil e cai na hora. A assinatura do Mercado Pago (*preapproval*) só aceita cartão — e Pix é o motivo de ele estar aqui. |
| **Stripe** | Assinatura de verdade: cobra o cartão sozinho a cada ciclo. Cada `invoice.paid` soma um ciclo. | Cartão do mundo todo e renovação automática. É o que atende o anúncio para fora do Brasil. |

### As três rotas

| rota | quem chama |
|---|---|
| `POST /api/pagamento/criar` | a tela de planos. **Está em `ROTAS_SEMPRE_ABERTAS`**: quem chega aqui é quase sempre quem está bloqueado, e uma trava nesta rota deixaria o cliente sem como pagar. |
| `POST /api/pagamento/mercadopago` | o Mercado Pago. Confere a assinatura (quando há segredo) **e sempre consulta a API** para saber o status de verdade. |
| `POST /api/pagamento/stripe` | o Stripe. Confere a assinatura, **obrigatoriamente**. |

### Variáveis do pagamento

Configurar só um dos dois é suportado: a tela pergunta ao servidor o que existe
e desenha apenas os botões que funcionam.

| variável | o que faz |
|---|---|
| `MERCADOPAGO_ACCESS_TOKEN` | credencial de produção do Mercado Pago. **Sem ela, o Mercado Pago não aparece na tela.** |
| `MERCADOPAGO_WEBHOOK_SECRET` | a chave secreta do webhook, no painel do Mercado Pago. Opcional, mas **recomendada** — ver abaixo. |
| `STRIPE_SECRET_KEY` | `sk_live_...` (ou `sk_test_...`). Sem ela, o Stripe não aparece na tela. |
| `STRIPE_WEBHOOK_SECRET` | `whsec_...`. **Obrigatória** para o Stripe funcionar: sem ela a rota recusa tudo. |
| `STRIPE_PRECO_PRO_MENSAL` | o `price_...` do plano Pro mensal, criado no painel do Stripe. |
| `STRIPE_PRECO_PRO_ANUAL` | idem, anual. |
| `STRIPE_PRECO_AGENCY_MENSAL` | idem, Agency mensal. |
| `STRIPE_PRECO_AGENCY_ANUAL` | idem, Agency anual. |

Os identificadores de preço do Stripe moram em variável, e não no código,
porque o mesmo código roda contra a conta de teste e a de produção — e os
identificadores são diferentes nas duas.

**No painel do Stripe**, aponte o webhook para `/api/pagamento/stripe` e assine
o evento `invoice.paid`. **No Mercado Pago** não é preciso configurar o
endereço: ele vai junto de cada preferência criada, então uma instalação nova
avisa o endereço certo sem ninguém lembrar de mexer no painel.

### Por que isso não é um buraco de segurança

As rotas de aviso são **públicas** — o Stripe e o Mercado Pago não têm sessão no
aplicativo. Quatro coisas seguram a porta:

1. **O preço nunca vem da tela.** A tela manda o id do plano e o ciclo; o valor
   é procurado no catálogo do servidor. Aceitar o valor do navegador é deixar o
   cliente digitar quanto quer pagar.
2. **A assinatura criptográfica é conferida** (HMAC-SHA256 nos dois). No Stripe
   ela é obrigatória: o corpo do evento *é* a resposta, e não há segunda
   consulta barata. Sem `STRIPE_WEBHOOK_SECRET`, a rota recusa tudo.
3. **No Mercado Pago, o status é sempre reconsultado na API dele.** O aviso traz
   só um número; a verdade vem da consulta com o nosso token. É o que torna
   inútil um aviso inventado — mesmo numa instalação sem o segredo configurado.
4. **Um pagamento só credita uma vez.** Os dois provedores reenviam o mesmo
   aviso: o Mercado Pago manda várias notificações, o Stripe repete até receber
   2xx. Sem a trava, quem pagasse um ano ganharia cinco — e ninguém reclamaria,
   então o defeito viveria para sempre.

Só `invoice.paid` credita no Stripe, e nunca `checkout.session.completed`: a
primeira cobrança dispara **os dois**, com identificadores diferentes, e
creditar em ambos passaria por baixo da trava de repetição. `invoice.paid` foi o
escolhido por ser também o que chega na renovação do ano seguinte.

## O que ainda não existe e vai precisar de decisão

- **Recuperar senha** exige enviar e-mail, e isso exige um serviço de e-mail
  (Resend, Postmark, MailChannels). Enquanto não houver, quem esquece a senha
  depende do dono trocar.
- **Cancelar a assinatura pela tela.** Hoje o cliente cancela no portal do
  Stripe (ou simplesmente não paga de novo, no Mercado Pago) e o acesso vence
  sozinho na data. Um botão de cancelar dentro do aplicativo exige o Customer
  Portal do Stripe, que é outra entrega.
- **Aviso de vencimento por e-mail**, pelo mesmo motivo de recuperar senha:
  depende de um serviço de e-mail.
- **Nota fiscal.** Nenhum dos dois provedores emite sozinho.
