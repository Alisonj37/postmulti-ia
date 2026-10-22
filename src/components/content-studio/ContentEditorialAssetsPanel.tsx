import { useCallback, useEffect, useState } from "react";
import { BookOpenCheck, Loader2, Save, Sparkles, Trash2, UserRoundCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch } from "@/lib/apiClient";
import type { WordPressSite } from "@/services/wordpressService";
import type {
  ArticleTemplate,
  EditorialAuthorProfile,
  EditorialTitle,
} from "../../../cf-shared/editorialAssets";

type Props = {
  sites: WordPressSite[];
  onUseTitle: (title: EditorialTitle) => void;
  onUseTemplate: (template: ArticleTemplate | null) => void;
  onAuthorChange: (author: EditorialAuthorProfile | null) => void;
};

async function dataOf(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "A operação editorial falhou.");
  return data;
}

export function ContentEditorialAssetsPanel({ sites, onUseTitle, onUseTemplate, onAuthorChange }: Props) {
  const [section, setSection] = useState<"titles" | "templates" | "author">("titles");
  const [titles, setTitles] = useState<EditorialTitle[]>([]);
  const [templates, setTemplates] = useState<ArticleTemplate[]>([]);
  const [siteId, setSiteId] = useState("");
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState("20");
  const [templateName, setTemplateName] = useState("");
  const [templateSections, setTemplateSections] = useState(
    "Introdução | Apresente o problema e a promessa sem enrolação\nO que é {{keyword}} | Defina com resposta direta e exemplos\nComo aplicar {{keyword}} | Mostre passos práticos\nPerguntas frequentes | Responda dúvidas específicas\nConclusão | Recapitule e indique a próxima ação",
  );
  const [author, setAuthor] = useState<EditorialAuthorProfile>({
    name: "", expertise: "", credentials: "", linkedinUrl: "", bio: "", disclosure: "", updatedAt: "",
  });
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!siteId && sites[0]?.id) setSiteId(sites[0].id);
  }, [siteId, sites]);

  const load = useCallback(async () => {
    const response = await apiFetch("/api/content-editorial-assets");
    const data = await dataOf(response);
    setTitles(data.titles || []);
    setTemplates(data.templates || []);
    if (data.author) {
      setAuthor(data.author);
      onAuthorChange(data.author);
    }
  }, [onAuthorChange]);

  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  const call = async (action: string, body: Record<string, unknown> = {}) => {
    const response = await apiFetch("/api/content-editorial-assets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...body }),
    });
    return dataOf(response);
  };

  const generateTitles = async () => {
    if (!topic.trim()) return toast.error("Informe o tema dos títulos.");
    setBusy("titles");
    try {
      const data = await call("generate_titles", {
        topic, count: Number(count), siteId, antiCannibalization: true,
        titleType: "misto", intent: ["informacional", "comparativa", "tutorial"],
      });
      setTitles((current) => [...(data.titles || []).reverse(), ...current]);
      toast.success((data.titles || []).length + " título(s) novo(s) salvo(s).");
      if (data.modelNotice) toast.info(data.modelNotice);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao gerar títulos.");
    } finally {
      setBusy(null);
    }
  };

  const handleUseTitle = async (item: EditorialTitle) => {
    onUseTitle(item);
    try {
      await call("mark_title_used", { id: item.id });
      setTitles((current) => current.map((title) => title.id === item.id ? { ...title, status: "used" } : title));
    } catch {
      toast.warning("O título foi aplicado, mas não pôde ser marcado como usado.");
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const deleteTitle = async (id: string) => {
    try {
      await call("delete_title", { id });
      setTitles((current) => current.filter((item) => item.id !== id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao remover título.");
    }
  };

  const saveTemplate = async () => {
    const sections = templateSections.split(/\r?\n/).map((line) => {
      const [heading, ...prompt] = line.split("|");
      return { heading: heading.trim(), prompt: prompt.join("|").trim() };
    }).filter((item) => item.heading);
    if (!templateName.trim() || !sections.length) return toast.error("Informe o nome e as seções do template.");
    setBusy("template");
    try {
      const data = await call("save_template", { name: templateName, sections });
      setTemplates((current) => [data.template, ...current.filter((item) => item.id !== data.template.id)]);
      setTemplateName("");
      toast.success("Template salvo.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao salvar template.");
    } finally {
      setBusy(null);
    }
  };

  const deleteTemplate = async (id: string) => {
    try {
      await call("delete_template", { id });
      setTemplates((current) => current.filter((item) => item.id !== id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao remover template.");
    }
  };

  const saveAuthor = async () => {
    if (!author.name.trim()) return toast.error("Informe o nome do autor.");
    setBusy("author");
    try {
      const data = await call("save_author", { author });
      setAuthor(data.author);
      onAuthorChange(data.author);
      toast.success("Perfil E-E-A-T salvo e ativado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao salvar autor.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="rounded-xl border bg-card p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold flex items-center gap-2"><BookOpenCheck className="w-4 h-4 text-primary" /> Inteligência editorial GEO</h2>
          <p className="text-xs text-muted-foreground">Banco de títulos, templates H2 e autoria verificável aplicados à geração.</p>
        </div>
        <div className="flex gap-1">
          {(["titles", "templates", "author"] as const).map((value) => (
            <Button key={value} size="sm" variant={section === value ? "default" : "outline"} onClick={() => setSection(value)}>
              {value === "titles" ? "Títulos" : value === "templates" ? "Templates" : "Autor E-E-A-T"}
            </Button>
          ))}
        </div>
      </div>

      {section === "titles" && (
        <div className="space-y-3">
          <div className="grid sm:grid-cols-[1fr_180px_90px_auto] gap-2">
            <Input value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Tema: SEO para IA, smartphones, finanças..." />
            <Select value={siteId} onValueChange={setSiteId}>
              <SelectTrigger><SelectValue placeholder="Site" /></SelectTrigger>
              <SelectContent>{sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.label}</SelectItem>)}</SelectContent>
            </Select>
            <Input type="number" min={5} max={80} value={count} onChange={(event) => setCount(event.target.value)} />
            <Button onClick={generateTitles} disabled={busy === "titles"} className="gap-2">
              {busy === "titles" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Gerar
            </Button>
          </div>
          <div className="max-h-64 overflow-auto divide-y rounded-lg border">
            {titles.length === 0 && <p className="p-3 text-sm text-muted-foreground">Nenhum título salvo.</p>}
            {titles.map((item) => (
              <div key={item.id} className="p-3 flex items-center gap-2">
                <span className={"text-sm flex-1 " + (item.status === "used" ? "text-muted-foreground line-through" : "")}>{item.title}</span>
                <Button size="sm" variant="outline" onClick={() => handleUseTitle(item)}>Usar</Button>
                <Button size="icon" variant="ghost" onClick={() => deleteTitle(item.id)} aria-label="Remover título"><Trash2 className="w-4 h-4" /></Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {section === "templates" && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Nome do template</Label>
            <Input value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder="Artigo padrão SEO/GEO" />
            <Label>Seções, uma por linha: H2 | instrução</Label>
            <Textarea rows={8} value={templateSections} onChange={(event) => setTemplateSections(event.target.value)} />
            <Button onClick={saveTemplate} disabled={busy === "template"} className="gap-2"><Save className="w-4 h-4" /> Salvar template</Button>
          </div>
          <div className="space-y-2">
            <Button size="sm" variant="outline" onClick={() => onUseTemplate(null)}>Usar estrutura automática</Button>
            {templates.map((template) => (
              <div key={template.id} className="rounded-lg border p-3">
                <div className="flex items-center gap-2">
                  <strong className="text-sm flex-1">{template.name}</strong>
                  <Button size="sm" onClick={() => { onUseTemplate(template); toast.success("Template aplicado à próxima geração."); }}>Aplicar</Button>
                  <Button size="icon" variant="ghost" onClick={() => deleteTemplate(template.id)} aria-label="Remover template"><Trash2 className="w-4 h-4" /></Button>
                </div>
                <p className="text-xs text-muted-foreground mt-1">{template.sections.length} seção(ões): {template.sections.map((item) => item.heading).join(" · ")}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {section === "author" && (
        <div className="grid sm:grid-cols-2 gap-3">
          <div><Label>Nome</Label><Input value={author.name} onChange={(event) => setAuthor({ ...author, name: event.target.value })} /></div>
          <div><Label>Área de expertise</Label><Input value={author.expertise || ""} onChange={(event) => setAuthor({ ...author, expertise: event.target.value })} /></div>
          <div><Label>Anos de experiência</Label><Input type="number" min={0} max={80} value={author.yearsExperience || ""} onChange={(event) => setAuthor({ ...author, yearsExperience: Number(event.target.value) || undefined })} /></div>
          <div><Label>Credenciais/certificações</Label><Input value={author.credentials || ""} onChange={(event) => setAuthor({ ...author, credentials: event.target.value })} /></div>
          <div className="sm:col-span-2"><Label>LinkedIn</Label><Input value={author.linkedinUrl || ""} onChange={(event) => setAuthor({ ...author, linkedinUrl: event.target.value })} placeholder="https://linkedin.com/in/..." /></div>
          <div className="sm:col-span-2"><Label>Bio curta</Label><Textarea value={author.bio || ""} onChange={(event) => setAuthor({ ...author, bio: event.target.value })} /></div>
          <div className="sm:col-span-2"><Label>Transparência editorial/uso de IA</Label><Textarea value={author.disclosure || ""} onChange={(event) => setAuthor({ ...author, disclosure: event.target.value })} /></div>
          <div className="sm:col-span-2"><Button onClick={saveAuthor} disabled={busy === "author"} className="gap-2"><UserRoundCheck className="w-4 h-4" /> Salvar e aplicar autoria</Button></div>
        </div>
      )}
    </section>
  );
}
