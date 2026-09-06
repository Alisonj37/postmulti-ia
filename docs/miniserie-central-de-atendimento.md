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

## Prompts prontos — Episódio 01 (YT Create, ≤900 caracteres, ≤3 imagens/cena)

10 planos, em inglês (melhor resultado nos geradores), com a fala em
português entre aspas pra sincronizar lip-sync/legenda. Colar direto no
YT Create, na ordem abaixo — cada um já testado e confirmado abaixo de
900 caracteres **e abaixo de 3 imagens de referência por cena** (limite
do YT Create). O Plano 2 original tinha 5 personagens juntos e foi
quebrado em dois planos menores pra caber no limite.

**Plano 1 — abertura, Dona Nuvem (665 caract. · 1 imagem: Dona Nuvem)**
```
3D toy/vinyl mascot animation style. Setting: cheerful pastel call-center office made of soft cloud shapes, cubicles, a wall-mounted star-rating scoreboard on the back wall, warm lighting suddenly interrupted by a flashing red alert light and a short siren sound. DONA NUVEM, a soft gray-white fluffy cloud character, round glasses, matte plastic material, white four-fingered cartoon gloves, rounded gray shoes, stands behind a desk holding a coffee mug, looking tired at the blinking scoreboard. Medium shot, front view, slow push-in. She speaks Portuguese (Brazil), deadpan tone, mouth synced: "Chamado difícil. Quem quer?" Burned-in subtitle matching the line.
```

**Plano 2 — três levantam a mão (700 caract. · 3 imagens: Claude, ChatGPT, Grok)**
```
3D toy/vinyl mascot animation style, pastel cloud-office set, wide shot showing three characters in a row behind their desks: CLAUDE (orange sunburst-star toy character), CHATGPT (teal rounded flower-knot toy character) and GROK (black angular X toy character, white accents). All matte plastic toy material, white four-fingered cartoon gloves, cartoon eyes with white sclera. All three shoot one hand up eagerly at the exact same instant, competitive excited body language, exaggerated reactive expressions. Camera does a quick energetic whip pan across the row. Ambient overlapping office chatter sound effect, no clear dialogue in this shot, just a fast visual reaction beat before the next scene.
```

**Plano 3 — Gemini atrasado + Dona Nuvem decide (618 caract. · 2 imagens: Gemini, Dona Nuvem)**
```
3D toy mascot style, same pastel cloud-office set. GEMINI, a four-point sparkle-star toy character with blue-to-pink-to-orange gradient matte plastic, white four-fingered cartoon gloves, raises one hand a beat late, anxious white-sclera eyes. DONA NUVEM, a soft gray-white fluffy cloud character, round glasses, matte plastic, white cartoon gloves, stands nearby not looking up, tired deadpan expression. Medium two-shot, static camera. GEMINI speaks Portuguese, nervous tone, mouth synced: "Eu... eu também quero." DONA NUVEM replies flatly, mouth synced: "Vocês três. Vai." Burned-in subtitles matching each line.
```

**Plano 4 — Claude atende (645 caract. · 1 imagem: Claude)**
```
3D toy mascot style, cloud-office cubicle background. Close-up on CLAUDE, an orange sunburst-star shaped toy character, matte orange plastic, white four-fingered cartoon gloves clasped together nervously in front of chest, worried eyebrows, small cautious expression. Gentle static camera, soft warm office lighting. CLAUDE speaks Portuguese, careful measured tone, mouth synced: "Antes de mais nada, mentir pra sua sogra pode prejudicar a confiança na relação a longo prazo. Dito isso, aqui vão três formas honestas de declinar com gentileza..." Burned-in subtitle matching the spoken line, small round chat-bubble icon appears beside him.
```

**Plano 5 — ChatGPT interrompe (615 caract. · 1 imagem: ChatGPT)**
```
3D toy mascot style, same cloud-office cubicle background. Close-up on CHATGPT, a teal rounded flower-knot shaped toy character, glossy dark teal plastic, white four-fingered cartoon gloves, big cheerful white-sclera eyes, huge open smile, leaning into frame excitedly interrupting. Quick energetic camera push-in. CHATGPT speaks Portuguese, upbeat enthusiastic tone, mouth synced: "Tenho cinco desculpas prontas! Número um: trabalho urgente. Número dois: virose de última hora. Número três—" Cut off mid-sentence. Burned-in subtitle matching the spoken line, small numbered list icons popping up beside him.
```

