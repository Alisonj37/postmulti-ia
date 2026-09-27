// Inteligência Viral: vale a pena criar sobre este tema agora?
//
// Dois caminhos:
//   • Pesquisar com IA — a IA procura o tema na web, sugere as cinco notas com
//     o porquê de cada uma, mostra as fontes reais e escreve ideias no idioma
//     do público. As notas podem ser ajustadas depois ("Recalcular").
//   • Avaliar com minhas notas — a conta de sempre, sem IA e sem gasto.
//
// As regras moram em cf-shared/viralServico.ts, as mesmas do assistente.

import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, BarChart3, ExternalLink, FileText, Lightbulb, Loader2, RefreshCw, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";
import {
  avaliarManual,
  generateViralScript,
  listViralOpportunities,
  pesquisarOportunidade,
  recalcularOportunidade,
  type IdiomaDoRoteiro,
  type ViralOpportunityRecord,
  type ViralSignals,
} from "@/services/viralIntelligence";
import { IDIOMAS_DO_ROTEIRO, PAISES_VIRAIS, PLATAFORMAS_VIRAIS, idiomaDoPais } from "../../cf-shared/viralServico";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useIdioma } from "@/contexts/IdiomaContext";
import type { ChaveDeTexto } from "@/lib/i18n";

const NOTAS_INICIAIS: ViralSignals = { growth: 70, competition: 45, freshness: 75, formatFit: 80, evidenceQuality: 60 };

const SINAIS: Array<{ key: keyof ViralSignals; rotulo: ChaveDeTexto; dica: ChaveDeTexto }> = [
  { key: "growth", rotulo: "viral.sinal.crescimento", dica: "viral.sinal.crescimentoDica" },
  { key: "competition", rotulo: "viral.sinal.competicao", dica: "viral.sinal.competicaoDica" },
  { key: "freshness", rotulo: "viral.sinal.atualidade", dica: "viral.sinal.atualidadeDica" },
  { key: "formatFit", rotulo: "viral.sinal.formato", dica: "viral.sinal.formatoDica" },
  { key: "evidenceQuality", rotulo: "viral.sinal.evidencias", dica: "viral.sinal.evidenciasDica" },
];

/** Os fatores chegam do servidor nesta ordem (cf-shared/viralIntelligence.ts). */
const FATORES: ChaveDeTexto[] = [
  "viral.sinal.crescimento",
  "viral.sinal.atualidade",
  "viral.sinal.formato",
  "viral.sinal.evidencias",
  "viral.fator.espaco",
];
const CHAVE_DO_FATOR: Array<keyof ViralSignals> = ["growth", "freshness", "formatFit", "evidenceQuality", "competition"];

const FAIXA: Record<string, { rotulo: ChaveDeTexto; recomendacao: ChaveDeTexto; cor: string }> = {
  alta: { rotulo: "viral.faixa.alta", recomendacao: "viral.recomendacao.alta", cor: "text-emerald-400" },
  media: { rotulo: "viral.faixa.media", recomendacao: "viral.recomendacao.media", cor: "text-amber-400" },
  baixa: { rotulo: "viral.faixa.baixa", recomendacao: "viral.recomendacao.baixa", cor: "text-rose-400" },
};

const OUTRO_PAIS = "__outro";

