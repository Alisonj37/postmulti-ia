// Passo MANUAL para o perfil pessoal do Facebook, na tela Publicar Direto
// e na Criar Post.
//
// O que este card faz, em ordem:
//   1. copia a legenda que já está no campo de conteúdo;
//   2. BAIXA cada mídia para o dispositivo — sem isso, o vídeo não vai
//      junto: abrir o Facebook só abre o feed, e o Facebook só anexa o
//      que já está na galeria/downloads do celular;
//   3. entrega a mídia ao compartilhamento do sistema (no celular, a
//      folha onde aparece o app do Facebook), quando o navegador permite;
//   4. abre o Facebook, onde a própria pessoa escolhe Feed, Reels ou
//      Story e anexa o arquivo baixado.
//
// O que ele NÃO faz, de propósito: não chama a API da Meta, não usa token
// e não publica sozinho. A API oficial só publica em Páginas; um botão
// "publicar no perfil" que prometesse automação estaria mentindo sobre o
// que acontece depois do clique — ou pior, tentando contornar a Meta com
// automação de navegador, o que pode bloquear a conta.
//
// "Já publiquei no perfil" é só um controle visual nesta tela: marca o
// passo como feito para não se perder no meio de várias contas. Ele não
// confirma nada no Facebook e some ao sair da página.

import { useState } from "react";
import { CheckCircle2, Copy, Download, ExternalLink, Facebook, Info, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useIdioma } from "@/contexts/IdiomaContext";
import {
  copyManualShareText,
  downloadManualShareMedia,
  manualShareHasContent,
  openFacebook,
  openLocalMedia,
  shareManualShareMedia,
  type ManualShareMedia,
} from "@/services/manualProfileShare";

interface ManualProfileShareProps {
  message: string;
  media: ManualShareMedia[];
  scheduledAt?: string;
}

export default function ManualProfileShare({ message, media, scheduledAt }: ManualProfileShareProps) {
  const { t } = useIdioma();
  const [copied, setCopied] = useState(false);
  const [opened, setOpened] = useState(false);
  const [done, setDone] = useState(false);

  const hasContent = manualShareHasContent(message, media);
  const hasText = message.trim().length > 0;
  const [downloaded, setDownloaded] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const handleCopy = async () => {
    const ok = await copyManualShareText(message);
    if (ok) {
      setCopied(true);
      toast.success(t("direto.perfilManualCopiado"));
    } else {
      toast.error(t("direto.perfilManualCopiarFalha"));
    }
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const results = await Promise.all(media.map((item, i) => downloadManualShareMedia(item, i)));
      if (results.every(Boolean)) {
        setDownloaded(true);
        toast.success(t("direto.perfilManualBaixado"));
      } else {
        toast.error(t("direto.perfilManualBaixarFalha"));
      }
    } finally {
      setDownloading(false);
    }
  };

  const handleShare = async () => {
    const result = await shareManualShareMedia(message, media);
    if (result === "shared") {
      toast.success(t("direto.perfilManualCompartilhado"));
    } else if (result === "unsupported") {
      toast.error(t("direto.perfilManualCompartilharNaoSuportado"));
    } else if (result !== "cancelled") {
      toast.error(t("direto.perfilManualCompartilharFalha"));
    }
  };

  const handleOpenFacebook = () => {
    openFacebook();
    setOpened(true);
    toast.success(t("direto.perfilManualAberto"));
  };

  return (
    <div className="glass rounded-xl p-5 space-y-4">
      <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
        <Facebook className="w-4 h-4 text-primary" /> {t("direto.perfilManual")}
      </h3>

      <p className="text-sm text-muted-foreground">{t("direto.perfilManualTexto")}</p>

      {scheduledAt && (
        <p className="text-[11px] text-amber-400 flex items-start gap-1">
          <Info className="w-3 h-3 mt-0.5 shrink-0" />
          <span>{t("direto.perfilManualAgendamentoAviso")}</span>
        </p>
      )}

      {!hasContent ? (
        <p className="text-sm text-muted-foreground">{t("direto.perfilManualVazio")}</p>
      ) : (
        <>
          <ol className="space-y-3 text-sm text-foreground">
            <li className="flex items-center gap-2 flex-wrap">
              <span className="text-muted-foreground">1.</span>
              <Button variant="outline" size="sm" className="gap-2" onClick={handleCopy} disabled={!hasText}>
                <Copy className="w-4 h-4" />
                {copied ? t("direto.perfilManualCopiado") : t("direto.perfilManualCopiar")}
              </Button>
              {!hasText && <span className="text-xs text-muted-foreground">{t("direto.perfilManualSemTexto")}</span>}
            </li>

            {media.length > 0 && (
              <li className="flex items-center gap-2 flex-wrap">
                <span className="text-muted-foreground">2.</span>
                <Button variant="outline" size="sm" className="gap-2" onClick={handleDownload} disabled={downloading}>
                  <Download className="w-4 h-4" />
                  {downloaded ? t("direto.perfilManualBaixado") : t("direto.perfilManualBaixarMidia")}
                </Button>
                {media.map((item, i) =>
                  // Arquivo local: nunca link para um blob antigo (morre e
                  // abre a página de erro). O botão cria o blob na hora.
                  item.file ? (
                    <button
                      key={`${item.file.name}-${i}`}
                      type="button"
                      onClick={() => openLocalMedia(item.file!)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border text-xs text-muted-foreground hover:border-primary/50"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      {t("direto.perfilManualAbrirMidia")} {media.length > 1 ? `${i + 1}` : ""}
                    </button>
                  ) : (
                    <a
                      key={`${item.url}-${i}`}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border text-xs text-muted-foreground hover:border-primary/50"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      {t("direto.perfilManualAbrirMidia")} {media.length > 1 ? `${i + 1}` : ""}
                    </a>
                  ),
                )}
              </li>
            )}

            {media.length > 0 && (
              <li className="flex items-center gap-2 flex-wrap">
                <span className="text-muted-foreground">3.</span>
                <Button variant="outline" size="sm" className="gap-2" onClick={handleShare}>
                  <Share2 className="w-4 h-4" />
                  {t("direto.perfilManualCompartilhar")}
                </Button>
                <span className="text-xs text-muted-foreground">{t("direto.perfilManualCompartilharTexto")}</span>
              </li>
            )}

            <li className="flex items-center gap-2 flex-wrap">
              <span className="text-muted-foreground">{media.length > 0 ? "4." : "2."}</span>
              <Button variant="outline" size="sm" className="gap-2" onClick={handleOpenFacebook}>
                <Facebook className="w-4 h-4" />
                {t("direto.perfilManualAbrirFacebook")}
              </Button>
              {opened && <span className="text-xs text-muted-foreground">{t("direto.perfilManualAberto")}</span>}
            </li>
          </ol>

          <Button
            variant={done ? "default" : "outline"}
            size="sm"
            className="gap-2"
            onClick={() => setDone(true)}
            disabled={done}
          >
            <CheckCircle2 className="w-4 h-4" />
            {done ? t("direto.perfilManualConcluido") : t("direto.perfilManualConcluir")}
          </Button>
        </>
      )}
    </div>
  );
}
