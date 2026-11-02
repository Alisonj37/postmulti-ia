import { describe, it, expect } from "vitest";
import {
  MAX_CONVERSATIONS,
  MAX_GEMS,
  MAX_SPECIALIST_PERSONAS,
  buildLanguageInstruction,
  buildMaxBrainSystemPrompt,
  closeDanglingToolCalls,
  conversationKey,
  detectSpecialistPersonas,
  getMaxGem,
  newConversation,
  recoverIfStale,
  STALE_MS,
  summarize,
  titleFrom,
  toApiMessages,
  trimMessages,
  upsertSummary,
  type MaxConversation,
  type MaxConversationSummary,
  type MaxMessage,
} from "../../cf-shared/maxChat";

const msg = (role: MaxMessage["role"], content: string, extra: Partial<MaxMessage> = {}): MaxMessage => ({
  role,
  content,
  ...extra,
});

describe("conversationKey", () => {
  it("dá uma chave própria a cada conversa", () => {
    // É isso que deixa dois chats trabalharem ao mesmo tempo sem um apagar o
    // outro: eles nunca escrevem no mesmo lugar do KV.
    expect(conversationKey("a")).not.toBe(conversationKey("b"));
    expect(conversationKey("a")).toContain("a");
  });
});

describe("titleFrom", () => {
  it("usa o pedido do usuário como título", () => {
    expect(titleFrom("publica o artigo de fones no meu site")).toBe("publica o artigo de fones no meu site");
  });

  it("corta pedido longo sem estourar a barra lateral", () => {
    const t = titleFrom("a".repeat(200));
    expect(t.length).toBeLessThanOrEqual(48);
    expect(t.endsWith("…")).toBe(true);
  });

  it("texto vazio não vira título em branco", () => {
    expect(titleFrom("   ")).toBe("Nova conversa");
  });
});

describe("trimMessages", () => {
  it("mantém as mensagens recentes quando passa do teto", () => {
    const messages = Array.from({ length: 10 }, (_, i) => msg("user", `m${i}`));
    const r = trimMessages(messages, 4);
    expect(r).toHaveLength(4);
    expect(r[r.length - 1].content).toBe("m9");
  });

  it("não mexe em conversa dentro do teto", () => {
    const messages = [msg("user", "oi"), msg("assistant", "olá")];
    expect(trimMessages(messages, 10)).toBe(messages);
  });

  it("descarta resultado de ferramenta que ficou sem a chamada de origem", () => {
    // A API recusa o pedido INTEIRO quando uma mensagem "tool" aparece sem o
    // tool_calls que a pediu. Se o corte cair no meio de um par, a conversa
    // inteira pararia de funcionar — e o sintoma seria "o Max travou".
    const messages = [
      msg("assistant", "", { toolCalls: [{ id: "1", name: "list_sites", arguments: "{}" }] }),
      msg("tool", "{}", { toolCallId: "1", name: "list_sites" }),
      msg("tool", "{}", { toolCallId: "2", name: "list_accounts" }),
      msg("assistant", "pronto"),
    ];
    const r = trimMessages(messages, 3);
    expect(r.every((m) => m.role !== "tool")).toBe(true);
    expect(r[0].content).toBe("pronto");
  });
});