export default function ViralIntelligence() {
  const { t, idioma: idiomaDaTela } = useIdioma();
  const navigate = useNavigate();
  const [topic, setTopic] = useState("");
  const [niche, setNiche] = useState("");
  const [paisEscolhido, setPaisEscolhido] = useState("Brasil");
  const [paisLivre, setPaisLivre] = useState("");
  const [platform, setPlatform] = useState<string>(PLATAFORMAS_VIRAIS[0]);
  const [idioma, setIdioma] = useState<IdiomaDoRoteiro>("pt-BR");
  const [sourceUrls, setSourceUrls] = useState("");
  const [signals, setSignals] = useState<ViralSignals>(NOTAS_INICIAIS);
  const [mostrarNotas, setMostrarNotas] = useState(false);
  const [atual, setAtual] = useState<ViralOpportunityRecord | null>(null);
  const [history, setHistory] = useState<ViralOpportunityRecord[]>([]);
  const [ocupado, setOcupado] = useState<"pesquisa" | "manual" | "recalculo" | "roteiro" | null>(null);

  const country = paisEscolhido === OUTRO_PAIS ? paisLivre.trim() : paisEscolhido;

  useEffect(() => {
    listViralOpportunities()
      .then(setHistory)
      .catch((erro) => {
        // Antes o erro sumia em silêncio e a página parecia vazia. Agora ele
        // aparece, que é o que permite saber se é login, plano ou chave.
        toast.error(erro instanceof Error ? erro.message : t("viral.erroHistorico"));
      });
    // t muda de identidade quando o idioma muda; o histórico não depende dele.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trocarPais = (valor: string) => {
    setPaisEscolhido(valor);
    if (valor !== OUTRO_PAIS) setIdioma(idiomaDoPais(valor));
  };

  const pedido = () => ({
    topic,
    niche,
    country,
    platform,
    idioma,
    sourceUrls: sourceUrls.split(/\n|,|\s/).map((u) => u.trim()).filter(Boolean),
    signals,
  });

  const mostrar = (registro: ViralOpportunityRecord) => {
    setAtual(registro);
    setSignals(registro.input.signals);
    setHistory((lista) => [registro, ...lista.filter((i) => i.id !== registro.id)].slice(0, 30));
  };

  const faltaAlgo = topic.trim().length < 3 || !niche.trim() || !country;

  const pesquisar = async () => {
    if (faltaAlgo) return toast.error(t("viral.faltaCampos"));
    setOcupado("pesquisa");
    try {
      mostrar(await pesquisarOportunidade(pedido()));
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : t("viral.erroPesquisa"), { duration: 12000 });
    } finally {
      setOcupado(null);
    }
  };

  const avaliar = async () => {
    if (faltaAlgo) return toast.error(t("viral.faltaCampos"));
    setOcupado("manual");
    try {
      mostrar(await avaliarManual(pedido()));
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : t("viral.erroPesquisa"));
    } finally {
      setOcupado(null);
    }
  };

  const notasMudaram = useMemo(
    () => !!atual && SINAIS.some(({ key }) => atual.input.signals[key] !== signals[key]),
    [atual, signals],
  );

  const recalcular = async () => {
    if (!atual) return;
    setOcupado("recalculo");
    try {
      mostrar(await recalcularOportunidade(atual.id, signals));
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : t("viral.erroPesquisa"));
    } finally {
      setOcupado(null);
    }
  };

  const gerarRoteiro = async () => {
    if (!atual) return;
    setOcupado("roteiro");
    try {
      const { brief } = await generateViralScript(atual.id);
      mostrar({ ...atual, brief });
      toast.success(t("viral.roteiroPronto"));
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : t("viral.erroRoteiro"));
    } finally {
      setOcupado(null);
    }
  };

  const levarIdeia = (ideia: ViralOpportunityRecord["analysis"]["ideas"][number]) => {
    if (!atual) return;
    const { input } = atual;
    const texto = [
      `${t("viral.campo.tema")}: ${input.topic}`,
      `${t("viral.campo.nicho")}: ${input.niche} | ${t("viral.campo.pais")}: ${input.country} | ${t("viral.campo.plataforma")}: ${input.platform}`,
      `Hook: ${ideia.hook}`,
      `${t("viral.angulo")}: ${ideia.angle}`,
      ideia.outline.length ? `${t("viral.estrutura")}: ${ideia.outline.join(" → ")}` : "",
      ideia.cta ? `CTA: ${ideia.cta}` : "",
      t("viral.avisoOriginal"),
    ].filter(Boolean).join("\n");
    navigate("/estudio", { state: { scrapedTitle: ideia.title, scrapedContent: texto } });
  };

  const levarRoteiro = () => {
    const brief = atual?.brief;
    if (!atual || !brief) return;
    const texto = [
      `${t("viral.campo.tema")}: ${atual.input.topic}`,
      `Hook: ${brief.hook}`,
      `${t("viral.problema")}: ${brief.problem}`,
      `${t("viral.promessa")}: ${brief.promise}`,
      `${t("viral.desenvolvimento")}: ${brief.development.join(" → ")}`,
      `${t("viral.prova")}: ${brief.proof}`,
      `CTA: ${brief.cta}`,
      "",
      `${t("viral.roteiro")}:\n${brief.script}`,
      "",
      t("viral.avisoOriginal"),
    ].join("\n");
    navigate("/estudio", { state: { scrapedTitle: brief.title, scrapedContent: texto } });
  };

  const faixa = atual ? FAIXA[atual.analysis.band] ?? FAIXA.baixa : null;
  const cartao = "rounded-2xl border border-[var(--border-subtle)] p-6";
  const fundo = { background: "var(--bg-elevated)" };

  return (
    <main className="max-w-6xl mx-auto p-4 md:p-8 space-y-6">
      <section className={`${cartao} md:p-8`} style={fundo}>
        <div className="flex gap-3 items-start">
          <div className="p-2 rounded-xl" style={{ background: "var(--accent-glow)" }}>
            <Sparkles className="w-6 h-6 text-[var(--accent-primary)]" />
          </div>
          <div>
            <p className="text-sm text-[var(--accent-primary)] font-semibold">{t("viral.selo")}</p>
            <h1 className="text-2xl md:text-3xl font-bold mt-1">{t("viral.titulo")}</h1>
            <p className="text-[var(--text-secondary)] mt-2 max-w-3xl">{t("viral.subtitulo")}</p>
          </div>
        </div>
      </section>

      <div className="grid lg:grid-cols-[1.05fr_.95fr] gap-6">
        <form onSubmit={(e) => { e.preventDefault(); void pesquisar(); }} className={`${cartao} space-y-5`} style={fundo}>
          <div>
            <h2 className="font-semibold text-lg">{t("viral.avaliarTitulo")}</h2>
            <p className="text-sm text-[var(--text-secondary)] mt-1">{t("viral.avaliarTexto")}</p>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 space-y-2">
              <Label htmlFor="topic">{t("viral.campo.tema")}</Label>
              <Input id="topic" required minLength={3} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={t("viral.campo.temaExemplo")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="niche">{t("viral.campo.nicho")}</Label>
              <Input id="niche" required value={niche} onChange={(e) => setNiche(e.target.value)} placeholder={t("viral.campo.nichoExemplo")} />
            </div>
            <div className="space-y-2">
              <Label>{t("viral.campo.plataforma")}</Label>
              <Select value={platform} onValueChange={setPlatform}>
                <SelectTrigger aria-label={t("viral.campo.plataforma")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PLATAFORMAS_VIRAIS.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("viral.campo.pais")}</Label>
              <Select value={paisEscolhido} onValueChange={trocarPais}>
                <SelectTrigger aria-label={t("viral.campo.pais")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAISES_VIRAIS.map((p) => <SelectItem key={p.nome} value={p.nome}>{p.nome}</SelectItem>)}
                  <SelectItem value={OUTRO_PAIS}>{t("viral.campo.outroPais")}</SelectItem>
                </SelectContent>
              </Select>
              {paisEscolhido === OUTRO_PAIS && (
                <Input value={paisLivre} onChange={(e) => setPaisLivre(e.target.value)} placeholder={t("viral.campo.qualPais")} aria-label={t("viral.campo.qualPais")} />
              )}
            </div>
            <div className="space-y-2">
              <Label>{t("viral.campo.idioma")}</Label>
              <Select value={idioma} onValueChange={(v) => setIdioma(v as IdiomaDoRoteiro)}>
                <SelectTrigger aria-label={t("viral.campo.idioma")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {IDIOMAS_DO_ROTEIRO.map((i) => <SelectItem key={i.id} value={i.id}>{i.nome}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2 space-y-2">
              <Label htmlFor="sources">{t("viral.campo.fontes")}</Label>
              <Input id="sources" value={sourceUrls} onChange={(e) => setSourceUrls(e.target.value)} placeholder="https://... , https://..." />
              <p className="text-xs text-[var(--text-muted)]">{t("viral.campo.fontesDica")}</p>
            </div>
          </div>

          <Button type="submit" className="w-full" disabled={!!ocupado}>
            {ocupado === "pesquisa" ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Search className="w-4 h-4 mr-2" />}
            {ocupado === "pesquisa" ? t("viral.pesquisando") : t("viral.pesquisar")}
          </Button>
          <p className="text-xs text-[var(--text-muted)] -mt-2">{t("viral.custoPesquisa")}</p>

          <div className="border-t border-[var(--border-subtle)] pt-4 space-y-4">
            <button type="button" className="text-sm font-medium text-[var(--accent-primary)]" onClick={() => setMostrarNotas((v) => !v)}>
              {mostrarNotas ? t("viral.esconderNotas") : t("viral.mostrarNotas")}
            </button>
            {(mostrarNotas || notasMudaram) && (
              <div className="space-y-4">
                {SINAIS.map(({ key, rotulo, dica }) => (
                  <div key={key} className="space-y-1">
                    <div className="flex justify-between gap-3 text-sm">
                      <span className="font-medium">{t(rotulo)}</span>
                      <span className="text-[var(--accent-primary)]">{signals[key]}</span>
                    </div>
                    <input
                      className="w-full accent-[var(--accent-primary)]"
                      type="range"
                      min="0"
                      max="100"
                      value={signals[key]}
                      onChange={(e) => setSignals((s) => ({ ...s, [key]: Number(e.target.value) }))}
                      aria-label={t(rotulo)}
                    />
                    <p className="text-xs text-[var(--text-muted)]">{t(dica)}</p>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  {atual && notasMudaram && (
                    <Button type="button" variant="outline" onClick={recalcular} disabled={!!ocupado}>
                      {ocupado === "recalculo" ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <RefreshCw className="w-4 h-4 mr-2" />}
                      {t("viral.recalcular")}
                    </Button>
                  )}
                  <Button type="button" variant="outline" onClick={avaliar} disabled={!!ocupado}>
                    {ocupado === "manual" ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <BarChart3 className="w-4 h-4 mr-2" />}
                    {t("viral.avaliarManual")}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </form>

        <section className={cartao} style={fundo}>
          {!atual || !faixa ? (
            <div className="h-full min-h-72 flex flex-col items-center justify-center text-center text-[var(--text-secondary)]">
              <Lightbulb className="w-10 h-10 mb-3 text-[var(--accent-primary)]" />
              <p className="font-medium text-[var(--text-primary)]">{t("viral.vazioTitulo")}</p>
              <p className="text-sm mt-1 max-w-sm">{t("viral.vazioTexto")}</p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-sm text-[var(--text-secondary)]">{t("viral.nota")}</p>
                  <p className={`text-5xl font-bold ${faixa.cor}`}>{atual.analysis.score}</p>
                </div>
                <div className="text-right text-sm">
                  <p className="font-semibold">{t(faixa.rotulo)}</p>
                  <p className="text-[var(--text-secondary)]">{t("viral.confianca", { n: atual.analysis.confidence })}</p>
                  <p className="text-xs text-[var(--text-muted)]">{atual.source === "pesquisa" ? t("viral.origemPesquisa") : t("viral.origemManual")}</p>
                </div>
              </div>
              <p className="text-sm text-[var(--text-secondary)]">{t(faixa.recomendacao)}</p>

              {atual.pesquisa && <p className="text-sm rounded-lg p-3 bg-[var(--bg-base)]">{atual.pesquisa.resumo}</p>}

              <div className="space-y-2">
                {atual.analysis.factors.map((fator, i) => {
                  const porque = atual.pesquisa?.porque[CHAVE_DO_FATOR[i]];
                  return (
                    <div key={i} className="text-sm">
                      <div className="flex justify-between">
                        <span>{t(FATORES[i] ?? "viral.fator.espaco")}</span>
                        <span className="text-[var(--text-secondary)]">{fator.value}/100 · {Math.round(fator.weight * 100)}%</span>
                      </div>
                      {porque && <p className="text-xs text-[var(--text-muted)]">{porque}</p>}
                    </div>
                  );
                })}
              </div>

              {atual.pesquisa && atual.pesquisa.fontes.length > 0 && (
                <div className="border-t border-[var(--border-subtle)] pt-4 space-y-2">
                  <h2 className="font-semibold">{t("viral.fontesEncontradas")}</h2>
                  <ol className="space-y-1.5 text-sm list-decimal pl-5">
                    {atual.pesquisa.fontes.map((f) => (
                      <li key={f.url}>
                        <a href={f.url} target="_blank" rel="noreferrer" className="text-[var(--accent-primary)] hover:underline inline-flex items-center gap-1">
                          {f.titulo} <ExternalLink className="w-3 h-3" />
                        </a>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              <div className="border-t border-[var(--border-subtle)] pt-5 space-y-3">
                <h2 className="font-semibold">{t("viral.ideias")}</h2>
                {atual.analysis.ideas.map((ideia) => (
                  <article key={ideia.title} className="rounded-xl border border-[var(--border-subtle)] p-4 space-y-2">
                    <h3 className="font-semibold">{ideia.title}</h3>
                    <p className="text-sm text-[var(--text-secondary)]">“{ideia.hook}”</p>
                    <p className="text-xs text-[var(--text-muted)]">{ideia.angle}</p>
                    <Button type="button" size="sm" variant="outline" onClick={() => levarIdeia(ideia)}>
                      {t("viral.levarAoStudio")} <ArrowRight className="w-3.5 h-3.5 ml-1" />
                    </Button>
                  </article>
                ))}
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-5 space-y-3">
                <div>
                  <h2 className="font-semibold">{t("viral.roteiroTitulo")}</h2>
                  <p className="text-sm text-[var(--text-secondary)] mt-1">{t("viral.roteiroTexto")}</p>
                </div>
                {!atual.brief && (
                  <Button type="button" onClick={gerarRoteiro} disabled={!!ocupado}>
                    {ocupado === "roteiro" ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <FileText className="w-4 h-4 mr-2" />}
                    {t("viral.gerarRoteiro")}
                  </Button>
                )}
                {atual.brief && (
                  <article className="rounded-xl border border-[var(--border-subtle)] p-4 space-y-3">
                    <div>
                      <h3 className="font-semibold">{atual.brief.title}</h3>
                      <p className="text-sm text-[var(--accent-primary)] mt-1">Hook: {atual.brief.hook}</p>
                    </div>
                    {([
                      ["viral.problema", atual.brief.problem],
                      ["viral.promessa", atual.brief.promise],
                      ["viral.desenvolvimento", atual.brief.development.join(" → ")],
                      ["viral.prova", atual.brief.proof],
                      ["CTA", atual.brief.cta],
                    ] as const).map(([rotulo, valor]) => (
                      <p key={rotulo} className="text-sm text-[var(--text-secondary)]">
                        <span className="font-medium text-[var(--text-primary)]">{rotulo === "CTA" ? "CTA" : t(rotulo)}:</span> {valor}
                      </p>
                    ))}
                    <pre className="text-sm whitespace-pre-wrap rounded-lg p-3 bg-[var(--bg-base)]">{atual.brief.script}</pre>
                    <p className="text-xs text-[var(--text-muted)]">{t("viral.cenas", { n: atual.brief.scenes.length })}</p>
                    <Button type="button" size="sm" variant="outline" onClick={levarRoteiro}>
                      {t("viral.revisarNoStudio")} <ArrowRight className="w-3.5 h-3.5 ml-1" />
                    </Button>
                  </article>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {history.length > 0 && (
        <section className={cartao} style={fundo}>
          <h2 className="font-semibold text-lg">{t("viral.historico")}</h2>
          <p className="text-sm text-[var(--text-secondary)] mt-1">{t("viral.historicoTexto")}</p>
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3 mt-4">
            {history.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTopic(item.input.topic);
                  setNiche(item.input.niche);
                  const conhecido = PAISES_VIRAIS.some((p) => p.nome === item.input.country);
                  setPaisEscolhido(conhecido ? item.input.country : OUTRO_PAIS);
                  setPaisLivre(conhecido ? "" : item.input.country);
                  setPlatform(item.input.platform);
                  setIdioma(item.idioma ?? idiomaDoPais(item.input.country));
                  setSourceUrls(item.sourceUrls.join(", "));
                  setSignals(item.input.signals);
                  setAtual(item);
                }}
                className="text-left rounded-xl border border-[var(--border-subtle)] p-4 hover:border-[var(--accent-primary)] transition"
              >
                <div className="flex justify-between gap-3">
                  <span className="font-medium line-clamp-1">{item.input.topic}</span>
                  <span className="text-[var(--accent-primary)] font-bold">{item.analysis.score}</span>
                </div>
                <p className="text-sm text-[var(--text-secondary)] mt-1">{item.input.platform} · {item.input.niche}</p>
                <p className="text-xs text-[var(--text-muted)] mt-2">
                  {new Date(item.createdAt).toLocaleDateString(idiomaDaTela)} · {item.source === "pesquisa" ? t("viral.origemPesquisa") : t("viral.origemManual")}
                  {item.brief ? ` · ${t("viral.comRoteiro")}` : ""}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
