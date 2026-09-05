# Licença do PostMulti IA: uma instalação por cliente, com controle central

Este documento junta três exigências:

1. **uma instalação por cliente** — cada cliente tem o aplicativo só dele,
   isolado, com as chaves de API dele (BYOK);
2. **controle de todos os clientes** — o dono precisa saber quem existe, em que
   versão está, e poder cancelar hoje quem parou de pagar;
3. **o código é privado** — o cliente **nunca** recebe o repositório. Ele tem
   acesso apenas ao aplicativo em produção.

A terceira decide as outras duas.

## Quem hospeda o quê

O cliente não instala nada e não vê código. **Quem publica é o dono**, a partir
do repositório privado: um projeto do Cloudflare Pages por cliente, com KV, R2 e
senha próprios.

```
   REPOSITÓRIO PRIVADO (do dono)
             │  o dono publica
             ├──────────────► Pages "pmia-cliente-a"  → KV_A, R2_A, senha A
             ├──────────────► Pages "pmia-cliente-b"  → KV_B, R2_B, senha B
             └──────────────► Pages "pmia-cliente-c"  → KV_C, R2_C, senha C
                                      │
                                      │ check-in assinado
                                      ▼
                              Central de licenças (do dono)
                              chave PRIVADA · painel · revogar
```

O cliente recebe **endereço e senha**. Mais nada.

### O que isso corrige no que eu tinha escrito antes

Eu havia registrado, quando o desenho previa o cliente hospedando o código, que
"quem hospeda o código pode editar o código" e que a licença era controle do uso
normal, não uma prisão. **Com o deploy nas mãos do dono, esse limite deixa de
existir**: não há como o cliente arrancar a verificação, porque ele não tem o
código. A licença passa a ser controle de verdade.

### E o que a licença acrescenta, já que o dono pode simplesmente apagar o projeto

Ordem. Vencimento que chega sozinho, sem alguém precisar lembrar; motivo que
aparece na tela do cliente ("licença vencida", "pagamento em atraso") em vez de
um erro seco; e um lugar único para ver todas as instalações — quem está ativo,
em que versão, quem parou de aparecer.

## As três decisões técnicas

### 1. Assinatura assimétrica (ECDSA P-256), não HMAC

Com HMAC, o segredo que **confere** a licença é o mesmo que a **emite**. Ele
teria de estar dentro de cada instalação, e uma cópia vazada permitiria emitir
licença vitalícia. Com ECDSA a instalação carrega apenas a chave **pública**:
confere tudo, não emite nada. A chave privada nunca sai da central.

### 2. A central cair não tranca ninguém

A sessão do aplicativo falha **fechada** de propósito (`cf-shared/session.ts`),
porque lá o risco é vazar chave de API. Aqui o risco é o inverso: a central fica
fora do ar meia hora e o cliente que pagou não trabalha.

Por isso há **carência** — sete dias por padrão, declarados na própria licença.
A instalação guarda a última autorização assinada e segue funcionando sem falar
com ninguém. Só depois da carência trava, e trava dizendo que o motivo é **falta
de contato** — não "licença inválida", que mandaria o cliente procurar problema
no lugar errado.

### 3. A revogação é grudenta, e a resposta traz um *nonce*

Uma vez que a central disse `revogada`, sumir com a central não desfaz; sai
disso apenas com uma resposta assinada dizendo `ativa`. E o *nonce* impede que
um "pode continuar" assinado de ontem seja repetido para sempre depois do
cancelamento.

## O que sai da instalação do cliente

Apenas: id da instalação, a licença que ela já tem, a versão do código e o
*nonce*. **Nenhuma chave de API, nenhum conteúdo, nenhum dado dos clientes
dele.** Há teste conferindo exatamente esse conjunto de campos.

## O ponto de confiança que sobra

Como o dono hospeda, as chaves de API que o cliente cadastra ficam no KV de um
projeto do dono. Criptografar em repouso (Fase 4) protege contra vazamento do
KV, mas não muda o fato de que a aplicação precisa da chave em claro para
chamar a OpenAI — quem opera a hospedagem sempre pode, tecnicamente, lê-la.

Isso é matéria de contrato, e o cliente merece ouvir a verdade em vez de uma
promessa técnica que não se sustenta.

## Limites da Cloudflare que decidem quando esse desenho aperta

| limite | valor | efeito aqui |
|---|---|---|
| Projetos do Pages por conta | **100** (não é aumentado de rotina) | teto de ~100 clientes por conta |
| Builds por mês | 500 no Free, 5.000 no Pro | cada publicação de cada cliente é um build |
| Builds simultâneos | 1 no Free, 5 no Pro | atualizar 30 clientes de uma vez fica em fila |

Passando de 100 clientes, o caminho da própria Cloudflare é **Workers for
Platforms**, que não tem limite de projeto. Não é problema para os primeiros
clientes, mas é bom saber onde a parede está antes de bater nela.

## O que já está pronto

| peça | onde | estado |
|---|---|---|
| Sessão falhando fechada, chaves fora do pacote do navegador | `cf-shared/session.ts`, `scripts/checar-bundle.mjs` | pronto (#169) |
| Verificação da licença, carência, revogação grudenta | `cf-shared/licenca.ts` | pronto |
| Contato com a central, com *nonce* e resposta assinada | `cf-shared/licenca.ts` | pronto |
| Rota de estado da licença | `functions/api/licenca.ts` | pronto |
| Bloqueio do aplicativo quando a licença não libera | `functions/_middleware.ts` | falta |
| A central: emitir licença, painel, revogar | serviço à parte, do dono | falta |
| Aviso na tela do cliente (vence em X dias, suspensa) | `src/` | falta |
| Roteiro de publicação de uma instalação nova | `docs/` | falta |

Tudo fica **desligado** enquanto `PMIA_LICENCA_ATIVA` não for `"true"`. A
instalação do dono não tem essa variável — nada muda para ele, hoje nem depois.

## Variáveis de ambiente de uma instalação de cliente

Definidas pelo dono em Cloudflare Pages → Settings → Environment variables, no
projeto daquele cliente:

| variável | o que é |
|---|---|
| `APP_PASSWORD` | a senha daquele cliente. Diferente em cada instalação. |
| `PMIA_LICENCA_ATIVA` | `"true"` liga o regime de licença. |
| `PMIA_LICENCA` | a licença assinada daquela instalação. |
| `PMIA_LICENCA_PUBKEY` | chave pública da central. Confere; não emite. |
| `PMIA_CENTRAL_URL` | endereço da central. Sem ela, a licença só vence — não revoga. |

Nenhuma delas é segredo do dono: a chave é pública por definição, e a licença só
vale para aquela instalação.

## O que vem a seguir, em ordem

1. **A central** — emitir licença, listar instalações, revogar. É o que dá o
   controle pedido; sem ela a licença só vence.
2. **O bloqueio** no middleware, lendo o veredito deste módulo.
3. **O aviso na tela** — vencimento próximo, suspensão, falta de contato.
4. **O roteiro de publicação**: criar o projeto do cliente, gerar senha, gerar
   licença, conferir. Repetível, para não virar artesanato a cada cliente novo.
5. **Cofre de credenciais e MCP por instalação** (Fases 4 e 5 do documento
   original).
