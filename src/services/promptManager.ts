import { useMemo } from "react";
import { useIdioma } from "../contexts/IdiomaContext";
import { CHAVE_DO_IDIOMA } from "../lib/i18n";
import {
  adaptUserPromptToLanguage,
  buildDynamicSystemPrompt,
  getLanguageProfile,
  normalizeAppLanguage,
  type DynamicPromptOptions,
  type LanguagePromptProfile,
  type PromptTaskDomain,
  type SupportedPromptLanguage,
} from "../../cf-shared/promptManager";

export {
  adaptUserPromptToLanguage,
  buildDynamicSystemPrompt,
  getLanguageProfile,
  normalizeAppLanguage,
  type DynamicPromptOptions,
  type LanguagePromptProfile,
  type PromptTaskDomain,
  type SupportedPromptLanguage,
};

/**
 * Lê o idioma ativo do IdiomaProvider persistido no navegador (com fallback para pmia_post_language ou pt-BR).
 */
export function getActiveAppLanguage(): SupportedPromptLanguage {
  if (typeof window === "undefined") return "pt-BR";
  try {
    const fromIdiomaProvider = localStorage.getItem(CHAVE_DO_IDIOMA);
    if (fromIdiomaProvider) {
      return normalizeAppLanguage(fromIdiomaProvider);
    }
    const fromPostLang = localStorage.getItem("pmia_post_language");
    if (fromPostLang) {
      return normalizeAppLanguage(fromPostLang);
    }
  } catch {
    // ignore storage errors
  }
  return "pt-BR";
}

/**
 * Gera um System Prompt dinâmico usando automaticamente o idioma selecionado no IdiomaProvider
 * quando `options.language` não é informado explicitamente.
 */
export function getDynamicSystemPromptForActiveLanguage(
  options: Omit<DynamicPromptOptions, "language"> & { language?: string | null },
): string {
  const effectiveLang = options.language ? normalizeAppLanguage(options.language) : getActiveAppLanguage();
  return buildDynamicSystemPrompt({
    ...options,
    language: effectiveLang,
  });
}

/**
 * Hook React integrado ao `IdiomaProvider` que fornece helpers de construção de
 * System Prompts e adaptação de prompts sincronizados em tempo real com o idioma ativo.
 */
export function useDynamicPrompt() {
  const { idioma, definirIdioma } = useIdioma();

  return useMemo(() => {
    const normalized = normalizeAppLanguage(idioma);
    const profile = getLanguageProfile(normalized);

    return {
      idioma: normalized,
      definirIdioma,
      profile,
      buildSystemPrompt: (
        options: Omit<DynamicPromptOptions, "language"> & { language?: string | null },
      ) =>
        buildDynamicSystemPrompt({
          ...options,
          language: options.language || normalized,
        }),
      adaptUserPrompt: (
        userPrompt: string,
        options: Omit<DynamicPromptOptions, "baseSystemPrompt" | "language"> & {
          language?: string | null;
        },
      ) =>
        adaptUserPromptToLanguage(userPrompt, {
          ...options,
          language: options.language || normalized,
        }),
    };
  }, [idioma, definirIdioma]);
}