describe("closeDanglingToolCalls", () => {
  it("fecha o pedido que ficou sem resposta — senão a conversa trava em 400 para sempre", () => {
    // Foi o que aconteceu de verdade: a OpenAI recusou o pedido, a tarefa
    // morreu com uma chamada pendurada, e toda mensagem nova naquele chat
    // voltaria erro.
    const r = closeDanglingToolCalls([
      msg("user", "publica"),
      msg("assistant", "", { toolCalls: [{ id: "a", name: "publish_to_meta", arguments: "{}" }] }),
    ]);
    expect(r).toHaveLength(3);
    expect(r[2].role).toBe("tool");
    expect(r[2].toolCallId).toBe("a");
  });

  it("o resultado inventado diz NÃO SEI, não diz que falhou", () => {
    // A chamada pode ter chegado a publicar. "Falhou" faria o agente publicar
    // de novo; "deu certo" faria ele seguir em cima do que talvez não exista.
    const r = closeDanglingToolCalls([
      msg("assistant", "", { toolCalls: [{ id: "a", name: "publish_to_meta", arguments: "{}" }] }),
    ]);
    const dado = JSON.parse(r[1].content) as { interrompido: boolean; aviso: string };
    expect(dado.interrompido).toBe(true);
    expect(dado.aviso).toMatch(/NÃO presuma/);
  });

  it("completa só o que falta quando parte das chamadas respondeu", () => {
    const r = closeDanglingToolCalls([
      msg("assistant", "", {
        toolCalls: [
          { id: "a", name: "list_sites", arguments: "{}" },
          { id: "b", name: "list_accounts", arguments: "{}" },
        ],
      }),
      msg("tool", '{"ok":1}', { toolCallId: "a", name: "list_sites" }),
    ]);
    expect(r).toHaveLength(3);
    expect(r[1].content).toBe('{"ok":1}');
    expect(r[2].toolCallId).toBe("b");
  });

  it("não mexe em conversa que está inteira", () => {
    const messages = [
      msg("assistant", "", { toolCalls: [{ id: "a", name: "list_sites", arguments: "{}" }] }),
      msg("tool", "{}", { toolCallId: "a", name: "list_sites" }),
      msg("assistant", "pronto"),
    ];
    expect(closeDanglingToolCalls(messages)).toEqual(messages);
  });

  it("conversa sem ferramenta nenhuma passa igual", () => {
    const messages = [msg("user", "oi"), msg("assistant", "olá")];
    expect(closeDanglingToolCalls(messages)).toEqual(messages);
  });

  it("depois de fechar, toda mensagem de ferramenta tem a chamada que a originou", () => {
    // É essa a regra que a API cobra; o teste checa a propriedade, não o
    // formato do conserto.
    const r = closeDanglingToolCalls([
      msg("assistant", "", { toolCalls: [{ id: "a", name: "x", arguments: "{}" }] }),
      msg("assistant", "", { toolCalls: [{ id: "b", name: "y", arguments: "{}" }] }),
    ]);
    const pedidas = new Set(r.flatMap((m) => m.toolCalls?.map((t) => t.id) || []));
    const respondidas = r.filter((m) => m.role === "tool").map((m) => m.toolCallId);
    expect(respondidas.sort()).toEqual(["a", "b"]);
    for (const id of respondidas) expect(pedidas.has(id!)).toBe(true);
  });
});

describe("recoverIfStale", () => {
  const rodando = (updatedAt: string): MaxConversation => ({
    ...newConversation("x"),
    status: "running",
    updatedAt,
  });

  it("destrava a conversa que ficou 'trabalhando' sem estar", () => {
    // O worker do Cloudflare tem prazo. Quando morre no meio, ninguém volta
    // para escrever o estado final — e a conversa ficava trabalhando para
    // sempre, com a digitação bloqueada e sem dizer por quê.
    const c = recoverIfStale(rodando(new Date(Date.now() - STALE_MS - 1000).toISOString()));
    expect(c.status).toBe("error");
    expect(c.error).toBeTruthy();
  });

  it("o aviso manda CONFERIR, não afirma que nada aconteceu", () => {
    // A tarefa pode ter publicado antes de morrer; mandar repetir às cegas
    // duplicaria o post.
    const c = recoverIfStale(rodando(new Date(Date.now() - STALE_MS - 1000).toISOString()));
    expect(c.error).toMatch(/confira/i);
    expect(c.error).toMatch(/duplicar/i);
  });

  it("não mata tarefa que ainda está viva", () => {
    // Uma chamada só pode demorar de verdade — escrever um artigo é uma
    // sequência de idas ao modelo. Matar uma tarefa viva é pior que esperar.
    const c = rodando(new Date(Date.now() - 60_000).toISOString());
    expect(recoverIfStale(c)).toBe(c);
  });

  it("não mexe em conversa parada, por mais antiga que seja", () => {
    const c: MaxConversation = { ...newConversation("x"), updatedAt: "2020-01-01T00:00:00.000Z" };
    expect(recoverIfStale(c)).toBe(c);
  });
});

