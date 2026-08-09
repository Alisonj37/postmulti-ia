// Client for /api/profiles. The active profile lives on the server (not in
// localStorage) because it also drives the MCP server — an AI agent
// publishing through create_post must target the same profile the user
// selected here.
import { apiFetch } from "@/lib/apiClient";

export const ALL_PROFILES = "all";

export interface Profile {
  id: string;
  name: string;
  color: string;
  createdAt: string;
}

export type Assignments = Record<string, string>;

export interface ProfilesState {
  kvConfigured: boolean;
  profiles: Profile[];
  activeProfileId: string;
  assignments: Assignments;
}

// A lista de fontes vem do servidor, não é copiada aqui: quando o WordPress
// entrou como quinta fonte, a cópia local ficou desatualizada e o TypeScript
// só reclamou na tela de Perfis. Uma definição só evita o próximo desencontro.
export type { AccountSource } from "../../cf-shared/profiles";
import type { AccountSource } from "../../cf-shared/profiles";

export function accountRef(source: AccountSource, accountId: string): string {
  return `${source}:${accountId}`;
}

async function call<T>(init: RequestInit): Promise<T> {
  const res = await apiFetch("/api/profiles", {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data as T;
}

export async function fetchProfiles(): Promise<ProfilesState> {
  return call<ProfilesState>({ method: "GET" });
}

export async function createProfile(name: string): Promise<Profile> {
  const data = await call<{ profile: Profile }>({ method: "POST", body: JSON.stringify({ name }) });
  return data.profile;
}

export async function renameProfile(id: string, name: string): Promise<Profile[]> {
  const data = await call<{ profiles: Profile[] }>({ method: "PATCH", body: JSON.stringify({ id, name }) });
  return data.profiles;
}

export async function deleteProfile(id: string): Promise<Profile[]> {
  const data = await call<{ profiles: Profile[] }>({ method: "DELETE", body: JSON.stringify({ id }) });
  return data.profiles;
}

export async function setActiveProfile(activeProfileId: string): Promise<string> {
  const data = await call<{ activeProfileId: string }>({
    method: "PATCH",
    body: JSON.stringify({ activeProfileId }),
  });
  return data.activeProfileId;
}

export async function assignAccounts(refs: string[], profileId: string | null): Promise<Assignments> {
  const data = await call<{ assignments: Assignments }>({
    method: "PATCH",
    body: JSON.stringify({ refs, profileId }),
  });
  return data.assignments;
}
