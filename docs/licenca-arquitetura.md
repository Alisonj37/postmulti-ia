# Licença do PostMulti IA: uma instalação por cliente, com controle central

Este documento existe para juntar duas exigências que, no primeiro desenho, se
empurravam:

1. **uma instalação por cliente** — cada cliente hospeda o aplicativo na conta
   Cloudflare dele, com as chaves de API dele (BYOK);
2. **controle de todos os clientes** — o dono precisa saber quem existe, em que
   versão está, e poder cancelar hoje quem parou de pagar.

A primeira, sozinha, leva a uma licença offline: um arquivo assinado, com
vencimento, que a instalação confere sem falar com ninguém. É simples e não tem
custo — mas **vence, não revoga**. Enquanto o prazo não chega, não há como
cancelar, nem contar quantas instalações existem.

A segunda exige um serviço do dono. É a peça que faltava, e o que este
documento resolve.

## O desenho

```
   CLIENTE (Cloudflare dele)                 DONO (Cloudflare do dono)
  ┌──────────────────────────┐              ┌──────────────────────────┐
  │  PostMulti IA            │  check-in    │  Central de licenças     │
  │  chaves de API DELE      │ ───────────► │  chave PRIVADA (assina)  │
  │  chave PÚBLICA da        │ ◄─────────── │  lista de instalações    │
  │  central (só confere)    │  autorização │  painel do dono          │
  │  PMIA_KV: último estado  │   assinada   │                          │
  └──────────────────────────┘              └──────────────────────────┘
```

- **O que sai da instalação do cliente**: o id da instalação, a licença que ele
  já tem, a versão do código e um número aleatório (*nonce*). Nada de chave de
  API, nada de conteúdo, nada de dado dos clientes dele.
- **O que volta**: `ativa`, `suspensa` ou `revogada`, assinado, com o mesmo
  *nonce* dentro.
- **O que fica guardado** na instalação: a última resposta, no KV.

## As três decisões que sustentam isso

### 1. Assinatura assimétrica (ECDSA P-256), não HMAC

Com HMAC, o segredo que **confere** a licença é o mesmo que a **emite** — e ele
teria de morar dentro da instalação do cliente. Quem hospeda o aplicativo
poderia emitir a própria licença vitalícia. Com ECDSA a instalação carrega
apenas a chave **pública**: confere tudo, não emite nada. A chave privada nunca
sai da central.

### 2. A central cair não tranca ninguém

A sessão do aplicativo falha **fechada** de propósito (`cf-shared/session.ts`),
porque lá o risco é vazar chave de API. Aqui o risco é o inverso: o serviço do
dono fica fora do ar meia hora e o cliente que pagou não trabalha.

Por isso a licença tem **carência** — sete dias por padrão, declarados na
própria licença. A instalação guarda a última autorização e continua
funcionando sem conseguir falar com ninguém. Só depois da carência ela trava, e
trava dizendo que o motivo é **falta de contato**, não "licença inválida" — a
frase errada manda o cliente procurar problema no lugar errado.

### 3. A revogação é grudenta

Uma vez que a central disse `revogada`, sumir com a central não desfaz. Sai da
revogação apenas com uma resposta assinada dizendo `ativa`. Sem isso, quem foi
cancelado desligaria a internet para "voltar à carência".

E o *nonce* existe pelo mesmo motivo: sem ele, quem controla a rede da
instalação gravaria um "pode continuar" assinado de ontem e o repetiria para
sempre depois do cancelamento.

## O limite honesto

**Quem hospeda o código pode editar o código.** Um cliente decidido a burlar
consegue arrancar a verificação da instalação dele, e nenhuma ofuscação muda
isso de verdade.

O que este desenho entrega é controle sobre o **uso normal**: cancelar, ver quem
está ativo, ver a versão de cada um, saber quem parou de aparecer. Contra fraude
deliberada valem o contrato e não entregar o código-fonte — não um truque
técnico. Prometer mais que isso seria mentira, e a mentira apareceria no primeiro
cliente que tentasse.

## O que já está pronto

| peça | onde | estado |
|---|---|---|
| Sessão falhando fechada, chaves fora do pacote do navegador | `cf-shared/session.ts`, `scripts/checar-bundle.mjs` | pronto (Fase 0, #169) |
| Verificação da licença, carência, revogação grudenta | `cf-shared/licenca.ts` | **pronto aqui** |
| Contato com a central, com *nonce* e resposta assinada | `cf-shared/licenca.ts` | **pronto aqui** |
| Rota de estado da licença | `functions/api/licenca.ts` | **pronto aqui** |
| Bloqueio do aplicativo quando a licença não libera | `functions/_middleware.ts` | falta |
| A central: emitir licença, painel, revogar | serviço à parte, do dono | falta |
| Aviso na tela do cliente (vence em X dias, suspensa) | `src/` | falta |

Tudo isto fica **desligado** enquanto `PMIA_LICENCA_ATIVA` não for `"true"`. A
instalação do dono não tem essa variável, então nada muda para ele — hoje, nem
depois.

## Variáveis de ambiente

Definidas em Cloudflare Pages → Settings → Environment variables, na conta **do
cliente**:

| variável | o que é |
|---|---|
| `PMIA_LICENCA_ATIVA` | `"true"` liga o regime de licença. Ausente = instalação sem licença. |
| `PMIA_LICENCA` | a licença assinada, entregue na instalação. |
| `PMIA_LICENCA_PUBKEY` | chave pública da central (base64 do SPKI). Confere; não emite. |
| `PMIA_CENTRAL_URL` | endereço da central. Sem ela, a licença só vence — não revoga. |

Nenhuma delas é segredo do dono: a chave pública é pública por definição, e a
licença só vale para aquela instalação.

## O que vem a seguir, em ordem

1. **A central** — emitir licença, listar instalações, revogar. É o que dá o
   controle pedido; sem ela o resto é só vencimento.
2. **O bloqueio** no middleware, lendo o veredito deste módulo.
3. **O aviso na tela** — vencimento próximo, suspensão, falta de contato.
4. **Cofre de credenciais e MCP por instalação** (Fases 4 e 5 do documento
   original), que só fazem sentido com a identidade da instalação já existindo.
