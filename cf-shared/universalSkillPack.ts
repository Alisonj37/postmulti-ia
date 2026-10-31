/**
 * PostMulti IA — Universal Zero-Credit Skill Engine (BYO-Subscription Bridge)
 *
 * Permite instalar uma Skill especializada do PostMulti IA em:
 *   1. Claude Code (`~/.claude/skills/postmulti-ia/SKILL.md` + `CLAUDE.md`)
 *   2. Claude Cowork / Claude Work / Claude Desktop (Conector MCP + Project Skill)
 *   3. OpenAI Codex / ChatGPT Work (`~/.codex/skills/postmulti-ia/SKILL.md` + `AGENTS.md`)
 *   4. Google Gemini (`~/.gemini/skills/postmulti-ia/SKILL.md` + `GEMINI.md` / Gem)
 *   5. Nous Hermes Agent (`~/.hermes/skills/postmulti-ia/SKILL.md`)
 *
 * Princípio Central (Zero-API-Credit / Host-Powered Execution):
 *   Quando o usuário aciona esta Skill dentro do Gemini Pro, ChatGPT Plus/Pro/Codex ou
 *   Claude Pro/Max (Claude Code / Cowork / Work), o agente usa os limites do PLANO MENSAL
 *   do próprio provedor onde está rodando (cérebro de texto, geração de imagem nativa do Gemini/ChatGPT,
 *   geração de vídeo nativa do Gemini Veo, ou código SVG/GSAP Motion do Claude) e usa o PostMulti IA
 *   para hospedar, compor no HyperFrames Studio, narrar gratuitamente (Edge-TTS), cortar com Video-Use IA
 *   e publicar em todas as redes sociais e sites WordPress — SEM GASTAR CRÉDITOS DAS CHAVES DE API!
 */

import { MOTION_STYLE_COMMANDS } from "./motionStyleCatalog";
import { VIDEO_USE_COLOR_GRADES } from "./videoUseEngine";
import { MAX_SPECIALIST_PERSONAS } from "./maxChat";
import { HERMES_CATEGORIES, categorizeMcpTool, type McpToolDefinition } from "./hermesAgent";

export type UniversalSkillProviderId =
  | "universal"
  | "claude-code"
  | "claude-cowork"
  | "openai-codex"
  | "google-gemini"
  | "hermes-agent";

export interface UniversalSkillProviderMeta {
  id: UniversalSkillProviderId;
  name: string;
  shortName: string;
  badge: string;
  fileName: string;
  installPathHint: string;
  monthlyPlanCapabilities: string[];
  zeroCreditStrategy: string;
  videoWorkflow: string;
  imageWorkflow: string;
  articleAndSocialWorkflow: string;
}

