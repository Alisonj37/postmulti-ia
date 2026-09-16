// Extração segura de uma fonte do YouTube. A URL fornecida nunca é buscada
// diretamente: primeiro vira um ID de vídeo e só então usamos hosts fixos.

export interface YouTubeCaptionTrack {
  baseUrl: string;
  languageCode: string;
  name?: string;
  kind?: string;
}

export function extractYouTubeVideoId(value: string): string | null {
  const raw = String(value || "").trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw); } catch { return null; }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  let id = "";
  if (host === "youtu.be") id = url.pathname.split("/").filter(Boolean)[0] || "";
  if (host === "youtube.com" || host.endsWith(".youtube.com")) {
    id = url.searchParams.get("v") || "";
    if (!id) {
      const parts = url.pathname.split("/").filter(Boolean);
      if (["shorts", "embed", "live"].includes(parts[0])) id = parts[1] || "";
    }
  }
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

function jsonArrayAfter(source: string, marker: string): unknown[] {
  const markerIndex = source.indexOf(marker);
  if (markerIndex < 0) return [];
  const start = source.indexOf("[", markerIndex + marker.length);
  if (start < 0) return [];
  let inString = false;
  let escaped = false;
  let depth = 0;
  for (let index = start; index < source.length; index++) {
    const char = source[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "[") depth++;
    else if (char === "]") {
      depth--;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(source.slice(start, index + 1));
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      }
    }
  }
  return [];
}

export function parseCaptionTracks(watchHtml: string): YouTubeCaptionTrack[] {
  const tracks = jsonArrayAfter(String(watchHtml || ""), '"captionTracks":');
  return tracks
    .map((item) => item as Record<string, unknown>)
    .filter((item) => typeof item.baseUrl === "string" && /^https:\/\/[^/]*youtube\.com\//i.test(item.baseUrl))
    .map((item) => ({
      baseUrl: String(item.baseUrl),
      languageCode: String(item.languageCode || ""),
      name: typeof item.name === "object" && item.name
        ? String((item.name as { simpleText?: string }).simpleText || "")
        : undefined,
      kind: item.kind ? String(item.kind) : undefined,
    }));
}

export function chooseCaptionTrack(tracks: YouTubeCaptionTrack[], preferred = ["pt-BR", "pt", "en"]): YouTubeCaptionTrack | null {
  for (const language of preferred) {
    const exact = tracks.find((track) => track.languageCode.toLowerCase() === language.toLowerCase() && track.kind !== "asr");
    if (exact) return exact;
    const any = tracks.find((track) => track.languageCode.toLowerCase().startsWith(language.toLowerCase()));
    if (any) return any;
  }
  return tracks.find((track) => track.kind !== "asr") || tracks[0] || null;
}

function decodeEntities(value: string): string {
  return value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

export function transcriptFromJson3(payload: unknown, maxChars = 60000): string {
  const events = Array.isArray((payload as { events?: unknown[] } | null)?.events)
    ? (payload as { events: unknown[] }).events
    : [];
  const lines: string[] = [];
  for (const event of events) {
    const segments = Array.isArray((event as { segs?: unknown[] })?.segs) ? (event as { segs: unknown[] }).segs : [];
    const line = segments.map((segment) => String((segment as { utf8?: unknown }).utf8 || "")).join("").replace(/\s+/g, " ").trim();
    if (line && line !== "[Música]" && lines[lines.length - 1] !== line) lines.push(decodeEntities(line));
    if (lines.join(" ").length >= maxChars) break;
  }
  return lines.join(" ").slice(0, maxChars).trim();
}
