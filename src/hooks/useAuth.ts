import { useState, useEffect, useCallback } from "react";
import {
  fetchAuthStatus,
  login as apiLogin,
  clearSessionToken,
} from "@/lib/apiClient";

export interface AuthState {
  loading: boolean;
  // Whether the app is locked down (APP_PASSWORD configured on the server).
  required: boolean;
  // Whether the current visitor is allowed in (owner logged in, or app open).
  authed: boolean;
}

export function useAuth() {
  const [state, setState] = useState<AuthState>({ loading: true, required: false, authed: false });

  const refresh = useCallback(async () => {
    const status = await fetchAuthStatus();
    setState({ loading: false, required: status.required, authed: status.authed || !status.required });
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
