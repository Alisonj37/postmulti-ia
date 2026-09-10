// Robô de Criativos: a foto do produto vira anúncio.
//
// O caminho inteiro, e cada passo reusa o que o aplicativo já tinha:
//
//   1. a pessoa envia a foto          → uploadMedia (Cloudinary), o mesmo de sempre
//   2. o modelo OLHA a foto           → /api/analisar-produto (a única peça nova)
//   3. o modelo escreve os anúncios   → generateRaw, com o modelo que a pessoa escolheu
//   4. o modelo gera as imagens       → generateAIImage COM a foto de referência
//   5. vai para a Biblioteca          → saveMedia, o mesmo de todo o resto
//
// A engenharia de prompt está em cf-shared/criativos.ts, testada lá.

import { useState } from "react";
import { Link } from "react-router-dom";
import { ImagePlus, Loader2, Sparkles, Upload, Save, Film } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CabecalhoDaPagina } from "@/components/CascaDaPagina";
import { useIdioma } from "@/contexts/IdiomaContext";
import { apiFetch } from "@/lib/apiClient";
import { uploadMedia } from "@/services/cloudinaryService";
import { generateRaw } from "@/services/aiService";
import { generateAIImage, type ImageAspectRatio } from "@/services/kieai";
import { saveMedia } from "@/services/mediaLibraryService";
import { caminhoParaAnimar } from "@/lib/estudioDeVideo";
import { getApiKey } from "@/services/apiKeyService";
import ModelSelector from "@/components/ModelSelector";
import {
  ESTILOS_DE_CRIATIVO,
  MODELOS_COM_REFERENCIA,
  MAXIMO_DE_IMAGENS,
  lerAnaliseDoProduto,
  lerPromptsGerados,
  oQueFalta,
  promptDosCriativos,
  quantidadeValida,
} from "../../cf-shared/criativos";
import type { ChaveDeTexto } from "@/lib/i18n";

const FORMATOS: ImageAspectRatio[] = ["1:1", "4:5", "9:16", "16:9"];

