// Calls the app's Cloudflare AI functions (/api/*), attaching the owner session
// and the API keys saved in Settings. Replaces the old Supabase edge invoker.
import { toast } from "sonner";
import { apiFetch } from "@/lib/apiClient";
import { getAllApiKeys } from "./apiKeyService";

interface InvokeResult<T = unknown> {
  data: T | null;
  error: unknown;
}

export interface GenerateImageResponse {
  error?: string;
  imageUrl?: string;
  imageUrls?: string[];
  images?: string[];
}

export interface GenerateHashtagsResponse {
  hashtags?: string[];
}

export function edgeErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message || fallback;
  if (typeof error === "string") return error || fallback;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return fallback;
}

// Map the stored key names to the body fields the functions expect.
function keysForBody(): Record<string, string> {
  const k = getAllApiKeys();
  const out: Record<string, string> = {};
  if (k.openai) out.openaiApiKey = k.openai;
  if (k.openrouter) out.openrouterApiKey = k.openrouter;
  if (k.invideo) out.invideoApiKey = k.invideo;
  if (k.did) out.didApiKey = k.did;
  if (k.kieai) out.kieaiApiKey = k.kieai;
  if (k.markupgo) out.markupgoApiKey = k.markupgo;
  return out;
}

export async function invokeEdgeFunction<T = unknown>(
  functionName: string,
  body: Record<string, unknown>
): Promise<InvokeResult<T>> {
  console.log(`[API] Chamando "/api/${functionName}"`, body);

  try {
    const res = await apiFetch(`/api/${functionName}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...keysForBody(), ...body }),
    });

    const data = await res.json().catch(() => null);

    if (!res.ok) {
      const errorMsg = (data && (data.error as string)) || `Status ${res.status}`;
      console.error(`[API ERROR] "${functionName}" | ${res.status} | ${errorMsg}`);
      toast.error(`🔴 "${functionName}" falhou\n${errorMsg}`, { duration: 12000 });
      return { data: null, error: errorMsg };
    }

    if (data && typeof data === "object" && "error" in data && data.error) {
      console.error(`[API APP ERROR] "${functionName}"`, data.error);
      toast.error(`🟠 "${functionName}": ${data.error}`, { duration: 12000 });
    }

    return { data: data as T, error: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[API CATCH] "${functionName}": ${msg}`);
    toast.error(`🔴 "${functionName}" erro\n${msg}`, { duration: 12000 });
    return { data: null, error: err };
  }
}

/** API keys for edge-function calls, now sourced from Settings (localStorage). */
export async function fetchApiKeysForEdge(): Promise<{
  openaiApiKey?: string;
  openrouterApiKey?: string;
  kieaiApiKey?: string;
}> {
  const k = getAllApiKeys();
  return { openaiApiKey: k.openai, openrouterApiKey: k.openrouter, kieaiApiKey: k.kieai };
}
