// Quantas contas de rede social cada plano conecta.
//
// ───────────────── POR QUE "POR PROVEDOR", E NÃO "QUATRO NO TOTAL" ─────────────────
//
// O pedido foi "quatro contas: uma do Instagram, uma do Facebook, uma do
// YouTube e uma do TikTok". Um teto de quatro NO TOTAL entregaria outra coisa:
// o cliente conectaria quatro TikToks, ou quatro Metas, e viraria agência no
// plano de graça. Por provedor ele recebe exatamente o que foi combinado.
//
// ──────────────── INSTAGRAM E FACEBOOK SÃO UMA CONEXÃO SÓ ────────────────
//
// Uma conta Meta carrega `pageId` (a Página do Facebook) E `igUserId` (o
// Instagram) na mesma entrada, porque no Facebook os dois vêm no mesmo login —
// o Instagram comercial é vinculado a uma Página.
//
// Então UMA conexão Meta já entrega os dois destinos que o gratuito deve ter.
// Contá-los como duas conexões cortaria pela metade o que foi combinado.
//
// ─────────────────── LINKEDIN E WORDPRESS FICAM FORA DO GRATUITO ───────────────────
//
// Decisão de produto, não esquecimento: o gratuito existe para a pessoa provar
// o produto nas redes onde ela já está, e esses dois são de quem já trabalha
// com isso — que é justamente quem deve pagar.

import { faixaDaConta, type Faixa } from "./limitesDoPlano";
import { planoEfetivo } from "./recursosDoPlano";

export type Provedor = "meta" | "youtube" | "tiktok" | "linkedin" | "wordpress";

export const PROVEDORES: readonly Provedor[] = ["meta", "youtube", "tiktok", "linkedin", "wordpress"];

/** Onde as contas de cada provedor moram no KV. */
export const CHAVE_DO_PROVEDOR: Record<Provedor, string> = {
  meta: "meta_accounts",
  youtube: "youtube_accounts",
  tiktok: "tiktok_accounts",
  linkedin: "linkedin_accounts",
  wordpress: "wp_sites",
};

export interface LimiteDeConexao {
  /** Quantas contas por provedor. `null` é sem limite. */
  porProvedor: number | null;
  /** Os provedores que a faixa alcança. `null` são todos. */
  provedores: readonly Provedor[] | null;
}

export const CONEXOES_POR_FAIXA: Record<Faixa, LimiteDeConexao> = {
  // Uma Meta (Instagram + Facebook), um YouTube, um TikTok.
  free: { porProvedor: 1, provedores: ["meta", "youtube", "tiktok"] },
  pro: { porProvedor: null, provedores: null },
  agency: { porProvedor: null, provedores: null },
};

export function conexoesDaConta(plano: string | undefined | null): LimiteDeConexao {
  return CONEXOES_POR_FAIXA[faixaDaConta(plano)];
}

export type MotivoDaRecusa = "provedor-fora-do-plano" | "teto-do-provedor";

/**
 * Campos opcionais em vez de união discriminada: com `strict: false` neste
 * projeto o TypeScript NÃO estreita a união pelo campo `permitido`, e cada
 * leitura de `texto` viraria erro de compilação.
 */
export interface VeredictoDaConexao {
  permitido: boolean;
  motivo?: MotivoDaRecusa;
  texto?: string;
  teto?: number;
}

const NOME_DO_PROVEDOR: Record<Provedor, string> = {
  meta: "Instagram e Facebook",
  youtube: "YouTube",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
  wordpress: "WordPress",
};

/**
 * Cabe mais uma conta deste provedor?
 *
 * `jaConectadas` é quantas JÁ existem — sem contar a que está entrando. Quem
 * chama passa a lista atual do KV.
 *
 * REGRAVAR NÃO CONTA: editar o token de uma conta que já existe é uma escrita
 * na mesma entrada, não uma conta nova. Sem isso, o cliente do gratuito ficaria
 * preso na primeira conexão e não conseguiria nem corrigir um token vencido.
 */
export function avaliarConexao(
  plano: string | undefined | null,
  provedor: Provedor,
  jaConectadas: number,
  { substituindo = false }: { substituindo?: boolean } = {},
): VeredictoDaConexao {
  const limite = conexoesDaConta(plano);

  if (limite.provedores && !limite.provedores.includes(provedor)) {
    return {
      permitido: false,
      motivo: "provedor-fora-do-plano",
      texto: `${NOME_DO_PROVEDOR[provedor]} faz parte dos planos pagos. Veja os planos para conectar.`,
    };
  }

  if (substituindo) return { permitido: true };

  const teto = limite.porProvedor;
  if (teto !== null && jaConectadas >= teto) {
    return {
      permitido: false,
      motivo: "teto-do-provedor",
      teto,
      texto:
        teto === 1
          ? `O plano gratuito conecta uma conta de ${NOME_DO_PROVEDOR[provedor]}. Para conectar mais, mude de plano.`
          : `O seu plano conecta ${teto} contas de ${NOME_DO_PROVEDOR[provedor]}.`,
    };
  }

  return { permitido: true };
}

/**
 * A recusa pronta para a rota devolver, ou `null` quando cabe.
 *
 * Existe para as quatro rotas de conexão ficarem com UMA linha cada: elas têm a
 * mesma forma (lê a lista, acha a existente, grava), e repetir a decisão em
 * cada uma faria a quinta nascer sem tranca.
 *
 * O DONO passa por cima: ele não tem plano, e trancá-lo seria trancar a pessoa
 * que administra o produto. Sem identidade também passa — aí a rota já recusou
 * por falta de sessão antes de chegar aqui.
 */
export function recusaDeConexao(
  identidade: { conta?: { plano?: string } | null; dono?: boolean; donoConfigurado?: boolean } | null,
  provedor: Provedor,
  jaConectadas: number,
  substituindo: boolean,
): Response | null {
  if (!identidade?.conta) return null;

  // O plano sai de `planoEfetivo`, como nas outras portas: ele já sabe do dono
  // E do caso em que a instalação não consegue reconhecer dono nenhum. Ler
  // `conta.plano` aqui deixava esta porta de fora de toda regra nova.
  const veredicto = avaliarConexao(planoEfetivo(identidade), provedor, jaConectadas, { substituindo });
  if (veredicto.permitido) return null;

  return new Response(
    JSON.stringify({ error: veredicto.texto, limiteDeConexao: veredicto.motivo, texto: veredicto.texto }),
    { status: 403, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
  );
}