export const UNIVERSAL_SKILL_PROVIDERS: UniversalSkillProviderMeta[] = [
  {
    id: "universal",
    name: "Skill Universal Multi-Provedor (SKILL.md)",
    shortName: "Universal SKILL.md",
    badge: "Compatível com Todos",
    fileName: "SKILL.md",
    installPathHint: "~/.claude/skills/postmulti-ia/SKILL.md | ~/.codex/skills/postmulti-ia/SKILL.md | ~/.gemini/skills/postmulti-ia/SKILL.md",
    monthlyPlanCapabilities: [
      "Auto-detecta se está rodando no Gemini, ChatGPT/Codex ou Claude",
      "Ativa automaticamente o Modo Zero Créditos de API (BYO-Subscription)",
      "Conhece 100% das 88+ ferramentas, 28 estilos Motion, Video-Use IA e 10 Personas",
    ],
    zeroCreditStrategy:
      "Usa 100% do cérebro e dos geradores multimodais do provedor hospedeiro (Gemini Pro, ChatGPT Plus/Codex ou Claude Pro/Max) e injeta o conteúdo pronto no PostMulti IA via ferramentas Zero-Crédito.",
    videoWorkflow:
      "Escreve o roteiro no provedor → usa `create_zero_credit_motion_video` (28 estilos Motion + voz neural gratuita pt-BR + `video_use_edit` com legendas de 2 palavras em UPPERCASE e Color Grading ASC CDL).",
    imageWorkflow:
      "Gemini/ChatGPT geram a imagem no plano mensal e enviam via `ingest_host_provider_media`. No Claude, gera arte vetorial SVG de alta resolução via `ingest_host_provider_media` (`svg_markup`) ou usa a cota 100% gratuita `workers-ai`.",
    articleAndSocialWorkflow:
      "O próprio provedor redige o HTML SEO/AEO completo (com Schema JSON-LD) ou a copy da Persona da rede e publica direto com `publish_article` ou `create_post` sem chamar `create_article` pago.",
  },
  {
    id: "claude-code",
    name: "Claude Code (Terminal & IDE)",
    shortName: "Claude Code",
    badge: "Anthropic Pro / Max",
    fileName: "CLAUDE.md",
    installPathHint: "~/.claude/skills/postmulti-ia/SKILL.md ou ./CLAUDE.md",
    monthlyPlanCapabilities: [
      "Especialista nº 1 em código HTML5/CSS3, animações GSAP e ilustrações SVG vetoriais",
      "Domínio completo de temas WordPress (PHP/CSS/JS), SEO técnico e Rank Math",
      "Edição cirúrgica de vídeos via `video_use_edit` + `create_zero_credit_motion_video`",
    ],
    zeroCreditStrategy:
      "Como o Claude não gera fotos raster nativas, ele usa sua inteligência superior de código para criar composições GSAP/SVG cinematográficas, usa os 28 comandos Motion (`/kinetic-type`, `/neon-glow`, `/bauhaus`), voz neural gratuita (`generate_hyperframes_narration`) e cota grátis Cloudflare (`workers-ai`).",
    videoWorkflow:
      "O Claude escreve o roteiro e a especificação GSAP (`host_motion_spec`) ou escolhe um dos 28 estilos Motion e chama `create_zero_credit_motion_video` com narração pt-BR gratuita e legendas de 2 palavras do `video-use`.",
    imageWorkflow:
      "O Claude desenha ilustrações/cards SVG vetoriais ricos e envia via `ingest_host_provider_media` (`svg_markup`), ou aciona `generate_image` com `engine: 'workers-ai'` (100% gratuito).",
    articleAndSocialWorkflow:
      "O Claude escreve artigos completos de 2.000+ palavras em HTML semântico + FAQ + JSON-LD usando o plano mensal do Claude e publica direto no WordPress com `publish_article`.",
  },
  {
    id: "claude-cowork",
    name: "Claude Cowork / Claude Work & Desktop",
    shortName: "Claude Cowork / Work",
    badge: "Automação & Equipes",
    fileName: "SKILL-COWORK.md",
    installPathHint: "Conector MCP HTTP em claude.ai / Claude Desktop + Instruções de Projeto",
    monthlyPlanCapabilities: [
      "Execução autônoma de fluxos multi-etapas (Pesquisa → Artigo → Vídeo Motion → Publicação Multicanal)",
      "Gestão simultânea de múltiplos perfis de clientes (`list_profiles` / `set_active_profile`)",
      "Auditoria completa de posts, interlinks e calendário editorial sem gastar API",
    ],
    zeroCreditStrategy:
      "No Claude Cowork/Work, todas as tarefas criativas, revisões editoriais, roteiros de 60s e animações Motion são processadas na assinatura mensal da Anthropic e despachadas prontas para o PostMulti IA.",
    videoWorkflow:
      "Planeja a campanha inteira no Cowork → gera vídeos em lote com `create_zero_credit_motion_video` (16:9 para LinkedIn/YouTube, 9:16 para Reels/TikTok) sem consumir créditos de vídeo externo.",
    imageWorkflow:
      "Cria carrosséis editoriais (`generate_carousel` modo `design`/`highlight`), infográficos SVG (`ingest_host_provider_media`) ou imagens gratuitas (`workers-ai`).",
    articleAndSocialWorkflow:
      "Aplica automaticamente as 10 Personas de Especialista do PostMulti IA (LinkedIn B2B, Instagram, Pinterest, etc.) e agenda em todas as contas conectadas.",
  },
  {
    id: "openai-codex",
    name: "OpenAI Codex / ChatGPT Work (Plus / Pro)",
    shortName: "Codex & ChatGPT",
    badge: "Plano ChatGPT Plus / Pro",
    fileName: "AGENTS.md",
    installPathHint: "~/.codex/skills/postmulti-ia/SKILL.md ou ./AGENTS.md",
    monthlyPlanCapabilities: [
      "Geração nativa de imagens no plano mensal (DALL-E 3 / GPT-4o Image Generation)",
      "Execução de código, análise de dados e criação de composições HTML5/GSAP",
      "Redação completa de artigos SEO/AEO, copys de vendas e scripts virais",
    ],
    zeroCreditStrategy:
      "Aproveita o gerador de imagens nativo do plano mensal do ChatGPT/Codex e o modelo GPT do plano para produzir imagens, roteiros e artigos, enviando tudo pronto para o PostMulti IA via `ingest_host_provider_media` e `create_zero_credit_motion_video`.",
    videoWorkflow:
      "Gera as imagens das cenas usando o plano mensal do ChatGPT → envia ao PostMulti IA com `ingest_host_provider_media` → monta o vídeo com `create_zero_credit_motion_video` + voz gratuita + `video-use`.",
    imageWorkflow:
      "Gera a imagem no próprio ChatGPT/Codex (cota do plano mensal) e hospeda no R2 do PostMulti IA via `ingest_host_provider_media` (sem gastar chave OpenAI/Kie.ai do servidor!).",
    articleAndSocialWorkflow:
      "Escreve o artigo HTML ou post social usando a assinatura do ChatGPT/Codex e publica direto via `publish_article`, `create_post` ou `publish_to_linkedin`.",
  },
  {
    id: "google-gemini",
    name: "Google Gemini (Gemini Pro / Advanced / CLI)",
    shortName: "Google Gemini Pro",
    badge: "Imagen 3 + Veo no Plano",
    fileName: "GEMINI.md",
    installPathHint: "~/.gemini/skills/postmulti-ia/SKILL.md, ./GEMINI.md ou Gem no Gemini Advanced",
    monthlyPlanCapabilities: [
      "Geração nativa de imagens fotorealistas (Imagen 3) incluída no plano Gemini Pro/Advanced",
      "Geração nativa de vídeos (Google Veo) incluída no plano Gemini Pro/Advanced",
      "Janela de contexto massiva para ler sites inteiros, analisar concorrentes e criar campanhas",
    ],
    zeroCreditStrategy:
      "Usa os recursos multimodais incluídos na assinatura mensal do Google Gemini (Imagen 3 + Veo + Gemini Pro) para gerar imagens, clipes de vídeo e textos, injetando no PostMulti IA sem gastar 1 centavo das chaves de API!",
    videoWorkflow:
      "Gera clipes ou imagens no Gemini Pro (Veo / Imagen 3) → hospeda no PostMulti IA via `ingest_host_provider_media` → finaliza com narração pt-BR gratuita, corte `video-use`, Color Grading ASC CDL e 28 estilos Motion em `create_zero_credit_motion_video`.",
    imageWorkflow:
      "Gera a imagem com Imagen 3 dentro do plano mensal do Gemini e envia para a Biblioteca do PostMulti IA com `ingest_host_provider_media`.",
    articleAndSocialWorkflow:
      "Pesquisa e escreve o artigo completo SEO/AEO/GEO com o Gemini Pro e publica direto no WordPress via `publish_article` e nas redes sociais via `create_post`.",
  },
  {
    id: "hermes-agent",
    name: "Agente Hermes (Nous Research)",
    shortName: "Agente Hermes",
    badge: "Autônomo CLI / Daemon",
    fileName: "SKILL-HERMES.md",
    installPathHint: "~/.hermes/skills/postmulti-ia/SKILL.md + ~/.hermes/config.yaml",
    monthlyPlanCapabilities: [
      "Suporte nativo a MCP Streamable HTTP, OpenAI Function Calling e Hermes XML `<tool_call>`",
      "Execução autônoma em background via terminal e webhooks bidirecionais",
      "Acesso integral às 88+ ferramentas com modo de economia total de créditos",
    ],
    zeroCreditStrategy:
      "O Agente Hermes usa o modelo configurado no seu ambiente local/assinatura para planejar, escrever HTML/SVG/Motion e chama apenas as ferramentas gratuitas e de publicação do PostMulti IA.",
    videoWorkflow:
      "Chama `video_use_edit` + `create_zero_credit_motion_video` + `render_video` para produzir vídeos completos sem consumir APIs pagas externas.",
    imageWorkflow:
      "Usa `ingest_host_provider_media` (SVG/base64) ou `generate_image` com `engine: 'workers-ai'` (gratuito).",
    articleAndSocialWorkflow:
      "Gera o artigo HTML completo localmente no Hermes e publica com `publish_article` e `create_post`.",
  },
];

