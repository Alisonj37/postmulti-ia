import { VPS_COMPOSE } from "./vpsCompose";
// Backup completo da instalação e preparação do PostMulti IA + OpenBot para VPS.
// Permite exportar e importar todo o banco KV (chaves de API, contas, sites WordPress,
// automações, perfis, chaves restritas do Hermes e histórico) e gerar os scripts
// prontos de instalação em VPS Linux (Docker Compose + Systemd 24/7).

import type { KVNamespace } from "./kvStore";

interface KVWithList extends KVNamespace {
  list?(options?: { prefix?: string; cursor?: string }): Promise<{ keys: { name: string; expiration?: number }[]; cursor?: string; list_complete?: boolean }>;
}

export interface VpsKvSnapshot {
  version: "3.0-vps";
  exportedAt: string;
  totalKeys: number;
  entries: Record<string, string>;
  expirations: Record<string, number>;
  sha256: string;
}

/**
 * Exporta todas as chaves de configuração, contas, sites WordPress, automações
 * e credenciais do KV para um snapshot JSON portátil para a VPS.
 */
export async function exportKvSnapshot(kv: KVWithList | undefined): Promise<VpsKvSnapshot> {
  const entries: Record<string, string> = Object.create(null);
  if (!kv) throw new Error("Armazenamento indisponível.");
  const expirations: Record<string, number> = Object.create(null);
  if (!kv.list) throw new Error("Backup completo exige listagem paginada.");
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    const page = await kv.list({ prefix: "", cursor });
    for (const item of page.keys) {
      const raw = await kv.get(item.name);
      if (raw === null) {
        if (item.expiration && item.expiration <= Date.now() / 1000) continue;
        throw new Error("Os dados mudaram durante o backup. Pause gravações e repita.");
      }
      entries[item.name] = raw;
      if(item.expiration) expirations[item.name] = item.expiration;
    }
    cursor = page.list_complete === false ? page.cursor : undefined;
    if (page.list_complete === false && (!cursor || seen.has(cursor))) throw new Error("Cursor inválido no backup.");
    if (cursor) seen.add(cursor);
  } while (cursor);

  return {
    version: "3.0-vps",
    exportedAt: new Date().toISOString(),
    totalKeys: Object.keys(entries).length,
    entries, expirations, sha256: await snapshotHash(entries, expirations),
  };
}

/**
 * Restaura um snapshot JSON no KV da VPS (ou conta), preservando todas as conexões
 * e configurações sem quebrar nada.
 */
export async function importKvSnapshot(
  kv: KVNamespace | undefined,
  entries: Record<string, unknown>,
  meta: { totalKeys?: number; expirations?: Record<string, number>; sha256?: string } = {},
): Promise<{ restoredKeys: number; keys: string[] }> {
  const transactional = kv as KVNamespace & { restore?: (data: Record<string, string>, ttl: Record<string, number>) => Promise<void> };
  if (!transactional?.restore) throw new Error("A restauração exige armazenamento transacional offline.");
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) throw new Error("Backup inválido.");
  const keys = Object.keys(entries), expirations = meta.expirations || {};
  if (keys.length > 100000 || (meta.totalKeys !== undefined && meta.totalKeys !== keys.length)) throw new Error("Contagem inválida.");
  for (const key of keys) {
    if (!key || key.length > 4096 || typeof entries[key] !== "string") throw new Error("Entrada inválida.");
    if (expirations[key] !== undefined && (!Number.isFinite(expirations[key]) || expirations[key] <= 0)) throw new Error("Expiração inválida.");
  }
  const data = entries as Record<string, string>;
  if (meta.sha256 && meta.sha256 !== await snapshotHash(data, expirations)) throw new Error("Checksum inválido.");
  await transactional.restore(data, expirations);
  return { restoredKeys: keys.length, keys };
}

export function buildVpsDockerComposeYaml(_options: { domain?: string; mcpAccessToken?: string; hermesScopedToken?: string }): string {
  return VPS_COMPOSE;
}
export function buildVpsInstallScript(_options: { appOrigin: string; hermesToken?: string }): string {
  return '#!/usr/bin/env bash\nset -euo pipefail\nexec bash scripts/vps-install.sh "$@"\n';
}

export async function snapshotHash(entries: Record<string,string>, expirations: Record<string,number> = {}): Promise<string> {
  const data=JSON.stringify(Object.keys(entries).sort().map(k=>[k,entries[k],expirations[k]||null]));
  const result=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(data));
  return Array.from(new Uint8Array(result),b=>b.toString(16).padStart(2,"0")).join("");
}