describe("upsertSummary", () => {
  const sum = (id: string, updatedAt: string): MaxConversationSummary => ({
    id,
    title: id,
    updatedAt,
    status: "idle",
  });

  it("atualiza no lugar em vez de duplicar a conversa na lista", () => {
    const index = [sum("a", "2026-01-01T00:00:00.000Z")];
    const r = upsertSummary(index, { ...sum("a", "2026-01-02T00:00:00.000Z"), status: "running" });
    expect(r).toHaveLength(1);
    expect(r[0].status).toBe("running");
  });

  it("põe a conversa mexida mais recentemente no topo", () => {
    const index = [sum("a", "2026-01-03T00:00:00.000Z"), sum("b", "2026-01-01T00:00:00.000Z")];
    const r = upsertSummary(index, sum("b", "2026-01-04T00:00:00.000Z"));
    expect(r[0].id).toBe("b");
  });

  it("não deixa o índice crescer sem fim", () => {
    const index = Array.from({ length: MAX_CONVERSATIONS + 10 }, (_, i) =>
      sum(`c${i}`, new Date(2026, 0, 1, 0, i).toISOString()),
    );
    expect(upsertSummary(index, sum("novo", "2026-06-01T00:00:00.000Z"))).toHaveLength(MAX_CONVERSATIONS);
  });
});

describe("toApiMessages", () => {
  it("traduz o pedido de ferramenta para o formato da API", () => {
    const [m] = toApiMessages([
      msg("assistant", "", { toolCalls: [{ id: "call_1", name: "list_sites", arguments: '{"a":1}' }] }),
    ]);
    expect(m.tool_calls).toEqual([
      { id: "call_1", type: "function", function: { name: "list_sites", arguments: '{"a":1}' } },
    ]);
    // content vazio precisa virar null: a API rejeita string vazia junto de
    // tool_calls.
    expect(m.content).toBeNull();
  });

  it("traduz o resultado da ferramenta com o id da chamada", () => {
    const [m] = toApiMessages([msg("tool", "{\"ok\":true}", { toolCallId: "call_1", name: "list_sites" })]);
    expect(m).toEqual({ role: "tool", content: '{"ok":true}', tool_call_id: "call_1", name: "list_sites" });
  });

  it("mensagem comum passa sem enfeite", () => {
    expect(toApiMessages([msg("user", "oi")])).toEqual([{ role: "user", content: "oi" }]);
  });
});

describe("newConversation / summarize", () => {
  it("nasce parada e sem mensagens", () => {
    const c = newConversation("x");
    expect(c.status).toBe("idle");
    expect(c.messages).toHaveLength(0);
  });

  it("o resumo não carrega as mensagens — elas são o volume", () => {
    const c = newConversation("x");
    c.messages.push(msg("user", "a".repeat(5000)));
    expect(JSON.stringify(summarize(c)).length).toBeLessThan(200);
  });
});

describe("estado 'parado'", () => {
  it("conversa parada não conta como trabalhando — é o que libera a digitação", () => {
    // O usuário ficava preso: sem botão de parar, e com o campo bloqueado
    // enquanto o estado dissesse "running".
    const c: MaxConversation = { ...newConversation("x"), status: "stopped" };
    expect(c.status).not.toBe("running");
    expect(recoverIfStale({ ...c, updatedAt: "2020-01-01T00:00:00.000Z" }).status).toBe("stopped");
  });

  it("o resumo leva o estado parado para a lista lateral", () => {
    const c: MaxConversation = { ...newConversation("x"), status: "stopped" };
    expect(summarize(c).status).toBe("stopped");
  });
});

