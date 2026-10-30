#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
command -v docker >/dev/null || { echo "Instale Docker Engine e Docker Compose V2 antes de continuar."; exit 1; }
docker compose version >/dev/null
command -v openssl >/dev/null || { echo "Instale openssl."; exit 1; }
domain="${1:-}"
if [[ ! "$domain" =~ ^[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?$ ]] || [[ "$domain" != *.* ]]; then
  echo "Uso: bash scripts/vps-install.sh app.seu-dominio.com"; exit 1
fi
umask 077
if [[ ! -e .env.vps ]]; then
  {
    echo "POSTMULTI_DOMAIN=$domain"
    for key in APP_PASSWORD MCP_ACCESS_TOKEN CRON_SECRET HYPERFRAMES_SECRET VIDEO_EDITOR_SECRET; do
      echo "$key=$(openssl rand -hex 32)"
    done
    echo "VPS_CRON_ENABLED=false"
    echo "VPS_CRON_INTERVAL_SECONDS=60"
    echo "VPS_MAX_REQUEST_BYTES=134217728"
    echo "PMIA_CONTAS=false"
    echo "PMIA_DONO_EMAIL="
    echo "CF_AI_ACCOUNT_ID="
    echo "CF_AI_API_TOKEN="
  } > .env.vps
  echo "Configuração criada em .env.vps (modo 600). Guarde-a em local privado."
fi
docker compose --env-file .env.vps -f docker-compose.vps.yml config --quiet
echo "Configuração validada. Durante a preparação, o agendador fica desativado."
echo "1. Leia docs/migracao-vps.md e importe os dados antes de iniciar o aplicativo."
echo "2. Construa: docker compose --env-file .env.vps -f docker-compose.vps.yml build"
echo "3. Inicie: docker compose --env-file .env.vps -f docker-compose.vps.yml up -d"
echo "4. Ative cron e faça o corte somente após validar os serviços."
