import { describe, it, expect } from "vitest";
import { DESCRIPTION_MAX, firstSentence, handoffFor, isHeavyTool, isWriteTool, toChatTools, toGeminiChatTools } from "../../cf-shared/maxTools";
import { TOOLS } from "../../functions/_middleware";

describe("firstSentence", () => {
  it("deixa passar a descrição que já é curta", () => {
    expect(firstSentence("Lista as contas conectadas.")).toBe("Lista as contas conectadas.");
  });

  it("corta no fim da primeira frase, guardando o que o modelo precisa para escolher", () => {
    const texto =
      "Publica um post na página do Facebook. Requer conta conectada em Configurações, e o token precisa " +
      "estar válido; se expirou o app avisa com o passo a passo de reconexão. " +
      "O aviso vem na própria resposta da ferramenta, com o link da tela de reconexão e o motivo da recusa.";
    expect(texto.length).toBeGreaterThan(DESCRIPTION_MAX);
    expect(firstSentence(texto)).toBe("Publica um post na página do Facebook.");
  });

  it("não parte a frase em abreviação nem em nome com ponto", () => {
    // "ex.:" e "Kie.ai" aparecem nas descrições reais; cortar ali entregaria
    // meia frase ao modelo.
    const texto = `Gera vídeo com a Kie.ai a partir de um roteiro, ex.: um teaser de 15s. ${"detalhe ".repeat(40)}`;
    expect(firstSentence(texto)).not.toBe("Gera vídeo com a Kie.");
    expect(firstSentence(texto).length).toBeLessThanOrEqual(DESCRIPTION_MAX + 1);
  });

  it("texto longo sem ponto nenhum é cortado em palavra inteira", () => {
    const r = firstSentence("palavra ".repeat(60));
    expect(r.endsWith("…")).toBe(true);
    expect(r.length).toBeLessThanOrEqual(DESCRIPTION_MAX + 1);
  });
});

describe("toChatTools", () => {
  it("entrega TODAS as ferramentas do MCP — compactar é sobre texto, não sobre tirar capacidade", () => {
    // O pedido era o Max poder fazer tudo que o MCP faz. Esconder ferramenta
    // para economizar tokens quebraria exatamente isso.
    expect(toChatTools(TOOLS)).toHaveLength(TOOLS.length);
  });

  it("mantém nome e schema intactos — só a descrição encolhe", () => {
    const [t] = toChatTools([
      { name: "list_sites", description: `Lista os sites. ${"blá ".repeat(80)}`, inputSchema: { type: "object" } },
    ]);
    const fn = t.function as { name: string; description: string; parameters: unknown };
    expect(fn.name).toBe("list_sites");
    expect(fn.parameters).toEqual({ type: "object" });
    expect(fn.description).toBe("Lista os sites.");
  });

  it("nenhuma descrição passa do teto — é o que segura o custo por turno", () => {
    // A lista inteira vai junto em CADA ida ao modelo; sem teto, uma tarefa de
    // dez passos paga dez vezes pela mesma prosa.
    for (const t of toChatTools(TOOLS)) {
      const fn = t.function as { description: string };
      expect(fn.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX + 1);
    }
  });

  it("higieniza os schemas para o Google Gemini removendo additionalProperties, minimum e maximum", () => {
    const geminiTools = toGeminiChatTools(TOOLS);
    expect(geminiTools).toHaveLength(TOOLS.length);
    const serialized = JSON.stringify(geminiTools);
    expect(serialized).not.toContain('"additionalProperties"');
    expect(serialized).not.toContain('"minimum"');
    expect(serialized).not.toContain('"maximum"');
  });
});