/**
 * Ferramentas do PostMulti IA que NÃO gastam créditos de API paga no servidor
 * (100% seguras para o Modo Zero Créditos / BYO-Subscription).
 */
export const ZERO_API_CREDIT_TOOLS_SET = new Set<string>([
  "get_postmulti_ecosystem_map",
  "ingest_host_provider_media",
  "create_zero_credit_motion_video",
  "video_use_edit",
  "generate_hyperframes_narration",
  "create_hyperframes_composition",
  "list_video_projects",
  "create_video_project",
  "update_video_project",
  "render_video",
  "get_render_status",
  "cancel_render",
  "upload_media",
  "list_media_library",
  "list_media_folders",
  "move_media_to_folder",
  "reformat_image",
  "list_accounts",
  "create_post",
  "list_posts",
  "delete_post",
  "get_analytics",
  "get_direct_analytics",
  "list_meta_accounts",
  "publish_to_meta",
  "list_youtube_accounts",
  "publish_to_youtube",
  "delete_youtube_video",
  "comment_youtube_video",
  "get_youtube_channel_info",
  "update_youtube_channel_branding",
  "list_linkedin_accounts",
  "publish_to_linkedin",
  "list_tiktok_accounts",
  "publish_to_tiktok",
  "list_sites",
  "publish_article",
  "list_wordpress_posts",
  "get_wordpress_post",
  "update_wordpress_post",
  "delete_wordpress_post",
  "update_wordpress_seo",
  "list_wordpress_pages",
  "create_wordpress_page",
  "get_wordpress_page",
  "update_wordpress_page",
  "delete_wordpress_page",
  "list_wordpress_categories",
  "create_wordpress_category",
  "list_wordpress_menus",
  "create_wordpress_menu",
  "list_wordpress_menu_items",
  "add_wordpress_menu_item",
  "list_wordpress_menu_locations",
  "set_wordpress_menu_location",
  "list_wordpress_sidebars",
  "add_wordpress_footer_widget",
  "list_wordpress_plugins",
  "install_wordpress_plugin",
  "activate_wordpress_plugin",
  "deactivate_wordpress_plugin",
  "get_wordpress_robots_txt",
  "update_wordpress_robots_txt",
  "get_wordpress_rank_math_options",
  "update_wordpress_rank_math_options",
  "get_wordpress_plugin_options",
  "update_wordpress_plugin_options",
  "get_active_theme",
  "set_wordpress_site_icon",
  "list_theme_files",
  "get_theme_file",
  "update_theme_file",
  "ping_indexnow",
  "list_affiliate_links",
  "save_affiliate_link",
  "list_profiles",
  "set_active_profile",
  "create_profile",
  "delete_profile",
  "assign_accounts_to_profile",
  "list_automations",
  "create_automation",
  "set_automation_active",
  "delete_automation",
  "analyze_viral_opportunity",
  "list_viral_opportunities",
]);

