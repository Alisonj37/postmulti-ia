import { describe, it, expect } from "vitest";
import {
  TIKTOK_MAX_SINGLE_CHUNK,
  TIKTOK_TITLE_MAX,
  buildAuthorizeUrl,
  clientKeyWarning,
  buildPostInfo,
  describePublishStatus,
  planUpload,
  type TikTokPrivacy,
} from "../../cf-shared/tiktokApi";

const TODAS: TikTokPrivacy[] = ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"];

describe("buildAuthorizeUrl", () => {
  const base = { clientKey: "chave123", redirectUri: "https://app.exemplo/tiktok/callback", state: "abc" };

  it("monta a URL com os campos que o TikTok exige", () => {
    const url = new URL(buildAuthorizeUrl(base));
    expect(url.origin + url.pathname).toBe("https://www.tiktok.com/v2/auth/authorize/");
    expect(url.searchParams.get("client_key")).toBe("chave123");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("redirect_uri")).toBe(base.redirectUri);
  });

  it("pede as permissões de publicar e de ler a conta", () => {
    const escopo = new URL(buildAuthorizeUrl(base)).searchParams.get("scope") || "";
    expect(escopo).toContain("video.publish");
    expect(escopo).toContain("user.info.basic");
  });

  it("leva o state — é o que impede um retorno forjado", () => {
    expect(new URL(buildAuthorizeUrl(base)).searchParams.get("state")).toBe("abc");
    expect(() => buildAuthorizeUrl({ ...base, state: "" })).toThrow(/state/i);
  });

  it("sem client key ou redirect, erra antes de mandar o usuário para lugar nenhum", () => {
    expect(() => buildAuthorizeUrl({ ...base, clientKey: "" })).toThrow(/Client Key/i);
    expect(() => buildAuthorizeUrl({ ...base, redirectUri: "" })).toThrow(/redirecionamento/i);
  });
});

describe("buildPostInfo", () => {
  it("monta o corpo com a legenda e a privacidade escolhidas", () => {
    const { postInfo, warnings } = buildPostInfo({ title: "meu vídeo", privacy: "PUBLIC_TO_EVERYONE" }, TODAS);
    expect(postInfo.title).toBe("meu vídeo");
    expect(postInfo.privacy_level).toBe("PUBLIC_TO_EVERYONE");
    expect(warnings).toEqual([]);
  });

  it("legenda vazia é erro — o TikTok exige", () => {
    expect(() => buildPostInfo({ title: "   " }, TODAS)).toThrow(/legenda/i);
  });

  it("legenda longa demais é cortada COM aviso", () => {
    const { postInfo, warnings } = buildPostInfo({ title: "a".repeat(TIKTOK_TITLE_MAX + 50) }, TODAS);
    expect(String(postInfo.title)).toHaveLength(TIKTOK_TITLE_MAX);
    expect(warnings[0]).toMatch(/cortada/i);
  });

  it("privacidade que a conta não aceita vira a permitida, avisando", () => {
    // Conta de menor de idade não posta público. Mandar assim mesmo faria o
    // TikTok recusar DEPOIS do vídeo já ter subido.
    const { postInfo, warnings } = buildPostInfo(
      { title: "x", privacy: "PUBLIC_TO_EVERYONE" },
      ["SELF_ONLY", "MUTUAL_FOLLOW_FRIENDS"],
    );
    expect(postInfo.privacy_level).toBe("SELF_ONLY");
    expect(warnings[0]).toMatch(/não aceita/i);
  });

  it("sem lista de permitidas, respeita a escolha", () => {
    // creator_info pode vir vazio; barrar tudo aí impediria publicar à toa.
    expect(buildPostInfo({ title: "x", privacy: "PUBLIC_TO_EVERYONE" }, []).postInfo.privacy_level).toBe("PUBLIC_TO_EVERYONE");
  });

  it("o padrão é privado — o mais conservador", () => {
    expect(buildPostInfo({ title: "x" }, TODAS).postInfo.privacy_level).toBe("SELF_ONLY");
  });

  it("interações desligadas chegam ao corpo", () => {
    const { postInfo } = buildPostInfo({ title: "x", disableComment: true, disableDuet: true }, TODAS);
    expect(postInfo.disable_comment).toBe(true);
    expect(postInfo.disable_duet).toBe(true);
    expect(postInfo.disable_stitch).toBe(false);
  });
});

