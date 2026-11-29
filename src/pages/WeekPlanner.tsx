import { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarRange, Loader2, Send, Sparkles, Trash2, ExternalLink, AlertTriangle, ChevronLeft, ChevronRight, CalendarCheck, ImageIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import ModelSelector, { getStoredModel } from "@/components/ModelSelector";
import AccountSelector from "@/components/AccountSelector";
import { generateRaw } from "@/services/aiService";
import { generateAIImage, FREE_IMAGE_MODEL, IMAGE_MODELS } from "@/services/kieai";
import { generateBytePlusMedia } from "@/services/hyperframesService";
import { postsAgendadosDaZernio, type JaAgendado } from "../../cf-shared/agendadosDaZernio";
import { apiFetch } from "@/lib/apiClient";
import { fetchAccounts, createPost, type ZernioAccount } from "@/services/lateService";
import { cancelScheduledDirectPost, fetchScheduledDirectPosts, type ScheduledDirectPost } from "@/services/scheduledPostsService";
import { groupAccountsByChannel } from "../../cf-shared/postVariants";
import { buildSocialPostPrompt, CHANNEL_LABEL, checkChannelRules, trimToChannel, type SocialChannel } from "../../cf-shared/socialPost";
import {
  ANGULOS_DA_SEMANA,
  diasRestantes,
  FORMATO_DA_REDE,
  formatoParaGerador,
  postsSemImagem,
  type FormatoImagem,
  type GeradorDeImagem,
  gradePorFrequencia,
  promptDeImagem,
  type Frequencia,
  daysLeftInWeek,
  groupByDay,
  planWeek,
  startOfWeek,
  weekDays,
  type PlannedPost,
} from "../../cf-shared/weekPlan";

interface PublishedArticle {
  id: string;
  siteId: string;
  siteLabel?: string;
  title: string;
  url: string;
  createdAt?: string;
  excerpt?: string;
  imageUrl?: string;
  origem?: string;
}

const MODELOS_KIE = IMAGE_MODELS.filter((m) => !m.free);

async function gerarImagem(
  gerador: GeradorDeImagem,
  modeloKie: string,
  prompt: string,
  formato: FormatoImagem,
): Promise<string> {
  if (gerador === "seedream") {
    const { job } = await generateBytePlusMedia("image", prompt, {
      ratio: formatoParaGerador(formato, "seedream") as "1:1" | "4:5" | "9:16" | "16:9",
    });
    if (!job.url) throw new Error(job.error || "O Seedream não devolveu a imagem.");
    return job.url;
  }
  return generateAIImage({
    prompt,
    model: gerador === "cloudflare" ? FREE_IMAGE_MODEL : modeloKie,
    aspectRatio: formato,
  });
}

const DIA_CURTO = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

const hhmm = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/**
 * A semana como unidade de trabalho.
 *
 * O resto do app fala de um post por vez. Aqui a pergunta é outra: o artigo
 * saiu no site — como ele vira presença nas redes ao longo da semana, sem
 * empilhar tudo na mesma hora e sem depender de alguém lembrar de voltar aqui
 * na quinta-feira?
 */
export default function WeekPlanner() {
  const [modelId, setModelId] = useState(getStoredModel);
  const [accounts, setAccounts] = useState<ZernioAccount[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [articles, setArticles] = useState<PublishedArticle[]>([]);
  const [loadingArticles, setLoadingArticles] = useState(true);
  const [articleId, setArticleId] = useState<string>("");
  const [params] = useSearchParams();
  const artigoPedido = params.get("artigo");
  const [assunto, setAssunto] = useState("");
  // Abrir numa semana que já acabou não ajuda ninguém: na sexta à noite sobra
  // pouco espaço, e num domingo sobra um dia — em que o LinkedIn nem publica.
  const [weekOffset, setWeekOffset] = useState(() => (daysLeftInWeek(new Date()) <= 2 ? 1 : 0));
  const [planned, setPlanned] = useState<PlannedPost[]>([]);
  const [unplaced, setUnplaced] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishStatus, setPublishStatus] = useState("");
  // "1" = um post por dia em cada rede, de segunda a domingo; "2" = os dois
  // horários do dia. O padrão é um por dia: é o que "publicar todo dia" quer dizer.
  const [frequencia, setFrequencia] = useState<Frequencia>("1");
  // Todo post agendado sai com imagem. O gerador é escolha da pessoa: o da
  // Cloudflare é grátis; Seedream e Kie.ai gastam crédito dela.
  const [gerador, setGerador] = useState<GeradorDeImagem>("cloudflare");
  const [modeloKie, setModeloKie] = useState(MODELOS_KIE[0]?.value || "");
  const [imagemFixa, setImagemFixa] = useState("");
  const [jaAgendados, setJaAgendados] = useState<JaAgendado[]>([]);
  const [diretosAgendados, setDiretosAgendados] = useState<ScheduledDirectPost[]>([]);
  const [agendadosVersao, setAgendadosVersao] = useState(0);
  const [progresso, setProgresso] = useState("");

  const weekStart = useMemo(() => {
    const d = startOfWeek(new Date());
    d.setDate(d.getDate() + weekOffset * 7);
    return d;
  }, [weekOffset]);

  const dias = useMemo(() => weekDays(weekStart), [weekStart]);
  const agendadosDoDia = (i: number) =>
    jaAgendados.filter((j) => new Date(j.at).toDateString() === dias[i].toDateString());
  const diretosDoDia = (i: number) =>
    diretosAgendados.filter((j) => j.status === "pending" && new Date(j.scheduledAt).toDateString() === dias[i].toDateString());
  const colunas = useMemo(() => groupByDay(planned, weekStart), [planned, weekStart]);

  useEffect(() => {
    fetchAccounts()
      .then(setAccounts)
      .catch(() => {});

    apiFetch("/api/wp-history?limit=50")
      .then((r) => (r.ok ? r.json() : { articles: [] }))
      .then((d: { articles?: PublishedArticle[] }) => {
        const lista = d.articles || [];
        setArticles(lista);
        // Vindo de "Divulgar na Agenda" no Content Studio: o artigo já chega escolhido.
        const achado = artigoPedido ? lista.find((a) => a.url === artigoPedido) : undefined;
        if (achado) setArticleId(achado.id);
      })
      .catch(() => setArticles([]))
      .finally(() => setLoadingArticles(false));
  }, [artigoPedido]);

  // OS QUE JÁ ESTÃO AGENDADOS: a grade só mostrava o que ainda não tinha sido
  // agendado — depois de tocar em "Agendar a semana" ela esvaziava e parecia
  // que nada tinha sido marcado. Agora mostra também o que está na fila da
  // Zernio e na fila direta do PostMulti IA para a semana.
  useEffect(() => {
    let ativo = true;
    const fim = new Date(weekStart);
    fim.setDate(fim.getDate() + 7);
    const caminho = `posts?limit=100&sortBy=date&order=asc&fromDate=${encodeURIComponent(weekStart.toISOString())}&toDate=${encodeURIComponent(fim.toISOString())}`;
    apiFetch(`/api/late-proxy?path=${encodeURIComponent(caminho)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((dados) => {
        if (!ativo) return;
        setJaAgendados(postsAgendadosDaZernio(dados, weekStart, fim));
      })
      .catch(() => ativo && setJaAgendados([]));

    fetchScheduledDirectPosts()
      .then((posts) => {
        if (!ativo) return;
        setDiretosAgendados(posts);
      })
      .catch(() => ativo && setDiretosAgendados([]));
    return () => {
      ativo = false;
    };
  }, [weekStart, agendadosVersao]);

  const cancelarDiretoAgendado = async (id: string) => {
    try {
      const restantes = await cancelScheduledDirectPost(id);
      setDiretosAgendados(restantes);
      toast.success("Agendamento cancelado.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao cancelar agendamento");
    }
  };

  const artigo = articles.find((a) => a.id === articleId);
  const channelGroups = groupAccountsByChannel(accounts, selectedAccountIds);

  const grade = useMemo(() => gradePorFrequencia(frequencia), [frequencia]);
  const restantes = diasRestantes(weekStart, new Date());
  const postsParaEncher = Math.max(0, restantes * Number(frequencia));

  /**
   * Gera um post por rede para cada ângulo pedido e distribui pelos horários
   * livres da semana. "Distribuir" pede um ângulo só; "Encher a semana" pede
   * um por horário que resta — cada dia com uma abordagem diferente do mesmo
   * assunto, e com imagem própria quando a rede exige.
   */
  const gerar = async (angulos: (string | undefined)[]) => {
    if (channelGroups.length === 0) {
      toast.error("Escolha os perfis que vão receber os posts");
      return;
    }
    const tema = artigo?.title || assunto.trim();
    if (!tema) {
      toast.error("Escolha um artigo publicado ou escreva o assunto");
      return;
    }
    if (angulos.length === 0) {
      toast.error("Não sobrou dia livre nesta semana. Vá para a próxima.");
      return;
    }

    setGenerating(true);
    const itens: { id: string; channel: SocialChannel; text: string; label?: string; imageUrl?: string }[] = [];
    const falhas: string[] = [];
    const fixa = imagemFixa.trim();

    for (const [k, angulo] of angulos.entries()) {
      const rotulo = angulos.length > 1 ? `Post ${k + 1} de ${angulos.length}` : "Post";
      // Uma imagem por FORMATO no dia: Instagram e Facebook dividem o 4:5, o
      // TikTok recebe a sua em pé, o LinkedIn a quadrada. Uma imagem fixa da
      // Biblioteca vale para todas as redes.
      const imagensDoDia = new Map<FormatoImagem, string | undefined>();
      const imagemPara = async (channel: SocialChannel): Promise<string | undefined> => {
        if (fixa) return fixa;
        const formato = FORMATO_DA_REDE[channel];
        if (imagensDoDia.has(formato)) return imagensDoDia.get(formato);
        setProgresso(`${rotulo}: gerando a imagem ${formato}...`);
        let url: string | undefined;
        try {
          url = await gerarImagem(gerador, modeloKie, promptDeImagem(tema, angulo || ANGULOS_DA_SEMANA[0]), formato);
        } catch (err) {
          falhas.push(`Imagem ${formato} do ${rotulo.toLowerCase()}: ${err instanceof Error ? err.message : "falhou"}`);
        }
        imagensDoDia.set(formato, url);
        return url;
      };

      for (const group of channelGroups) {
        setProgresso(`${rotulo}: escrevendo para ${CHANNEL_LABEL[group.channel]}...`);
        try {
          const resumo = assunto.trim() || artigo?.excerpt || tema;
          const { content } = await generateRaw(
            buildSocialPostPrompt({
              channel: group.channel,
              articleTitle: tema,
              summary: angulo ? `${resumo}\n\nAbordagem deste post: ${angulo}` : resumo,
              ctaUrl: artigo?.url,
            }),
            modelId,
          );
          itens.push({
            id: `${group.channel}-${k}-${Date.now()}`,
            channel: group.channel,
            text: trimToChannel(content.trim(), group.channel),
            label: artigo?.title || tema,
            imageUrl: await imagemPara(group.channel),
          });
        } catch (err) {
          falhas.push(`${CHANNEL_LABEL[group.channel]}: ${err instanceof Error ? err.message : "falhou"}`);
        }
      }
    }

    // Os posts que já estão na grade contam como ocupados: replanejar não pode
    // marcar dois posts do mesmo canal em cima um do outro.
    const resultado = planWeek(itens, {
      weekStart,
      now: new Date(),
      schedule: grade,
      taken: [
        ...planned.map((p) => ({ channel: p.channel, at: p.at })),
        ...jaAgendados.flatMap((j) =>
          (Object.keys(CHANNEL_LABEL) as SocialChannel[]).includes(j.channel as SocialChannel)
            ? [{ channel: j.channel as SocialChannel, at: j.at }]
            : [],
        ),
      ],
    });

    setPlanned((prev) => [...prev, ...resultado.planned].sort((a, b) => a.at.localeCompare(b.at)));
    setUnplaced([...new Set(resultado.unplaced.map((i) => CHANNEL_LABEL[i.channel]))]);
    setGenerating(false);
    setProgresso("");

    if (resultado.planned.length > 0) {
      toast.success(`${resultado.planned.length} post(s) distribuído(s) na semana. Revise antes de agendar.`);
    }
    if (falhas.length > 0) toast.error(falhas.join(" · "), { duration: 12000 });
  };

  const handlePlan = () => gerar([undefined]);
  const encherSemana = () =>
    gerar(Array.from({ length: postsParaEncher }, (_, i) => ANGULOS_DA_SEMANA[i % ANGULOS_DA_SEMANA.length]));

  const updatePost = (id: string, patch: Partial<PlannedPost>) => {
    setPlanned((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...patch } : p)).sort((a, b) => a.at.localeCompare(b.at)),
    );
  };

  const removePost = (id: string) => setPlanned((prev) => prev.filter((p) => p.id !== id));

  /** Muda só a hora do post, mantendo o dia em que ele já está. */
  const changeTime = (post: PlannedPost, value: string) => {
    const [h, m] = value.split(":").map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return;
    const d = new Date(post.at);
    d.setHours(h, m, 0, 0);
    updatePost(post.id, { at: d.toISOString() });
  };

  const noPassado = planned.filter((p) => new Date(p.at).getTime() <= Date.now());
  const semMidia = postsSemImagem(planned);

  const handleSchedule = async () => {
    if (planned.length === 0) return;
    if (noPassado.length > 0) {
      toast.error(`${noPassado.length} post(s) estão com horário que já passou. Ajuste antes de agendar.`);
      return;
    }
    if (semMidia.length > 0) {
      toast.error(`${semMidia.length} post(s) estão sem imagem. Todo post agendado precisa de imagem: gere de novo ou cole um link da Biblioteca.`);
      return;
    }

    setPublishing(true);
    const freshAccounts = await fetchAccounts().catch(() => accounts);
    setAccounts(freshAccounts);

    const grupos = groupAccountsByChannel(freshAccounts, selectedAccountIds);
    const falhas: string[] = [];
    let ok = 0;

    for (const post of planned) {
      const grupo = grupos.find((g) => g.channel === post.channel);
      if (!grupo) {
        falhas.push(`${CHANNEL_LABEL[post.channel]}: nenhum perfil selecionado`);
        continue;
      }
      setPublishStatus(`Agendando ${CHANNEL_LABEL[post.channel]} — ${hhmm(post.at)}...`);
      try {
        await createPost({
          content: post.text,
          platforms: [],
          accounts: freshAccounts,
          selectedAccountIds: grupo.accountIds,
          scheduledAt: post.at,
          ...(post.imageUrl ? { mediaUrl: post.imageUrl, mediaType: "image" } : {}),
        });
        ok++;
      } catch (err) {
        falhas.push(`${CHANNEL_LABEL[post.channel]} ${hhmm(post.at)}: ${err instanceof Error ? err.message : "falhou"}`);
      }
    }

    setPublishing(false);
    setPublishStatus("");

    if (falhas.length > 0) {
      // Agendamento parcial não pode virar "semana pronta" na tela.
      toast.error(falhas.join(" · "), { duration: 12000 });
      if (ok > 0) toast.warning(`${ok} de ${planned.length} agendados. Os que falharam continuam na grade.`);
      if (ok > 0) setAgendadosVersao((v) => v + 1);
      return;
    }
    toast.success(`Semana agendada: ${ok} post(s). 🗓️`);
    setAgendadosVersao((v) => v + 1);
    setPlanned([]);
    setUnplaced([]);
  };

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <CalendarRange className="w-6 h-6 text-primary" />
          Agenda da Semana
        </h1>
        <p className="text-muted-foreground text-sm">
          Um artigo vira um lote de posts, distribuídos pelos horários da semana — e você olha a semana inteira de uma vez.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Montagem do lote */}
        <div className="space-y-4">
          <div className="glass rounded-xl p-5 space-y-3">
            <h2 className="font-semibold text-foreground">Perfis</h2>
            <AccountSelector selectedIds={selectedAccountIds} onChange={setSelectedAccountIds} />
            <p className="text-xs text-muted-foreground">
              Cada rede escolhida recebe um post próprio, com a chamada que ela aceita.
            </p>
          </div>

          <div className="glass rounded-xl p-5 space-y-3">
            <h2 className="font-semibold text-foreground">O que divulgar</h2>

            {loadingArticles ? (
              <p className="text-sm text-muted-foreground flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Buscando artigos publicados...
              </p>
            ) : articles.length > 0 ? (
              <select
                value={articleId}
                onChange={(e) => setArticleId(e.target.value)}
                className="w-full text-sm rounded-md px-3 py-2 bg-accent/30 border border-border text-foreground"
              >
                <option value="">— Artigo publicado no site —</option>
                {articles.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                    {a.siteLabel ? ` · ${a.siteLabel}` : ""}
                    {a.createdAt ? ` · ${new Date(a.createdAt).toLocaleDateString("pt-BR")}` : ""}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-xs text-muted-foreground">
                Nenhum artigo encontrado nos sites deste perfil. Você pode escrever o assunto abaixo.
              </p>
            )}

            {artigo && (
              <a
                href={artigo.url}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-primary hover:underline inline-flex items-center gap-1"
              >
                <ExternalLink className="w-3 h-3" /> abrir o artigo
              </a>
            )}
            {artigo && (
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(artigo.url).then(
                    () => toast.success("Link copiado."),
                    () => toast.error("Não consegui copiar o link."),
                  );
                }}
                className="text-xs text-primary hover:underline ml-3"
              >
                copiar link
              </button>
            )}

            <Textarea
              value={assunto}
              onChange={(e) => setAssunto(e.target.value)}
              placeholder={
                artigo
                  ? "Resumo do artigo (opcional — melhora o post gerado)"
                  : "Ou escreva o assunto: sobre o que são os posts da semana?"
              }
              className="min-h-[90px] bg-accent/30 border-border resize-none text-sm"
            />

            <ModelSelector value={modelId} onChange={setModelId} />

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-foreground">Quantos posts por dia em cada rede</p>
              <div className="grid grid-cols-2 gap-2">
                {(["1", "2"] as Frequencia[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFrequencia(f)}
                    className={cn(
                      "rounded-md border px-2 py-1.5 text-xs transition-colors",
                      frequencia === f
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-accent/30 text-muted-foreground border-border hover:bg-accent/50",
                    )}
                  >
                    {f === "1" ? "1 por dia" : "2 por dia"}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-foreground flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5" /> Imagem de cada post (no formato de cada rede)
              </p>
              <div className="grid grid-cols-3 gap-2">
                {([
                  ["cloudflare", "Cloudflare (grátis)"],
                  ["seedream", "Seedream"],
                  ["kie", "Kie.ai"],
                ] as [GeradorDeImagem, string][]).map(([id, nome]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setGerador(id)}
                    className={cn(
                      "rounded-md border px-2 py-1.5 text-xs transition-colors",
                      gerador === id
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-accent/30 text-muted-foreground border-border hover:bg-accent/50",
                    )}
                  >
                    {nome}
                  </button>
                ))}
              </div>
              {gerador === "kie" && (
                <select
                  value={modeloKie}
                  onChange={(e) => setModeloKie(e.target.value)}
                  className="w-full text-xs rounded-md px-2 py-1.5 bg-accent/30 border border-border text-foreground"
                >
                  {MODELOS_KIE.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              )}
              <p className="text-[11px] text-muted-foreground">
                Formatos: Instagram e Facebook 4:5 · LinkedIn 1:1 · TikTok 9:16 · X 16:9 · Pinterest 2:3.
                {gerador !== "cloudflare" && " Seedream e Kie.ai gastam o seu crédito."}
              </p>
              <Input
                value={imagemFixa}
                onChange={(e) => setImagemFixa(e.target.value)}
                placeholder="Ou cole o link de uma imagem da Biblioteca (usa a mesma em todas as redes)"
                className="h-8 text-xs bg-accent/30 border-border"
              />
            </div>

            <Button
              onClick={encherSemana}
              disabled={generating || channelGroups.length === 0 || postsParaEncher === 0}
              className="w-full gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarCheck className="w-4 h-4" />}
              {generating
                ? progresso || "Gerando..."
                : postsParaEncher === 0
                  ? "Semana sem dias livres"
                  : `Encher a semana (${postsParaEncher} post${postsParaEncher > 1 ? "s" : ""} por rede)`}
            </Button>
            <Button
              onClick={handlePlan}
              disabled={generating || channelGroups.length === 0}
              variant="outline"
              className="w-full gap-2"
            >
              <Sparkles className="w-4 h-4" />
              Distribuir só 1 post por rede
            </Button>
            <p className="text-[11px] text-muted-foreground">
              "Encher a semana" cria um post por dia livre, cada um com uma abordagem diferente do assunto. Nada é
              publicado antes de você tocar em "Agendar a semana".
            </p>

            {unplaced.length > 0 && (
              <div className="flex gap-2 text-xs text-amber-300 bg-amber-500/5 border border-amber-500/30 rounded-lg p-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
                <span>
                  Não coube horário livre nesta semana para: {unplaced.join(", ")}. Tente a semana seguinte ou ajuste os
                  horários do canal.
                </span>
              </div>
            )}
          </div>

          <div className="glass rounded-xl p-5">
            <h2 className="font-semibold text-foreground mb-2 text-sm">Horários usados</h2>
            <div className="space-y-1">
              {channelGroups.map((g) => (
                <p key={g.channel} className="text-xs text-muted-foreground">
                  <span className="text-foreground">{CHANNEL_LABEL[g.channel]}</span>:{" "}
                  {grade[g.channel].times.join(", ")}
                  {grade[g.channel].weekdays.length === 5 ? " (dias úteis)" : ""}
                </p>
              ))}
              {channelGroups.length === 0 && (
                <p className="text-xs text-muted-foreground">Escolha os perfis para ver os horários.</p>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              São um ponto de partida — cada post pode ter a hora mudada na grade.
            </p>
          </div>
        </div>

        {/* A semana */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <Button variant="ghost" size="sm" onClick={() => setWeekOffset((v) => v - 1)} className="gap-1">
                <ChevronLeft className="w-4 h-4" /> Anterior
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setWeekOffset(0)} disabled={weekOffset === 0}>
                Esta semana
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setWeekOffset((v) => v + 1)} className="gap-1">
                Próxima <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
            <span className="text-xs text-muted-foreground">
              {weekOffset === 0 ? "Esta semana" : weekOffset === 1 ? "Semana que vem" : `Em ${weekOffset} semanas`} ·{" "}
              {dias[0].toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })} —{" "}
              {dias[6].toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {dias.map((dia, i) => {
              const doDia = colunas[i];
              const diretos = diretosDoDia(i);
              const hoje = new Date().toDateString() === dia.toDateString();
              return (
                <div
                  key={dia.toISOString()}
                  className={cn(
                    "glass rounded-xl p-3 min-h-[120px] space-y-2",
                    hoje && "ring-1 ring-primary/40",
                  )}
                >
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {DIA_CURTO[i]}
                    </span>
                    <span className="text-xs text-muted-foreground">{dia.getDate()}</span>
                  </div>

                  {doDia.length === 0 && agendadosDoDia(i).length === 0 && diretos.length === 0 && (
                    <p className="text-xs text-muted-foreground/60">vazio</p>
                  )}

                  {agendadosDoDia(i).map((j) => (
                    <div key={j.id} className="rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-2 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-medium text-foreground">
                          {CHANNEL_LABEL[j.channel as SocialChannel] || j.channel}
                        </span>
                        <span className="text-[11px] text-emerald-300">agendado · {hhmm(j.at)}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground line-clamp-3">{j.text}</p>
                    </div>
                  ))}

                  {diretos.map((d) => (
                    <div key={d.id} className="rounded-lg border border-primary/40 bg-primary/5 p-2 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-medium text-foreground truncate">
                          {d.accountLabel}
                          {d.targets?.length ? ` (${d.targets.join("/")})` : ""}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[11px] text-primary">fila · {hhmm(d.scheduledAt)}</span>
                          <button
                            type="button"
                            onClick={() => void cancelarDiretoAgendado(d.id)}
                            className="text-muted-foreground hover:text-destructive p-0.5"
                            title="Cancelar agendamento"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <p className="text-[11px] text-muted-foreground line-clamp-3">{d.message || d.title}</p>
                    </div>
                  ))}

                  {doDia.map((post) => {
                    const problemas = checkChannelRules(post.text, post.channel);
                    const passou = new Date(post.at).getTime() <= Date.now();
                    return (
                      <div
                        key={post.id}
                        className={cn(
                          "rounded-lg border p-2 space-y-1.5",
                          passou ? "border-red-500/40 bg-red-500/5" : "border-border bg-accent/20",
                        )}
                      >
                        {/* Nome do canal na própria linha: espremido ao lado do
                            relógio ele virava "L.." numa coluna estreita. */}
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-medium text-foreground">
                            {CHANNEL_LABEL[post.channel]}
                          </span>
                          <button
                            type="button"
                            onClick={() => removePost(post.id)}
                            className="text-muted-foreground hover:text-destructive shrink-0"
                            title="Tirar da semana"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <Input
                          type="time"
                          value={new Date(post.at).toTimeString().slice(0, 5)}
                          onChange={(e) => changeTime(post, e.target.value)}
                          className="h-7 w-full px-2 text-xs bg-transparent border-border"
                        />

                        {post.imageUrl ? (
                          <div className="relative">
                            <img
                              src={post.imageUrl}
                              alt=""
                              className="w-full object-cover rounded-md"
                              style={{ aspectRatio: FORMATO_DA_REDE[post.channel].replace(":", " / ") }}
                            />
                            <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] text-white">
                              {FORMATO_DA_REDE[post.channel]}
                            </span>
                            <button
                              type="button"
                              onClick={() => updatePost(post.id, { imageUrl: undefined })}
                              className="absolute top-1 right-1 rounded bg-black/60 p-1 text-white"
                              title="Tirar a imagem"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <p className="text-[11px] text-red-300">Sem imagem — todo post agendado precisa de uma.</p>
                        )}

                        <Textarea
                          value={post.text}
                          onChange={(e) => updatePost(post.id, { text: e.target.value })}
                          className="min-h-[70px] text-xs bg-background/40 border-border resize-none"
                        />

                        {passou && <p className="text-[11px] text-red-300">Esse horário já passou.</p>}
                        {problemas.map((p) => (
                          <p key={p} className="text-[11px] text-amber-300">
                            {p}
                          </p>
                        ))}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>

          {planned.length > 0 && (
            <Button
              onClick={handleSchedule}
              disabled={publishing || noPassado.length > 0 || semMidia.length > 0}
              className="w-full gap-2 bg-secondary text-secondary-foreground hover:bg-secondary/90"
              title={
                noPassado.length > 0
                  ? "Há posts com horário que já passou"
                  : semMidia.length > 0
                    ? "Há posts sem imagem"
                    : undefined
              }
            >
              {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {publishing ? publishStatus || "Agendando..." : `Agendar a semana (${planned.length} posts)`}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
