import type { ChaveDeTexto } from "@/lib/i18n";

// Um lugar só para os dados que aparecem nas páginas legais.
//
// Estão aqui, e não espalhados pelo texto, porque mudam juntos: trocar o
// e-mail de contato ou a razão social não pode exigir uma caçada por seis
// arquivos — e um dado desatualizado numa política é problema jurídico, não
// detalhe de layout.
//
// ⚠️ REVISE ANTES DE PUBLICAR. Os campos marcados como PREENCHER são
// obrigatórios para valer como documento legal; os demais já refletem como o
// app realmente funciona.

export const LEGAL = {
  /** Nome comercial do produto. */
  appName: "PostMulti IA",

  /** PREENCHER: razão social ou seu nome completo, se atua como pessoa física. */
  legalEntity: "PostMulti IA",

  /** PREENCHER: CNPJ ou CPF do responsável. Deixe vazio para omitir a linha. */
  taxId: "",

  /** PREENCHER: cidade/estado do responsável — define o foro nos Termos. */
  jurisdiction: "Brasil",

  /** E-mail de contato e de exercício dos direitos da LGPD. */
  contactEmail: "alisonjean416@gmail.com",

  /** Data da última revisão destes documentos. Atualize ao alterar o texto. */
  lastUpdated: "26 de julho de 2026",

  /** Domínio público do app, usado nas URLs citadas nos documentos. */
  siteUrl: "https://multipost-ai-suite.pages.dev",
} as const;

/** Serviços de terceiros que processam dados — citados na Privacidade e nos Cookies. */
/**
 * Quem processa dado em nome do aplicativo, e para quê.
 *
 * `roleKey` e não `role`: esta tabela é o que um revisor da Meta ou do Google
 * lê ao aprovar o app, e ele pode não ler português. O nome do serviço fica
 * como texto porque nome de empresa não se traduz.
 */
export const SUBPROCESSORS = [
  { name: "Cloudflare", roleKey: "sub.cloudflare", region: "Global" },
  { name: "Zernio", roleKey: "sub.zernio", region: "Global" },
  { name: "Meta (Facebook/Instagram)", roleKey: "sub.meta", region: "Global" },
  { name: "Google (YouTube)", roleKey: "sub.google", region: "Global" },
  { name: "LinkedIn", roleKey: "sub.linkedin", region: "Global" },
  { name: "OpenAI", roleKey: "sub.openai", region: "EUA" },
  { name: "OpenRouter", roleKey: "sub.openrouter", region: "EUA" },
  { name: "Kie.ai", roleKey: "sub.kieai", region: "Global" },
  { name: "Cloudinary", roleKey: "sub.cloudinary", region: "Global" },
] as const satisfies readonly { name: string; roleKey: ChaveDeTexto; region: string }[];
