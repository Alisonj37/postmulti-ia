import { useEffect, useState } from "react";
import { getApiKey, setApiKeyLocal, removeApiKeyLocal } from "@/services/apiKeyService";
import { parseTetoUsd } from "../../cf-shared/custoEmDinheiro";

export const TETO_KEY = "teto_gasto_usd";

/** Hook simples para ler o teto de gasto por geração configurado em Configurações. */
export function useTetoGastoUsd(): number | null {
  const [tetoUsd, setTetoUsd] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    getApiKey(TETO_KEY)
      .then((raw) => {
        if (!alive) return;
        setTetoUsd(parseTetoUsd(raw));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  return tetoUsd;
}

export async function salvarTetoGastoUsd(raw: string): Promise<number | null> {
  const parsed = parseTetoUsd(raw);
  if (parsed === null) {
    await removeApiKeyLocal(TETO_KEY);
    return null;
  }
  await setApiKeyLocal(TETO_KEY, String(parsed));
  return parsed;
}
