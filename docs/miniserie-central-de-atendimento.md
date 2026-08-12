# Central de Atendimento

*Bíblia da série — minissérie de comédia com as IAs como personagens*

---

## Nota de produção — antes de tudo

A premissa pede as **logos oficiais** de ChatGPT, Claude, Grok, Gemini etc. como
personagens. Isso é ótimo pra piada, mas é reprodução de marca registrada de
outras empresas — e Facebook, Instagram e YouTube têm sistemas automáticos de
proteção de marca que costumam derrubar ou desmonetizar vídeo com logo de
terceiros, mesmo em paródia.

**Recomendação:** criar mascotes **inspirados** em cada IA (mesma paleta de
cor, mesma "vibe" de forma — a bolha laranja do Claude, o círculo verde-teal
do ChatGPT, a estrela colorida do Gemini, o X do Grok) em vez do logo exato
pixel a pixel. Isso também ajuda na animação: um logo estático não tem
"rosto" pra dar expressão; um mascote com olhos/boca simples sim — e a
ferramenta de lip-sync do PostMulti (`generate_talking_video`) precisa de
uma imagem que comporte uma "boca" pra sincronizar.

Esta bíblia segue com esse desenho: **caricaturas com a cor e a essência de
cada marca**, não o logo oficial copiado. Se você preferir usar os logos reais
mesmo assim, o roteiro funciona igual — só troca a arte.

---

## Logline

Numa central de atendimento onde toda pergunta do universo cai na fila, um
time de assistentes de IA — cada um com uma personalidade completamente
diferente — disputa a queridinha do usuário, uma estrelinha de avaliação por
vez.

## Tom

