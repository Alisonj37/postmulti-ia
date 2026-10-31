FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=3000 VPS_DATA_DIR=/data
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && mkdir /data && chown node:node /data
COPY --from=build /app/dist ./dist
COPY functions ./functions
COPY cf-shared ./cf-shared
COPY scripts ./scripts
COPY workers/content-automation/src ./workers/content-automation/src
USER node
EXPOSE 3000
CMD ["node","--import","tsx","scripts/vps-server.mjs"]
