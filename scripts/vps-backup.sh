#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
base="${1:?Informe diretório privado para o backup}"
mkdir -p "$base"
base="$(cd "$base" && pwd)"
backup="$base/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -m 700 "$backup"
compose=(docker compose --env-file .env.vps -f docker-compose.vps.yml)
docker pull alpine:3.22 >/dev/null
mapfile -t running < <("${compose[@]}" ps --status running --services | sed -n '/^postmulti-app$/p;/^openbot$/p')
resume() { if (( ${#running[@]} )); then "${compose[@]}" start "${running[@]}" >/dev/null; fi; }
trap resume EXIT
if (( ${#running[@]} )); then "${compose[@]}" stop "${running[@]}"; fi
for service in postmulti-app openbot; do
  container="$("${compose[@]}" ps --all --quiet "$service")"
  [[ -n "$container" ]] || { echo "Contêiner ausente: $service"; exit 1; }
  volume="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$container")"
  [[ -n "$volume" ]] || { echo "Volume persistente ausente: $service"; exit 1; }
  docker run --rm --network none -v "$volume:/data:ro" -v "$backup:/backup" alpine:3.22 \
    tar -czf "/backup/$service.tar.gz" -C /data .
done
cp .env.vps "$backup/environment.vps"
chmod 600 "$backup"/*
(cd "$backup" && sha256sum *.tar.gz environment.vps > SHA256SUMS)
echo "Backup consistente criado em $backup. Copie-o para outro servidor ou armazenamento privado."
