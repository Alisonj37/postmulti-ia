import { Video } from "lucide-react";
import KieAiTalkingSection from "@/components/KieAiTalkingSection";

export default function TalkingObjects() {
  return (
    <div className="p-6 space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Video className="w-6 h-6 text-primary" />
          Talking Objects
        </h1>
        <p className="text-muted-foreground text-sm">
          Crie vídeos de objetos animados que falam com lip sync
        </p>
      </div>

      <KieAiTalkingSection />
    </div>
  );
}
