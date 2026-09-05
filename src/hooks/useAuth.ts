import { useState, useEffect, useCallback } from "react";
import {
  fetchAuthStatus,
  login as apiLogin,
  clearSessionToken,
} from "@/lib/apiClient";
import { syncApiKeysFromServer } from "@/services/apiKeyService";

export interface AuthState {
  loading: boolean;
  // Whether the app is locked down (APP_PASSWORD configured on the server).
  required: boolean;
  // Whether the current visitor is allowed in (owner logged in, or app open).
  authed: boolean;
  /** A instalação usa contas de cliente: a tela de login pede e-mail, não a senha do dono. */
  contas: boolean;
}

export function useAuth() {
  const [state, setState] = useState<AuthState>({ loading: true, required: false, authed: false, contas: false });

  const refresh = useCallback(async () => {
    const status = await fetchAuthStatus();
    const authed = status.authed || !status.required;
    setState({ loading: false, required: status.required, authed, contas: !!status.contas });
    // Once the owner is in, pull their API keys from the server (cross-device).
    if (authed) syncApiKeysFromServer().catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = useCallback(
    async (password: string) => {
      await apiLogin(password);
      await refresh();
    },
    [refresh]
  );

  const signOut = useCallback(async () => {
    clearSessionToken();
    setState((s) => ({ ...s, authed: !s.required }));
  }, []);

  return { ...state, login, signOut, refresh };
}
