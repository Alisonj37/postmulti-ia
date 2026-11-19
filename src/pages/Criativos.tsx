// Robô de Criativos: a foto do produto vira anúncio.
//
// O caminho inteiro:
//
//   1. a pessoa envia a foto          → bucket do app, em partes (Cloudinary só de reserva)
//   2. o servidor olha a foto, escreve os anúncios e CRIA as tarefas no Kie.ai
//                                      → /api/criativos, que volta em segundos
//   3. a tela acompanha               → /api/criativos-status, a cada 5 segundos
//   4. cada imagem pronta é guardada no bucket e entra sozinha na Biblioteca
//
// Antes a tela fazia os passos 2 a 4 no navegador, uma imagem de cada vez.
// Fechar a aba no meio deixava o Kie.ai cobrando imagens que ninguém via, e
// os links expiravam se a pessoa não lembrasse de clicar em "Salvar". Agora a
// geração continua no servidor, e voltar à página retoma o acompanhamento.
//
// A engenharia de prompt está em cf-shared/criativos.ts; o caminho do pedido,
// o mesmo do assistente, em cf-shared/criativosServico.ts.

import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ImagePlus, Loader2, Sparkles, Upload, Film, FolderOpen, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CabecalhoDaPagina } from "@/components/CascaDaPagina";
import { useIdioma } from "@/contexts/IdiomaContext";
import { uploadMedia as enviarParaCloudinary } from "@/services/cloudinaryService";
import { enviarEmPartes, SemArmazenamentoDoApp } from "@/lib/envioEmPartes";
import { type ImageAspectRatio } from "@/services/kieai";
import { caminhoParaAnimar } from "@/lib/estudioDeVideo";
import { hasApiKey } from "@/services/apiKeyService";
import { AI_MODELS } from "@/services/aiService";
import ModelSelector from "@/components/ModelSelector";
import {
  consultarCriativos,
  historicoDeCriativos,
  pedirCriativos,
  type ResumoDoJob,
} from "@/services/criativosService";
import {
  ESTILOS_DE_CRIATIVO,
  MODELOS_COM_REFERENCIA,
  MAXIMO_DE_IMAGENS,
  fotoAceitavel,
  oQueFalta,
  quantidadeValida,
} from "../../cf-shared/criativos";
import type { ChaveDeTexto } from "@/lib/i18n";
import AvisoDeCusto from "@/components/AvisoDeCusto";
import { useTetoGastoUsd } from "@/lib/custoControle";
import { estimarGasto, passaDoTeto, servicoPorModelo } from "../../cf-shared/custoEmDinheiro";

const FORMATOS: ImageAspectRatio[] = ["1:1", "4:5", "9:16", "16:9"];
/** De quanto em quanto tempo a tela pergunta pelas peças que ainda estão gerando. */
const INTERVALO_DA_CONSULTA_MS = 5000;

const ESTADOS: Record<ResumoDoJob["estado"], ChaveDeTexto> = {
  gerando: "criativos.estado.gerando",
  pronto: "criativos.estado.pronto",
  parcial: "criativos.estado.parcial",
  falhou: "criativos.estado.falhou",
};

/** Sobe a foto pelo bucket do app; sem ele, pelo Cloudinary, como antes. */
async function hospedarFoto(arquivo: File): Promise<string> {
  try {
    return await enviarEmPartes(arquivo);
  } catch (erro) {
    if (!(erro instanceof SemArmazenamentoDoApp)) throw erro;
    return (await enviarParaCloudinary(arquivo)).originalUrl;
  }
}

