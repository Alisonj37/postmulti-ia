# Renderer do HyperFrames Studio.
#
# ORIGEM: adaptado do Dockerfile.render OFICIAL que vem dentro do pacote
# hyperframes (dist/docker/Dockerfile.render), lido originalmente da versão 0.8.17 — não de
# tutorial. O plano de implantação trazia um Dockerfile "conceitual" que
# instalava só `chromium` e exportava CHROME_PATH; ele erraria em três pontos
# que só apareceriam depois, na hora de renderizar:
#
#   1. a variável não é CHROME_PATH, é PUPPETEER_EXECUTABLE_PATH — o pacote usa
#      puppeteer-core, que não traz navegador embutido;
#   2. faltavam as bibliotecas de sistema do Chrome (libnss3, libgbm1, libgtk-3
#      e companhia). Sem elas o navegador nem sobe;
#   3. faltava o chrome-headless-shell, que é o que destrava a captura
#      determinística por BeginFrame — ou seja, o motivo de existir do
#      HyperFrames ("mesma entrada, mesma saída"). Só com o chromium do Debian
#      a renderização até sai, mas perde a determinística.
#
# DIFERENÇA PARA O OFICIAL: aqui é amd64 e ponto. A Cloudflare exige que a
# imagem do Container seja linux/amd64, então todo o galho arm64 do arquivo
# oficial (que existe porque o chromium arm64 do Debian trava com SIGTRAP) é
# código morto para nós, e código morto em Dockerfile é armadilha para quem
# for mexer depois.
FROM --platform=linux/amd64 node:22-bookworm-slim

# Versões fixas. O plano é explícito: nada de "latest" em produção.
ARG HYPERFRAMES_VERSION=0.8.31

