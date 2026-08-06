// Minimal server-side MarkupGo client — renders an HTML string to a hosted
// PNG URL. Used by the generate_carousel MCP tool. Mirrors
// src/services/markupgoService.ts's renderHtmlToImageUrl, but takes an
// explicit API key (read from the server-side KV "api_keys" store) instead
// of the browser's apiKeyService.

const BASE_URL = "https://api.markupgo.com/api/v1";

// POR QUE ESTA ESPERA EXISTE (não é retry defensivo — é a operação terminando):
//
// O POST /image do MarkupGo devolve um objeto Task assim que o pedido é
// aceito. O `url` que vem nessa resposta é o ENDEREÇO FUTURO do arquivo: a
// renderização e a publicação em files.markupgo.com acontecem depois. Este
// módulo devolvia esse `url` cru, ou seja, prometia "aqui está a imagem"
// quando na verdade era "aqui estará a imagem".
//
// Quem consome não tem como saber disso e passa a URL adiante na hora — a
// Graph API da Meta busca o arquivo em seguida, não encontra, e o Story falha
// com "a URL da mídia respondeu 404". O formato feed (1080x1080) costumava
// escapar porque renderiza mais rápido; o story (1080x1920, 78% mais pixels)
// demora mais e perde a corrida com muito mais frequência. Mesma task, mesmo
// path — só o tempo de render diferente.
//
// A correção é fazer a função cumprir o contrato que ela já anunciava:
// só retornar quando o arquivo estiver de fato buscável por terceiros.
const READY_MAX_ATTEMPTS = 15;
const READY_INTERVAL_MS = 800;

/**
 * Só devolve quando um GET/HEAD de fora enxerga o arquivo. Falha com uma
 * mensagem explícita em vez de entregar uma URL que ainda vai dar 404 para
 * quem for buscá-la (Meta, LinkedIn, navegador do usuário).
 */
export async function waitUntilImageIsFetchable(url: string): Promise<string> {
  for (let attempt = 0; attempt < READY_MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, { method: "HEAD" });
      if (res.ok) return url;
      // 404/403 aqui é o arquivo ainda não publicado — qualquer outro status
      // também só se resolve esperando, então o tratamento é o mesmo.
    } catch {
      // Falha de rede na checagem não é motivo para desistir do arquivo.
    }
    await new Promise((r) => setTimeout(r, READY_INTERVAL_MS));
  }
  throw new Error(
    `A imagem gerada não ficou disponível a tempo em ${url} — o MarkupGo aceitou o pedido mas não publicou o arquivo em ${(READY_MAX_ATTEMPTS * READY_INTERVAL_MS) / 1000}s. Tente gerar de novo.`,
  );
}

export async function renderHtmlToImageUrl(apiKey: string, html: string, width = 1080, height = 1080): Promise<string> {
  const res = await fetch(`${BASE_URL}/image`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey },
    body: JSON.stringify({
      source: { type: "html", data: html },
      options: { properties: { format: "png", quality: 90, width, height, clip: true } },
    }),
  });
  if (!res.ok) throw new Error(`MarkupGo erro: ${res.status} – ${await res.text()}`);
  const task = (await res.json().catch(() => ({}))) as { url?: string };
  if (!task.url) throw new Error("MarkupGo não retornou a URL da imagem");
  return waitUntilImageIsFetchable(task.url);
}

/**
 * Renderiza um template hospedado no MarkupGo (o desenho está na conta do
 * usuário; aqui só mandamos o ID e as variáveis).
 *
 * width/height são opcionais de propósito: o template já tem a própria tela, e
 * mandar um tamanho diferente faria o MarkupGo recortar a arte. Só passe se
 * quiser mesmo forçar outro formato.
 */
export async function renderTemplateToImageUrl(
  apiKey: string,
  templateId: string,
  context: Record<string, unknown>,
  width?: number,
  height?: number,
): Promise<string> {
  const body: Record<string, unknown> = {
    source: { type: "template", data: { id: templateId, context } },
  };
  if (width && height) {
    body.options = { properties: { format: "png", quality: 90, width, height, clip: true } };
  }

  const res = await fetch(`${BASE_URL}/image`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`MarkupGo template ${templateId} erro: ${res.status} – ${await res.text()}`);
  }
  const task = (await res.json().catch(() => ({}))) as { url?: string };
  if (!task.url) throw new Error(`MarkupGo não retornou a URL da imagem para o template ${templateId}`);
  return waitUntilImageIsFetchable(task.url);
}
