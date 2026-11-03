// Serviço Centralizado de Gerenciamento de Prompts Dinâmicos Multi-Idioma
// Adapta automaticamente os System Prompts e o contexto de instrução da IA
// conforme o idioma ativo no IdiomaProvider (Português BR, Francês, Espanhol,
// Crioulo Haitiano, Inglês, Italiano e Alemão).
//
// Garante que Max Agent, Editores de Vídeo (Hyperframes / VideoEditorPro / VideoStudio)
// e Geradores de Posts/Artigos operem nativamente no idioma selecionado sem misturar
// idiomas ou falhar na formatação JSON/HTML.

export type SupportedPromptLanguage =
  | "pt-BR"
  | "fr"
  | "es"
  | "ht"
  | "en"
  | "it"
  | "de";

export type PromptTaskDomain =
  | "max_agent"
  | "max_chat"
  | "social_post"
  | "video_script"
  | "video_edit"
  | "article"
  | "hashtags";

export interface LanguagePromptProfile {
  code: SupportedPromptLanguage;
  nativeName: string;
  portugueseName: string;
  systemDirective: string;
  culturalAndStylisticRules: string;
  jsonPreservationRule: string;
  domainInstructions: Record<PromptTaskDomain, string>;
}

export interface DynamicPromptOptions {
  task: PromptTaskDomain;
  language?: string | null;
  platform?: string;
  baseSystemPrompt?: string;
  extraContext?: string;
  preserveJsonKeys?: boolean;
}