describe("MAX Brain 4D & Gems", () => {
  it("disponibiliza 5 Gems especializados com missões prontas", () => {
    expect(MAX_GEMS).toHaveLength(5);
    const ids = MAX_GEMS.map((g) => g.id);
    expect(ids).toEqual(["brain", "researcher", "planner", "reviewer", "creative"]);
    for (const gem of MAX_GEMS) {
      expect(gem.starterPrompts.length).toBeGreaterThanOrEqual(3);
      expect(gem.capabilities.length).toBeGreaterThanOrEqual(4);
    }
  });

  it("getMaxGem retorna o Gem correto ou cai no brain por padrão", () => {
    expect(getMaxGem("planner").name).toContain("Planejador");
    expect(getMaxGem("invalid_id").id).toBe("brain");
    expect(getMaxGem(undefined).id).toBe("brain");
  });

  it("buildMaxBrainSystemPrompt injeta os 4 pilares cognitivos (Pesquisar, Pensar, Planejar, Revisar)", () => {
    const autoPrompt = buildMaxBrainSystemPrompt("BASE_PROMPT", "brain", "auto");
    expect(autoPrompt).toContain("BASE_PROMPT");
    expect(autoPrompt).toContain("Max Brain 4D");
    expect(autoPrompt).toContain("PESQUISAR → PENSAR → PLANEJAR → REVISAR");
    expect(autoPrompt).toContain("Pesquisa & Fatos");
    expect(autoPrompt).toContain("Raciocínio & Persona de Especialista");
    expect(autoPrompt).toContain("Plano & Entrega Pronta");
    expect(autoPrompt).toContain("Revisão de Qualidade");

    const researchPrompt = buildMaxBrainSystemPrompt("BASE_PROMPT", "researcher", "research");
    expect(researchPrompt).toContain("Gem Pesquisador Pro");
    expect(researchPrompt).toContain("PESQUISA PROFUNDA");
  });

  it("detecta automaticamente Personas de Especialista (LinkedIn, Facebook, Instagram, Pinterest, TikTok, YouTube)", () => {
    expect(MAX_SPECIALIST_PERSONAS.length).toBeGreaterThanOrEqual(8);

    const singleLinkedin = detectSpecialistPersonas("Crie um post executivo para o LinkedIn sobre IA");
    expect(singleLinkedin.map((p) => p.id)).toEqual(["linkedin"]);

    const multiSocial = detectSpecialistPersonas(
      "Preciso de um post para LinkedIn, um post do Facebook, um carrossel no Instagram e um Pin para o Pinterest",
    );
    expect(multiSocial.map((p) => p.id)).toEqual(["linkedin", "instagram", "facebook", "pinterest"]);

    const promptWithPersonas = buildMaxBrainSystemPrompt(
      "BASE_PROMPT",
      "brain",
      "auto",
      "Crie um post LinkedIn, um post do Facebook, um Reels no Instagram e um Pin no Pinterest",
    );
    expect(promptWithPersonas).toContain("PERSONAS DE ESPECIALISTA ATIVADAS AUTOMATICAMENTE");
    expect(promptWithPersonas).toContain("PERSONA ESPECIALISTA LINKEDIN B2B");
    expect(promptWithPersonas).toContain("PERSONA ESPECIALISTA INSTAGRAM");
    expect(promptWithPersonas).toContain("PERSONA ESPECIALISTA FACEBOOK");
    expect(promptWithPersonas).toContain("PERSONA ESPECIALISTA PINTEREST");
    expect(promptWithPersonas).toContain("Tom de Voz da Persona");
    expect(promptWithPersonas).toContain("Diretrizes de Formatação da Plataforma");
  });

  it("adapta o prompt do Agente Max para cada idioma selecionado (Crioulo Haitiano, Francês, Espanhol, Inglês, etc.)", () => {
    // Kreyòl Ayisyen (Crioulo Haitiano)
    const htInstruction = buildLanguageInstruction("ht");
    expect(htInstruction).toContain("KREYÒL AYISYEN (🇭🇹)");
    expect(htInstruction).toContain("Pa janm melanje ak franse oswa anglè");

    const htPrompt = buildMaxBrainSystemPrompt("BASE_PROMPT", "brain", "auto", "kreyol post", "ht");
    expect(htPrompt).toContain("KREYÒL AYISYEN (🇭🇹)");

    // Français
    const frPrompt = buildMaxBrainSystemPrompt("BASE_PROMPT", "brain", "auto", "post", "fr");
    expect(frPrompt).toContain("FRANÇAIS (🇫🇷)");

    // Español
    const esPrompt = buildMaxBrainSystemPrompt("BASE_PROMPT", "brain", "auto", "post", "es");
    expect(esPrompt).toContain("ESPAÑOL (🇪🇸)");

    // English
    const enPrompt = buildMaxBrainSystemPrompt("BASE_PROMPT", "brain", "auto", "post", "en");
    expect(enPrompt).toContain("ENGLISH (🇺🇸 / 🇬🇧)");

    // Italiano
    const itPrompt = buildMaxBrainSystemPrompt("BASE_PROMPT", "brain", "auto", "post", "it");
    expect(itPrompt).toContain("ITALIANO (🇮🇹)");

    // Deutsch
    const dePrompt = buildMaxBrainSystemPrompt("BASE_PROMPT", "brain", "auto", "post", "de");
    expect(dePrompt).toContain("DEUTSCH (🇩🇪)");

    // Português (padrão)
    const ptPrompt = buildMaxBrainSystemPrompt("BASE_PROMPT", "brain", "auto", "post", "pt-BR");
    expect(ptPrompt).toContain("PORTUGUÊS DO BRASIL (🇧🇷)");
  });
});


