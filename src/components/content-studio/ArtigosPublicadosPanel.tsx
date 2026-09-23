import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarRange, Copy, ExternalLink, FileText, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/apiClient";
import type { ArtigoDaLista } from "../../../cf-shared/artigosPublicados";

const ORIGEM: Record<string, string> = {
  "content-studio": "Content Studio",
  mcp: "MCP / rotina",
  site: "direto do site",
};

/**
 * Todo artigo publicado — pela tela, pelo MCP (as rotinas diárias) ou direto
 * no WordPress — num lugar só, com o link à mão para virar post nas redes.
 */
export function ArtigosPublicadosPanel() {
  const [artigos, setArtigos] = useState<ArtigoDaLista[]>([]);
  const [carregando, setCarregando] = useState(true);

  const carregar = async () => {
    setCarregando(true);
    try {
      const r = await apiFetch("/api/wp-history?limit=100");
      const d = (await r.json().catch(() => ({}))) as { articles?: ArtigoDaLista[] };
      setArtigos(d.articles || []);
    } catch {
      setArtigos([]);
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    void carregar();
  }, []);

  const copiar = async (texto: string, oque: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      toast.success(`${oque} copiado.`);
    } catch {
      toast.error("Não consegui copiar — segure o link para copiar manualmente.");
    }
  };

  return (
    <div className="glass rounded-xl p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <FileText className="w-4 h-4 text-primary" /> Artigos publicados
        </h3>
        <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => void carregar()} disabled={carregando}>
          <RefreshCw className={`w-3.5 h-3.5 ${carregando ? "animate-spin" : ""}`} /> Atualizar
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Tudo o que foi publicado nos seus sites — pelo Content Studio, pelo MCP ou pelas rotinas diárias. Copie o
        link ou leve o artigo direto para a Agenda da Semana virar posts com imagem.
      </p>

      {carregando && artigos.length === 0 ? (
        <p className="text-xs text-muted-foreground flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Buscando os artigos nos sites...
        </p>
      ) : artigos.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nenhum artigo encontrado nos sites deste perfil.</p>
      ) : (
        <div className="space-y-2 max-h-[32rem] overflow-y-auto">
          {artigos.map((a) => (
            <div key={a.id} className="rounded-lg border border-border p-3 space-y-1.5">
              <p className="text-sm font-medium text-foreground leading-snug">{a.title}</p>
              <p className="text-[11px] text-muted-foreground">
                {[a.siteLabel, a.createdAt ? new Date(a.createdAt).toLocaleDateString("pt-BR") : "", ORIGEM[a.origem || ""] || ""]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {a.excerpt && <p className="text-xs text-muted-foreground line-clamp-2">{a.excerpt}</p>}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" asChild>
                  <a href={a.url} target="_blank" rel="noreferrer">
                    <ExternalLink className="w-3 h-3" /> Abrir
                  </a>
                </Button>
                <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={() => void copiar(a.url, "Link")}>
                  <Copy className="w-3 h-3" /> Copiar link
                </Button>
                {a.excerpt && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 text-xs"
                    onClick={() => void copiar(`${a.title}\n\n${a.excerpt}\n\n${a.url}`, "Resumo")}
                  >
                    <Copy className="w-3 h-3" /> Copiar resumo
                  </Button>
                )}
                <Button size="sm" className="h-7 gap-1 text-xs" asChild>
                  <Link to={`/agenda?artigo=${encodeURIComponent(a.url)}`}>
                    <CalendarRange className="w-3 h-3" /> Divulgar na Agenda
                  </Link>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
