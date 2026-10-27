import { useState } from "react";
import {
  Download,
  Send,
  CalendarClock,
  Hash,
  Clock,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Calendar } from "@/components/ui/calendar";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { fetchAccounts, createPost, type ZernioAccount } from "@/services/lateService";
import { rememberMedia } from "@/services/mediaLibraryService";

const PLATFORMS = [
  { id: "instagram", label: "Instagram Reels", icon: "🎞️" },
  { id: "tiktok", label: "TikTok", icon: "📱" },
  { id: "youtube", label: "YouTube Shorts", icon: "▶️" },
  { id: "facebook", label: "Facebook", icon: "📘" },
];

const BEST_TIMES: Record<string, string> = {
  instagram: "18:00 – 20:00",
  tiktok: "19:00 – 21:00",
  youtube: "12:00 – 14:00",
  facebook: "13:00 – 15:00",
};

interface VideoActionsProps {
  videoUrl: string;
  onDone?: () => void;
}

export default function VideoActions({ videoUrl, onDone }: VideoActionsProps) {
  const [publishOpen, setPublishOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // Publish state
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([]);
  const [caption, setCaption] = useState("");
  const [hashtags, setHashtags] = useState("");

  // Schedule state
  const [scheduleDate, setScheduleDate] = useState<Date | undefined>(undefined);
  const [scheduleTime, setScheduleTime] = useState("18:00");

  const togglePlatform = (id: string) => {
    setSelectedPlatforms((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
    );
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      rememberMedia([{ url: videoUrl, kind: "video", title: caption.trim() || "Vídeo Gerado", source: "video-studio" }]);
      const res = await fetch(videoUrl);
      if (!res.ok) throw new Error(`status ${res.status}`);
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = `video-${Date.now()}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(objectUrl);
      toast.success("Vídeo baixado e salvo na Biblioteca!");
      onDone?.();
    } catch {
      const a = document.createElement("a");
      a.href = videoUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.download = `video-${Date.now()}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast.info("Vídeo salvo na Biblioteca e aberto para download.");
      onDone?.();
    } finally {
      setDownloading(false);
    }
  };

  /** Connected accounts for each selected platform id — one video post per matching account. */
  const resolveAccountIds = (accounts: ZernioAccount[]): { accountIds: string[]; missing: string[] } => {
    const accountIds: string[] = [];
    const missing: string[] = [];
    for (const platformId of selectedPlatforms) {
      const matches = accounts.filter((a) => a.platform === platformId);
      if (matches.length === 0) {
        missing.push(PLATFORMS.find((p) => p.id === platformId)?.label ?? platformId);
      } else {
        accountIds.push(...matches.map((a) => a._id));
      }
    }
    return { accountIds, missing };
  };

  const buildContent = () => [caption, hashtags].filter((s) => s.trim()).join("\n\n");

  const handlePublish = async () => {
    if (selectedPlatforms.length === 0) {
      toast.error("Selecione pelo menos uma rede social");
      return;
    }
    setPublishing(true);
    try {
      const accounts = await fetchAccounts();
      const { accountIds, missing } = resolveAccountIds(accounts);
      if (accountIds.length === 0) {
        toast.error("Nenhuma conta conectada para as redes selecionadas. Conecte suas contas em Configurações.");
        return;
      }
      await createPost({
        content: buildContent(),
        platforms: [],
        accounts,
        selectedAccountIds: accountIds,
        mediaUrl: videoUrl,
        mediaType: "video",
        publishNow: true,
      });
      if (missing.length > 0) {
        toast.warning(`Publicado, mas sem conta conectada para: ${missing.join(", ")}`);
      } else {
        toast.success(`Vídeo publicado em ${accountIds.length} conta${accountIds.length !== 1 ? "s" : ""}!`);
      }
      setPublishOpen(false);
      setSelectedPlatforms([]);
      setCaption("");
      setHashtags("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao publicar o vídeo");
    } finally {
      setPublishing(false);
    }
  };

  const handleSchedule = async () => {
    if (!scheduleDate) {
      toast.error("Selecione uma data");
      return;
    }
    if (selectedPlatforms.length === 0) {
      toast.error("Selecione pelo menos uma rede social");
      return;
    }
    setPublishing(true);
    try {
      const accounts = await fetchAccounts();
      const { accountIds, missing } = resolveAccountIds(accounts);
      if (accountIds.length === 0) {
        toast.error("Nenhuma conta conectada para as redes selecionadas. Conecte suas contas em Configurações.");
        return;
      }
      const [hours, minutes] = scheduleTime.split(":").map(Number);
      const dt = new Date(scheduleDate);
      dt.setHours(hours, minutes, 0, 0);

      await createPost({
        content: buildContent(),
        platforms: [],
        accounts,
        selectedAccountIds: accountIds,
        mediaUrl: videoUrl,
        mediaType: "video",
        scheduledAt: dt.toISOString(),
      });
      const dateStr = scheduleDate.toLocaleDateString("pt-BR");
      if (missing.length > 0) {
        toast.warning(`Agendado, mas sem conta conectada para: ${missing.join(", ")}`);
      } else {
        toast.success(`Agendado para ${dateStr} às ${scheduleTime}`);
      }
      setScheduleOpen(false);
      setSelectedPlatforms([]);
      setScheduleDate(undefined);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao agendar o vídeo");
    } finally {
      setPublishing(false);
    }
  };

  return (
    <>
      {/* Action Buttons */}
      <div className="space-y-3">
        <p className="text-sm font-semibold text-foreground">Ações do vídeo</p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <Button
            onClick={handleDownload}
            disabled={downloading}
            variant="outline"
            className="h-12 flex items-center gap-2 border-primary/40 text-primary hover:bg-primary/10"
          >
            {downloading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Download className="w-5 h-5" />}
            <div className="text-left">
              <p className="text-sm font-medium">Baixar Vídeo</p>
              <p className="text-[10px] opacity-70">MP4</p>
            </div>
          </Button>

          <Button
            onClick={() => {
              setSelectedPlatforms([]);
              setPublishOpen(true);
            }}
            className="h-12 flex items-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Send className="w-5 h-5" />
            <span className="text-sm font-medium">Publicar Agora</span>
          </Button>

          <Button
            onClick={() => {
              setSelectedPlatforms([]);
              setScheduleOpen(true);
            }}
            variant="outline"
            className="h-12 flex items-center gap-2 border-border hover:bg-accent/40"
          >
            <CalendarClock className="w-5 h-5" />
            <span className="text-sm font-medium">Agendar</span>
          </Button>
        </div>
      </div>

      {/* Publish Sheet */}
      <Sheet open={publishOpen} onOpenChange={setPublishOpen}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <Send className="w-5 h-5 text-primary" />
              Publicar Agora
            </SheetTitle>
          </SheetHeader>

          <div className="space-y-5 mt-6">
            {/* Platform selection */}
            <div className="space-y-3">
              <Label className="font-medium">Selecione as redes</Label>
              <div className="grid grid-cols-1 gap-2">
                {PLATFORMS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => togglePlatform(p.id)}
                    className={`flex items-center gap-3 p-3 rounded-lg border transition-all ${
                      selectedPlatforms.includes(p.id)
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
                    }`}
                  >
                    <Checkbox
                      checked={selectedPlatforms.includes(p.id)}
                      className="pointer-events-none"
                    />
                    <span className="text-lg">{p.icon}</span>
                    <span className="text-sm font-medium">{p.label}</span>
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Publica em todas as contas conectadas de cada rede selecionada (conecte em Configurações).
              </p>
            </div>

            {/* Caption */}
            <div className="space-y-2">
              <Label className="font-medium">Legenda</Label>
              <Textarea
                placeholder="Escreva a legenda do post..."
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                className="min-h-[80px] bg-accent/30 border-border"
              />
            </div>

            {/* Hashtags */}
            <div className="space-y-2">
              <Label className="font-medium flex items-center gap-1">
                <Hash className="w-4 h-4" />
                Hashtags
              </Label>
              <Textarea
                placeholder="#viral #trending #fyp"
                value={hashtags}
                onChange={(e) => setHashtags(e.target.value)}
                className="min-h-[60px] bg-accent/30 border-border"
              />
            </div>

            <Button
              onClick={handlePublish}
              disabled={selectedPlatforms.length === 0 || publishing}
              className="w-full h-12 bg-primary text-primary-foreground hover:bg-primary/90 font-semibold"
            >
              {publishing ? <Loader2 className="w-5 h-5 mr-2 animate-spin" /> : <CheckCircle2 className="w-5 h-5 mr-2" />}
              {publishing ? "Publicando..." : `Publicar em ${selectedPlatforms.length} rede${selectedPlatforms.length !== 1 ? "s" : ""}`}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Schedule Sheet */}
      <Sheet open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <CalendarClock className="w-5 h-5 text-primary" />
              Agendar Publicação
            </SheetTitle>
          </SheetHeader>

          <div className="space-y-5 mt-6">
            {/* Platform selection */}
            <div className="space-y-3">
              <Label className="font-medium">Selecione as redes</Label>
              <div className="grid grid-cols-1 gap-2">
                {PLATFORMS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => togglePlatform(p.id)}
                    className={`flex items-center gap-3 p-3 rounded-lg border transition-all ${
                      selectedPlatforms.includes(p.id)
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-accent/20 text-muted-foreground hover:border-primary/50"
                    }`}
                  >
                    <Checkbox
                      checked={selectedPlatforms.includes(p.id)}
                      className="pointer-events-none"
                    />
                    <span className="text-lg">{p.icon}</span>
                    <span className="text-sm font-medium">{p.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Best times */}
            {selectedPlatforms.length > 0 && (
              <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-1">
                <p className="text-xs font-semibold text-primary flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  Melhores horários sugeridos
                </p>
                {selectedPlatforms.map((id) => (
                  <p key={id} className="text-xs text-muted-foreground">
                    {PLATFORMS.find((p) => p.id === id)?.label}:{" "}
                    <span className="text-foreground font-medium">
                      {BEST_TIMES[id]}
                    </span>
                  </p>
                ))}
              </div>
            )}

            {/* Calendar */}
            <div className="space-y-2">
              <Label className="font-medium">Data</Label>
              <div className="flex justify-center">
                <Calendar
                  mode="single"
                  selected={scheduleDate}
                  onSelect={setScheduleDate}
                  disabled={(date) => date < new Date()}
                  className="rounded-md border border-border"
                />
              </div>
            </div>

            {/* Time */}
            <div className="space-y-2">
              <Label className="font-medium">Horário</Label>
              <Select value={scheduleTime} onValueChange={setScheduleTime}>
                <SelectTrigger className="bg-accent/30 border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 24 }, (_, i) => {
                    const h = i.toString().padStart(2, "0");
                    return [`${h}:00`, `${h}:30`];
                  })
                    .flat()
                    .map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            <Button
              onClick={handleSchedule}
              disabled={!scheduleDate || selectedPlatforms.length === 0 || publishing}
              className="w-full h-12 bg-primary text-primary-foreground hover:bg-primary/90 font-semibold"
            >
              {publishing ? <Loader2 className="w-5 h-5 mr-2 animate-spin" /> : <CheckCircle2 className="w-5 h-5 mr-2" />}
              {publishing ? "Agendando..." : "Confirmar Agendamento"}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
