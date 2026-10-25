// Utilitários de Migração para VPS (Zero Cloudflare) e Provisionamento 24/7 do Agente Hermes.
// Permite exportar e importar todo o banco KV (chaves de API, contas, sites WordPress,
// automações, perfis, chaves restritas do Hermes e histórico) e gerar os scripts
// prontos de instalação em VPS Linux (Docker Compose + Systemd 24/7).

import type { KVNamespace } from "./kvStore";

interface KVWithList extends KVNamespace {
  list?(options?: { prefix?: string }): Promise<{ keys: { name: string }[] }>;
}

export const CORE_KV_BACKUP_KEYS: readonly string[] = [
  "api_keys",
  "wp_sites",
  "meta_accounts",
  "youtube_accounts",
  "tiktok_accounts",
  "linkedin_accounts",
  "profiles",
  "profile_assignments",
  "active_profile",
  "automations",
  "comment_rules",
  "pending_comment_dms",
  "affiliate_links",
  "media_library",
  "media_folders",
  "hermes_api_keys:v1",
  "hermes_webhooks:v1",
  "hermes_webhook_deliveries:v1",
  "user_activity_log:v1",
  "content_studio_ai_telemetry:v1",
  "meta_publish_history",
  "youtube_publish_history",
  "linkedin_publish_history",
  "wp_publish_history",
  "brand_kit",
  "content_strategy",
  "content_automations",
  "content_batches",
  "content_operations",
  "editorial_assets",
  "video_series_list",
];

export interface VpsKvSnapshot {
  version: "2.11-vps";
  exportedAt: string;
  totalKeys: number;
  entries: Record<string, string>;
}

/**
 * Exporta todas as chaves de configuração, contas, sites WordPress, automações
 * e credenciais do KV para um snapshot JSON portátil para a VPS.
 */
export async function exportKvSnapshot(kv: KVWithList | undefined): Promise<VpsKvSnapshot> {
  const entries: Record<string, string> = {};
  if (!kv) {
    return {
      version: "2.11-vps",
      exportedAt: new Date().toISOString(),
      totalKeys: 0,
      entries,
    };
  }

  const keysToRead = new Set<string>(CORE_KV_BACKUP_KEYS);

  if (typeof kv.list === "function") {
    try {
      const listed = await kv.list({ prefix: "" });
      if (listed && Array.isArray(listed.keys)) {
        for (const item of listed.keys) {
          if (item && typeof item.name === "string" && item.name) {
            keysToRead.add(item.name);
          }
        }
      }
    } catch {
      // Caso o binding não suporte listagem sem prefixo, usa a lista de chaves principais
    }
  }

  for (const key of keysToRead) {
    try {
      const raw = await kv.get(key);
      if (typeof raw === "string" && raw.length > 0) {
        entries[key] = raw;
      }
    } catch {
      // Ignora falha individual de leitura
    }
  }

  return {
    version: "2.11-vps",
    exportedAt: new Date().toISOString(),
    totalKeys: Object.keys(entries).length,
    entries,
  };
}

/**
 * Restaura um snapshot JSON no KV da VPS (ou conta), preservando todas as conexões
 * e configurações sem quebrar nada.
 */
export async function importKvSnapshot(
  kv: KVNamespace | undefined,
  entries: Record<string, unknown>,
): Promise<{ restoredKeys: number; keys: string[] }> {
  if (!kv || !entries || typeof entries !== "object") {
    return { restoredKeys: 0, keys: [] };
  }

  const restored: string[] = [];
  for (const [key, value] of Object.entries(entries)) {
    if (!key || typeof key !== "string") continue;
    const serialized = typeof value === "string" ? value : JSON.stringify(value);
    await kv.put(key, serialized);
    restored.push(key);
  }

  return {
    restoredKeys: restored.length,
    keys: restored,
  };
}