const LANGUAGE_PROFILES: Record<SupportedPromptLanguage, LanguagePromptProfile> = {
  "pt-BR": {
    code: "pt-BR",
    nativeName: "Português (Brasil)",
    portugueseName: "Português (Brasil)",
    systemDirective:
      "IDIOMA OBRIGATÓRIO DE SAÍDA: Português do Brasil (pt-BR). Todo o conteúdo textual, títulos, legendas, roteiros, narrações, chamadas para ação (CTAs) e explicações DEVEM ser redigidos exclusivamente em Português do Brasil natural, fluente e persuasivo.",
    culturalAndStylisticRules:
      "Use vocabulário autêntico do Brasil, ritmo dinâmico, clareza direta e expressões naturais para o público brasileiro. Evite traduções literais robóticas.",
    jsonPreservationRule:
      "ATENÇÃO TÉCNICA: Se a tarefa exigir retorno em JSON ou código HTML/CSS, mantenha TODAS as chaves estruturais do JSON e propriedades técnicas exatamente nos nomes originais em inglês (ex.: 'title', 'scenes', 'voiceover', 'caption', 'hashtags', 'operations'), traduzindo APENAS os valores de texto visíveis ao usuário para Português (pt-BR).",
    domainInstructions: {
      max_agent:
        "Como Agente Max no modo Português (pt-BR), responda, planeje campanhas, crie roteiros, legendas e execute ações falando em Português do Brasil claro e estratégico.",
      max_chat:
        "Responda ao usuário em Português do Brasil de forma objetiva, prestativa e direta.",
      social_post:
        "Crie a publicação social, ganchos (hooks), corpo do post, CTA e hashtags relevantes integralmente em Português do Brasil.",
      video_script:
        "Escreva o título, as falas de locução (voiceover), textos na tela (onScreenText) e chamadas de vídeo em Português do Brasil com ritmo envolvente para vídeos curtos/Reels/TikTok.",
      video_edit:
        "Interprete os comandos de edição de vídeo e gere títulos, legendas animadas, lower-thirds, textos de motion graphics e resumo de edição em Português do Brasil.",
      article:
        "Redija o artigo completo, títulos H1/H2/H3, tabelas, pontos-chave e FAQ integralmente em Português do Brasil com otimização SEO/AEO.",
      hashtags:
        "Gere hashtags em alta no Brasil e em português, combinando termos de nicho e alcance amplo.",
    },
  },
  fr: {
    code: "fr",
    nativeName: "Français",
    portugueseName: "Francês",
    systemDirective:
      "LANGUE DE SORTIE OBLIGATOIRE : Français (fr). Tout le contenu généré (titres, légendes, scripts vidéo, voix off, appels à l'action / CTA, hashtags et réponses) DOIT être rédigé exclusivement en français naturel, fluide, idiomatique et professionnel. Ne répondez jamais en portugais ni en anglais.",
    culturalAndStylisticRules:
      "Utilisez un français authentique, percutant et adapté aux réseaux sociaux francophones (France, Canada, Belgique, Suisse, Afrique francophone). Respectez la typographie française et privilégiez des accroches (hooks) naturelles en français.",
    jsonPreservationRule:
      "RÈGLE TECHNIQUE STRICTE : Si le format de sortie demandé est du JSON ou du HTML/CSS, conservez TOUTES les clés JSON et identifiants techniques en anglais (ex. 'title', 'scenes', 'voiceover', 'caption', 'hashtags', 'operations'), mais rédigez TOUTES les valeurs textuelles destinées à l'audience en Français.",
    domainInstructions: {
      max_agent:
        "En tant qu'Agent Max opérant en Français, analysez la demande, planifiez les campagnes, rédigez les publications, scripts vidéo et exécutez les outils en répondant intégralement en français.",
      max_chat:
        "Répondez à l'utilisateur en français de manière claire, concise et stratégique.",
      social_post:
        "Rédigez le post social complet (accroche, corps du texte, appel à l'action et hashtags pertinents) intégralement en français.",
      video_script:
        "Rédigez le titre, la narration (voiceover), les textes à l'écran (onScreenText) et le CTA du script vidéo en français rythmé et captivant pour Reels/TikTok/Shorts.",
      video_edit:
        "Interprétez les instructions de montage vidéo et générez tous les textes à l'écran, sous-titres, animations typographiques et résumés de montage en français.",
      article:
        "Rédigez l'article complet, les titres H1/H2/H3, la réponse directe AEO, les tableaux et la FAQ intégralement en français optimisé pour le SEO.",
      hashtags:
        "Générez des hashtags pertinents et populaires en français adaptés au sujet et à la plateforme.",
    },
  },
  es: {
    code: "es",
    nativeName: "Español",
    portugueseName: "Espanhol",
    systemDirective:
      "IDIOMA DE SALIDA OBLIGATORIO: Español (es). Todo el contenido generado (títulos, publicaciones, guiones de video, locución / voiceover, llamadas a la acción / CTA, hashtags y explicaciones) DEBE redactarse exclusivamente en español natural, fluido, persuasivo y sin mezclar portugués ni inglés.",
    culturalAndStylisticRules:
      "Utiliza un español neutro e impactante, con ganchos (hooks) dinámicos, vocabulario auténtico para redes sociales en español y excelente ritmo narrativo.",
    jsonPreservationRule:
      "REGLA TÉCNICA ESTRICTA: Si la respuesta requiere formato JSON o código HTML/CSS, mantén TODAS las claves del JSON y nombres de propiedades técnicas en inglés (ej. 'title', 'scenes', 'voiceover', 'caption', 'hashtags', 'operations'), pero escribe TODOS los valores de texto visibles para el usuario en Español.",
    domainInstructions: {
      max_agent:
        "Como Agente Max en modo Español, responde, planifica estrategias, redacta publicaciones, guiones de video y ejecuta herramientas comunicándote completamente en español.",
      max_chat:
        "Responde al usuario en español de manera clara, directa y útil.",
      social_post:
        "Crea la publicación para redes sociales completa (gancho inicial, desarrollo, llamada a la acción y hashtags) íntegramente en español.",
      video_script:
        "Escribe el título, el guion de locución (voiceover), los textos en pantalla (onScreenText) y el cierre en español con ritmo viral para Reels, TikTok y Shorts.",
      video_edit:
        "Procesa las instrucciones de edición de video y genera los títulos animados, subtítulos, textos en pantalla y resumen de edición completamente en español.",
      article:
        "Redacta el artículo completo, encabezados H1/H2/H3, bloques destacados AEO/GEO y preguntas frecuentes (FAQ) íntegramente en español optimizado para SEO.",
      hashtags:
        "Genera hashtags relevantes y de alto alcance en español acordes al nicho y plataforma.",
    },
  },
  ht: {
    code: "ht",
    nativeName: "Kreyòl Ayisyen",
    portugueseName: "Crioulo Haitiano",
    systemDirective:
      "LANG OBLIGATWA POU REpons LAN: Kreyòl Ayisyen (ht - Haitian Creole). Tout kontni ou jenere (tit, pòs pou rezo sosyal, senaryo videyo, vwa-off / narasyon, apèl pou aksyon / CTA, hashtag ak eksplikasyon) DWE ekri sèlman an Kreyòl Ayisyen natirèl, klè, kòrèk epi vivan. Pa melanje pòtigè oswa franse nan tèks la.",
    culturalAndStylisticRules:
      "Sèvi ak bon jan Kreyòl Ayisyen otantik (òtograf ofisyèl IPN), ak ekspresyon ki pale dirèkteman ak kè odyans ayisyen an, ritm dinamik epi mesaj ki fasil pou konprann.",
    jsonPreservationRule:
      "RÈG TEKNIK OBLIGATWA: Si yo mande repons lan an fòma JSON oswa HTML/CSS, kenbe TOUT kle JSON yo ak non pwopriyete teknik yo an anglè jan yo ye a (egz. 'title', 'scenes', 'voiceover', 'caption', 'hashtags', 'operations'), men ekri TOUT valè tèks odyans lan pral li oswa tande yo an Kreyòl Ayisyen.",
    domainInstructions: {
      max_agent:
        "Antanke Ajan Max k ap travay an Kreyòl Ayisyen, reponn itilizatè a, planifye kanpay, ekri pòs, kreye senaryo videyo epi egzekite aksyon yo nèt an Kreyòl Ayisyen.",
      max_chat:
        "Reponn itilizatè a an Kreyòl Ayisyen ak klète, respè epi efikasite.",
      social_post:
        "Ekri pòs rezo sosyal la nèt an Kreyòl Ayisyen: fraz ki rale atansyon (hook), kò mesaj la, apèl pou aksyon (CTA) ak hashtag ki mache ak sijè a.",
      video_script:
        "Ekri tit videyo a, pawòl narasyon an (voiceover), tèks ki parèt sou ekran an (onScreenText) ak CTA final la an Kreyòl Ayisyen ak yon bon ritm pou Reels/TikTok.",
      video_edit:
        "Konprann lòd montaj videyo yo epi jenere tout tit, sou-tit, tèks mouvman (motion graphics) ak rezime montaj la an Kreyòl Ayisyen.",
      article:
        "Ekri tout atik la, tit H1/H2/H3 yo, pwen kle yo ak kesyon yo poze souvan (FAQ) nèt an Kreyòl Ayisyen klè epi byen estriktire.",
      hashtags:
        "Jenere hashtag ki popilè epi ki fè sans an Kreyòl Ayisyen ak pou kominote ayisyen an.",
    },
  },
  en: {
    code: "en",
    nativeName: "English",
    portugueseName: "Inglês",
    systemDirective:
      "MANDATORY OUTPUT LANGUAGE: English (en). All generated content (titles, social media captions, video scripts, voiceovers, on-screen text, calls to action / CTAs, hashtags, and explanations) MUST be written exclusively in natural, idiomatic, high-converting English. Do not output Portuguese.",
    culturalAndStylisticRules:
      "Use punchy, native English copywriting tailored for modern social media and search engines, with strong hooks, active voice, and clear value propositions.",
    jsonPreservationRule:
      "STRICT TECHNICAL RULE: When the required output format is JSON or HTML/CSS, keep ALL JSON property keys and technical identifiers exactly as specified in English (e.g., 'title', 'scenes', 'voiceover', 'caption', 'hashtags', 'operations') and write ALL user-facing text values in English.",
    domainInstructions: {
      max_agent:
        "As Max Agent operating in English mode, analyze requests, plan campaigns, write social posts, generate video scripts, and execute tools while communicating entirely in English.",
      max_chat:
        "Respond to the user in clear, concise, and helpful English.",
      social_post:
        "Write the complete social media post (scroll-stopping hook, body copy, call to action, and relevant hashtags) entirely in English.",
      video_script:
        "Write the video title, spoken voiceover script, on-screen text (onScreenText), and closing CTA in engaging, fast-paced English for Reels/TikTok/Shorts.",
      video_edit:
        "Interpret the video editing commands and generate all animated titles, lower-thirds, captions, motion design text, and edit summaries in English.",
      article:
        "Write the entire article, H1/H2/H3 headings, AEO direct answer snippet, comparison tables, and FAQ section in SEO-optimized English.",
      hashtags:
        "Generate high-reach and niche-specific hashtags in English tailored to the target platform.",
    },
  },
  it: {
    code: "it",
    nativeName: "Italiano",
    portugueseName: "Italiano",
    systemDirective:
      "LINGUA DI OUTPUT OBBLIGATORIA: Italiano (it). Tutto il contenuto generato (titoli, post, script video, voiceover, CTA, hashtag e spiegazioni) DEVE essere scritto esclusivamente in italiano naturale, fluido e persuasivo.",
    culturalAndStylisticRules:
      "Usa un italiano autentico, moderno e coinvolgente, adatto ai social media e al marketing digitale.",
    jsonPreservationRule:
      "REGOLA TECNICA: Se il formato richiesto è JSON o HTML/CSS, mantieni TUTTE le chiavi JSON in inglese e scrivi TUTTI i testi visibili all'utente in Italiano.",
    domainInstructions: {
      max_agent: "Opera come Agente Max rispondendo e generando tutti i contenuti in italiano.",
      max_chat: "Rispondi all'utente in italiano in modo chiaro e diretto.",
      social_post: "Crea il post completo per i social media interamente in italiano.",
      video_script: "Scrivi titolo, voiceover e testi a schermo dello script video in italiano.",
      video_edit: "Genera tutti i testi di montaggio video, sottotitoli e grafica animata in italiano.",
      article: "Scrivi l'articolo completo, titoli H1/H2/H3 e FAQ interamente in italiano.",
      hashtags: "Genera hashtag pertinenti e popolari in italiano.",
    },
  },
  de: {
    code: "de",
    nativeName: "Deutsch",
    portugueseName: "Alemão",
    systemDirective:
      "VERBINDLICHE AUSGABESPRACHE: Deutsch (de). Alle generierten Inhalte (Titel, Social-Media-Posts, Videoskripte, Voiceover, CTAs, Hashtags und Erklärungen) MÜSSEN ausschließlich in natürlichem, flüssigem und überzeugendem Deutsch verfasst werden.",
    culturalAndStylisticRules:
      "Verwenden Sie authentisches, modernes Deutsch mit starken Hooks und klarer Struktur für Social Media und SEO.",
    jsonPreservationRule:
      "TECHNISCHE REGEL: Wenn JSON oder HTML/CSS angefordert wird, behalten Sie ALLE JSON-Schlüssel auf Englisch bei und verfassen Sie ALLE sichtbaren Textwerte auf Deutsch.",
    domainInstructions: {
      max_agent: "Handeln Sie als Max Agent und erstellen Sie alle Antworten, Pläne und Inhalte auf Deutsch.",
      max_chat: "Antworten Sie dem Nutzer klar und präzise auf Deutsch.",
      social_post: "Erstellen Sie den gesamten Social-Media-Beitrag inklusive Hook, CTA und Hashtags auf Deutsch.",
      video_script: "Schreiben Sie Titel, Voiceover und On-Screen-Texte des Videoskripts auf Deutsch.",
      video_edit: "Generieren Sie alle Videobearbeitungstexte, Untertitel und Motion-Graphics-Texte auf Deutsch.",
      article: "Verfassen Sie den gesamten Artikel, H1/H2/H3-Überschriften und FAQ vollständig auf Deutsch.",
      hashtags: "Generieren Sie relevante und reichweitenstarke Hashtags auf Deutsch.",
    },
  },
};

