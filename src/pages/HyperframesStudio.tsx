// HyperFrames Studio — vídeo a partir de template, renderizado no servidor.
//
// Entra AO LADO do editor de vídeo, nunca no lugar dele: o editor funciona
// hoje e é o requisito número um do plano não quebrá-lo.
//
// A tela é dividida em duas metades porque o trabalho é: escrever de um lado,
// ver do outro. O preview é um iframe com a composição REAL — a mesma que o
// renderer vai abrir. Não é uma aproximação desenhada em React, que
// inevitavelmente divergiria do resultado e viraria mentira.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Film, Loader2, Play, AlertTriangle, PowerOff, Download, CheckCircle2, Send, Images } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { FORMATOS, type AspectRatio, type RenderQuality } from "../../cf-shared/hyperframes";
import { TEMPLATES, buildComposition } from "../../cf-shared/hyperframesTemplates";
import {
  ModuloDesligado,
  createProject,
  getRenderStatus,
  requestRender,
  updateProject,
  type RenderJob,
} from "@/services/hyperframesService";

/** De quanto em quanto tempo a tela pergunta como vai o render. */
const POLL_MS = 3000;

/** Estados em que ainda faz sentido continuar perguntando. */
const VIVOS = ["queued", "preparing", "rendering", "uploading"];

