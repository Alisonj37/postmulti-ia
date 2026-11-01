import { describe, it, expect } from "vitest";
import {
  SHORTS_MAX_SECONDS,
  applyInference,
  detectMediaKind,
  inferPostTypes,
  looksLikeVideoUrl,
} from "../../cf-shared/postTypeInference";
import { hasVideoRequirement, hasStoryType } from "@/components/PostTypeSelector";
import { isCarouselPost } from "@/services/lateService";

import { cleanExternalMediaUrl } from "@/services/lateService";

describe("looksLikeVideoUrl", () => {
  it("reconhece vídeo pela extensão, com ou sem query", () => {
    expect(looksLikeVideoUrl("https://cdn/x.mp4")).toBe(true);
    expect(looksLikeVideoUrl("https://cdn/x.mov?token=abc")).toBe(true);
    expect(looksLikeVideoUrl("https://cdn/x.webm#t=1")).toBe(true);
  });

  it("reconhece vídeo marcado com #video ou #pmia-video quando a URL não tem extensão", () => {
    expect(looksLikeVideoUrl("https://cdn.kie.ai/render/abc123#video")).toBe(true);
    expect(looksLikeVideoUrl("https://app/api/media/vid_999#pmia-video")).toBe(true);
    expect(cleanExternalMediaUrl("https://cdn.kie.ai/render/abc123#video")).toBe("https://cdn.kie.ai/render/abc123");
  });

  it("não confunde imagem com vídeo", () => {
    expect(looksLikeVideoUrl("https://cdn/x.png")).toBe(false);
    expect(looksLikeVideoUrl("https://cdn/mp4-review.jpg")).toBe(false);
    expect(looksLikeVideoUrl(undefined)).toBe(false);
  });
});

describe("detectMediaKind", () => {
  it("arquivo do dispositivo manda mais que a URL", () => {
    expect(detectMediaKind({ fileType: "video/mp4", urls: ["https://cdn/a.png"] })).toBe("video");
    expect(detectMediaKind({ fileType: "image/png" })).toBe("image");
  });

  it("vídeo gerado pela IA chega como URL e ainda é vídeo", () => {
    // Sem isso, um vídeo do Kie.ai seria tratado (e publicado) como imagem.
    expect(detectMediaKind({ urls: ["https://cdn/veo.mp4"] })).toBe("video");
  });

  it("separa uma imagem de várias", () => {
    expect(detectMediaKind({ urls: ["https://cdn/a.png"] })).toBe("image");
    expect(detectMediaKind({ urls: ["https://cdn/a.png", "https://cdn/b.png"] })).toBe("images");
  });

  it("sem nada anexado é 'none'", () => {
    expect(detectMediaKind({})).toBe("none");
    expect(detectMediaKind({ urls: [] })).toBe("none");
  });
});

const REDES = ["instagram", "facebook", "tiktok", "youtube", "linkedin"];

describe("inferPostTypes", () => {
  it("vídeo vira Reels/Vídeo em vez de post de feed — o erro que o passo extra deixava passar", () => {
    const { types } = inferPostTypes(REDES, { kind: "video", videoDurationSec: 30 });
    expect(types.instagram).toBe("ig-reels");
    expect(types.facebook).toBe("fb-reels");
    expect(types.tiktok).toBe("tt-video");
    expect(types.linkedin).toBe("li-video");
  });

  it("YouTube: duração separa Shorts de vídeo longo", () => {
    expect(inferPostTypes(["youtube"], { kind: "video", videoDurationSec: 45 }).types.youtube).toBe("yt-shorts");
    expect(inferPostTypes(["youtube"], { kind: "video", videoDurationSec: 600 }).types.youtube).toBe("yt-video");
  });

  it("no limite exato ainda é Shorts", () => {
    const r = inferPostTypes(["youtube"], { kind: "video", videoDurationSec: SHORTS_MAX_SECONDS });
    expect(r.types.youtube).toBe("yt-shorts");
    expect(inferPostTypes(["youtube"], { kind: "video", videoDurationSec: SHORTS_MAX_SECONDS + 1 }).types.youtube).toBe("yt-video");
  });

  it("sem duração, escolhe o lado que publica e avisa", () => {
    // Vídeo longo enviado como Shorts é recusado; curto como vídeo comum
    // publica. Na dúvida, o palpite tem que ser o que não quebra.
    const r = inferPostTypes(["youtube"], { kind: "video", videoDurationSec: null });
    expect(r.types.youtube).toBe("yt-video");
    expect(r.ambiguous).toEqual(["youtube"]);
  });

  it("com duração não sobra pergunta nenhuma", () => {
    expect(inferPostTypes(REDES, { kind: "video", videoDurationSec: 20 }).ambiguous).toEqual([]);
  });

  it("sem vídeo é feed/texto", () => {
    const { types } = inferPostTypes(REDES, { kind: "image" });
    expect(types.instagram).toBe("ig-feed");
    expect(types.linkedin).toBe("li-text");
    expect(types.youtube).toBe("yt-community");
  });

  it("várias imagens NÃO viram carrossel", () => {
    // Carrossel aqui são os slides do CarouselBuilder: deduzir isso de duas
    // fotos travaria a publicação pedindo slides que ninguém mandou gerar.
    const { types } = inferPostTypes(REDES, { kind: "images" });
    expect(isCarouselPost(types)).toBe(false);
  });

  it("nunca deduz Story — é intenção, não propriedade do arquivo", () => {
    for (const kind of ["none", "image", "images", "video"] as const) {
      const { types } = inferPostTypes(REDES, { kind, videoDurationSec: 10 });
      expect(hasStoryType(REDES, types)).toBe(false);
    }
  });

  it("TikTok sem vídeo continua pedindo vídeo em vez de falhar no envio", () => {
    const { types } = inferPostTypes(["tiktok"], { kind: "image" });
    expect(hasVideoRequirement(["tiktok"], types)).toBe(true);
  });

  it("plataforma que este app não formata fica de fora, sem palpite", () => {
    expect(inferPostTypes(["pinterest", "threads"], { kind: "video" }).types).toEqual({});
  });
});

describe("applyInference", () => {
  it("preenche o que ninguém escolheu", () => {
    expect(applyInference({}, { instagram: "ig-reels" }, [])).toEqual({ instagram: "ig-reels" });
  });

  it("não desfaz escolha feita à mão — trocar a mídia não apaga o 'quero Story'", () => {
    const atual = { instagram: "ig-story", facebook: "fb-feed" };
    const next = applyInference(atual, { instagram: "ig-reels", facebook: "fb-reels" }, ["instagram"]);
    expect(next.instagram).toBe("ig-story");
    expect(next.facebook).toBe("fb-reels");
  });

  it("não apaga plataforma que a dedução não menciona", () => {
    expect(applyInference({ pinterest: "algo" }, { instagram: "ig-feed" }, [])).toMatchObject({
      pinterest: "algo",
      instagram: "ig-feed",
    });
  });
});