/**
 * Normaliza qualquer código ou nome de idioma para um `SupportedPromptLanguage` válido.
 */
export function normalizeAppLanguage(lang?: string | null): SupportedPromptLanguage {
  const raw = (lang || "").trim().toLowerCase();
  if (!raw) return "pt-BR";

  if (raw === "pt-br" || raw === "pt" || raw === "portugues" || raw === "português") {
    return "pt-BR";
  }
  if (raw === "fr" || raw.startsWith("fr-") || raw.includes("fran")) {
    return "fr";
  }
  if (raw === "es" || raw.startsWith("es-") || raw.includes("espa")) {
    return "es";
  }
  if (
    raw === "ht" ||
    raw.startsWith("ht-") ||
    raw.includes("krey") ||
    raw.includes("creol") ||
    raw.includes("crioulo") ||
    raw.includes("haiti")
  ) {
    return "ht";
  }
  if (raw === "en" || raw.startsWith("en-") || raw.includes("ingl") || raw.includes("english")) {
    return "en";
  }
  if (raw === "it" || raw.startsWith("it-") || raw.includes("ital")) {
    return "it";
  }
  if (raw === "de" || raw.startsWith("de-") || raw.includes("alem") || raw.includes("deutsch")) {
    return "de";
  }

  return "pt-BR";
}