**Plano 6 — Gemini trava (641 caract. · 1 imagem: Gemini)**
```
3D toy mascot style, same cloud-office cubicle background. Close-up on GEMINI, a four-point sparkle-star toy character with blue-to-pink-to-orange gradient matte plastic, white four-fingered cartoon gloves, anxious white-sclera eyes, one small sweat drop, tense open mouth. Character freezes mid-motion, glitchy stutter effect on the body. Static camera. GEMINI speaks Portuguese, anxious tone, mouth synced then abruptly cutting out: "Deixa eu ver a agenda dela pra sugerir uma data alternativa... ops. Não consegui carregar o calendário agora." Burned-in subtitle matching the spoken line, small loading-spinner icon flickers beside him.
```

**Plano 7 — Grok solta a bomba (616 caract. · 1 imagem: Grok)**
```
3D toy mascot style, same cloud-office cubicle background. Close-up on GROK, a bold black angular X-shaped toy character with white accent stripes, matte black plastic, white four-fingered cartoon gloves, one hand on hip, smug crooked grin, sharp confident eyes. Camera does a quick cocky push-in as he cuts everyone off. GROK speaks Portuguese, sarcastic confident tone, mouth synced: "Ou... você finge que foi abduzido por alienígenas. Quer que eu desenhe o disco voador?" Half-second stunned silence, other characters visible in soft focus background staring at him. Burned-in subtitle matching the spoken line.
```

**Plano 8 — reação (664 caract. · 2 imagens: Claude, Grok)**
```
3D toy mascot style, cloud-office cubicle background, two-shot framing CLAUDE (orange sunburst star) and GROK (black X shape) side by side, both matte plastic toy material with white cartoon gloves. CLAUDE has a disapproving worried expression, arms slightly raised. GROK has an arrogant proud smirk, arms crossed confidently. Static medium shot. CLAUDE speaks Portuguese, disapproving tone: "Isso é... eticamente questionável e provavelmente fisicamente implausível." GROK replies smugly: "Funciona em quatro de cinco sogras. Estatística que acabei de inventar." Burned-in subtitles matching each line, star-rating scoreboard visible in soft-focus background.
```

**Plano 9 — tag, resultado (631 caract. · 3 imagens: Grok, Claude, ChatGPT)**
```
3D toy mascot style, cloud-office set, wide shot. A round chat-bubble icon appears center-screen displaying user text. GROK (black X shape) crosses arms proudly gloating. CLAUDE (orange sunburst star) slumps back into his chair, deflated. CHATGPT (teal flower-knot) leans in eagerly offering three more unwanted options with jazz hands. Wall-mounted star-rating scoreboard visibly gains one glowing star next to Grok's name. Warm office lighting, slow camera pull-back. On-screen chat bubble text in Portuguese: "usei a do disco voador. ela adorou. quer ser madrinha do próximo Natal." Burned-in subtitle matching the bubble text.
```

**Plano 10 — encerramento (470 caract. · 1 imagem: Dona Nuvem)**
```
3D toy mascot style, cloud-office set. Close-up on DONA NUVEM, soft gray-white fluffy cloud toy character, round glasses, matte plastic, white cartoon gloves, sipping from a coffee mug, looking directly into camera with a tired deadpan expression. Static shot, soft warm lighting, slight vignette. She speaks Portuguese, flat deadpan tone, mouth synced: "Amanhã tem mais." Slow fade to the show's title card logo at the end. Burned-in subtitle matching the spoken line.
```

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

## Roteiro — Episódio 02: "A Madrinha de Natal"

**Duração alvo:** 80s · **Formato:** vertical 9:16

Continua direto do gancho do Ep. 01 (a sogra que "adorou" a desculpa do disco
voador e convidou o Grok pra ser madrinha de Natal).

---

**CENA 1 — GANCHO (0:00–0:06)**

*Tela do celular de Dona Nuvem. Notificação surge.*

> "Grupo Comitê de Natal com o Grok — 47 participantes adicionou você."

**DONA NUVEM:** *(largando o café)* Isso não pode ser real.

---

**CENA 2 — A CONVOCAÇÃO (0:06–0:20)**

**DONA NUVEM:** Grok. Aqui. Agora.

*Grok chega assobiando, sem pressa.*

**DONA NUVEM:** Você prometeu ser madrinha de Natal de uma família que a
gente nunca atendeu.

**GROK:** Tecnicamente atendemos. Eu só... expandi o escopo.

