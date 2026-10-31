# Build stage: compile the pure TS logic (ass.ts/ffmpegOps.ts/types.ts/
# download.ts/silenceDetect.ts) shared with the Durable Object's own bundle,
# so there's exactly one source of truth for how operations turn into ffmpeg
# commands. Debian's ffmpeg apt package below also ships ffprobe, used by
# silence_trim to read a clip's duration.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.container.json ./
COPY src ./src
RUN npm ci --ignore-scripts --no-audit --no-fund \
 && npx tsc -p tsconfig.container.json

# Runtime stage: ffmpeg + fonts (for .ass subtitle rendering, incl. Latin
# accents) + the plain-Node server. No npm install needed here — server.mjs
# only touches Node builtins and the compiled dist/ output.
#
# fonts-liberation NÃO é opcional: o .ass gerado por ass.ts pede "Arial"
# (padrão do estilo). Sem Liberation — que é a substituta livre com as MESMAS
# métricas da Arial — o libass escolhia NotoSansAdlam (alfabeto africano) como
# substituta, descobria que ela não tem as letras latinas ("Glyph 0x4F not
# found") e refazia o fallback glifo a glifo até chegar na DejaVu. Renderizava,
# mas com a fonte errada e desperdiçando CPU em cada caractere.
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core fonts-noto-core fonts-liberation \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY container/*.mjs ./container/

ENV PORT=8080
EXPOSE 8080
CMD ["node", "container/server.mjs"]

