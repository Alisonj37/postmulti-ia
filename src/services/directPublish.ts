// Publicação DIRETA — Meta, YouTube e LinkedIn sem passar pelo Zernio.
//
// POR QUE ISTO VIROU UM SERVIÇO:
//
// A lógica nasceu dentro da tela Publicar Direto. Quando a tela Criar Post
// também precisou publicar direto, copiar o laço para lá criaria duas versões
// da mesma regra — e a primeira correção só chegaria numa delas. As duas telas
// agora chamam daqui.
//
// A REGRA CENTRAL: UMA REDE QUE CAI NÃO DERRUBA AS OUTRAS.
//
// Publicar em quatro contas são quatro chamadas independentes. Se o token do
// Instagram expirou, isso não é motivo para o YouTube não receber o vídeo. Por
// isso cada destino é tentado dentro do seu próprio try, e o resultado volta
// como uma LISTA de linhas — o que deu certo e o que não deu, com o motivo.
// Um "publicado com sucesso" genérico escondendo uma falha é pior que o erro.

import { publishToMeta, type MetaAccount } from "@/services/metaService";
import { enviarVideoAoYouTube, publishToYouTube, type YouTubeAccount } from "@/services/youtubeService";
import { publishToLinkedIn, type LinkedInAccount } from "@/services/linkedinService";
import { scheduleDirectPost, toScheduledIso } from "@/services/scheduledPostsService";
import { logUserActivity } from "@/services/activityLogService";
import { isVideoFile } from "@/lib/tipoDeMidia";

export type DirectPlatform = "meta" | "youtube" | "linkedin";

/** Identificador de um destino selecionado: "meta:abc123". */
export type DirectKey = `${DirectPlatform}:${string}`;

export type MetaTarget = "facebook" | "instagram";

export interface DirectResultRow {
  label: string;
  ok: boolean;
  detail: string;
}

export interface DirectAccounts {
  meta: MetaAccount[];
  youtube: YouTubeAccount[];
  linkedin: LinkedInAccount[];
}

export interface DirectPublishInput {
  selected: DirectKey[];
  accounts: DirectAccounts;
  /** Facebook, Instagram ou os dois, por conta da Meta. Sem entrada, vai só para o Facebook. */
  metaTargets: Record<string, MetaTarget[]>;
  /** Legenda / corpo do post. No YouTube vira a descrição. */
  message: string;
  media: { url: string; type: "image" | "video" }[];
  /**
   * O vídeo escolhido no aparelho, quando houver. O YouTube o recebe direto do
   * navegador, em pedaços — sem precisar de link hospedado e sem o teto de
   * ~95 MB do caminho por URL.
   */
  videoFile?: File | null;
  /** Só YouTube. */
  title?: string;
  tags?: string[];
  postFormat?: "feed" | "reel" | "story";
  scheduledAt?: string;
  onProgress?: (texto: string) => void;
}

/**
 * Até onde um vídeo JÁ HOSPEDADO vai pelo caminho do servidor.
 *
 * O servidor baixa o vídeo inteiro para a memória, com teto de ~95 MB. Abaixo
 * disso é o caminho mais leve para o celular: nada passa por ele. Acima, o
 * celular busca o vídeo e o manda direto ao YouTube — o mesmo envio em pedaços
 * do arquivo escolhido no aparelho. A margem até os 95 MB cobre a diferença
 * entre o tamanho informado e o que o servidor conta.
 */
export const LIMITE_PELO_SERVIDOR = 90 * 1024 * 1024;

async function tamanhoDoLink(url: string): Promise<number | null> {
  try {
    const r = await fetch(url, { method: "HEAD" });
    const n = Number(r.headers.get("content-length"));
    return r.ok && Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** Traz o vídeo hospedado para o navegador. `null` quando a origem não deixa (CORS) ou a rede cai. */
async function baixarComoArquivo(url: string): Promise<File | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const blob = await r.blob();
    const tipo = blob.type.startsWith("video/") ? blob.type : "video/mp4";
    return new File([blob], url.split("/").pop()?.split("?")[0] || "video.mp4", { type: tipo });
  } catch {
    return null;
  }
}

const FORMAT_LABEL: Record<string, string> = { story: "Story", reel: "Reel", feed: "Feed" };

const erro = (e: unknown): string => (e instanceof Error ? e.message : "Erro desconhecido");

/**
 * Confere se o Facebook aceita agendamento nativo da Graph API para esta data.
 * Stories e horários com menos de 10 minutos de antecedência (ou além da janela
 * nativa) vão para a fila agendada do PostMulti IA em vez de falhar ou publicar
 * na hora errada.
 */
function canFacebookScheduleNatively(
  scheduledIso: string,
  postFormat: "feed" | "reel" | "story" | undefined,
  media: { url: string; type: "image" | "video" }[],
): boolean {
  if (postFormat === "story") return false;
  const ts = new Date(scheduledIso).getTime();
  const now = Date.now();
  if (!Number.isFinite(ts) || ts < now + 10 * 60_000) return false;
  const isSingleVideo = media.length === 1 && media[0].type === "video";
  const maxAheadMs = (isSingleVideo ? 180 : 30) * 24 * 60 * 60 * 1000;
  return ts <= now + maxAheadMs;
}