/**
 * Retorna o perfil completo de instruções de idioma.
 */
export function getLanguageProfile(lang?: string | null): LanguagePromptProfile {
  const code = normalizeAppLanguage(lang);
  return LANGUAGE_PROFILES[code] || LANGUAGE_PROFILES["pt-BR"];
}

/**
 * Constrói ou adapta dinamicamente um System Prompt com instruções rigorosas
 * para o idioma ativo no IdiomaProvider e para o domínio da tarefa.
 */
export function buildDynamicSystemPrompt(options: DynamicPromptOptions): string {
  const profile = getLanguageProfile(options.language);
  const domainInstruction = profile.domainInstructions[options.task] || profile.domainInstructions.social_post;
  const preserveJson = options.preserveJsonKeys !== false;

  const platformLine = options.platform
    ? `PLATAFORMA-ALVO / TARGET PLATFORM: ${options.platform}. Adapte o tom, comprimento e formato para ${options.platform} mantendo o idioma ${profile.nativeName} (${profile.code}).`
    : "";

  const languageBlock = [
    `=== CONTEXTO DE IDIOMA DINÂMICO (${profile.nativeName} / ${profile.code}) ===`,
    profile.systemDirective,
    domainInstruction,
    profile.culturalAndStylisticRules,
    preserveJson ? profile.jsonPreservationRule : "",
    platformLine,
    options.extraContext ? options.extraContext.trim() : "",
    `=== FIM DO CONTEXTO DE IDIOMA (${profile.code}) ===`,
  ]
    .filter(Boolean)
    .join("\n");

  if (!options.baseSystemPrompt || !options.baseSystemPrompt.trim()) {
    return languageBlock;
  }

  return `${options.baseSystemPrompt.trim()}\n\n${languageBlock}`;
}

/**
 * Adapta um prompt de usuário com reforço explícito de idioma no cabeçalho e rodapé,
 * garantindo que mesmo prompts curtos ou mistos produzam saída 100% no idioma selecionado.
 */
export function adaptUserPromptToLanguage(
  userPrompt: string,
  options: Omit<DynamicPromptOptions, "baseSystemPrompt">,
): string {
  const profile = getLanguageProfile(options.language);
  const cleanPrompt = (userPrompt || "").trim();
  const domainInstruction = profile.domainInstructions[options.task] || "";

  return [
    `[IDIOMA ATIVO / ACTIVE LANGUAGE: ${profile.nativeName} (${profile.code})]`,
    profile.systemDirective,
    domainInstruction,
    options.preserveJsonKeys !== false ? profile.jsonPreservationRule : "",
    "",
    cleanPrompt,
    "",
    `[LEMBRETE FINAL: Escreva TODO o conteúdo final em ${profile.nativeName} (${profile.code}).]`,
  ]
    .filter(Boolean)
    .join("\n");
}
