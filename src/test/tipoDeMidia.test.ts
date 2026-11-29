import { describe, it, expect } from "vitest";
import { isVideoFile, mimeFromExtension, resolveFileMime, sniffMimeFromHeader } from "@/lib/tipoDeMidia";
import { detectMediaKind } from "../../cf-shared/postTypeInference";

function bytesFrom(arr: number[]): Uint8Array {
  return new Uint8Array(arr);
}

describe("tipoDeMidia (galeria de tablet e celular)", () => {
  it("deduz vídeo por extensão quando o tablet entrega file.type vazio", async () => {
    const mp4 = new File([new Uint8Array(8)], "VID_20261128.MP4", { type: "" });
    const mov = new File([new Uint8Array(8)], "IMG_0421.mov", { type: "application/octet-stream" });
    const gp3 = new File([new Uint8Array(8)], "video.3gp", { type: "" });

    expect(isVideoFile(mp4)).toBe(true);
    expect(await resolveFileMime(mp4)).toBe("video/mp4");
    expect(await resolveFileMime(mov)).toBe("video/quicktime");
    expect(await resolveFileMime(gp3)).toBe("video/3gpp");
  });

  it("identifica MP4 pelos magic bytes quando o tablet manda arquivo sem extensão e sem file.type", async () => {
    // Cabeçalho ISO BMFF típico de MP4: tamanho (4 bytes) + "ftyp" + "isom"
    const header = bytesFrom([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x00, 0x00]);
    expect(sniffMimeFromHeader(header)).toBe("video/mp4");

    const fileSemNome = new File([header.buffer as ArrayBuffer], "1000045123", { type: "" });
    expect(await resolveFileMime(fileSemNome)).toBe("video/mp4");
  });

  it("identifica MOV (QuickTime) e WebM pelos magic bytes", () => {
    const qt = bytesFrom([0x00, 0x00, 0x00, 0x14, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74, 0x20, 0x20]);
    const webm = bytesFrom([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    expect(sniffMimeFromHeader(qt)).toBe("video/quicktime");
    expect(sniffMimeFromHeader(webm)).toBe("video/webm");
  });

  it("reconhece extensões comuns de áudio e imagem", () => {
    expect(mimeFromExtension("narracao.m4a")).toBe("audio/mp4");
    expect(mimeFromExtension("foto.HEIC")).toBe("image/heic");
  });

  it("detectMediaKind trata vídeo do tablet com file.type vazio como vídeo, nunca como imagem", () => {
    expect(
      detectMediaKind({
        fileType: "",
        fileName: "VID_20261128_180000.mp4",
        urls: ["blob:https://postmulti.app/abc-123"],
      }),
    ).toBe("video");

    expect(
      detectMediaKind({
        fileType: "application/octet-stream",
        fileName: "clip.mov",
        urls: ["blob:https://postmulti.app/xyz-456"],
      }),
    ).toBe("video");
  });
});
