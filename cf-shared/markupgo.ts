// Minimal server-side MarkupGo client — renders an HTML string to a hosted
// PNG URL. Used by the generate_carousel MCP tool. Mirrors
// src/services/markupgoService.ts's renderHtmlToImageUrl, but takes an
// explicit API key (read from the server-side KV "api_keys" store) instead
// of the browser's apiKeyService.

const BASE_URL = "https://api.markupgo.com/api/v1";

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
  return task.url;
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
  return task.url;
}