describe("isWriteTool", () => {
  it("segura o que sai para fora: publicar, apagar, mexer no site", () => {
    for (const nome of [
      "publish_to_meta",
      "publish_article",
      "create_post",
      "delete_wordpress_post",
      "delete_youtube_video",
      "update_wordpress_post",
      "update_wordpress_seo",
      "update_theme_file",
      "install_wordpress_plugin",
      "deactivate_wordpress_plugin",
      "set_wordpress_favicon",
      "create_wordpress_page",
      "add_wordpress_menu_item",
      "ping_indexnow",
      "remix_and_publish_video",
    ]) {
      expect(isWriteTool(nome), nome).toBe(true);
    }
  });

  it("segura automação — ela publica sozinha depois, e é o que menos parece perigoso", () => {
    expect(isWriteTool("create_automation")).toBe(true);
    expect(isWriteTool("set_automation_active")).toBe(true);
  });

  it("deixa passar leitura e trabalho interno, senão o agente não descobre nada sozinho", () => {
    for (const nome of [
      "list_sites",
      "list_wordpress_posts",
      "get_wordpress_post",
      "search_products",
      "search_web",
      "scrape_url",
      "create_article",
      "upload_media",
      "move_media_item",
      "generate_image",
      "add_subtitles_to_video",
      "set_active_profile",
    ]) {
      expect(isWriteTool(nome), nome).toBe(false);
    }
  });

  it("ferramenta NOVA de publicar já nasce protegida pelo prefixo", () => {
    // A regra é por prefixo de propósito: depender de alguém lembrar de
    // adicionar o nome aqui é depender de alguém não esquecer.
    expect(isWriteTool("publish_to_threads")).toBe(true);
    expect(isWriteTool("delete_threads_post")).toBe(true);
  });

  it("toda ferramenta que muda o WordPress do usuário está coberta", () => {
    // Varre a lista real do MCP: se alguém adicionar um update_/delete_ novo
    // sem pensar na permissão, ele já cai na trava em vez de rodar sozinho.
    const arriscadas = TOOLS.map((t) => t.name).filter((n) =>
      /^(publish_|delete_|install_|update_wordpress|update_theme|set_wordpress|create_wordpress|add_wordpress)/.test(n),
    );
    expect(arriscadas.length).toBeGreaterThan(15);
    for (const nome of arriscadas) expect(isWriteTool(nome), nome).toBe(true);
  });
});

describe("handoffFor", () => {
  it("manda publicação para a tela que publica de verdade", () => {
    // O Max é assistente de consulta: publicar mora em /publicar-direto, que
    // faz o trabalho inteiro e mostra o resultado de cada rede na hora.
    const r = handoffFor("publish_to_meta");
    expect(r).toContain("/publicar-direto");
  });

  it("manda artigo para o Content Studio", () => {
    expect(handoffFor("create_article")).toContain("/estudio");
    expect(handoffFor("publish_article")).toContain("/estudio");
  });

  it("manda cada tipo de mídia para a sua tela", () => {
    expect(handoffFor("generate_video")).toContain("/create-video");
    expect(handoffFor("edit_video")).toContain("/editor-video");
    expect(handoffFor("generate_image")).toContain("/design-tools");
    expect(handoffFor("create_automation")).toContain("/automations");
  });

  it("a recusa DIZ O QUE FAZER — uma que só diz 'não posso' é pior que inútil", () => {
    const r = handoffFor("publish_to_youtube") || "";
    expect(r).toMatch(/preencher/i);
    // E impede o desvio: sem isto o modelo tenta outra ferramenta para
    // contornar, gastando passos até bater no teto.
    expect(r).toMatch(/não tente outra ferramenta/i);
  });

  it("leitura e pesquisa passam livres — é o que o Max faz", () => {
    for (const nome of [
      "list_sites",
      "list_media_library",
      "list_meta_accounts",
      "get_wordpress_post",
      "list_wordpress_posts",
      "search_products",
      "search_web",
      "scrape_url",
      "get_analytics",
      "list_affiliate_links",
    ]) {
      expect(handoffFor(nome), nome).toBeNull();
    }
  });

  it("as lentas ficam de fora mesmo sem mudar nada lá fora", () => {
    // create_article só devolve HTML, não publica. O problema dela é o
    // relógio: foi ela que deixou a conversa "trabalhando" sem terminar.
    expect(isWriteTool("create_article")).toBe(false);
    expect(isHeavyTool("create_article")).toBe(true);
    expect(handoffFor("create_article")).not.toBeNull();
  });

  it("deixa o MCP gerar mídia do HyperFrames sem redirecionar o usuário", () => {
    // Seedance cria um job imediatamente e Seedream retorna a mídia; os dois
    // usam polling/R2 do HyperFrames e são ações reais do MCP, não atalhos de tela.
    for (const nome of ["generate_hyperframes_image", "generate_hyperframes_video"]) {
      expect(isHeavyTool(nome), nome).toBe(false);
      expect(handoffFor(nome), nome).toBeNull();
    }
  });

  it("toda ferramenta do MCP ou roda ou tem para onde mandar", () => {
    // Varre a lista real: nenhuma pode cair num limbo de recusa sem destino.
    for (const t of TOOLS) {
      const r = handoffFor(t.name);
      if (r !== null) expect(r, t.name).not.toContain("a tela correspondente do aplicativo");
    }
  });
});
