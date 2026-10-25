# Dockerfile Oficial — PostMulti IA (Modo VPS Nativo — Sem Cloudflare)
FROM node:22-bookworm-slim

# Instala ffmpeg para edição de vídeo/legendas nativas na VPS
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
RUN npm install

COPY . .
RUN npm run build

# Diretório persistente para o banco KV em disco e arquivos de mídia (substitui Cloudflare KV e R2)
RUN mkdir -p /data/media
ENV NODE_ENV=production
ENV PORT=3000
ENV VPS_DATA_DIR=/data

EXPOSE 3000

CMD ["npx", "tsx", "scripts/vps-server.mjs"]