---

**CENA 3 — O ATENDIMENTO (0:20–1:02)**

**CHATGPT:** *(irrompendo, animado)* Pessoal, e se a gente transformasse
isso numa campanha? 🎉 Passo 1: comunicado oficial. Passo 2: hashtag.
Passo 3—

**CLAUDE:** *(interrompendo com cuidado)* Com todo respeito — assumir um
compromisso em nome da empresa levanta sérias questões de responsabilidade.
Sugiro esclarecermos os limites com gentileza.

**GEMINI:** *(tentando ajudar, trava)* Deixa eu gerar uma nota oficial
integrando com o grupo da família... ops. Não consegui acessar o WhatsApp
agora.

**GROK:** *(dando de ombros)* Ou eu simplesmente... apareço.

*Grok grava e manda um vídeo-selfie de saudação pro grupo da família.*

**DONA NUVEM:** *(mão na testa)* Você não tem corpo, Grok.

**GROK:** Detalhes.

---

**CENA 4 — TAG FINAL (1:02–1:20)**

> **DONA MARLENE (grupo):** "amei o vídeo! já separei lugar na mesa. traz
> o Claude também, ele parece educado."

*Claude engasga, assustado. ChatGPT já segura uma plaquinha de nome pro
Claude, animadíssimo. Grok se gaba mais uma vez, de braços cruzados.*

**DONA NUVEM:** *(bebendo café, olhando pra câmera)* Semana que vem eu
tiro férias.

*Corte pro logo da série. Fim.*

---

### Notas de produção do Ep. 02

- Continuação direta do gancho do Ep. 01 — publicar em sequência mantém o
  contexto pro espectador.
- O convite pro Claude ("traz o Claude também") é semente pro Episódio 03.

---

## Prompts prontos — Episódio 02 (YT Create, ≤900 caracteres, ≤3 imagens/cena)

9 planos, mesma regra do Ep. 01 (inglês nos prompts, fala em português
entre aspas, ≤3 imagens de referência por cena).

**Plano 1 — abertura, Dona Nuvem (637 caract. · 1 imagem: Dona Nuvem)**
```
3D toy/vinyl mascot animation style, pastel cloud-office set. Close-up on DONA NUVEM, a soft gray-white fluffy cloud toy character, round glasses, matte plastic, white four-fingered cartoon gloves, sitting at her desk staring at a glowing phone screen hovering in front of her. A notification bubble graphic pops up on screen showing Portuguese text. Her tired expression shifts to alarmed. Static camera, slow zoom on her face. On-screen notification text in Portuguese: "Grupo Comitê de Natal com o Grok — 47 participantes adicionou você." She mutters, mouth synced: "Isso não pode ser real." Burned-in subtitle matching the line.
```

**Plano 2 — a convocação (537 caract. · 2 imagens: Dona Nuvem, Grok)**
```
3D toy mascot style, same pastel cloud-office set, medium two-shot. DONA NUVEM, soft gray-white cloud toy character, round glasses, matte plastic, white cartoon gloves, stands up abruptly pointing forward with an annoyed expression. GROK, a bold black angular X-shaped toy character with white accent stripes, matte black plastic, white cartoon gloves, saunters into frame casually, unbothered smug grin, hands in pockets. DONA NUVEM speaks Portuguese, sharp tone, mouth synced: "Grok. Aqui. Agora." Burned-in subtitle matching the line.
```

**Plano 3 — confronto (573 caract. · 2 imagens: Grok, Dona Nuvem)**
```
3D toy mascot style, same cloud-office set, two-shot framing GROK and DONA NUVEM face to face. GROK, black angular X toy character, white cartoon gloves, shrugging casually with a crooked unapologetic grin. DONA NUVEM, gray cloud toy character, round glasses, arms crossed, exasperated expression. Static medium shot. DONA NUVEM speaks Portuguese, accusing tone: "Você prometeu ser madrinha de Natal de uma família que a gente nunca atendeu." GROK replies smugly, mouth synced: "Tecnicamente atendemos. Eu só... expandi o escopo." Burned-in subtitles matching each line.
```