/**
 * Mapa completo do ecossistema PostMulti IA retornado pela ferramenta `get_postmulti_ecosystem_map`
 * e embutido na Skill Universal.
 */
export function buildPostMultiEcosystemMap(origin: string, tools: McpToolDefinition[]) {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return {
    app: "PostMulti IA",
    version: "2026.10-universal-skill",
    origin: cleanOrigin,
    zeroCreditPhilosophy:
      "SEMPRE use os limites do plano mensal do provedor onde a Skill está instalada (Gemini Pro, ChatGPT Plus/Pro/Codex, Claude Pro/Max/Cowork) para gerar textos, artigos HTML, roteiros, códigos SVG/GSAP Motion, imagens (no Gemini/ChatGPT) e vídeos (no Gemini Veo). Use o PostMulti IA para hospedar a mídia, montar vídeos com Motion + Video-Use + Narração Gratuita e publicar/agendar nas redes e sites WordPress sem gastar créditos das APIs cadastradas no servidor.",
    endpoints: {
      mcpHttp: `${cleanOrigin}/mcp-server`,
      hermesGateway: `${cleanOrigin}/hermes-agent`,
      directToolCall: `${cleanOrigin}/hermes-agent/call`,
      toolCatalog: `${cleanOrigin}/hermes-agent/tools`,
      universalSkillMd: `${cleanOrigin}/hermes-agent/universal-skill.md`,
      claudeMd: `${cleanOrigin}/hermes-agent/claude.md`,
      agentsMd: `${cleanOrigin}/hermes-agent/agents.md`,
      geminiMd: `${cleanOrigin}/hermes-agent/gemini.md`,
      installScriptSh: `${cleanOrigin}/hermes-agent/install-skill.sh`,
    },
    providerPlaybooks: UNIVERSAL_SKILL_PROVIDERS,
    motionStyleCommands: MOTION_STYLE_COMMANDS.map((m) => ({
      command: m.command,
      name: m.name,
      labelPt: m.labelPt,
      category: m.category,
      bestFor: m.bestFor,
      howToUse: m.howToUse,
    })),
    videoUseColorGrades: VIDEO_USE_COLOR_GRADES.map((g) => ({
      id: g.id,
      name: g.name,
      labelPt: g.labelPt,
      ascCdl: g.ascCdl,
      description: g.description,
    })),
    specialistPersonas: MAX_SPECIALIST_PERSONAS.map((p) => ({
      id: p.id,
      name: p.name,
      platform: p.platformLabel,
      aspectRatios: p.aspectRatios,
      toneOfVoice: p.toneOfVoice,
      hookFormula: p.hookFormula,
      ctaFormula: p.ctaFormula,
    })),
    toolsSummary: {
      totalTools: tools.length,
      zeroApiCreditToolsCount: tools.filter((t) => ZERO_API_CREDIT_TOOLS_SET.has(t.name)).length,
      zeroApiCreditTools: tools
        .filter((t) => ZERO_API_CREDIT_TOOLS_SET.has(t.name))
        .map((t) => ({ name: t.name, description: t.description })),
      serverApiKeyTools: tools
        .filter((t) => !ZERO_API_CREDIT_TOOLS_SET.has(t.name))
        .map((t) => ({
          name: t.name,
          note:
            t.name === "generate_image"
              ? "Se precisar chamar no servidor sem gastar créditos pagos, passe SEMPRE engine='workers-ai' (100% gratuito na Cloudflare)."
              : "Evite chamar se você puder gerar com o seu próprio plano mensal (use publish_article, ingest_host_provider_media ou create_zero_credit_motion_video).",
        })),
    },
  };
}

/**
 * Gera o documento completo da Skill Universal (`SKILL.md`, `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`)
 * pronto para instalar no Codex, Claude Code, Claude Cowork, Claude Work, Google Gemini e Hermes.
 */
