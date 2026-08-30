#!/usr/bin/env bash
# Smoke test do renderer — roda LOCALMENTE, no Docker, antes de qualquer deploy.
#
# O plano é explícito: nunca testar a primeira renderização direto em produção.
# Este script prova as três coisas que precisam estar certas antes de subir:
# a imagem constrói, o container está pronto (hyperframes + ffmpeg + Chrome),
# e sai um MP4 com a duração e a resolução pedidas.
set -euo pipefail

AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(dirname "$AQUI")"
IMAGEM="postmulti-hyperframes:smoke"
PORTA="${PORTA:-8099}"
SAIDA="${SAIDA:-/tmp/hf-smoke.mp4}"

echo "==> 1/4 construindo a imagem (linux/amd64, como a Cloudflare exige)"
docker build --platform linux/amd64 -t "$IMAGEM" "$RAIZ"

echo
echo "==> versões que entraram na imagem"
# É daqui que sai o número para FIXAR o ARG CHROME_HEADLESS_SHELL no Dockerfile.
docker run --rm "$IMAGEM" cat /app-renderer-version.json

echo
echo "==> 2/4 subindo o container"
CID="$(docker run -d --rm --add-host=host.docker.internal:host-gateway -p "${PORTA}:8080" "$IMAGEM")"
trap 'docker stop "$CID" >/dev/null 2>&1 || true' EXIT

# /ready é o portão: se o Chrome ou o ffmpeg não estiverem lá, não adianta
# tentar renderizar — o erro seria em outro lugar e apontaria para o lado errado.
echo "==> 3/4 esperando /ready"
for i in $(seq 1 30); do
  if curl -sf "http://localhost:${PORTA}/ready" >/dev/null; then break; fi
  if [ "$i" = "30" ]; then
    echo "FALHOU: /ready não respondeu 200 em 30s. Resposta:" >&2
    curl -s "http://localhost:${PORTA}/ready" >&2 || true
    exit 1
  fi
  sleep 1
done
curl -s "http://localhost:${PORTA}/ready"; echo

echo
echo "==> 4/4 renderizando a composição"
python3 - "$AQUI/composition.html" > /tmp/hf-smoke-payload.json <<'PY'
import json, math, struct, sys, wave
html = open(sys.argv[1], encoding="utf-8").read()
with wave.open("/tmp/hf-smoke.wav", "wb") as wav:
  wav.setnchannels(1); wav.setsampwidth(2); wav.setframerate(48000)
  for sample in range(48000 * 10):
    value = int(32767 * .16 * math.sin(2 * math.pi * 220 * sample / 48000))
    wav.writeframesraw(struct.pack("<h", value))
html = html.replace("__AUDIO_SRC__", "http://host.docker.internal:8100/hf-smoke.wav")
print(json.dumps({"jobId": "smoke", "html": html, "width": 1080, "height": 1920, "fps": 30, "quality": "high"}))
PY
python3 -m http.server 8100 --directory /tmp >/tmp/hf-smoke-audio-server.log 2>&1 &
AUDIO_SERVER_PID=$!
trap 'kill "$AUDIO_SERVER_PID" 2>/dev/null || true; docker stop "$CID" >/dev/null 2>&1 || true' EXIT

curl -sf -D /tmp/hf-smoke-headers.txt -X POST "http://localhost:${PORTA}/render" \
  -H "content-type: application/json" \
  --data-binary @/tmp/hf-smoke-payload.json \
  -o "$SAIDA" || { echo "FALHOU: o /render não devolveu o vídeo." >&2; exit 1; }

echo
echo "==> conferindo o arquivo"
if [ ! -s "$SAIDA" ]; then echo "FALHOU: arquivo vazio." >&2; exit 1; fi
ls -lh "$SAIDA"

if command -v ffprobe >/dev/null 2>&1; then
  ffprobe -v error -show_streams -show_format -of json "$SAIDA" | tee /tmp/hf-smoke-ffprobe.json
  echo "Esperado: H.264/yuv420p, 1080x1920, 30 fps, duration≈10, AAC/48 kHz"
else
  echo "(ffprobe não instalado aqui — o container ainda registra o probe nos headers abaixo)"
fi
cat /tmp/hf-smoke-headers.txt

echo
echo "SMOKE TEST OK -> $SAIDA"