export default function Criativos() {
  const { t } = useIdioma();
  const [fotoUrl, setFotoUrl] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [detalhe, setDetalhe] = useState("");
  const [estilo, setEstilo] = useState("auto");
  const [formato, setFormato] = useState<ImageAspectRatio>("1:1");
  const [quantidade, setQuantidade] = useState(3);
  const [instrucao, setInstrucao] = useState("");
  // Os dois modelos, escolhidos por quem paga a conta. Antes estavam cravados:
  // o de texto caía no primeiro da lista (OpenRouter Auto) e o de imagem era
  // sempre Nano Banana — nenhum dos dois era decisão de ninguém.
  const [modeloTexto, setModeloTexto] = useState("");
  const [modeloImagem, setModeloImagem] = useState<string>(MODELOS_COM_REFERENCIA[0].id);
  const [passo, setPasso] = useState("");
  const [gerando, setGerando] = useState(false);
  const [imagens, setImagens] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);

  const enviarFoto = async (arquivo: File) => {
    setEnviando(true);
    try {
      const { originalUrl } = await uploadMedia(arquivo);
      setFotoUrl(originalUrl);
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : t("comum.erroEnviarMidia"), { duration: 10000 });
    } finally {
      setEnviando(false);
    }
  };

  const gerar = async () => {
    // A chave da OpenAI é conferida ANTES de qualquer chamada: descobrir que
    // ela falta depois de subir a foto e esperar é o pior momento possível.
    const falta = oQueFalta({ fotoUrl, chaveOpenai: Boolean(await getApiKey("openai")) });
    if (falta) {
      toast.error(t(falta as ChaveDeTexto), { duration: 10000 });
      return;
    }

    setGerando(true);
    setImagens([]);
    try {
      // 1. O modelo olha a foto.
      setPasso(t("criativos.analisando"));
      const resposta = await apiFetch("/api/analisar-produto", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fotoUrl, detalhe }),
      });
      const dados = await resposta.json().catch(() => ({}));
      if (!resposta.ok) throw new Error(dados.error || t("criativos.erroAnalise"));
      const analise = lerAnaliseDoProduto(dados.analise || "");

      // 2. O modelo escreve os anúncios.
      setPasso(t("criativos.escrevendo"));
      const quantos = quantidadeValida(quantidade);
      const bruto = await generateRaw(
        promptDosCriativos({
          detalheDoProduto: detalhe,
          analise,
          formato,
          quantidade: quantos,
          estilo,
          instrucaoPropria: instrucao,
        }),
        modeloTexto,
        2000,
      );
      const prompts = lerPromptsGerados(bruto.content, quantos);
      if (prompts.length === 0) throw new Error(t("criativos.semPrompts"));

      // 3. Nano Banana gera cada imagem, COM a foto do produto como referência
      //    — é isso que faz o anúncio mostrar o produto da pessoa, e não um
      //    produto genérico parecido.
      const saiu: string[] = [];
      for (let i = 0; i < prompts.length; i++) {
        setPasso(t("criativos.gerandoN", { atual: i + 1, total: prompts.length }));
        try {
          const url = await generateAIImage({
            prompt: prompts[i].prompt,
            model: modeloImagem,
            aspectRatio: formato,
            inputImage: fotoUrl,
          });
          saiu.push(url);
          // Mostra assim que sai, em vez de esperar todas: numa geração de seis
          // imagens, ver a primeira em trinta segundos muda a espera.
          setImagens([...saiu]);
        } catch (erro) {
          // Uma imagem que falha não derruba as outras — mas precisa aparecer,
          // e não sumir em silêncio.
          toast.warning(
            t("criativos.erroImagem", { n: i + 1, motivo: erro instanceof Error ? erro.message : "?" }),
            { duration: 9000 },
          );
        }
      }

      if (saiu.length === 0) throw new Error(t("criativos.nenhumaSaiu"));
      toast.success(t("criativos.pronto", { quantas: saiu.length }));
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : t("criativos.erroAnalise"), { duration: 12000 });
    } finally {
      setGerando(false);
      setPasso("");
    }
  };

  const salvar = async () => {
    setSalvando(true);
    try {
      await saveMedia(imagens.map((url) => ({ url, type: "image" as const, title: detalhe.slice(0, 60) || "Criativo" })));
      toast.success(t("criativos.salvos"));
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : t("criativos.erroSalvar"), { duration: 9000 });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-5xl">
      <CabecalhoDaPagina titulo={t("criativos.titulo")} subtitulo={t("criativos.subtitulo")} Icone={ImagePlus} />

      <div className="glass rounded-xl p-5 space-y-4">
        <p className="text-xs text-muted-foreground">{t("criativos.comoFunciona")}</p>

        <div>
          <Label className="text-xs mb-1 block">{t("criativos.foto")}</Label>
          {fotoUrl ? (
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
                className="text-sm bg-accent/20 border-border max-w-md"
              />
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
        <p className="text-[11px] text-muted-foreground">{t("criativos.custoAviso")}</p>

        <Button onClick={gerar} disabled={gerando || enviando} className="w-full gap-2">
          {gerando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          {gerando ? passo || t("criativos.analisando") : t("criativos.gerar")}
        </Button>
      </div>

      {imagens.length > 0 && (
        <div className="glass rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-lg font-semibold text-foreground">{t("criativos.resultado")}</h3>
            <Button variant="outline" size="sm" className="gap-2" onClick={salvar} disabled={salvando}>
              {salvando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              {t("criativos.salvarBiblioteca")}
            </Button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {imagens.map((url) => (
              <div key={url} className="space-y-1.5">
                <a href={url} target="_blank" rel="noreferrer" title={t("criativos.abrir")}>
                  <img src={url} alt="" className="w-full rounded-lg border border-border" />
                </a>
                {/* O vídeo é gerado no Estúdio, não aqui: lá já existem o
                    modelo, a duração, a proporção e o aviso de custo. Este
                    botão é o caminho até lá, com a imagem já dentro. */}
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="w-full gap-1.5 h-8 text-xs"
                  title={t("criativos.animarDica")}
                >
                  <Link to={caminhoParaAnimar(url)}>
                    <Film className="w-3.5 h-3.5" />
                    {t("criativos.animar")}
                  </Link>
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
