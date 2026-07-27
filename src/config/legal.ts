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
export const SUBPROCESSORS = [
  { name: "Cloudflare", role: "Hospedagem, banco de chave-valor (KV) e geração de imagens (Workers AI)", region: "Global" },
  { name: "Zernio", role: "Publicação nas redes sociais e agendamento", region: "Global" },
  { name: "Meta (Facebook/Instagram)", role: "Publicação e leitura de métricas das contas conectadas", region: "Global" },
  { name: "Google (YouTube)", role: "Envio de vídeos e leitura de estatísticas do canal", region: "Global" },
  { name: "LinkedIn", role: "Publicação e leitura de estatísticas de páginas", region: "Global" },
  { name: "OpenAI", role: "Geração de texto, transcrição de áudio e narração", region: "EUA" },
  { name: "OpenRouter", role: "Geração de texto (roteador de modelos)", region: "EUA" },
  { name: "Kie.ai", role: "Geração de imagens e vídeos com IA", region: "Global" },
  { name: "Cloudinary", role: "Hospedagem de mídia e queima de legendas em vídeo", region: "Global" },
] as const;
