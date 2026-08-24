// "Meus links de afiliado" — o cadastro que faz o review dispensar colar URL.
//
// POR QUE ESTA TELA EXISTE:
//
// Escrever um review exigia ter a URL do produto em mãos: entrar na Amazon ou
// no Mercado Livre, achar o produto, copiar o link, voltar. Com a automação por
// MCP rodando sozinha em vários sites, não existe ninguém para fazer isso — o
// robô não abre painel de afiliado. Cadastrando aqui uma vez, pedir "review do
// Fone XYZ Pro" pelo nome já sai com o link certo.
//
// O Mercado Livre é o caso que obriga a existir cadastro: lá o link de afiliado
// não é montável a partir da URL do produto (ver cf-shared/affiliate.ts), então
// o link gerado na Central precisa ficar guardado em algum lugar.

import { useEffect, useState } from "react";
import { Plus, Trash2, ExternalLink, Loader2, Link2, AlertTriangle, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { apiFetch } from "@/lib/apiClient";
import { setApiKeyLocal } from "@/services/apiKeyService";
import { AMAZON_PANEL_URL, ML_PANEL_URL, extractMlMattParams, detectMarketplace } from "../../cf-shared/affiliate";
import type { AffiliateLink } from "../../cf-shared/affiliateCatalog";

const VAZIO = { name: "", productUrl: "", affiliateUrl: "", aliases: "", notes: "", imageUrl: "" };

export function AffiliateLinksPanel({ onChanged }: { onChanged?: (links: AffiliateLink[]) => void }) {
  const [links, setLinks] = useState<AffiliateLink[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [form, setForm] = useState(VAZIO);
  const [mlLink, setMlLink] = useState("");
  const [busca, setBusca] = useState("");

  const carregar = async () => {
    setCarregando(true);
    try {
      const res = await apiFetch("/api/affiliate-links");
      const data = await res.json();
      const lista: AffiliateLink[] = data.links || [];
      setLinks(lista);
      onChanged?.(lista);
    } catch {
      toast.error("Não consegui carregar seus links de afiliado");
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const salvar = async () => {
    setSalvando(true);
    try {
      const res = await apiFetch("/api/affiliate-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          productUrl: form.productUrl,
          affiliateUrl: form.affiliateUrl || undefined,
          aliases: form.aliases.split(",").map((a) => a.trim()).filter(Boolean),
          notes: form.notes || undefined,
          imageUrl: form.imageUrl || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
      setForm(VAZIO);
      await carregar();
      toast.success("Produto cadastrado! Agora é só pedir o review pelo nome.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao salvar", { duration: 9000 });
    } finally {
      setSalvando(false);
    }
  };

  const remover = async (id: string) => {
    try {
      await apiFetch("/api/affiliate-links", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      await carregar();
    } catch {
      toast.error("Não consegui remover");
    }
  };

  // Os parâmetros do ML saem de um link REAL que o usuário gerou — digitar o
  // matt_tool de cabeça é como errar um número de conta.
  const extrairMl = async () => {
    const params = extractMlMattParams(mlLink);
    if (!params) {
      toast.error(
        "Não achei matt_word/matt_tool nesse link. Use o link longo gerado na Central (o encurtado /sec/ não carrega os parâmetros).",
        { duration: 12000 },
      );
      return;
    }
    const wordSynced = await setApiKeyLocal("ml_matt_word", params.mattWord);
    const toolSynced = await setApiKeyLocal("ml_matt_tool", params.mattTool);
    setMlLink("");
    if (wordSynced && toolSynced) {
      toast.success(`Parâmetros do ML guardados (${params.mattWord}). Para usá-los, ligue a montagem automática em Configurações.`);
    } else {
      toast.error("⚠️ Guardado só neste navegador — não sincronizou com o servidor. create_article ainda não vai enxergar estes parâmetros. Verifique sua conexão e tente de novo.", { duration: 14000 });
    }
  };

  const semLinkMl = links.filter((l) => l.marketplace === "mercadolivre" && !l.affiliateUrl);
  const filtrados = busca.trim()
    ? links.filter((l) => `${l.name} ${(l.aliases || []).join(" ")}`.toLowerCase().includes(busca.toLowerCase()))
    : links;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-muted-foreground flex-1 min-w-[240px]">
          Cadastre o produto uma vez e peça o review pelo nome — sem abrir a loja de novo. Vale para a tela e para a
          automação por MCP.
        </p>
        <a href={AMAZON_PANEL_URL} target="_blank" rel="noreferrer">
          <Button variant="outline" size="sm" className="gap-1.5 text-xs">
            <ExternalLink className="w-3.5 h-3.5" /> Associados Amazon
          </Button>
        </a>
        <a href={ML_PANEL_URL} target="_blank" rel="noreferrer">
          <Button variant="outline" size="sm" className="gap-1.5 text-xs">
            <ExternalLink className="w-3.5 h-3.5" /> Central do Mercado Livre
          </Button>
        </a>
      </div>

      {semLinkMl.length > 0 && (
        <div className="rounded-lg border border-amber-500/30 p-3 flex gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-300">
            {semLinkMl.length} produto(s) do Mercado Livre sem link de afiliado ({semLinkMl.map((l) => l.name).join(", ")}
            ). O review desses sai <strong>sem rastrear comissão</strong> — gere o link na Central e edite o cadastro.
          </p>
        </div>
      )}

      {/* ── Cadastro */}
      <div className="rounded-lg border border-border p-3 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label className="text-xs">Nome do produto *</Label>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Fone Bluetooth XYZ Pro"
              className="text-sm bg-accent/20 border-border"
            />
          </div>
          <div>
            <Label className="text-xs">Outros nomes (separados por vírgula)</Label>
            <Input
              value={form.aliases}
              onChange={(e) => setForm({ ...form, aliases: e.target.value })}
              placeholder="fone da xyz, xyz pro"
              className="text-sm bg-accent/20 border-border"
            />
          </div>
        </div>

        <div>
          <Label className="text-xs">URL do produto na loja *</Label>
          <Input
            value={form.productUrl}
            onChange={(e) => setForm({ ...form, productUrl: e.target.value })}
            placeholder="https://www.amazon.com.br/dp/..."
            className="text-sm bg-accent/20 border-border"
          />
        </div>

        {detectMarketplace(form.productUrl) === "mercadolivre" && (
          <div>
            <Label className="text-xs">Link de afiliado da Central *</Label>
            <Input
              value={form.affiliateUrl}
              onChange={(e) => setForm({ ...form, affiliateUrl: e.target.value })}
              placeholder="https://mercadolivre.com/sec/..."
              className="text-sm bg-accent/20 border-border"
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              No Mercado Livre o link de afiliado <strong>não é montável</strong> a partir da URL do produto — sem este
              campo, o review sai sem comissão.
            </p>
          </div>
        )}

        <div>
          <Label className="text-xs">Foto do produto (opcional)</Label>
          <Input
            value={form.imageUrl}
            onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
            placeholder="https://... (na Amazon, copie pelo SiteStripe)"
            className="text-sm bg-accent/20 border-border"
          />
          <p className="text-[11px] text-muted-foreground mt-1">
            Aparece no card do topo do review. Na Amazon, use a imagem do <strong>SiteStripe</strong> — é o canal
            oficial que o contrato de Associados exige. Foto pega de outro lugar é risco para a sua conta.
          </p>
        </div>

        <div>
          <Label className="text-xs">Ficha do produto (vira fato no texto)</Label>
          <Textarea
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Bluetooth 5.3, 30h de bateria, cancelamento ativo..."
            className="min-h-[70px] text-sm bg-accent/20 border-border"
          />
        </div>

        <Button onClick={salvar} disabled={salvando || !form.name.trim() || !form.productUrl.trim()} className="gap-2">
          {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          Cadastrar produto
        </Button>
      </div>

      {/* ── Parâmetros do ML, extraídos de um link real */}
      <div className="rounded-lg border border-border p-3 space-y-2">
        <Label className="text-xs flex items-center gap-1.5">
          <Link2 className="w-3.5 h-3.5" /> Ler meus parâmetros do Mercado Livre
        </Label>
        <div className="flex gap-2">
          <Input
            value={mlLink}
            onChange={(e) => setMlLink(e.target.value)}
            placeholder="cole aqui um link longo que você gerou na Central"
            className="text-sm bg-accent/20 border-border"
          />
          <Button onClick={extrairMl} disabled={!mlLink.trim()} variant="outline" className="shrink-0">
            Extrair
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Guarda o seu <code>matt_word</code> e <code>matt_tool</code> sem você digitar. Eles só são usados se você ligar
          a montagem automática em Configurações — que <strong>não é o caminho documentado</strong> pelo programa do ML,
          então confira o primeiro clique no relatório do painel antes de publicar em série.
        </p>
      </div>

      {/* ── Cadastrados */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder={`Filtrar ${links.length} produto(s) cadastrado(s)`}
            className="text-sm bg-accent/20 border-border h-8"
          />
        </div>

        {carregando ? (
          <p className="text-xs text-muted-foreground py-3 text-center">Carregando...</p>
        ) : filtrados.length === 0 ? (
          <p className="text-xs text-muted-foreground py-3 text-center">
            {links.length === 0 ? "Nenhum produto cadastrado ainda." : "Nenhum produto com esse nome."}
          </p>
        ) : (
          filtrados.map((l) => (
            <div key={l.id} className="flex items-center gap-2 rounded-lg border border-border p-2">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-foreground truncate">{l.name}</p>
                <p className="text-[10px] text-muted-foreground truncate">
                  {l.marketplace === "amazon" ? "Amazon" : l.marketplace === "mercadolivre" ? "Mercado Livre" : "Outra loja"}
                  {l.marketplace === "mercadolivre" && !l.affiliateUrl ? " · sem link de afiliado" : ""}
                  {l.aliases?.length ? ` · ${l.aliases.join(", ")}` : ""}
                </p>
              </div>
              <a href={l.affiliateUrl || l.productUrl} target="_blank" rel="noreferrer" className="shrink-0">
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                  <ExternalLink className="w-3.5 h-3.5" />
                </Button>
              </a>
              <Button variant="ghost" size="sm" onClick={() => remover(l.id)} className="h-7 w-7 p-0 shrink-0">
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