describe("planUpload", () => {
  it("vídeo que cabe num pedaço vai numa requisição só", () => {
    expect(planUpload(10 * 1024 * 1024)).toEqual({ chunkSize: 10 * 1024 * 1024, totalChunkCount: 1 });
  });

  it("tamanho desconhecido é erro — o TikTok exige o número exato", () => {
    expect(() => planUpload(0)).toThrow(/tamanho do vídeo/i);
    expect(() => planUpload(Number.NaN)).toThrow(/tamanho do vídeo/i);
  });

  it("acima do limite, diz o tamanho e o que fazer", () => {
    expect(() => planUpload(TIKTOK_MAX_SINGLE_CHUNK + 1)).toThrow(/64 MB/);
    expect(() => planUpload(TIKTOK_MAX_SINGLE_CHUNK + 1)).toThrow(/Corte o vídeo/i);
  });

  it("exatamente no limite ainda passa", () => {
    expect(planUpload(TIKTOK_MAX_SINGLE_CHUNK).totalChunkCount).toBe(1);
  });
});

describe("describePublishStatus", () => {
  it("reconhece a publicação concluída", () => {
    const s = describePublishStatus({ status: "PUBLISH_COMPLETE", publicly_available_post_id: ["777"] });
    expect(s.done).toBe(true);
    expect(s.failed).toBe(false);
    expect(s.publiclyAvailablePostId).toBe("777");
  });

  it("reconhece a falha e leva o motivo junto", () => {
    const s = describePublishStatus({ status: "FAILED", fail_reason: "video_format_check_failed" });
    expect(s.failed).toBe(true);
    expect(s.failReason).toBe("video_format_check_failed");
  });

  it("em processamento não é nem pronto nem falho", () => {
    const s = describePublishStatus({ status: "PROCESSING_UPLOAD" });
    expect(s.done).toBe(false);
    expect(s.failed).toBe(false);
  });

  it("tolera o campo com o nome errado que o TikTok usa em parte da API", () => {
    // A documentação traz "publicaly_available_post_id" (com o erro de
    // digitação) em alguns lugares — ler só o nome certo perderia o id.
    expect(describePublishStatus({ status: "PUBLISH_COMPLETE", publicaly_available_post_id: ["555"] }).publiclyAvailablePostId).toBe("555");
  });

  it("resposta sem status nenhum não vira 'pronto' por engano", () => {
    expect(describePublishStatus({}).done).toBe(false);
  });
});

describe("clientKeyWarning", () => {
  it("chave normal não gera aviso", () => {
    expect(clientKeyWarning("aw1234567890abcdef")).toBeNull();
  });

  it("campo vazio ainda não é problema — a validação de obrigatório é outra", () => {
    expect(clientKeyWarning("")).toBeNull();
  });

  it("só números é o App ID, não o Client Key", () => {
    // O portal mostra os dois na mesma tela, e colar o errado dá um
    // "client_key" seco na tela do TikTok, sem dizer o que houve.
    expect(clientKeyWarning("7412345678901234567")).toMatch(/App ID/i);
  });

  it("algo que não começa com aw levanta a dúvida", () => {
    expect(clientKeyWarning("sbaw123456")).toMatch(/começa com/i);
  });

  it("espaço em volta é apontado — colar do portal costuma trazer", () => {
    expect(clientKeyWarning(" aw1234567890abcdef ")).toMatch(/espaços/i);
  });
});