export default function HyperframesStudio() {
  const [templateId, setTemplateId] = useState(TEMPLATES[0].id);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("9:16");
  const [duracao, setDuracao] = useState(6);
  const [title, setTitle] = useState("O renderer está de pé.");
  const [subtitle, setSubtitle] = useState("");
  const [brand, setBrand] = useState("PostMulti IA");
  const [cta, setCta] = useState("");
  const [imageUrl, setImageUrl] = useState("");

  const [projectId, setProjectId] = useState<string | null>(null);
  const [job, setJob] = useState<RenderJob | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [desligado, setDesligado] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const formato = FORMATOS[aspectRatio];

  // A composição é recalculada a cada tecla — é barato, é só string, e é a
  // MESMA função que o servidor usará para renderizar.
  const composicao = useMemo(
    () =>
      buildComposition(templateId, {
        title,
        subtitle,
        brand,
        cta,
        imageUrl,
        width: formato.width,
        height: formato.height,
        durationSeconds: duracao,
      }),
    [templateId, title, subtitle, brand, cta, imageUrl, formato, duracao],
  );

  const rodando = job ? VIVOS.includes(job.status) : false;

  // Enquanto o render acontece no servidor, a tela volta para perguntar. Sair
  // da página e voltar não perde nada: o estado mora no KV, não aqui.
  useEffect(() => {
    if (!rodando || !job) return;
    const id = job.jobId;
    const t = setInterval(async () => {
      try {
        const { job: atual } = await getRenderStatus(id);
        setJob(atual);
      } catch {
        /* falha de rede numa consulta não deve derrubar o acompanhamento */
      }
    }, POLL_MS);
    return () => clearInterval(t);
  }, [rodando, job]);

  const renderizar = useCallback(
    async (quality: RenderQuality) => {
      setEnviando(true);
      setJob(null);
      try {
        // Salva antes de renderizar: o que vai para o container é o projeto
        // GUARDADO, e é a versão dele que dá identidade ao trabalho.
        const dados = {
          title: title || "Novo vídeo",
          templateId,
          aspectRatio,
          fps: 30,
          html: composicao,
        };
        const { project } = projectId
          ? await updateProject(projectId, dados)
          : await createProject(dados);
        setProjectId(project.id);

        const r = await requestRender(project.id, quality);
        if (r.reaproveitado) {
          toast.info("Este vídeo já está sendo gerado — acompanhando o que já estava em andamento.");
        }
        setJob({ jobId: r.jobId, status: r.status, progress: 0 });
      } catch (e) {
        if (e instanceof ModuloDesligado) setDesligado(e.comoLigar);
        else toast.error(e instanceof Error ? e.message : "Erro desconhecido");
      } finally {
        setEnviando(false);
      }
    },
    [title, templateId, aspectRatio, composicao, projectId],
  );

  if (desligado) {
    return (
      <div className="max-w-xl mx-auto p-6">
        <div className="glass rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-foreground">
            <PowerOff className="w-5 h-5" />
            <h1 className="font-semibold">HyperFrames Studio está desligado</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            O módulo nasce desligado de propósito: assim, um problema nele nunca vira um problema do resto do
            aplicativo.
          </p>
          <p className="text-sm text-foreground">{desligado}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:flex-row h-full">
      {/* Coluna de edição */}
      <div className="lg:w-[420px] shrink-0 overflow-y-auto border-b lg:border-b-0 lg:border-r border-border">
        <div className="p-4 sm:p-5 space-y-5">
          <div className="flex items-center gap-2">
            <Film className="w-5 h-5 text-primary" />
            <h1 className="font-bold text-foreground">HyperFrames Studio</h1>
          </div>

          <div className="space-y-2">
            <Label>Template</Label>
            <Select value={templateId} onValueChange={setTemplateId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {TEMPLATES.map((t) => (
                  <SelectItem key={t.id} value={t.id}>{t.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {TEMPLATES.find((t) => t.id === templateId)?.descricao}
            </p>
          </div>

          <div className="space-y-2">
            <Label>Formato</Label>
            <Select value={aspectRatio} onValueChange={(v) => setAspectRatio(v as AspectRatio)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(FORMATOS) as AspectRatio[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {k} — {FORMATOS[k].width}×{FORMATOS[k].height}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{formato.rotulo}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="hf-titulo">Título</Label>
            <Textarea id="hf-titulo" value={title} onChange={(e) => setTitle(e.target.value)} rows={3} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="hf-sub">Subtítulo</Label>
            <Textarea id="hf-sub" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} rows={2} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="hf-marca">Marca</Label>
              <Input id="hf-marca" value={brand} onChange={(e) => setBrand(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="hf-dur">Duração (s)</Label>
              <Input
                id="hf-dur"
                type="number"
                min={2}
                max={60}
                value={duracao}
                onChange={(e) => setDuracao(Math.min(60, Math.max(2, Number(e.target.value) || 6)))}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="hf-cta">Chamada para ação</Label>
            <Input id="hf-cta" value={cta} onChange={(e) => setCta(e.target.value)} placeholder="Link na bio" />
          </div>

          <div className="space-y-2">
            <Label htmlFor="hf-img">Imagem de fundo (URL)</Label>
            <Input
              id="hf-img"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://..."
            />
            <p className="text-xs text-muted-foreground">
              Só endereços públicos. Endereço interno é recusado por segurança.
            </p>
          </div>

          {/* Rascunho e final são trabalhos diferentes de propósito: durante a
              edição, pagar por qualidade de entrega é desperdício. */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <Button variant="outline" disabled={enviando || rodando} onClick={() => void renderizar("draft")}>
              {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 mr-1" />}
              Rascunho
            </Button>
            <Button disabled={enviando || rodando} onClick={() => void renderizar("high")}>
              {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4 mr-1" />}
              Render final
            </Button>
          </div>

          {job && <EstadoDoRender job={job} titulo={title} />}
        </div>
      </div>

      {/* Coluna do preview */}
      <div className="flex-1 min-w-0 bg-muted/20 p-4 sm:p-6 overflow-auto">
        <p className="text-xs text-muted-foreground mb-3">
          Prévia da composição real — é este HTML que o renderer abre.
        </p>
        <div
          className="mx-auto bg-black rounded-lg overflow-hidden shadow-lg"
          style={{ width: "min(100%, 360px)", aspectRatio: `${formato.width} / ${formato.height}` }}
        >
          {/* srcDoc + sandbox: a composição roda isolada, sem acesso a esta
              página nem à sessão do usuário. */}
          <iframe
            ref={iframeRef}
            title="Prévia"
            srcDoc={composicao}
            sandbox=""
            className="border-0 origin-top-left"
            style={{
              width: formato.width,
              height: formato.height,
              transform: `scale(${360 / formato.width})`,
            }}
          />
        </div>
      </div>
    </div>
  );
}

function EstadoDoRender({ job, titulo }: { job: RenderJob; titulo: string }) {
  const navigate = useNavigate();

  if (job.status === "completed") {
    return (
      <div className="glass rounded-lg p-4 space-y-3">
        <div className="flex items-center gap-2 text-green-400 text-sm font-medium">
          <CheckCircle2 className="w-4 h-4" />
          Vídeo pronto
        </div>

        {/* O vídeo já está no bucket e já entrou na biblioteca quando esta tela
            perguntou pelo estado. Dizer isso importa: sem a confirmação, o
            usuário baixaria o arquivo por não saber que ele foi guardado. */}
        <div className="flex items-start gap-2 text-xs text-muted-foreground">
          <Images className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>Salvo na Biblioteca de Mídia, na pasta <strong>HyperFrames</strong>.</span>
        </div>

        {job.outputUrl && (
          <>
            <video src={job.outputUrl} controls className="w-full rounded" />

            {/* Publicar leva o vídeo POR URL, sem baixar e reenviar: ele já
                está hospedado, e a tela de publicar sabe receber assim. */}
            <Button
              className="w-full gap-2"
              onClick={() =>
                navigate("/publicar-direto", {
                  state: {
                    incomingMedia: [{ url: job.outputUrl, type: "video" }],
                    suggestedTitle: titulo,
                    scrapedContent: titulo,
                  },
                })
              }
            >
              <Send className="w-4 h-4" />
              Publicar nas redes
            </Button>

            <Button asChild variant="outline" size="sm" className="w-full gap-2">
              <a href={job.outputUrl} download>
                <Download className="w-4 h-4" />
                Baixar
              </a>
            </Button>
          </>
        )}
      </div>
    );
  }

  if (job.status === "failed") {
    return (
      <div className="rounded-lg p-4 bg-destructive/10 text-destructive text-sm space-y-1">
        <div className="flex items-center gap-2 font-medium">
          <AlertTriangle className="w-4 h-4" />
          A renderização falhou
        </div>
        {/* Em QUAL etapa falhou é o dado que o plano exige guardar: preparar,
            renderizar e salvar quebram por motivos diferentes. */}
        {job.failedStage && <p className="text-xs opacity-80">Etapa: {job.failedStage}</p>}
        {job.errorMessage && <p className="text-xs">{job.errorMessage}</p>}
      </div>
    );
  }

  return (
    <div className="glass rounded-lg p-4 space-y-2">
      <div className="flex items-center gap-2 text-sm text-foreground">
        <Loader2 className="w-4 h-4 animate-spin" />
        {job.stage || job.status}
      </div>
      <div className="h-2 rounded bg-muted overflow-hidden">
        <div className="h-full bg-primary transition-all" style={{ width: `${job.progress || 0}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">
        Pode sair desta tela — o vídeo continua sendo gerado no servidor.
      </p>
    </div>
  );
}