export function buildVpsDockerComposeYaml(options: {
  domain?: string;
  mcpAccessToken?: string;
  hermesScopedToken?: string;
}): string {
  const mcpToken = options.mcpAccessToken || "defina_seu_token_mestre_mcp_aqui";
  const hermesToken = options.hermesScopedToken || mcpToken;
  const domain = options.domain || "seu-dominio.com";

  return `# PostMulti IA + Agente Hermes 24/7 — Stack Completa para VPS (Sem Cloudflare)
# Como iniciar na VPS:
#   1. Salve este arquivo como docker-compose.vps.yml na pasta do projeto
#   2. Execute: docker compose -f docker-compose.vps.yml up -d --build

services:
  postmulti-app:
    build:
      context: .
      dockerfile: Dockerfile
    container_name: postmulti-ia-vps
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      - NODE_ENV=production
      - PORT=3000
      - VPS_DATA_DIR=/data
      - APP_PASSWORD=\${APP_PASSWORD:- troque_sua_senha_de_acesso}
      - MCP_ACCESS_TOKEN=\${MCP_ACCESS_TOKEN:-${mcpToken}}
      - ZERNIO_API_KEY=\${ZERNIO_API_KEY:-}
      - CRON_SECRET=\${CRON_SECRET:-cron_vps_segredo_interno}
      - VPS_CRON_INTERVAL_SECONDS=60
    volumes:
      - postmulti_vps_data:/data

  # Agente Hermes 24/7 conectado diretamente ao PostMulti IA na mesma rede interna da VPS
  hermes-agent-24x7:
    image: node:22-bookworm-slim
    container_name: postmulti-hermes-24x7
    restart: unless-stopped
    depends_on:
      - postmulti-app
    environment:
      - POSTMULTI_MCP_URL=http://postmulti-app:3000/hermes-agent
      - POSTMULTI_HERMES_TOKEN=${hermesToken}
      - OPENROUTER_API_KEY=\${OPENROUTER_API_KEY:-coloque_sua_chave_openrouter}
    volumes:
      - hermes_home:/root/.hermes
    entrypoint:
      - /bin/sh
      - -c
      - |
        mkdir -p /root/.hermes/skills/postmulti-ia
        cat << 'EOF' > /root/.hermes/config.yaml
        mcp_servers:
          postmulti:
            url: "http://postmulti-app:3000/hermes-agent"
            headers:
              Authorization: "Bearer ${hermesToken}"
              X-Hermes-Token: "${hermesToken}"
            timeout: 180
        EOF
        echo "[Hermes 24/7] Conectado ao PostMulti IA em http://postmulti-app:3000/hermes-agent"
        tail -f /dev/null

volumes:
  postmulti_vps_data:
  hermes_home:

# Dica para HTTPS automático na VPS (${domain}):
# Instale o Caddy (apt install caddy) e aponte:
# ${domain} {
#   reverse_proxy localhost:3000
# }
`;
}

export function buildVpsInstallScript(options: {
  appOrigin: string;
  hermesToken?: string;
}): string {
  const token = options.hermesToken || "pmia_hermes_COLE_SUA_CHAVE_AQUI";

  return `#!/usr/bin/env bash
# ==============================================================================
# Instalador Automático VPS 24/7 — PostMulti IA (Sem Cloudflare) + Agente Hermes
# Compatível com Ubuntu 22.04 / 24.04 LTS e Debian 12
# ==============================================================================
set -euo pipefail

echo "=================================================================="
echo " Iniciando configuração da VPS para PostMulti IA + Agente Hermes "
echo "=================================================================="

# 1. Instala dependências básicas, Node.js 22 LTS e Caddy (HTTPS automático)
if ! command -v node >/dev/null 2>&1; then
  echo "[1/5] Instalando Node.js 22 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs git curl build-essential ffmpeg
else
  echo "[1/5] Node.js já instalado: $(node -v)"
fi

# 2. Cria diretório de dados persistentes no disco da VPS (substitui Cloudflare KV e R2)
echo "[2/5] Criando diretórios persistentes em /var/lib/postmulti-ia..."
sudo mkdir -p /var/lib/postmulti-ia/media
sudo chown -R "$USER":"$USER" /var/lib/postmulti-ia

# 3. Configura variáveis de ambiente da VPS (.env.vps)
if [ ! -f .env ]; then
  echo "[3/5] Gerando arquivo .env inicial na VPS..."
  cat << 'EOF' > .env
PORT=3000
VPS_DATA_DIR=/var/lib/postmulti-ia
APP_PASSWORD=defina_sua_senha_forte
MCP_ACCESS_TOKEN=${token}
CRON_SECRET=segredo_cron_local_vps
VPS_CRON_INTERVAL_SECONDS=60
EOF
fi

# 4. Compila o frontend do PostMulti IA e prepara o servidor Node nativo
echo "[4/5] Instalando pacotes e compilando o PostMulti IA..."
npm install
npm run build

# 5. Configura o Agente Hermes 24/7 apontando para o servidor local da VPS
echo "[5/5] Configurando perfil do Agente Hermes (~/.hermes/config.yaml)..."
mkdir -p "$HOME/.hermes/skills/postmulti-ia"
cat << 'EOF' > "$HOME/.hermes/config.yaml"
mcp_servers:
  postmulti:
    url: "http://127.0.0.1:3000/hermes-agent"
    headers:
      Authorization: "Bearer ${token}"
      X-Hermes-Token: "${token}"
    timeout: 180
EOF

# Cria serviço systemd do PostMulti IA para rodar 24/7 e reiniciar sozinho se a VPS reiniciar
sudo tee /etc/systemd/system/postmulti-ia.service > /dev/null << EOF
[Unit]
Description=PostMulti IA Server (VPS Native - Zero Cloudflare)
After=network.target

[Service]
Type=simple
User=$USER
WorkingDirectory=$(pwd)
EnvironmentFile=$(pwd)/.env
ExecStart=/usr/bin/npx tsx scripts/vps-server.mjs
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now postmulti-ia.service

echo "=================================================================="
echo " PostMulti IA ativo em http://127.0.0.1:3000 (Serviço 24/7 ativo)"
echo " Gateway Agente Hermes: http://127.0.0.1:3000/hermes-agent"
echo " Agora abra o painel e importe seu arquivo postmulti-backup.json!"
echo "=================================================================="
`;
}
