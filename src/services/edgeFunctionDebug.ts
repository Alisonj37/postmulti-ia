/**
 * DEBUG TEMPORÁRIO — Logs detalhados para Edge Functions
 * Remover quando o debug estiver concluído.
 */
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface InvokeResult<T = any> {
  data: T | null;
  error: any;
}

/**
 * Wrapper around supabase.functions.invoke that shows detailed
 * error toasts including function name, status, and full message.
 */
export async function invokeEdgeFunction<T = any>(
  functionName: string,
  body: Record<string, unknown>
): Promise<InvokeResult<T>> {
  console.log(`[EdgeFn] Chamando "${functionName}"`, body);

  try {
    const { data, error } = await supabase.functions.invoke(functionName, { body });

    if (error) {
      const statusCode = (error as any)?.status || (error as any)?.code || "N/A";
      const errorMsg = typeof error === "object" && "message" in error
        ? (error as any).message
        : JSON.stringify(error);

      console.error(`[EdgeFn ERROR] Função: ${functionName} | Status: ${statusCode} | Erro: ${errorMsg}`, error);
      toast.error(`🔴 EdgeFn "${functionName}" falhou\nStatus: ${statusCode}\n${errorMsg}`, {
        duration: 12000,
      });

      return { data: null, error };
    }

    // Check for application-level errors in the response body
    if (data && typeof data === "object" && "error" in data && (data as any).error) {
      const appError = (data as any).error;
      console.error(`[EdgeFn APP ERROR] Função: ${functionName} | Erro: ${appError}`, data);
      toast.error(`🟠 EdgeFn "${functionName}" retornou erro\n${appError}`, {
        duration: 12000,
      });
    } else {
      console.log(`[EdgeFn OK] "${functionName}" respondeu com sucesso`, data);
    }

    return { data, error: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[EdgeFn CATCH] Função: ${functionName} | Exception: ${msg}`, err);
    toast.error(`🔴 EdgeFn "${functionName}" exception\n${msg}`, {
      duration: 12000,
    });
    return { data: null, error: err };
  }
}

/**
 * Fetch API keys from user_api_keys table for use in edge function calls.
 */
export async function fetchApiKeysForEdge(): Promise<{
  openaiApiKey?: string;
  geminiApiKey?: string;
  groqApiKey?: string;
}> {
  try {
    const { data, error } = await supabase
      .from("user_api_keys")
      .select("api_key_name, api_key_value")
      .eq("user_key", "default")
      .in("api_key_name", ["openai", "gemini", "groq"]);

    if (error) {
      console.warn("[fetchApiKeysForEdge] Erro ao buscar chaves:", error);
      return {};
    }

    const keys: Record<string, string> = {};
    for (const row of data || []) {
      keys[row.api_key_name] = row.api_key_value;
    }

    return {
      openaiApiKey: keys["openai"],
      geminiApiKey: keys["gemini"],
      groqApiKey: keys["groq"],
    };
  } catch (err) {
    console.warn("[fetchApiKeysForEdge] Exception:", err);
    return {};
  }
}