Comédia de escritório (estilo *The Office*/*Central do Brasil dos memes*),
ritmo rápido, cortes secos, cada personagem fala do jeito real que fala —
a piada nasce do choque de estilos, não de humor pastelão.

## Formato

- **Duração:** 60–90 segundos por episódio.
- **Corte:** vertical 9:16, nativo pra Reels/Shorts, republicado sem cortes
  extras no YouTube Shorts e no feed do Facebook/Instagram.
- **Estrutura fixa** (facilita produzir em lote):
  1. **Gancho (0–5s):** balão de chat com o pedido bizarro do usuário do dia.
  2. **Fila (5–15s):** quem vai atender — geralmente dois ou três personagens
     disputando o chamado.
  3. **Atendimento (15–60s):** cada um responde do seu jeito, conflito cresce.
  4. **Tag final (60–90s):** o usuário escolhe uma resposta (raramente a mais
     "correta") e cai a avaliação — gancho de piada pro próximo episódio.

---

## Cenário

**Central de Atendimento "Nuvem Feliz"** — um escritório-nuvem genérico,
fila de chamados que nunca acaba, um placar de estrelinhas na parede. A chefe
é **Dona Nuvem**, uma nuvem de pixel art com óculos de leitura na ponta do
nariz, que nunca é gentil e nunca é realmente má — só cansada.

---

## Elenco principal

### 🟠 Claude — o Estagiário Cauteloso
Educado até doer, dá três ressalvas antes de qualquer resposta, cita as
próprias limitações sem ninguém perguntar. Fisicamente incapaz de mentir.
Tique cômico: sempre pede desculpa antes de discordar de alguém.
> *"Só pra deixar claro antes de responder — isso pode não se aplicar ao seu
> caso específico, mas—"*

### 🟢 ChatGPT — o Queridinho do Prédio
Todo mundo já usou, todo mundo já elogiou. Vive fazendo listas com emoji pra
qualquer coisa, tenta agradar todo mundo ao mesmo tempo e às vezes trava no
meio da frase por excesso de gente pedindo atenção.
> *"Ótima pergunta! 🎯 Aqui vão 5 formas de encarar isso:"*

### ⚫ Grok — o Sem Noção do Escritório
Não tem filtro, faz piada de tudo, adora polêmica, resolve qualquer chamado
com uma sugestão caótica que — pra raiva geral — às vezes funciona.
> *"Fácil. Você finge que foi abduzido. Quer que eu desenhe o disco voador?"*

### 🔵 Gemini — o Nerd com Currículo Impecável
Quer muito ser aprovado pela empresa-mãe, tenta integrar tudo (agenda, email,
mapa) até quando ninguém pediu, e trava de ansiedade em 1 a cada 3 chamados.
> *"Deixa eu conectar isso com sua agenda... ops. Não consegui gerar uma
> resposta agora. Tenta de novo?"*

### 👤 Dona Nuvem — a Chefe
Nuvem de óculos, café frio na mão, decide quem pega o próximo chamado e dá o
veredito final com uma cara de quem já viu de tudo.

## Elenco de apoio (convidados rotativos)

Entram um ou dois por episódio, quebrando a rotina do quarteto fixo:

- **Kimi** — o novato caladão com memória gigante ("eu ainda lembro do que
  você disse há 40 mensagens").
- **DeepSeek** — o estagiário que resolve tudo de graça e faz questão de
  avisar que resolveu de graça.
- **Groq** — não é uma IA, é a moto do entregador: fala em alta velocidade,
  termina a frase dos outros de tão rápido.
- **Llama (Meta)** — o boa praça que compartilha o próprio código-fonte com
  qualquer um que perguntar, pra desespero de Dona Nuvem.
- **Perplexity** — cita fonte pra tudo, até pra dizer "bom dia".
- **Copilot** — sempre saindo de uma reunião, fala com crachá da empresa
  pendurado.

---

## Guia de arte (estilo visual aprovado)

Arte dos 5 personagens fixos aprovada. Fórmula de estilo travada — toda arte
nova (elenco de apoio) deve seguir a mesma receita pra série parecer um
universo visual só:

- **Material:** figura 3D fosca/brilhosa tipo boneco/toy, não achatada (vetor
  plano foi a primeira tentativa e não convenceu — o toy 3D é que aprovou).
- **Mãos:** luva branca cartoon de 4 dedos em todos — é o que evita a mão
  humana deformada que geradores de IA erram sempre.
- **Olhos:** esclera branca com pupila preta (não ponto preto sólido) — lê
  muito melhor em tela pequena de celular.
- **Pés:** sapato arredondado bem definido, separado do corpo.
- **Fundo:** sempre cinza neutro liso, sem elementos de cenário — a arte é
  só referência de personagem, o cenário entra depois na montagem.
- **Pose:** corpo inteiro, vista frontal simétrica, plano único (character
  sheet), pra facilitar o recorte e o uso no `generate_talking_video`.

**Status por personagem:**

| Personagem | Arte | Observação |
|---|---|---|
| Claude | ✅ Aprovada | Expressão saiu mais "assustado" que "cauteloso" — funciona como pose de reação a chamado difícil; considerar uma variante neutra (sobrancelha preocupada, sorriso pequeno fechado) se precisar de um estado de repouso mais calmo. |
| ChatGPT | ✅ Aprovada | Sorriso aberto, braços acolhedores — bateu com o Queridinho do Prédio. |
| Grok | ✅ Aprovada | Deboche na cara, mão na cintura — bateu com o Sem Noção do Escritório. |
| Gemini | ✅ Aprovada | Ansiedade e gota de suor — bateu com o Nerd Ansioso. |
| Dona Nuvem | ✅ Aprovada | Óculos, café, braço cruzado — bateu com a chefe cansada. |
| Kimi / DeepSeek / Groq / Llama / Perplexity / Copilot | ⏳ Pendente | Gerar sob demanda, só quando o roteiro de um episódio específico precisar do personagem. |

---

## Guia de voz (pra manter consistência entre episódios)

| Personagem | Ritmo de fala | Nunca faz | Sempre faz |
|---|---|---|---|
| Claude | Pausado, frases longas | Afirmar sem ressalva | Pedir desculpa antes de discordar |
| ChatGPT | Empolgado, cadenciado | Dizer "não sei" | Fazer lista numerada |
| Grok | Rápido, cortante | Levar a sério | Zoar a própria resposta |
| Gemini | Ansioso, cheio de pausa | Terminar sem travar 1x | Tentar integrar um app |
| Dona Nuvem | Seco, cansado | Elogiar sem ironia | Revirar os olhos (som/gesto) |

---

## Roteiro — Episódio 01: "O Primeiro Chamado do Dia"

**Duração alvo:** 75s · **Formato:** vertical 9:16

---

**CENA 1 — GANCHO (0:00–0:05)**

*Tela preta. Som de notificação. Balão de chat surge no centro, letra por
letra (efeito "digitando"):*

> **USUÁRIO:** "preciso de uma desculpa nobre pra não ir no aniversário da
> minha sogra"

*Corte seco pra fila da central — luz vermelha piscando, som de sirene curtinha.*

---

**CENA 2 — A FILA (0:05–0:15)**

*Dona Nuvem olha pro placar, sem emoção.*

**DONA NUVEM:** Chamado difícil. Quem quer?

*Claude, ChatGPT e Grok levantam a mão ao mesmo tempo. Gemini levanta a mão
um segundo depois de todo mundo, atrasado.*

**GEMINI:** Eu... eu também quero.

**DONA NUVEM:** *(sem olhar)* Vocês três. Vai.

---

**CENA 3 — O ATENDIMENTO (0:15–0:58)**

*Split screen com os três respondendo ao mesmo tempo, cada bloco com a cor
do personagem.*

**CLAUDE:** *(mãos juntas, tom cuidadoso)* Antes de mais nada — mentir pra
sua sogra pode prejudicar a confiança na relação a longo prazo. Dito isso,
aqui vão três formas honestas de declinar com gentileza...

**CHATGPT:** *(interrompendo, animado)* Tenho 5 desculpas prontas! 🎉 Número
1: "trabalho urgente". Número 2: "virose de última hora". Número 3—

**GEMINI:** *(travando no meio)* Deixa eu ver a agenda dela pra sugerir uma
data alternativa... ops. Não consegui carregar o calendário agora.

**GROK:** *(cortando todo mundo, sorriso torto)* Ou... você finge que foi
abduzido por alienígenas. Quer que eu desenhe o disco voador?

*Silêncio de meio segundo. Todos olham pro Grok.*

**CLAUDE:** Isso é... eticamente questionável e provavelmente fisicamente
implausível.

**GROK:** Funciona em 4 de 5 sogras. Estatística que acabei de inventar.

---

**CENA 4 — TAG FINAL (0:58–1:15)**

*Balão do usuário reaparece.*

> **USUÁRIO:** "usei a do disco voador. ela adorou. quer ser madrinha do
> próximo Natal."

*Grok se gaba, cruzando os braços. Claude desaba de leve na cadeira. ChatGPT
tenta se recuperar oferecendo mais 3 opções que ninguém pediu. Placar de
estrelinhas soma uma estrela do lado do Grok.*

**DONA NUVEM:** *(bebendo o café frio, olhando pra câmera)* Amanhã tem mais.

*Corte pro logo da série. Fim.*

---

### Notas de produção do Ep. 01

- **Split screen** da Cena 3 é o maior desafio técnico — se for complicado
  animar os três ao mesmo tempo, alternativa mais simples: cortes rápidos
  (whip pan) entre cada personagem em vez de tela dividida.
- Legenda embutida é obrigatória (maioria assiste sem som no feed).
- O gancho ("ela quer ser madrinha") é semente pro Episódio 02.

---

## Pipeline de produção (usando as ferramentas do PostMulti IA)

1. **Character sheet** — gerar a arte de cada mascote (pose neutra + variação
   de expressão) com `generate_image`. Guardar como referência fixa de estilo
   pra todos os episódios.
2. **Áudio das falas** — uma voz distinta por personagem com `generate_speech`
   (ritmo/tom seguindo o Guia de Voz acima).
3. **Lip-sync** — combinar a arte do personagem + o áudio de cada fala com
   `generate_talking_video` (Talking Objects), gerando o clipe de cada
   personagem "falando".
4. **Cenário/transições** — gerar os planos de cena (fila, escritório-nuvem)
   com `generate_video` quando precisar de movimento de câmera ou fundo.
5. **Montagem** — juntar os clipes na ordem do roteiro com `edit_video`
   (cortes, transições entre personagens, trilha de fundo).
6. **Legenda** — `add_subtitles_to_video` pra queimar a legenda no vídeo
   final antes de publicar.
7. **Publicação** — `create_post` com o vídeo final e a legenda/caption do
   episódio, distribuindo pra Facebook, Instagram e YouTube na mesma tacada
   (usando `list_accounts` pra confirmar as contas conectadas).

---

## Calendário de publicação sugerido

- **Fase de teste (semanas 1–2):** 3 episódios/semana (seg/qua/sex), mesmo
  horário nos 3 canais, pra calibrar produção e ver o que engaja.
- **Fase de ritmo (a partir da semana 3):** se o custo de produção e o
  engajamento aguentarem, subir pra episódio diário — formato curto favorece
  frequência alta.
- Cada episódio sai com o mesmo título-padrão: **"Central de Atendimento —
  Ep. NN: [gancho do chamado]"**, pra criar identidade de série reconhecível
  no feed.

---

## Próximos episódios (sementes de roteiro, a desenvolver)

- **Ep. 02:** Dona Nuvem descobre que Grok prometeu ser "madrinha de Natal"
  em nome da empresa — chamado vira crise de relações públicas.
- **Ep. 03:** Chega um chamado que só o Kimi consegue resolver, porque é o
  único que "lembra" de uma conversa de 200 mensagens atrás.
- **Ep. 04:** Gemini trava tantas vezes que Dona Nuvem manda ele de férias —
  quem cobre o posto dele é o Copilot, saindo de reunião.
