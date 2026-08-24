// Leitura e escrita do catálogo de links no KV.
//
// Separado do affiliateCatalog.ts porque aquele é lógica pura (busca por nome,
// validação) e roda nos testes sem nenhum ambiente. Aqui mora o acesso ao
// armazenamento, que os dois consumidores — o endpoint REST e o servidor MCP —
// compartilham. Sem este arquivo, o middleware importaria de dentro de
// functions/api/, que não é o padrão de nenhuma outra integração do projeto.

import { readList, writeList, type KVNamespace } from "./kvStore";
import { filterAccountsByProfile, loadAssignments, resolveProfileId } from "./profiles";
import { detectMarketplace } from "./affiliate";
import { validateLink, type AffiliateLink, type CatalogMarketplace } from "./affiliateCatalog";

export const AFFILIATE_LINKS_KEY = "affiliate_links";

/** Os links do perfil ativo — trocar de perfil troca o catálogo junto. */
export async function loadAffiliateLinks(
  kv: KVNamespace | undefined,
  profileIdRaw?: string | null,
): Promise<AffiliateLink[]> {
  const all = await readList<AffiliateLink>(kv, AFFILIATE_LINKS_KEY);
  const profileId = await resolveProfileId(kv, profileIdRaw ?? null);
  const assignments = await loadAssignments(kv);
  return filterAccountsByProfile(all, "affiliate", (l) => l.id, profileId, assignments);
}

export async function saveAffiliateLink(kv: KVNamespace, entry: Partial<AffiliateLink>): Promise<AffiliateLink> {
  const erro = validateLink(entry);
  if (erro) throw new Error(erro);

  const links = await readList<AffiliateLink>(kv, AFFILIATE_LINKS_KEY);
  const id = entry.id || `af-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const productUrl = entry.productUrl!.trim();

  const link: AffiliateLink = {
    id,
    name: entry.name!.trim(),
    aliases: (entry.aliases || []).map((a) => a.trim()).filter(Boolean),
    // Deduzido da URL em vez de perguntado: quem cadastra já colou o endereço,
    // e deixar escolher à mão só cria chance de ficar errado.
    marketplace: (entry.marketplace || detectMarketplace(productUrl)) as CatalogMarketplace,
    productUrl,
    affiliateUrl: entry.affiliateUrl?.trim() || undefined,
    notes: entry.notes?.trim() || undefined,
    // Só https: a foto vai para dentro do artigo publicado, e um endereço
    // http quebraria o cadeado do site do usuário.
    imageUrl: /^https:\/\//i.test((entry.imageUrl || "").trim()) ? entry.imageUrl!.trim() : undefined,
    createdAt: entry.createdAt || new Date().toISOString(),
  };

  await writeList(kv, AFFILIATE_LINKS_KEY, [...links.filter((l) => l.id !== id), link]);
  return link;
}