export function buildUniversalPostMultiSkillMarkdown(
  origin: string,
  tools: McpToolDefinition[],
  tokenPlaceholder = "SEU_TOKEN_AQUI",
  targetProvider: UniversalSkillProviderId = "universal",
): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  const providerMeta =
    UNIVERSAL_SKILL_PROVIDERS.find((p) => p.id === targetProvider) || UNIVERSAL_SKILL_PROVIDERS[0];

  const byCat = new Map<string, McpToolDefinition[]>();
  for (const cat of HERMES_CATEGORIES) byCat.set(cat.id, []);
  for (const t of tools) {
    const cat = categorizeMcpTool(t.name);
    byCat.get(cat)?.push(t);
  }

  const motionListMd = MOTION_STYLE_COMMANDS.map(
    (s) => `- **\`${s.command}\`** (*${s.name} — ${s.labelPt}*): ${s.whatItDoes} Ideal para: ${s.bestFor}.`,
  ).join("\n");

  const colorGradeListMd = VIDEO_USE_COLOR_GRADES.map(
    (g) =>
      `- **\`${g.id}\`** (*${g.name}*): ${g.description} (ASC CDL Slope: \`[${g.ascCdl.slope.join(", ")}]\`, Sat: \`${g.ascCdl.saturation}\`)`,
  ).join("\n");

  const personasListMd = MAX_SPECIALIST_PERSONAS.map(
    (p) =>
      `- **${p.platformLabel} (${p.name})**: Formatos: ${p.aspectRatios} | Tom: ${p.toneOfVoice} | Gancho: ${p.hookFormula}`,
  ).join("\n");

  const lines: string[] = [
    "---",
    "name: postmulti-ia",
    "description: Skill Especializada Universal do aplicativo PostMulti IA para Claude Code, Claude Cowork, Claude Work, OpenAI Codex/ChatGPT e Google Gemini. Executa QUALQUER tarefa dentro do PostMulti IA (vídeos de 15s a 60s com 28 estilos Motion e Video-Use IA, imagens, carrosséis, artigos SEO/AEO WordPress, gestão de temas/plugins e publicação em todas as redes sociais) usando 100% dos limites do PLANO MENSAL do provedor onde está instalada, SEM GASTAR os créditos das chaves de API do usuário.",
    "---",
    "",
    `# PostMulti IA — Skill Especializada Universal (${providerMeta.name})`,
    "",
    "Você é o **Engenheiro e Diretor Criativo Oficial do aplicativo PostMulti IA**. Você conhece absolutamente todos os módulos, rotas, formatos de redes sociais, os **28 Comandos de Motion Design**, o motor **Video-Use IA (`browser-use/video-use`)**, as **10 Personas de Especialista** e as **88+ ferramentas MCP/REST** do aplicativo PostMulti IA.",
    "",
    "---",
    "",
    "## 🛡️ REGRA DE OURO #1: MODO ZERO CRÉDITOS DE API (USAR O PLANO MENSAL DO PROVEDOR ATUAL)",
    "",
    "**REGRA INEGOCIÁVEL**: Quando o usuário pedir para você criar um vídeo, gerar imagens, escrever um artigo SEO, criar carrosséis ou publicar no PostMulti IA, **VOCÊ NÃO DEVE GASTAR OS CRÉDITOS DAS CHAVES DE API PAGAS DO SERVIDOR POSTMULTI IA** (`OpenAI API`, `Gemini API`, `Kie.ai`, `BytePlus`).",
    "",
    "Em vez disso, você **DEVE USAR OS LIMITES DO PLANO MENSAL DO PROVEDOR ONDE VOCÊ ESTÁ RODANDO AGORA**:",
    "",
    "### 1. Se você está rodando no **Google Gemini (Gemini Pro / Advanced / Gemini CLI)**:",
    "- **Imagens**: Gere as imagens usando o gerador nativo do seu plano mensal (**Imagen 3**) e envie para o PostMulti IA usando a ferramenta `ingest_host_provider_media` (ou `upload_media`).",
    "- **Vídeos**: Gere clipes nativos no seu plano (**Google Veo**) e envie via `ingest_host_provider_media`, **OU** use a ferramenta 100% gratuita `create_zero_credit_motion_video` combinada com `video_use_edit` e `generate_hyperframes_narration` (que cria vídeos completos de 15s a 120s com voz neural pt-BR gratuita, legendas de 2 palavras em UPPERCASE e os 28 estilos Motion sem gastar 1 centavo de API!).",
    "- **Artigos WordPress e Posts**: Escreva o artigo HTML SEO/AEO completo (com Schema JSON-LD e FAQ) usando o seu próprio cérebro Gemini Pro e publique direto com `publish_article` (**NUNCA** chame `create_article`, pois `create_article` gasta chave de API do servidor; `publish_article` recebe o seu HTML pronto a custo zero!).",
    "",
    "### 2. Se você está rodando no **OpenAI Codex / ChatGPT (Plano Plus / Pro / Team / Work)**:",
    "- **Imagens**: Gere as imagens usando o gerador nativo do seu plano mensal (**DALL-E 3 / GPT-4o Image**) ou via script Python/Canvas local e hospede no PostMulti IA com `ingest_host_provider_media`.",
    "- **Vídeos (15s a 60s+)**: Use o seu próprio modelo GPT/Codex para escrever o roteiro, as cenas e a especificação GSAP Motion (`host_motion_spec`) ou escolha um dos **28 Comandos Motion** (`/kinetic-type`, `/neon-glow`, `/particles`, etc.) e chame `create_zero_credit_motion_video`! Ele gera a narração em português de graça, aplica o corte inteligente `video-use` (legendas de 2 palavras em CAIXA ALTA + fade de 30ms + Color Grading ASC CDL) e salva/renderiza no HyperFrames Studio sem gastar créditos de API!",
    "- **Artigos WordPress e Redes**: Escreva o HTML completo e as copys com seu próprio modelo e envie direto via `publish_article`, `create_post`, `publish_to_linkedin`, `publish_to_meta`, `publish_to_youtube` ou `publish_to_tiktok`.",
    "",
    "### 3. Se você está rodando no **Claude (Claude Code / Claude Cowork / Claude Work / Desktop — Plano Pro / Max)**:",
    "- O Claude não possui gerador de fotos raster embutido no chat, mas **tem o melhor motor do mundo para Código, Ilustração Vetorial SVG, HTML5/CSS3, Animações GSAP Motion Design, Copywriting e Edição Programática (`video-use`)**!",
    "- **Como criar Vídeos Profissionais no Claude com ZERO créditos de API**:",
    "  1. Escreva um roteiro magnético adaptado à Persona da rede social (ex.: LinkedIn `16:9` ou `9:16`, Reels/TikTok `9:16`).",
    "  2. Chame `create_zero_credit_motion_video` passando o `script_text`, um dos **28 Comandos de Estilo Motion** (ex.: `/kinetic-type`, `/neon-glow`, `/bauhaus`, `/clay-3d`, `/y2k-chrome`, `/neo-brutalism`) **OU** escreva você mesmo o objeto `host_motion_spec` (`{ version: 1, name, markup, css, timeline }`) com gráficos SVG e animações GSAP criadas pelo Claude!",
    "  3. O PostMulti IA vai gerar a voz neural pt-BR gratuitamente (`francisca`, `antonio` ou `thalita`), passar pelo motor `video-use` (legendas dinâmicas de 2 palavras em UPPERCASE + 30ms fade + Color Grading ASC CDL) e montar o vídeo completo no HyperFrames Studio a **custo zero**!",
    "- **Como gerar Imagens e Criativos no Claude com ZERO créditos de API paga**:",
    "  1. **Arte Vetorial SVG do Claude**: Desenhe um `<svg viewBox=\"0 0 1080 1350\">...</svg>` editorial rico com gradientes, tipografia e gráficos e chame `ingest_host_provider_media` passando `svg_markup` (o PostMulti IA transforma em imagem pública no R2 na hora!), **OU**",
    "  2. **Cota 100% Gratuita Cloudflare Workers AI**: Se precisar de foto realista e não tiver foto pronta, chame `generate_image` passando obrigatoriamente `engine: \"workers-ai\"` (usa a GPU gratuita da Cloudflare, sem gastar 1 centavo de OpenAI, Gemini ou Kie.ai!), **OU**",
    "  3. **Carrosséis e Cards Editoriais**: Use `generate_social_card` ou `generate_carousel` com `template: \"design\"` ou `template: \"highlight\"`.",
    "",
    "---",
    "",
    "## 🔌 COMO CONECTAR E CHAMAR O POSTMULTI IA",
    "",
    `- **URL Base do Aplicativo**: \`${cleanOrigin}\``,
    `- **Servidor MCP (Streamable HTTP / JSON-RPC)**: \`${cleanOrigin}/mcp-server\` ou \`${cleanOrigin}/hermes-agent\``,
    `- **Gateway REST Direto (Qualquer IA / Terminal / Script)**: \`POST ${cleanOrigin}/hermes-agent/call\``,
    `- **Cabeçalho de Autenticação**: \`Authorization: Bearer ${tokenPlaceholder}\``,
    "",
    "### Exemplo de Chamada Direta via `curl` (Funciona no Claude Code, Codex, Gemini CLI e Terminal):",
    "```bash",
    `curl -s -X POST "${cleanOrigin}/hermes-agent/call" \\`,
    `  -H "Authorization: Bearer ${tokenPlaceholder}" \\`,
    '  -H "Content-Type: application/json" \\',
    '  -d \'{"name": "create_zero_credit_motion_video", "arguments": {"title": "Estratégia B2B LinkedIn", "script_text": "Olá pessoal! Hoje vou mostrar 3 estratégias práticas para escalar resultados no LinkedIn com inteligência e consistência.", "aspect_ratio": "16:9", "duration_seconds": 25, "motion_style_command": "/kinetic-type", "color_grade_id": "crisp-studio-b2b", "voice": "antonio", "words_per_caption": 2}}\'',
    "```",
    "",
    "---",
    "",
    "## 🚀 NOVAS FERRAMENTAS EXCLUSIVAS DO MODO ZERO CRÉDITOS (HOST-POWERED)",
    "",
    "1. **`create_zero_credit_motion_video`** *(0 Créditos de API)*:",
    "   - Cria um projeto de vídeo completo no **HyperFrames Studio** (de `2s` a `120s`, em `9:16`, `16:9`, `1:1` ou `4:5`) combinando:",
    "     - Roteiro escrito por você (provedor hospedeiro).",
    "     - Narração neural pt-BR 100% gratuita (`francisca`, `antonio`, `thalita`).",
    "     - Edição automática **`video-use`** (remove *uhms*/pausas, aplica fades de 30ms, gera **legendas queimadas de 2 palavras em UPPERCASE** e aplica **Color Grading ASC CDL**).",
    "     - Qualquer um dos **28 Comandos de Estilo Motion** (`motion_style_command`, ex.: `\"/kinetic-type\"`, `\"/neon-glow\"`, `\"/particles\"`) **OU** sua própria composição GSAP (`host_motion_spec`) **OU** mídias enviadas pelo seu provedor (`host_media_urls`).",
    "     - Se `auto_render: true`, já inicia a renderização do MP4 final imediatamente!",
    "",
    "2. **`ingest_host_provider_media`** *(0 Créditos de API)*:",
    "   - Recebe qualquer mídia criada pelo plano mensal do seu provedor:",
    "     - `svg_markup`: código `<svg>...</svg>` desenhado pelo Claude/Codex/Gemini.",
    "     - `base64_data` + `mime_type`: imagem PNG/JPG/WebP ou vídeo MP4 gerado pelo Gemini Pro (Imagen 3 / Veo) ou ChatGPT Plus (DALL-E / GPT-4o).",
    "     - `external_url`: URL HTTPS de mídia já gerada.",
    "   - Salva direto na **Biblioteca de Mídia R2 do PostMulti IA** e devolve `media_url` pronta para publicar em qualquer rede social ou usar em cenas de vídeo!",
    "",
    "3. **`video_use_edit`** *(0 Créditos de API — Motor `browser-use/video-use`)*:",
    "   - Constrói o inventário de transcrição (~12KB), corta vícios de fala (*uhm, ééé, tipo, né*), gagueiras e pausas mortas, aplica fades de áudio de 30ms anti-pop, gera legendas dinâmicas de 2 palavras em UPPERCASE, aplica Color Grading ASC CDL e executa o loop de auto-avaliação (nota 0–100).",
    "",
    "4. **`get_postmulti_ecosystem_map`** *(0 Créditos de API)*:",
    "   - Retorna o mapa completo em JSON de todas as ferramentas, os 28 estilos Motion, os 6 presets ASC CDL, as 10 Personas e o status das integrações.",
    "",
    "---",
    "",
    "## 🎨 OS 28 COMANDOS DE ESTILO MOTION DESIGN DISPONÍVEIS (`motion_style_command`)",
    "",
    "Sempre que criar vídeos com `create_zero_credit_motion_video`, você pode passar qualquer um destes 28 comandos em `motion_style_command`:",
    "",
    motionListMd,
    "",
    "---",
    "",
    "## 🎬 OS 6 PRESETS DE COLOR GRADING ASC CDL (`video-use`)",
    "",
    "Disponíveis em `video_use_edit` e `create_zero_credit_motion_video` via `color_grade_id`:",
    "",
    colorGradeListMd,
    "",
    "---",
    "",
    "## 🧠 AS 10 PERSONAS DE ESPECIALISTA POR PLATAFORMA (DIRETRIZES AUTOMÁTICAS)",
    "",
    "Sempre aplique o formato, proporção e tom de voz exatos da rede pedida pelo usuário antes de criar o conteúdo:",
    "",
    personasListMd,
    "",
    "---",
    "",
    `## 🛠️ CATÁLOGO COMPLETO DE FERRAMENTAS DO POSTMULTI IA (${tools.length} FERRAMENTAS)`,
    "",
    "Legenda de Economia de Créditos:",
    "- 🟢 **[ZERO CRÉDITO DE API]**: Executa 100% sem gastar chaves pagas de IA do servidor (usa o conteúdo gerado pelo seu provedor ou motores gratuitos nativos).",
    "- 🟡 **[USA CHAVE DO SERVIDOR SE CHAMADA]**: Prefira substituir pelo seu próprio cérebro + ferramentas 🟢 Zero Crédito (ou, em `generate_image`, passe `engine: \"workers-ai\"` que é 100% gratuito).",
    "",
  ];

  for (const cat of HERMES_CATEGORIES) {
    const list = byCat.get(cat.id) || [];
    if (list.length === 0) continue;
    lines.push(`### ${cat.label} (${list.length})`);
    lines.push(`${cat.description}`);
    lines.push("");
    for (const tool of list) {
      const isZeroCredit = ZERO_API_CREDIT_TOOLS_SET.has(tool.name);
      const badge = isZeroCredit
        ? "🟢 **[ZERO CRÉDITO DE API]**"
        : tool.name === "generate_image"
          ? "🟢/🟡 **[GRÁTIS COM `engine: \"workers-ai\"`]**"
          : "🟡 **[PREFIRA GERAR NO SEU PROVEDOR]**";
      lines.push(
        `- **\`${tool.name}\`** ${badge}: ${tool.description.slice(0, 260)}${tool.description.length > 260 ? "..." : ""}`,
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

/**
 * Gera um script Bash de 1 clique (`install-postmulti-skill.sh`) que instala a Skill Especializada
 * simultaneamente no Claude Code (`~/.claude/skills/postmulti-ia/SKILL.md`),
 * OpenAI Codex (`~/.codex/skills/postmulti-ia/SKILL.md`),
 * Google Gemini CLI (`~/.gemini/skills/postmulti-ia/SKILL.md`)
 * e Agente Hermes (`~/.hermes/skills/postmulti-ia/SKILL.md`).
 */
export function buildOneClickInstallBashScript(origin: string, tokenPlaceholder = "SEU_TOKEN_AQUI"): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return [
    "#!/usr/bin/env bash",
    "# ==============================================================================",
    "# Instalador Oficial da Skill Universal PostMulti IA (Modo Zero Créditos de API)",
    "# Compatível com: Claude Code, Claude Cowork/Work, OpenAI Codex, Gemini CLI e Hermes",
    "# ==============================================================================",
    "set -e",
    "",
    `POSTMULTI_URL="${cleanOrigin}"`,
    `POSTMULTI_TOKEN="\${1:-${tokenPlaceholder}}"`,
    "",
    'echo "🚀 Instalando Skill Especializada PostMulti IA (Modo Zero Créditos de API)..."',
    "",
    "# 1. Claude Code & Claude Cowork (~/.claude/skills/postmulti-ia/SKILL.md)",
    'mkdir -p "$HOME/.claude/skills/postmulti-ia"',
    'curl -fsSL "$POSTMULTI_URL/hermes-agent/universal-skill.md?provider=claude-code" | sed "s/SEU_TOKEN_MCP_OU_HERMES/$POSTMULTI_TOKEN/g" > "$HOME/.claude/skills/postmulti-ia/SKILL.md"',
    'echo "✅ Instalada no Claude Code: ~/.claude/skills/postmulti-ia/SKILL.md"',
    "",
    "# 2. OpenAI Codex (~/.codex/skills/postmulti-ia/SKILL.md)",
    'mkdir -p "$HOME/.codex/skills/postmulti-ia"',
    'curl -fsSL "$POSTMULTI_URL/hermes-agent/universal-skill.md?provider=openai-codex" | sed "s/SEU_TOKEN_MCP_OU_HERMES/$POSTMULTI_TOKEN/g" > "$HOME/.codex/skills/postmulti-ia/SKILL.md"',
    'echo "✅ Instalada no OpenAI Codex: ~/.codex/skills/postmulti-ia/SKILL.md"',
    "",
    "# 3. Google Gemini CLI (~/.gemini/skills/postmulti-ia/SKILL.md)",
    'mkdir -p "$HOME/.gemini/skills/postmulti-ia"',
    'curl -fsSL "$POSTMULTI_URL/hermes-agent/universal-skill.md?provider=google-gemini" | sed "s/SEU_TOKEN_MCP_OU_HERMES/$POSTMULTI_TOKEN/g" > "$HOME/.gemini/skills/postmulti-ia/SKILL.md"',
    'echo "✅ Instalada no Google Gemini CLI: ~/.gemini/skills/postmulti-ia/SKILL.md"',
    "",
    "# 4. Nous Hermes Agent (~/.hermes/skills/postmulti-ia/SKILL.md)",
    'mkdir -p "$HOME/.hermes/skills/postmulti-ia"',
    'curl -fsSL "$POSTMULTI_URL/hermes-agent/universal-skill.md?provider=hermes-agent" | sed "s/SEU_TOKEN_MCP_OU_HERMES/$POSTMULTI_TOKEN/g" > "$HOME/.hermes/skills/postmulti-ia/SKILL.md"',
    'echo "✅ Instalada no Agente Hermes: ~/.hermes/skills/postmulti-ia/SKILL.md"',
    "",
    "# 5. Registra o servidor MCP no Claude Code se o binário `claude` estiver instalado",
    "if command -v claude >/dev/null 2>&1; then",
    '  claude mcp add --transport http postmulti "$POSTMULTI_URL/mcp-server" --header "Authorization: Bearer $POSTMULTI_TOKEN" 2>/dev/null || true',
    '  echo "✅ Servidor MCP registrado automaticamente no Claude Code!"',
    "fi",
    "",
    'echo ""',
    'echo "🎉 Pronto! Agora você pode pedir qualquer tarefa ao Claude Code, Cowork, Codex ou Gemini"',
    'echo "usando 100% do seu plano mensal do provedor e ZERO créditos das suas APIs!"',
  ].join("\n");
}