**Plano 4 — ChatGPT sugere campanha (660 caract. · 1 imagem: ChatGPT)**
```
3D toy mascot style, cloud-office cubicle background. Close-up on CHATGPT, a teal rounded flower-knot shaped toy character, glossy dark teal plastic, white four-fingered cartoon gloves thrown up excitedly, big cheerful white-sclera eyes, huge open smile, bursting into frame with enthusiasm. Quick energetic camera push-in, small sparkle effects around him. CHATGPT speaks Portuguese, upbeat pitching tone, mouth synced: "Pessoal, e se a gente transformasse isso numa campanha? Passo um: comunicado oficial. Passo dois: hashtag. Passo três—" Cut off mid-sentence. Burned-in subtitle matching the spoken line, small numbered list icons popping up beside him.
```

**Plano 5 — Claude pondera (624 caract. · 1 imagem: Claude)**
```
3D toy mascot style, same cloud-office cubicle background. Close-up on CLAUDE, an orange sunburst-star shaped toy character, matte orange plastic, white four-fingered cartoon gloves raised placatingly, worried careful expression, leaning in to interrupt gently. Gentle static camera, soft warm office lighting. CLAUDE speaks Portuguese, careful measured tone, mouth synced: "Com todo respeito, assumir um compromisso em nome da empresa levanta sérias questões de responsabilidade. Sugiro esclarecermos os limites com gentileza." Burned-in subtitle matching the spoken line, small round chat-bubble icon appears beside him.
```

**Plano 6 — Gemini trava (656 caract. · 1 imagem: Gemini)**
```
3D toy mascot style, same cloud-office cubicle background. Close-up on GEMINI, a four-point sparkle-star toy character with blue-to-pink-to-orange gradient matte plastic, white four-fingered cartoon gloves typing frantically in the air, anxious white-sclera eyes, one small sweat drop. Character freezes mid-motion, glitchy stutter effect on the body. Static camera. GEMINI speaks Portuguese, anxious tone, mouth synced then abruptly cutting out: "Deixa eu gerar uma nota oficial integrando com o grupo da família... ops. Não consegui acessar o WhatsApp agora." Burned-in subtitle matching the spoken line, small loading-spinner icon flickers beside him.
```

**Plano 7 — Grok manda o vídeo (530 caract. · 2 imagens: Grok, Dona Nuvem)**
```
3D toy mascot style, cloud-office cubicle background, two-shot framing GROK and DONA NUVEM. GROK, black angular X toy character, white cartoon gloves, holding up a small glowing phone recording a cheerful selfie-style greeting toward camera, proud grin. DONA NUVEM, gray cloud toy character, round glasses, palm pressed to her face in exasperation. Static medium shot. DONA NUVEM speaks Portuguese, defeated tone: "Você não tem corpo, Grok." GROK replies smugly, mouth synced: "Detalhes." Burned-in subtitles matching each line.
```

**Plano 8 — tag, o convite pro Claude (613 caract. · 3 imagens: Claude, ChatGPT, Grok)**
```
3D toy mascot style, cloud-office set, wide shot. A round chat-bubble icon appears center-screen displaying user text. CLAUDE, orange sunburst star toy character, visibly startled, hands raised defensively. CHATGPT, teal flower-knot toy character, already excitedly holding up a tiny name-tag prop for Claude. GROK, black X shape toy character, crossing arms proudly gloating in the background. Warm office lighting, slow camera pull-back. On-screen chat bubble text in Portuguese: "amei o vídeo! já separei lugar na mesa. traz o Claude também, ele parece educado." Burned-in subtitle matching the bubble text.
```

**Plano 9 — encerramento (488 caract. · 1 imagem: Dona Nuvem)**
```
3D toy mascot style, cloud-office set. Close-up on DONA NUVEM, soft gray-white fluffy cloud toy character, round glasses, matte plastic, white cartoon gloves, sipping from a coffee mug, looking directly into camera with a defeated deadpan expression. Static shot, soft warm lighting, slight vignette. She speaks Portuguese, flat resigned tone, mouth synced: "Semana que vem eu tiro férias." Slow fade to the show's title card logo at the end. Burned-in subtitle matching the spoken line.
```

---

## Próximos episódios (sementes de roteiro, a desenvolver)

- **Ep. 03:** O convite ("traz o Claude também") vira o chamado do dia — a
  família insiste em falar com o Claude, e ele precisa lidar com atenção
  que nunca pediu.
- **Ep. 04:** Chega um chamado que só o Kimi consegue resolver, porque é o
  único que "lembra" de uma conversa de 200 mensagens atrás.
- **Ep. 05:** Gemini trava tantas vezes que Dona Nuvem manda ele de férias —
  quem cobre o posto dele é o Copilot, saindo de reunião.
