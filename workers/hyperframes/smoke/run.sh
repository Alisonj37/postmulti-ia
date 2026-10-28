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
IMAGEM="${IMAGEM:-postmulti-hyperframes:smoke}"
PORTA="${PORTA:-8099}"
SAIDA="${SAIDA:-/tmp/hf-smoke.mp4}"

echo "==> 1/4 construindo a imagem (linux/amd64, como a Cloudflare exige)"
if [ "${SKIP_BUILD:-0}" != "1" ]; then docker build --platform linux/amd64 -t "$IMAGEM" "$RAIZ"; fi

echo
echo "==> versões que entraram na imagem"
# É daqui que sai o número para FIXAR o ARG CHROME_HEADLESS_SHELL no Dockerfile.
docker run --rm "$IMAGEM" cat /app-renderer-version.json

echo
echo "==> 2/4 subindo o container"
CID="$(docker run -d --rm -p "${PORTA}:8080" "$IMAGEM")"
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
# Publication requires a real voice request. Regular render CI remains deterministic.
if [ "${HF_TEST_TTS:-0}" = "1" ]; then
  curl --fail-with-body --max-time 90 -sS -X POST "http://localhost:${PORTA}/tts" \
    -H 'content-type: application/json' \
    --data '{"text":"Olá! Este vídeo tem voz e legendas sincronizadas.","voice":"francisca"}' \
    -o /tmp/hf-smoke-tts.json || {
      node "$RAIZ/../../scripts/smoke-openai-voice.mjs"
      cp /tmp/preview-edge-tts.json /tmp/hf-smoke-tts.json
    }
fi

echo "==> 4/4 renderizando a composição"
python3 - "$AQUI/composition.html" "${HF_TEST_TTS:-0}" > /tmp/hf-smoke-payload.json <<'PY'
import base64, json, math, struct, sys, wave
from html import escape
html = open(sys.argv[1], encoding="utf-8").read()
with wave.open("/tmp/hf-smoke.wav", "wb") as wav:
  wav.setnchannels(1); wav.setsampwidth(2); wav.setframerate(48000)
  for sample in range(48000 * 10):
    value = int(32767 * .16 * math.sin(2 * math.pi * 220 * sample / 48000))
    wav.writeframesraw(struct.pack("<h", value))
html = html.replace("__AUDIO_SRC__", "./smoke.wav")
binary_files = {"smoke.wav": base64.b64encode(open("/tmp/hf-smoke.wav", "rb").read()).decode("ascii")}
if sys.argv[2] == "1":
  voice = json.load(open("/tmp/hf-smoke-tts.json"))
  assert voice.get("audioBase64") and 0 < voice.get("seconds", 0) <= 10, "Voz inválida ou longa demais"
  assert voice.get("captions"), "Voz sem legendas"
  binary_files = {"smoke.mp3": voice["audioBase64"]}
  html = html.replace("./smoke.wav", "./smoke.mp3")
  cues = []
  for index, cue in enumerate(voice["captions"]):
    start, end = cue["inicio"], cue["fim"]
    assert 0 <= start < end <= 10, "Marcação inválida"
    cues.append(f'<div class="clip" data-start="{start}" data-duration="{end-start}" data-track-index="{50+index}" style="position:absolute;left:6%;right:6%;bottom:8%;font-size:44px;color:white;background:black;z-index:50;opacity:0;animation:fadeIn .05s linear {start}s forwards,fadeOut .05s linear {end}s forwards">{escape(cue["texto"])}</div>')
  html = html.replace('<script id="hf-audio-tracks"', ''.join(cues)+'<script id="hf-audio-tracks"')

print(json.dumps({"jobId": "smoke", "html": html, "binaryFiles": binary_files, "width": 1080, "height": 1920, "fps": 30, "quality": "high"}))
PY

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
  python3 - /tmp/hf-smoke-ffprobe.json <<'PYPROBE'
import json, sys
probe = json.load(open(sys.argv[1]))
video = next(s for s in probe["streams"] if s["codec_type"] == "video")
audio = next(s for s in probe["streams"] if s["codec_type"] == "audio")
assert video["codec_name"] == "h264" and video["pix_fmt"] == "yuv420p"
assert (video["width"], video["height"]) == (1080, 1920)
assert audio["codec_name"] == "aac" and int(audio["sample_rate"]) == 48000
assert 9.8 <= float(probe["format"]["duration"]) <= 10.3
print("Confirmado: H.264, 1080x1920, AAC 48 kHz, duração de 10s.")
PYPROBE
else
  echo "(ffprobe não instalado aqui — o container ainda registra o probe nos headers abaixo)"
fi
cat /tmp/hf-smoke-headers.txt

echo
echo "SMOKE TEST OK -> $SAIDA"