export default function Criativos() {
  const { t } = useIdioma();
  const [fotoUrl, setFotoUrl] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [detalhe, setDetalhe] = useState("");
  const [estilo, setEstilo] = useState("auto");
  const [formato, setFormato] = useState<ImageAspectRatio>("1:1");
  const [quantidade, setQuantidade] = useState(3);
  const [instrucao, setInstrucao] = useState("");
  // Os dois modelos, escolhidos por quem paga a conta. O de texto roda no
  // servidor agora, e cai no modelo barato de lá se o escolhido falhar.
  const [modeloTexto, setModeloTexto] = useState("");
  const [modeloImagem, setModeloImagem] = useState<string>(MODELOS_COM_REFERENCIA[0].id);
  const [pedindo, setPedindo] = useState(false);
  const [jobs, setJobs] = useState<ResumoDoJob[]>([]);
  const [aberto, setAberto] = useState<string | null>(null);
  const consultando = useRef(false);
  const tetoUsd = useTetoGastoUsd();
  const [autorizadoTeto, setAutorizadoTeto] = useState(false);

  const linkInvalido = fotoUrl.trim() !== "" && !fotoAceitavel(fotoUrl);
  const estimativa = estimarGasto([
    { servico: servicoPorModelo(modeloImagem), quantidade: quantidadeValida(quantidade) },
  ]);
  const bloqueadoPorTeto = passaDoTeto(estimativa, tetoUsd) && !autorizadoTeto;

  useEffect(() => {
    setAutorizadoTeto(false);
  }, [modeloImagem, quantidade]);

  const trocarJob = useCallback((novo: ResumoDoJob) => {
    setJobs((atuais) => {
      const sem = atuais.filter((j) => j.jobId !== novo.jobId);
      return [novo, ...sem].sort((a, b) => b.criadoEm - a.criadoEm);
    });
  }, []);

  // O histórico chega ao abrir a página. É ele que faz "sair e voltar" funcionar:
  // um pedido ainda gerando reaparece e volta a ser acompanhado.
  useEffect(() => {
    historicoDeCriativos()
      .then((lista) => {
        setJobs(lista);
        if (lista[0]) setAberto(lista[0].jobId);
      })
      .catch(() => {
        /* sem histórico, a página funciona igual */
      });
  }, []);

  const gerandoIds = jobs.filter((j) => j.estado === "gerando").map((j) => j.jobId).join(",");

  useEffect(() => {
    if (!gerandoIds) return;
    const ids = gerandoIds.split(",");
    const timer = setInterval(async () => {
      if (consultando.current) return;
      consultando.current = true;
      try {
        for (const id of ids) {
          try {
            trocarJob(await consultarCriativos(id));
          } catch {
            /* rede oscilou: a próxima volta tenta de novo */
          }
        }
      } finally {
        consultando.current = false;
      }
    }, INTERVALO_DA_CONSULTA_MS);
    return () => clearInterval(timer);
  }, [gerandoIds, trocarJob]);

  const enviarFoto = async (arquivo: File) => {
    setEnviando(true);
    try {
      setFotoUrl(await hospedarFoto(arquivo));
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : t("comum.erroEnviarMidia"), { duration: 10000 });
    } finally {
      setEnviando(false);
    }
  };

  const gerar = async () => {
    // As DUAS chaves são conferidas antes de qualquer gasto: descobrir que a
    // do Kie.ai falta depois de pagar a análise e os textos é o pior momento.
    const [chaveOpenai, chaveKie] = await Promise.all([hasApiKey("openai"), hasApiKey("kieai")]);
    const falta = oQueFalta({ fotoUrl, chaveOpenai, chaveKie });
    if (falta) {
      toast.error(t(falta as ChaveDeTexto), { duration: 10000 });
      return;
    }
    if (bloqueadoPorTeto) {
      toast.error(t("gasto.acimaDoTeto"));
      return;
    }

    setPedindo(true);
    try {
      const provedor = AI_MODELS.find((m) => m.id === modeloTexto)?.provider === "openrouter" ? "openrouter" : "openai";
      const job = await pedirCriativos({
        fotoUrl: fotoUrl.trim(),
        detalhe,
        estilo,
        formato,
        quantidade: quantidadeValida(quantidade),
        modeloImagem,
        modeloTexto,
        provedorTexto: provedor,
        instrucao,
      });
      trocarJob(job);
      setAberto(job.jobId);
      toast.success(t("criativos.naFila"), { duration: 8000 });
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : t("criativos.erroAnalise"), { duration: 12000 });
    } finally {
      setPedindo(false);
    }
  };

  const atual = jobs.find((j) => j.jobId === aberto) ?? null;
  const anteriores = jobs.filter((j) => j.jobId !== aberto);

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-5xl">
      <CabecalhoDaPagina titulo={t("criativos.titulo")} subtitulo={t("criativos.subtitulo")} Icone={ImagePlus} />

      <div className="glass rounded-xl p-5 space-y-4">
        <p className="text-xs text-muted-foreground">{t("criativos.comoFunciona")}</p>

        <div>
          <Label className="text-xs mb-1 block">{t("criativos.foto")}</Label>
          {fotoUrl && !linkInvalido ? (
            <div className="flex items-start gap-3">
              <img src={fotoUrl} alt="" className="h-32 rounded-lg border border-border object-contain bg-accent/20" />
              <Button variant="ghost" size="sm" onClick={() => setFotoUrl("")}>
                {t("comum.remover")}
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <label className="inline-flex">
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const arquivo = e.target.files?.[0];
                    if (arquivo) void enviarFoto(arquivo);
                  }}
                />
                <span className="btn-secondary inline-flex items-center gap-2 cursor-pointer text-sm px-3 py-2 rounded-lg border border-border">
                  {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  {enviando ? t("criativos.enviando") : t("criativos.enviarFoto")}
                </span>
              </label>
              <Input
                value={fotoUrl}
                onChange={(e) => setFotoUrl(e.target.value)}
                placeholder={t("criativos.ouColeUrl")}
                aria-invalid={linkInvalido}
                className="text-sm bg-accent/20 border-border max-w-md"
              />
              {linkInvalido && <p className="text-xs text-destructive">{t("criativos.fotoInvalida")}</p>}
            </div>
          )}
        </div>

        <div>
          <Label className="text-xs">{t("criativos.detalhe")}</Label>
          <Textarea
            value={detalhe}
            onChange={(e) => setDetalhe(e.target.value)}
            placeholder={t("criativos.detalhePlaceholder")}
            className="min-h-[70px] text-sm bg-accent/20 border-border"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <Label className="text-xs mb-1 block">{t("criativos.estilo")}</Label>
            <Select value={estilo} onValueChange={setEstilo}>
              <SelectTrigger className="bg-accent/20 border-border"><SelectValue /></SelectTrigger>
              <SelectContent>
                {ESTILOS_DE_CRIATIVO.map((e) => (
                  <SelectItem key={e.id} value={e.id}>{t(e.nome as ChaveDeTexto)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs mb-1 block">{t("criativos.formato")}</Label>
            <Select value={formato} onValueChange={(v) => setFormato(v as ImageAspectRatio)}>
              <SelectTrigger className="bg-accent/20 border-border"><SelectValue /></SelectTrigger>
              <SelectContent>
                {FORMATOS.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs mb-1 block">{t("criativos.quantidade")}</Label>
            <Input
              type="number"
              min={1}
              max={MAXIMO_DE_IMAGENS}
              value={quantidade}
              onChange={(e) => setQuantidade(quantidadeValida(e.target.value))}
              className="text-sm bg-accent/20 border-border"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label className="text-xs mb-1 block">{t("criativos.modeloTexto")}</Label>
            <ModelSelector value={modeloTexto} onChange={setModeloTexto} />
          </div>
          <div>
            <Label className="text-xs mb-1 block">{t("criativos.modeloImagem")}</Label>
            <Select value={modeloImagem} onValueChange={setModeloImagem}>
              <SelectTrigger className="bg-accent/20 border-border"><SelectValue /></SelectTrigger>
              <SelectContent>
                {MODELOS_COM_REFERENCIA.map((m) => (
                  <SelectItem key={m.id} value={m.id}>{m.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* Por que a lista é curta: só estes recebem a foto do produto. */}
            <p className="text-[11px] text-muted-foreground mt-1">{t("criativos.seedreamNota")}</p>
          </div>
        </div>

        <div>
          <Label className="text-xs">{t("criativos.instrucao")}</Label>
          <Input
            value={instrucao}
            onChange={(e) => setInstrucao(e.target.value)}
            placeholder={t("criativos.instrucaoPlaceholder")}
            className="text-sm bg-accent/20 border-border"
          />
        </div>

        {/* O custo é do cliente: dizer isso antes do botão, e não depois da
            fatura, é a diferença entre transparência e surpresa. */}
        <AvisoDeCusto
          estimativa={estimativa}
          tetoUsd={tetoUsd}
          autorizadoAcimaDoTeto={autorizadoTeto}
          onAutorizarChange={setAutorizadoTeto}
          rotulo={t("criativos.custoEstimado")}
        />
        <p className="text-[11px] text-muted-foreground">{t("criativos.custoAviso")}</p>

        <Button onClick={gerar} disabled={pedindo || enviando || linkInvalido || bloqueadoPorTeto} className="w-full gap-2">
          {pedindo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          {pedindo ? t("criativos.analisando") : t("criativos.gerar")}
        </Button>
      </div>

      {atual && <PedidoDeCriativos job={atual} />}

      {anteriores.length > 0 && (
        <div className="glass rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-foreground">{t("criativos.historico")}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {anteriores.map((j) => {
              const capa = j.pecas.find((p) => p.url)?.url || j.fotoUrl;
              const prontas = j.pecas.filter((p) => p.estado === "pronta").length;
              return (
                <button
                  key={j.jobId}
                  onClick={() => setAberto(j.jobId)}
                  className="flex items-center gap-3 rounded-lg border border-border p-2 text-left hover:bg-accent/30 transition"
                >
                  <img src={capa} alt="" className="w-12 h-12 rounded object-cover bg-accent/20 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm truncate">{j.detalhe || t("criativos.titulo")}</span>
                    <span className="block text-xs text-muted-foreground">
                      {t(ESTADOS[j.estado])} · {t("criativos.progresso", { prontas, total: j.pecas.length })}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function PedidoDeCriativos({ job }: { job: ResumoDoJob }) {
  const { t } = useIdioma();
  const prontas = job.pecas.filter((p) => p.estado === "pronta").length;
  return (
    <div className="glass rounded-xl p-5 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h3 className="text-lg font-semibold text-foreground">{t("criativos.resultado")}</h3>
          <p className="text-xs text-muted-foreground">
            {t(ESTADOS[job.estado])} · {t("criativos.progresso", { prontas, total: job.pecas.length })}
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="gap-2">
          <Link to="/biblioteca">
            <FolderOpen className="w-3.5 h-3.5" />
            {t("criativos.abrirBiblioteca")}
          </Link>
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("criativos.salvasAuto")}</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {job.pecas.map((peca, i) => (
          <div key={`${job.jobId}-${i}`} className="space-y-1.5">
            {peca.estado === "pronta" && peca.url ? (
              <>
                <a href={peca.url} target="_blank" rel="noreferrer" title={t("criativos.abrir")}>
                  <img src={peca.url} alt={peca.descricao || ""} className="w-full rounded-lg border border-border" />
                </a>
                {peca.descricao && <p className="text-[11px] text-muted-foreground line-clamp-2">{peca.descricao}</p>}
                {/* O vídeo é gerado no Estúdio, não aqui: lá já existem o
                    modelo, a duração, a proporção e o aviso de custo. */}
                <Button asChild variant="outline" size="sm" className="w-full gap-1.5 h-8 text-xs" title={t("criativos.animarDica")}>
                  <Link to={caminhoParaAnimar(peca.url)}>
                    <Film className="w-3.5 h-3.5" />
                    {t("criativos.animar")}
                  </Link>
                </Button>
              </>
            ) : peca.estado === "gerando" ? (
              <div className="aspect-square rounded-lg border border-dashed border-border flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="w-5 h-5 animate-spin" />
                {t("criativos.pecaGerando")}
              </div>
            ) : (
              <div className="aspect-square rounded-lg border border-destructive/40 p-3 flex flex-col items-center justify-center gap-2 text-xs text-destructive text-center">
                <AlertCircle className="w-5 h-5" />
                {t("criativos.pecaFalhou", { motivo: peca.erro || "?" })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
