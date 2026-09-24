# WhatsApp

Duas camadas, independentes:

| Camada | O que faz | Precisa de |
|---|---|---|
| Botão "Falar no WhatsApp" | Link `wa.me` para o número do dono na landing page e em todas as telas | Só o número, em Clientes → WhatsApp de atendimento |
| Automação (API oficial) | Avisos ao dono, mensagens aos clientes, atendente com IA | Conta WhatsApp Business Platform na Meta + variáveis abaixo |

Sem as variáveis, a automação não envia nada e não quebra nada.

## Variáveis no Cloudflare (Settings → Variables and Secrets)

| Variável | Onde achar |
|---|---|
| `WHATSAPP_TOKEN` | Token permanente de um usuário do sistema (Meta Business → Usuários do sistema), com `whatsapp_business_messaging` |
| `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp Manager / app Meta → API Setup → "Phone number ID" |
| `WHATSAPP_APP_SECRET` | App Meta → Configurações → Básico → "App secret" (assina o webhook) |
| `WHATSAPP_VERIFY_TOKEN` | Um texto qualquer que você inventa e repete na Meta ao cadastrar o webhook |
| `WHATSAPP_GRAPH_VERSION` | Opcional; padrão `v21.0` |

Depois de mudar variáveis, faça um novo deploy do Pages.

## Webhook (atendente)

Na Meta: WhatsApp → Configuration → Webhook

- Callback URL: `https://SEU-SITE/api/whatsapp-webhook` (o painel mostra a URL exata)
- Verify token: o mesmo de `WHATSAPP_VERIFY_TOKEN`
- Assine o campo **messages**

O POST sem assinatura válida (`X-Hub-Signature-256` com o App secret) é recusado: cada mensagem aceita pode gastar crédito de IA.

## Modelos (templates)

Mensagem que inicia conversa só sai por modelo aprovado na Meta (WhatsApp Manager → Message templates). Crie com o nome que quiser e digite o mesmo nome no painel, com **exatamente** estas variáveis:

| Uso | Variáveis |
|---|---|
| Aviso ao dono | `{{1}}` = texto do aviso |
| Boas-vindas | `{{1}}` = nome |
| Pagamento confirmado | `{{1}}` = nome, `{{2}}` = plano, `{{3}}` = válido até |
| Vencimento próximo | `{{1}}` = nome, `{{2}}` = dias que faltam, `{{3}}` = data |

Idioma padrão: `pt_BR`. Nome de modelo em branco desliga aquela mensagem.

## Quando cada mensagem sai

- **Cadastro** (`/api/cadastrar`): aviso ao dono + boas-vindas ao cliente, depois da resposta (`waitUntil`).
- **Pagamento creditado** (`creditarPagamento`): aviso ao dono + confirmação ao cliente, depois do recibo por e-mail. Nunca desfaz o crédito.
- **Vencimento** (3 dias antes, mesma régua do e-mail): pela rota `/api/process-comment-queue`, que o relógio já chama a cada 5 min; no máximo uma passada por hora e um aviso por ciclo. Não depende de publicar o Worker.
- **Cliente pede atendente**: aviso ao dono.

Cliente só recebe se informou o WhatsApp **e** marcou o aceite (no cadastro ou em Configurações → Avisos no WhatsApp). O aceite guarda a data (`whatsappOptInEm`). Quem responde **SAIR** (ou PARAR/STOP/CANCELAR) deixa de receber; **VOLTAR** reativa.

## Atendente com IA

- Usa a chave OpenRouter/OpenAI da Central de APIs do dono e o modelo configurado lá.
- **Base de conhecimento automática** (`cf-shared/baseDoAtendente.ts`), montada a cada resposta a partir do próprio app: preços e ciclos do checkout (`PLANOS_PAGOS`), limites (`LIMITES`, `CONEXOES_POR_FAIXA`), o que cada plano libera (`RECURSOS_POR_FAIXA`), recursos e primeiros passos da landing, onde fica cada tela, MCP, privacidade e todas as perguntas do FAQ (dicionário pt-BR). Mudou preço ou FAQ, a resposta muda junto — não há modelo para "retreinar". O painel mostra a base inteira em "Ver tudo o que o atendente sabe".
- "Informações extras" do painel (promoções, horário, regras do dono) entram por cima da base.
- Responde só com a base e as informações do dono; não inventa preço. Não vê conta, pagamento nem posts de ninguém — nesses casos manda digitar ATENDENTE.
- **ATENDENTE** / humano / pessoa: o bot se cala para aquele contato por 24 h e avisa o dono.
- Limite de respostas de IA por dia (padrão 100, soma de todos os contatos); passou, vai para humano.
- Histórico curto por contato (12 turnos, 24 h), trava por id de mensagem contra reentrega da Meta.
- Texto livre só vale dentro da janela de 24 h após a última mensagem do cliente — o atendente só responde a quem escreveu.

Chaves no KV global: `whatsapp_automacao` (configuração), `wa_optout:*`, `wa_humano:*`, `wa_conversa:*`, `wa_ia:<dia>`, `wa_msg:*`, `wa_venc*`.

## Custos

A Meta cobra por mensagem/conversa conforme país e categoria; a IA consome crédito da chave do dono. Confira os preços atuais na Meta e no provedor de IA.

## Verificação

`npx vitest run src/test/whatsappAutomacao.test.ts src/test/whatsappContato.test.ts`