# Resolvido pelo smoke test #15. Versão fixa para que um novo release do canal
# stable não altere Chromium e renderer no mesmo deploy sem revisão.
ARG CHROME_HEADLESS_SHELL=152.0.7977.64

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl unzip ffmpeg chromium \
    libgbm1 libnss3 libatk-bridge2.0-0 libdrm2 libxcomposite1 \
    libxdamage1 libxrandr2 libcups2 libasound2 libpangocairo-1.0-0 \
    libxshmfence1 libgtk-3-0 \
    fonts-liberation fonts-noto-color-emoji fonts-noto-cjk fonts-noto-core \
    fonts-noto-extra fonts-noto-ui-core fonts-freefont-ttf fonts-dejavu-core \
    fontconfig \
 && rm -rf /var/lib/apt/lists/* && apt-get clean && fc-cache -f

ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
ENV CONTAINER=true

# ── MODO DE POUCA MEMÓRIA, LIGADO À FORÇA.
#
# O primeiro render de verdade na Cloudflare morreu com
# "Container suddenly disconnected" — a assinatura de estouro de memória.
#
# O HyperFrames decide sozinho se está num sistema apertado, e decide BEM: ele
# lê o limite do cgroup, não a memória do host. O problema é o limiar, que é
# de 8 GiB. O maior container da Cloudflare (standard-4) tem 12 GiB, ficou
# ACIMA do limiar, e o motor concluiu que havia memória sobrando.
#
# A conclusão está certa para um servidor comum e errada aqui, e a diferença é
# o que acontece ao passar do limite: num servidor, o sistema arruma espaço;
# aqui a plataforma MATA o container. 12 GiB não é folga, é teto — e não dá
# para subir, porque standard-4 já é o maior tipo que existe e os tipos
# customizados têm o mesmo teto (verificado na documentação da Cloudflare).
#
# Por isso a decisão sai da detecção automática e vira explícita. Fica como
# ARG para dar para desligar em teste, sem editar o arquivo.
ARG LOW_MEMORY_MODE=true
ENV PRODUCER_LOW_MEMORY_MODE=${LOW_MEMORY_MODE}

# O navegador de verdade da renderização, vindo do chrome-for-testing (build do
# Google, versionado), e não do apt.
RUN npx --yes @puppeteer/browsers install chrome-headless-shell@${CHROME_HEADLESS_SHELL} \
      --path /root/.cache/puppeteer

RUN npm install -g hyperframes@${HYPERFRAMES_VERSION}

# GSAP VIAJA DENTRO DA IMAGEM, e não por CDN.
#
# O HyperFrames percorre o vídeo movendo uma timeline do GSAP; sem ele a
# composição fica sem timeline e só a primeira cena é pintada. Buscar de um CDN
# na hora do render faria cada vídeo depender de rede de terceiro no pior
# momento possível — e uma falha silenciosa ali devolve vídeo preto, não erro.
ARG GSAP_VERSION=3.15.0
RUN npm install -g gsap@${GSAP_VERSION} \
    && cp "$(npm root -g)/gsap/dist/gsap.min.js" /app-gsap.min.js \
    && test -s /app-gsap.min.js \
    && echo "gsap ${GSAP_VERSION}: $(stat -c%s /app-gsap.min.js) bytes"

# Descobre o binário instalado acima e o congela numa variável de ambiente da
# imagem. Se ele não estiver lá, a BUILD FALHA — de propósito. O alternativo
# seria a imagem subir bonita e cair para o chromium do apt em silêncio, e o
# sintoma disso é vídeo não determinístico, que ninguém liga ao Dockerfile.
RUN SHELL_PATH="$(find /root/.cache/puppeteer -name chrome-headless-shell -type f | head -1)"; \
    if [ -z "$SHELL_PATH" ]; then \
      echo "ERRO: chrome-headless-shell não foi instalado — a etapa acima falhou." >&2; exit 1; \
    fi; \
    echo "PRODUCER_HEADLESS_SHELL_PATH=$SHELL_PATH" > /etc/hyperframes.env; \
    echo "caminho do headless shell: $SHELL_PATH"; \
    HF_VER="$(hyperframes --version 2>/dev/null | tr -d '\n' || echo desconhecida)"; \
    # Pega o número de versão do CAMINHO sem depender de como o
    # @puppeteer/browsers nomeia a pasta. A primeira tentativa casava
    # "linux64-<versão>" e devolveu "desconhecida" no primeiro run — a pasta
    # real usa outro prefixo. Versão do Chrome tem sempre quatro números
    # separados por ponto, e isso não muda com o layout do cache.
    CHROME_VER="$(printf '%s' "$SHELL_PATH" | grep -oE '[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+' | head -1)"; \
    printf '{\n  "renderer": "1.0.0",\n  "hyperframes": "%s",\n  "chromeHeadlessShell": "%s",\n  "node": "22",\n  "templateSchema": 1\n}\n' \
      "$HF_VER" "${CHROME_VER:-desconhecida}" > /app-renderer-version.json; \
    cat /app-renderer-version.json

WORKDIR /app

# Cliente do Edge TTS: narração em português sem chave e sem API paga, e com o
# tempo de cada palavra, que é o que permite legenda sincronizada. Fica na
# imagem porque fala por WebSocket com um token calculado na hora — código de
# Node, não de Worker.
#
# LOCAL EM /app, E NÃO GLOBAL. Um pacote global só é encontrado por `require`
# via NODE_PATH; `import` de ESM ignora NODE_PATH, e o nosso módulo é ESM. Com
# a instalação global o build passava e o container quebrava na primeira
# narração — falha que só apareceria no clique do usuário.
#
# --ignore-scripts porque o pacote traz um preinstall com `npx only-allow pnpm`,
# uma trava para quem contribui no projeto dele. O código publicado é JavaScript
# já pronto em dist/, então pular o script não deixa nada por construir.
ARG MSEDGE_TTS_VERSION=2.0.7
RUN npm init -y >/dev/null \
    && npm install msedge-tts@${MSEDGE_TTS_VERSION} --ignore-scripts --no-audit --no-fund \
    && node --input-type=module -e "import('msedge-tts').then(m=>{if(!m.MsEdgeTTS)throw new Error('sem MsEdgeTTS');console.log('msedge-tts resolvido por import de ESM')})"

COPY container/*.mjs ./container/

ENV PORT=8080
EXPOSE 8080

# O ENTRYPOINT oficial é a CLI (hf-render). Aqui é um servidor HTTP, porque
# quem manda trabalho é o Durable Object do Worker — mesmo contrato do
# workers/video-editor, que já está em produção.
CMD ["node", "container/server.mjs"]
