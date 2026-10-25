// Preflight — o que precisa estar certo ANTES de publicar.
//
// Existe porque as falhas caras deste módulo são silenciosas: um artigo sobe
// bonito, é indexado, recebe cliques, e só semanas depois alguém descobre que
// o link não rastreava, ou que o texto dizia "eu testei" um produto que
// ninguém tocou, ou que faltava a divulgação obrigatória. Nenhuma dessas
// coisas dá erro em tempo de execução — todas dão prejuízo depois.
//
// A separação entre bloqueio e aviso é deliberada. Bloqueio é o que torna a
// publicação errada ou ilegal; aviso é o que a deixa pior, mas ainda é decisão
// de quem publica. Transformar tudo em bloqueio faria o usuário procurar como
// desligar a checagem, que é o pior resultado possível.

import { DISCLOSURE_MARKER } from "./affiliate";
import { findFirsthandClaims, type ContentMode, type ExperienceType } from "./contentStudio";

export type PreflightLevel = "block" | "warn";

export interface PreflightIssue {
  level: PreflightLevel;
  /** Mensagem com o conserto, não só o diagnóstico. */
  message: string;
}

export interface PreflightInput {
  mode: ContentMode;
  experience?: ExperienceType;
  title: string;
  html: string;
  siteId?: string;
  /** Problema já detectado na resolução do link de afiliado, se houver. */
  affiliateProblem?: string;
  /** Verdadeiro quando o artigo leva link de afiliado. */
  monetized: boolean;
  /** Marcado quando o usuário confirmou que quer publicar mesmo com avisos. */
  metaDescription?: string;
}

/** Abaixo disso não é artigo — é rascunho que o Google trata como conteúdo raso. */
const MIN_BODY_CHARS = 800;

export function runPreflight(input: PreflightInput): PreflightIssue[] {
  const issues: PreflightIssue[] = [];
  const plain = input.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  if (!input.title.trim()) {
    issues.push({ level: "block", message: "O artigo está sem título." });
  }
  if (!input.siteId) {
    issues.push({ level: "block", message: "Escolha o site de destino antes de publicar." });
  }

  // Publicação monetizada sem link rastreável é trabalho jogado fora: o
  // conteúdo gera cliques e nenhuma comissão.
  if (input.monetized && input.affiliateProblem) {
    issues.push({ level: "block", message: `Link de afiliado: ${input.affiliateProblem}` });
  }

  if (input.monetized && !input.html.includes(DISCLOSURE_MARKER)) {
    issues.push({
      level: "block",
      message: "Falta a divulgação de afiliado — ela é exigida pelo programa de Associados e pela regra de identificar publicidade.",
    });
  }

  const claims = findFirsthandClaims(input.html, input.experience ?? "research");
  if ((input.mode === "review" || input.mode === "comparativo") && claims.length > 0) {
    issues.push({
      level: "block",
      message: `O texto afirma teste pessoal (${claims.join(", ")}) mas o modo é análise por pesquisa. Corrija ou troque para "Produto testado por mim".`,
    });
  }

  if (plain.length < MIN_BODY_CHARS) {
    issues.push({
      level: "warn",
      message: `O artigo tem ${plain.length} caracteres — abaixo de ${MIN_BODY_CHARS} costuma ser tratado como conteúdo raso. Considere gerar de novo com mais detalhe.`,
    });
  }

  if (!input.metaDescription?.trim()) {
    issues.push({ level: "warn", message: "Sem meta description: o Google vai inventar o resumo do resultado de busca." });
  }

  // Preço fixo no texto envelhece e vira infração do contrato de Associados.
  if (input.monetized && /R\$\s?\d/.test(plain)) {
    issues.push({
      level: "warn",
      message: "O texto tem um valor em reais. Preço muda a toda hora e o programa exige valor atual — prefira 'consulte o preço atual'.",
    });
  }

  return issues;
}

export function hasBlockers(issues: PreflightIssue[]): boolean {
  return issues.some((i) => i.level === "block");
}
