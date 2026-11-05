import { useCallback, useEffect, useRef, useState } from "react";
import {
  generateNarration,
  type GeminiTtsModel,
  type Narration,
  type NarrationProvider,
} from "@/services/hyperframesService";
import { narrationIdentity, sameNarration, narrationResultError, type NarrationIdentity } from "../../cf-shared/narration";

interface SavedNarration {
  enabled: boolean;
  source: "generated" | "external";
  result: Narration | null;
  identity: NarrationIdentity | null;
}
const empty = (): SavedNarration => ({ enabled: true, source: "generated", result: null, identity: null });

/** Owns request lifetime so late responses never replace another script/project. */
export function useStudioNarration(text: string, voice: string, duration: number, epoch: { current: number }) {
  const [saved, setSaved] = useState<SavedNarration>(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sequence = useRef(0);
  const current = useRef({ identity: narrationIdentity(text, voice, duration), epoch: epoch.current });
  current.current = { identity: narrationIdentity(text, voice, duration), epoch: epoch.current };
  const abort = useRef<AbortController | null>(null);
  const cancel = useCallback(() => {
    sequence.current++;
    abort.current?.abort();
    abort.current = null;
    setBusy(false);
  }, []);
  useEffect(() => () => { sequence.current++; abort.current?.abort(); }, []);

  const generate = useCallback(async (
    requestedText: string,
    requestedVoice: string,
    requestedDuration: number,
    options?: { provider?: NarrationProvider; model?: GeminiTtsModel },
  ) => {
    cancel();
    const id = sequence.current;
    const project = epoch.current;
    const identity = narrationIdentity(requestedText, requestedVoice, requestedDuration);
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true); setError(null);
    setSaved({ enabled: true, source: "generated", result: null, identity: null });
    const active = () => id === sequence.current && epoch.current === project &&
      sameNarration(identity, current.current.identity);
    try {
      const result = options
        ? await generateNarration(requestedText, requestedVoice, requestedDuration, controller.signal, options)
        : await generateNarration(requestedText, requestedVoice, requestedDuration, controller.signal);
      if (!active()) throw new DOMException("A narração foi substituída por outra edição.", "AbortError");
      setSaved({ enabled: true, source: "generated", result,
        identity: narrationIdentity(result.textUsed || requestedText, requestedVoice, requestedDuration) });
      return result;
    } catch (cause) {
      if (!active()) throw new DOMException("A narração foi substituída por outra edição.", "AbortError");
      if (active()) setError(cause instanceof Error ? cause.message : "Não foi possível gerar a narração.");
      throw cause;
    } finally {
      if (id === sequence.current) { setBusy(false); abort.current = null; }
    }
  }, [cancel, epoch]);

  const setEnabled = useCallback((enabled: boolean) => {
    cancel(); setError(null); setSaved((value) => ({ ...value, enabled }));
  }, [cancel]);
  const setExternalUrl = useCallback((url: string) => {
    cancel(); setError(null);
    setSaved({ enabled: true, source: "external", identity: null,
      result: url.trim() ? { url: url.trim(), seconds: 0, captions: [], bytes: 0 } : null });
  }, [cancel]);
  const restore = useCallback((value?: Record<string, unknown>) => {
    cancel(); setError(null);
    // Legacy generated audio has no reliable text/voice identity: regenerate before export.
    const stored = value?.narrationState as SavedNarration | undefined;
    setSaved(stored && typeof stored.enabled === "boolean" ? stored : empty());
  }, [cancel]);

  const ready = saved.enabled && typeof saved.result?.url === "string" && /^https?:\/\//.test(saved.result.url) &&
    (saved.source === "external" || (sameNarration(saved.identity, current.current.identity) && !narrationResultError(saved.result, duration)));
  const result = ready ? saved.result : null;
  return { saved, enabled: saved.enabled, source: saved.source, ready, result, busy, error,
    generate, setEnabled, setExternalUrl, restore,
    needsUpdate: saved.enabled && !!saved.result && !ready };
}