/**
 * Publica em cada destino selecionado e devolve o resultado de cada um.
 *
 * Nunca lança por falha de um destino: quem chama precisa da lista inteira para
 * mostrar na tela, e não do primeiro erro que apareceu.
 */
export async function publishToDirectTargets(input: DirectPublishInput): Promise<DirectResultRow[]> {
  const { selected, accounts, metaTargets, message, media, onProgress } = input;
  const hasSchedule = Boolean(input.scheduledAt?.trim());
  const scheduledIso = hasSchedule ? toScheduledIso(input.scheduledAt) : undefined;

  if (hasSchedule && !scheduledIso) {
    return [{ label: "Agendamento", ok: false, detail: "A data/hora de agendamento é inválida." }];
  }

  const video = media.find((m) => m.type === "video");
  // O filtro precisa do predicado de tipo: o LinkedIn só aceita imagem, e sem
  // isto o compilador deixaria passar um vídeo por ali.
  const imagens = media.filter((m): m is { url: string; type: "image" } => m.type === "image");

  const perTargetRows = await Promise.all(
    selected.map(async (selKey, i): Promise<DirectResultRow[]> => {
      const [plataforma, id] = selKey.split(":") as [DirectPlatform, string];
      const passo = `(${i + 1}/${selected.length})`;

      if (plataforma === "meta") {
        const conta = accounts.meta.find((a) => a.id === id);
        if (!conta) return [];
        onProgress?.(`${scheduledIso ? "Agendando" : "Publicando"} em ${conta.label} ${passo}...`);

        // Sem escolha explícita, só o Facebook: o Instagram exige mídia e
        // recusaria um post de texto, virando erro numa rede que o usuário nem
        // pediu.
        const alvos = metaTargets[id]?.length ? metaTargets[id] : (["facebook"] as MetaTarget[]);
        const formato = FORMAT_LABEL[input.postFormat || "feed"];

        if (scheduledIso) {
          const nativeTargets: MetaTarget[] = [];
          const queuedTargets: MetaTarget[] = [];

          for (const alvo of alvos) {
            if (alvo === "facebook" && canFacebookScheduleNatively(scheduledIso, input.postFormat, media)) {
              nativeTargets.push(alvo);
            } else {
              queuedTargets.push(alvo);
            }
          }

          const rows: DirectResultRow[] = [];

          if (nativeTargets.length > 0) {
            try {
              const r = await publishToMeta({
                accountId: id,
                message,
                mediaUrls: media.length > 0 ? media : undefined,
                targets: nativeTargets,
                postType: input.postFormat,
                scheduledAt: scheduledIso,
              });
              for (const alvo of nativeTargets) {
                const label = `${conta.label} (${alvo === "facebook" ? "Facebook" : "Instagram"} · ${formato})`;
                rows.push(
                  r.results?.[alvo]
                    ? { label, ok: true, detail: "Agendado" }
                    : { label, ok: false, detail: r.errors?.[alvo] || "Erro desconhecido" },
                );
              }
            } catch (e) {
              for (const alvo of nativeTargets) {
                const label = `${conta.label} (${alvo === "facebook" ? "Facebook" : "Instagram"} · ${formato})`;
                rows.push({ label, ok: false, detail: erro(e) });
              }
            }
          }

          if (queuedTargets.length > 0) {
            try {
              await scheduleDirectPost({
                platform: "meta",
                accountId: id,
                accountLabel: conta.label,
                targets: queuedTargets,
                postType: input.postFormat,
                message,
                mediaUrls: media.length > 0 ? media : undefined,
                scheduledAt: scheduledIso,
              });
              for (const alvo of queuedTargets) {
                const label = `${conta.label} (${alvo === "facebook" ? "Facebook" : "Instagram"} · ${formato})`;
                rows.push({ label, ok: true, detail: "Agendado" });
              }
            } catch (e) {
              for (const alvo of queuedTargets) {
                const label = `${conta.label} (${alvo === "facebook" ? "Facebook" : "Instagram"} · ${formato})`;
                rows.push({ label, ok: false, detail: erro(e) });
              }
            }
          }

          return rows;
        }

        try {
          const r = await publishToMeta({
            accountId: id,
            message,
            mediaUrls: media.length > 0 ? media : undefined,
            targets: alvos,
            postType: input.postFormat,
          });
          return alvos.map((alvo) => {
            const label = `${conta.label} (${alvo === "facebook" ? "Facebook" : "Instagram"} · ${formato})`;
            return r.results?.[alvo]
              ? { label, ok: true, detail: "Publicado" }
              : { label, ok: false, detail: r.errors?.[alvo] || "Erro desconhecido" };
          });
        } catch (e) {
          return [{ label: conta.label, ok: false, detail: erro(e) }];
        }
      }

      if (plataforma === "youtube") {
        const conta = accounts.youtube.find((a) => a.id === id);
        if (!conta) return [];

        // O YouTube é o único que não aceita post sem vídeo. Recusar aqui, com a
        // linha dizendo o porquê, é melhor que deixar a API devolver um erro
        // técnico depois de o usuário ter esperado o upload.
        let arquivo = input.videoFile && isVideoFile(input.videoFile) ? input.videoFile : null;
        if (!video && !arquivo) {
          return [{ label: conta.label, ok: false, detail: "O YouTube precisa de um vídeo — este post não tem." }];
        }

        // VÍDEO JÁ HOSPEDADO (Biblioteca, gerado por IA) E GRANDE. Sem arquivo
        // em mãos, o caminho era sempre o do servidor, que recusa acima de
        // ~95 MB. Tamanho desconhecido também vai pelo navegador: é o lado
        // seguro, e se a origem não deixar baixar, cai no servidor como antes.
        if (!arquivo && video) {
          const tamanho = await tamanhoDoLink(video.url);
          if (tamanho === null || tamanho > LIMITE_PELO_SERVIDOR) {
            onProgress?.(`Preparando o vídeo para o YouTube: ${conta.label} ${passo}...`);
            arquivo = await baixarComoArquivo(video.url);
          }
        }

        onProgress?.(`${scheduledIso ? "Agendando" : "Enviando"} ao YouTube: ${conta.label} ${passo}...`);
        const firstNonEmptyLine = message.split("\n").map((l) => l.trim()).find(Boolean) || "";
        const fileStem = (arquivo?.name || "").replace(/\.[^.]+$/, "").trim();
        const dados = {
          accountId: id,
          title: (input.title?.trim() || firstNonEmptyLine || fileStem || "Vídeo").slice(0, 100),
          description: message,
          tags: input.tags,
          scheduledAt: scheduledIso,
        };
        try {
          // O arquivo do aparelho vai direto ao Google; o link só é usado quando
          // não há arquivo (vídeo gerado por IA, vindo da biblioteca).
          const r = arquivo
            ? await enviarVideoAoYouTube(arquivo, dados, (f) =>
                onProgress?.(`Enviando ao YouTube: ${conta.label} ${passo} — ${Math.round(f * 100)}%`),
              )
            : await publishToYouTube({ ...dados, videoUrl: video!.url });
          return [{ label: conta.label, ok: r.ok, detail: r.ok ? (scheduledIso ? "Agendado" : "Publicado") : r.error || "Erro desconhecido" }];
        } catch (e) {
          return [{ label: conta.label, ok: false, detail: erro(e) }];
        }
      }

      const conta = accounts.linkedin.find((a) => a.id === id);
      if (!conta) return [];

      // Quando o usuário pediu agendamento, o LinkedIn NUNCA pode publicar na hora:
      // vai para a fila agendada no servidor e é publicado automaticamente no horário.
      if (scheduledIso) {
        onProgress?.(`Agendando no LinkedIn: ${conta.label} ${passo}...`);
        try {
          await scheduleDirectPost({
            platform: "linkedin",
            accountId: id,
            accountLabel: conta.label,
            message,
            mediaUrls: imagens.length > 0 ? imagens : undefined,
            scheduledAt: scheduledIso,
          });
          return [{ label: conta.label, ok: true, detail: "Agendado" }];
        } catch (e) {
          return [{ label: conta.label, ok: false, detail: erro(e) }];
        }
      }

      onProgress?.(`Publicando no LinkedIn: ${conta.label} ${passo}...`);
      try {
        const r = await publishToLinkedIn({
          accountId: id,
          message,
          mediaUrls: imagens.length > 0 ? imagens : undefined,
        });
        return [{ label: conta.label, ok: r.ok, detail: r.ok ? "Publicado" : r.error || "Erro desconhecido" }];
      } catch (e) {
        return [{ label: conta.label, ok: false, detail: erro(e) }];
      }
    }),
  );

  const rows = perTargetRows.flat();

  for (const row of rows) {
    logUserActivity({
      category: "post_creation",
      action: row.ok ? (input.scheduledAt ? "post_scheduled" : "post_published") : "post_failed",
      title: row.ok
        ? `Publicação direta (${row.detail}): ${row.label}`
        : `Falha na publicação direta: ${row.label}`,
      detail: `${(message || input.title || "").trim().slice(0, 110)}${row.ok ? "" : ` · ${row.detail}`}`,
      status: row.ok ? "success" : "error",
      actor: "user",
      platform: row.label,
    });
  }

  return rows;
}

/** Carrega as contas das três integrações diretas, sem deixar uma falha esconder as outras. */
export async function fetchDirectAccounts(): Promise<DirectAccounts> {
  const [meta, youtube, linkedin] = await Promise.all([
    import("@/services/metaService")
      .then((m) => m.fetchMetaAccounts())
      .then((r) => r.accounts)
      .catch(() => []),
    import("@/services/youtubeService")
      .then((m) => m.fetchYouTubeAccounts())
      .then((r) => r.accounts)
      .catch(() => []),
    import("@/services/linkedinService")
      .then((m) => m.fetchLinkedInAccounts())
      .then((r) => r.accounts)
      .catch(() => []),
  ]);
  return { meta, youtube, linkedin };
}
