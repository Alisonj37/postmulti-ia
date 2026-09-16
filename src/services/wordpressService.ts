// Cliente dos sites WordPress conectados (/api/wp-sites e /api/wp-publish).
// Independente do Zernio e dos publicadores sociais — o destino aqui é o site
// do próprio usuário.

import { apiFetch } from "@/lib/apiClient";
import type { WordPressSite, WpPostStatus } from "../../cf-shared/wordpress";

export type { WordPressSite, WpPostStatus } from "../../cf-shared/wordpress";

/** Omitir profileId usa o perfil ativo; "all" ignora o filtro (a página de Perfis precisa de todos). */
export async function fetchSites(profileId?: string): Promise<{ kvConfigured: boolean; sites: WordPressSite[] }> {
  const res = await apiFetch("/api/wp-sites" + (profileId ? `?profile_id=${encodeURIComponent(profileId)}` : ""));
  if (!res.ok) throw new Error(`Erro ao buscar sites: ${res.status}`);
  return res.json();
}

export async function saveSite(
  site: Partial<WordPressSite>,
): Promise<{ site: WordPressSite; warning?: string }> {
  const res = await apiFetch("/api/wp-sites", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(site),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Erro ${res.status}`);
  return { site: data.site, warning: data.warning };
}

export async function deleteSite(id: string): Promise<void> {
  const res = await apiFetch("/api/wp-sites", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) throw new Error(`Erro ao remover o site: ${res.status}`);
}

/** Testa as credenciais de um site já salvo, sem alterá-lo. */
export async function testSite(id: string): Promise<{ ok: boolean; user?: string; error?: string }> {
  const res = await apiFetch("/api/wp-sites", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ testId: id }),
  });
  return res.json();
}

export interface WpPublishParams {
  siteId: string;
  title: string;
  contentHtml: string;
  excerpt?: string;
  slug?: string;
  status?: WpPostStatus;
  scheduledAt?: string;
  categories?: string[];
  tags?: string[];
  featuredImageUrl?: string;
  /** Conteúdo com link de afiliado — o servidor força a divulgação. */
  affiliate?: boolean;
  disclosure?: string;
  /** Título de SEO do plugin do site (Rank Math / Yoast) — não é o título do post. */
  metaTitle?: string;
  /** Palavra-chave principal, que é o que o plugin usa para pontuar o texto. */
  focusKeyword?: string;
  /** Contexto usado pelo quality gate do Content Studio; não substitui a validação do servidor. */
  mode?: "review" | "article" | "comparativo";
  experience?: "research" | "hands_on";
  quickAnswer?: string;
  keyTakeaways?: string[];
  sourceMaterial?: string;
}

export interface WpPublishResult {
  ok?: boolean;
  postId?: number;
  url?: string;
  status?: string;
  /** Falhas que não impediram a publicação (capa, categorias). */
  warnings?: string[];
  error?: string;
}

export async function publishToWordPress(params: WpPublishParams): Promise<WpPublishResult> {
  const res = await apiFetch("/api/wp-publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Erro ${res.status}`);
  return data;
}
