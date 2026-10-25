// ==============================================================================
// Servidor Nativo para VPS do PostMulti IA (100% Independente do Cloudflare)
// ==============================================================================
// Executa TODAS as rotas de /functions/_middleware.ts, /functions/api/**,
// /functions/media/[[path]].ts, /functions/story/[id].ts e serve o frontend
// compilado (dist/) diretamente no Node.js.
//
// Substitui automaticamente:
//   - Cloudflare KV (PMIA_KV)     -> arquivo persistente em disco (vps-data/kv-store.json)
//   - Cloudflare R2 (PMIA_MEDIA)  -> pasta persistente em disco (vps-data/media/)
//   - Cloudflare Cron Triggers    -> agendador interno 24/7 a cada 60 segundos
//
// Como rodar na VPS:
//   npx tsx scripts/vps-server.mjs

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

// Carrega variáveis do arquivo .env se existir
const envFilePath = path.join(ROOT_DIR, ".env");
if (fs.existsSync(envFilePath)) {
  const lines = fs.readFileSync(envFilePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, "");
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.env.VPS_DATA_DIR || path.join(ROOT_DIR, "vps-data"));
const KV_FILE = path.join(DATA_DIR, "kv-store.json");
const MEDIA_DIR = path.join(DATA_DIR, "media");
const DIST_DIR = path.join(ROOT_DIR, "dist");

fs.mkdirSync(MEDIA_DIR, { recursive: true });

// ==============================================================================
// 1. Motor KV Persistente em Disco (Substituto 1:1 do Cloudflare KV)
// ==============================================================================
function createDiskKv(filePath) {
  let memory = {};
  if (fs.existsSync(filePath)) {
    try {
      memory = JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch {
      memory = {};
    }
  }

  const flushToDisk = () => {
    const tmpFile = `${filePath}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(memory, null, 2), "utf8");
    fs.renameSync(tmpFile, filePath);
  };

  return {
    async get(key) {
      return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : null;
    },
    async put(key, value) {
      memory[String(key)] = String(value);
      flushToDisk();
    },
    async delete(key) {
      delete memory[String(key)];
      flushToDisk();
    },
    async list(options = {}) {
      const prefix = String(options?.prefix || "");
      const keys = Object.keys(memory)
        .filter((k) => k.startsWith(prefix))
        .map((name) => ({ name }));
      return { keys, list_complete: true };
    },
  };
}

// ==============================================================================
// 2. Motor de Mídia Persistente em Disco (Substituto 1:1 do Cloudflare R2)
// ==============================================================================
function createDiskMediaBucket(baseDir) {
  const safePath = (key) => {
    const normalized = path.normalize(String(key)).replace(/^(\.\.(\/|\\|$))+/, "");
    return path.join(baseDir, normalized);
  };

  return {
    async put(key, value, options) {
      const target = safePath(key);
      fs.mkdirSync(path.dirname(target), { recursive: true });

      let buffer;
      if (value instanceof ArrayBuffer) {
        buffer = Buffer.from(value);
      } else if (ArrayBuffer.isView(value)) {
        buffer = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      } else if (value && typeof value.getReader === "function") {
        const reader = value.getReader();
        const chunks = [];
        while (true) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          if (chunk) chunks.push(Buffer.from(chunk));
        }
        buffer = Buffer.concat(chunks);
      } else {
        buffer = Buffer.from(String(value || ""));
      }

      fs.writeFileSync(target, buffer);
      const meta = {
        size: buffer.byteLength,
        contentType: options?.httpMetadata?.contentType || "application/octet-stream",
      };
      fs.writeFileSync(`${target}.meta.json`, JSON.stringify(meta), "utf8");
      return { key, size: buffer.byteLength };
    },
    async get(key) {
      const target = safePath(key);
      if (!fs.existsSync(target)) return null;
      const bytes = fs.readFileSync(target);
      let contentType = "application/octet-stream";
      if (fs.existsSync(`${target}.meta.json`)) {
        try {
          const meta = JSON.parse(fs.readFileSync(`${target}.meta.json`, "utf8"));
          if (meta.contentType) contentType = meta.contentType;
        } catch {
          // ignore
        }
      }
      return {
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(bytes));
            controller.close();
          },
        }),
        size: bytes.byteLength,
        httpMetadata: { contentType },
        writeHttpMetadata(headers) {
          headers.set("Content-Type", contentType);
        },
      };
    },
    async delete(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        const target = safePath(k);
        if (fs.existsSync(target)) fs.unlinkSync(target);
        if (fs.existsSync(`${target}.meta.json`)) fs.unlinkSync(`${target}.meta.json`);
      }
    },
  };
}

const PMIA_KV = createDiskKv(KV_FILE);
const PMIA_MEDIA = createDiskMediaBucket(MEDIA_DIR);

function buildEnv() {
  return {
    ...process.env,
    PMIA_KV,
    PMIA_MEDIA,
  };
}

// ==============================================================================
// 3. Roteador Dinâmico compatível com /functions/** e Arquivos Estáticos (dist/)
// ==============================================================================
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
  ".txt": "text/plain; charset=utf-8",
};

const moduleCache = new Map();
async function loadFunctionModule(relPath) {
  const fullPath = path.join(ROOT_DIR, relPath);
  if (!fs.existsSync(fullPath)) return null;
  if (!moduleCache.has(fullPath)) {
    const mod = await import(pathToFileURL(fullPath).href);
    moduleCache.set(fullPath, mod);
  }
  return moduleCache.get(fullPath);
}

async function resolveRouteHandler(pathname, request, env) {
  // 1. /media/<path>
  if (pathname.startsWith("/media/")) {
    const mod = await loadFunctionModule("functions/media/[[path]].ts");
    if (mod?.onRequest) {
      const rest = pathname.slice("/media/".length).split("/").filter(Boolean);
      return mod.onRequest({ request, env, params: { path: rest } });
    }
  }

  // 2. /story/<id>
  if (pathname.startsWith("/story/")) {
    const mod = await loadFunctionModule("functions/story/[id].ts");
    const id = pathname.slice("/story/".length).split("/")[0] || "";
    const handler = mod?.onRequest || mod?.onRequestGet;
    if (handler) {
      return handler({ request, env, params: { id } });
    }
  }

  // 3. /api/hyperframes/<path>
  if (pathname === "/api/hyperframes" || pathname.startsWith("/api/hyperframes/")) {
    const mod = await loadFunctionModule("functions/api/hyperframes/[[path]].ts");
    if (mod?.onRequest) {
      const rest = pathname
        .replace(/^\/api\/hyperframes\/?/, "")
        .split("/")
        .filter(Boolean);
      return mod.onRequest({ request, env, params: { path: rest } });
    }
  }

  // 4. Qualquer rota exata em /functions/api/**
  if (pathname.startsWith("/api/")) {
    const cleanRel = pathname.replace(/^\/+/, "");
    const mod = await loadFunctionModule(`functions/${cleanRel}.ts`);
    if (mod) {
      const methodKey = `onRequest${request.method.charAt(0).toUpperCase()}${request.method.slice(1).toLowerCase()}`;
      const fn = mod[methodKey] || mod.onRequest;
      if (typeof fn === "function") {
        return fn({ request, env, params: {} });
      }
    }
    return new Response(JSON.stringify({ error: `Rota não encontrada: ${pathname}` }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  // 5. Arquivos estáticos do frontend compilado (dist/) + SPA fallback (index.html)
  const candidate = path.join(DIST_DIR, pathname === "/" ? "index.html" : pathname);
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    const ext = path.extname(candidate).toLowerCase();
    const bytes = fs.readFileSync(candidate);
    return new Response(bytes, {
      status: 200,
      headers: { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" },
    });
  }

  const indexHtml = path.join(DIST_DIR, "index.html");
  if (fs.existsSync(indexHtml)) {
    return new Response(fs.readFileSync(indexHtml), {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  return new Response("Execute 'npm run build' antes de iniciar o servidor VPS.", { status: 404 });
}

// ==============================================================================
// 4. Servidor HTTP Principal + Middleware Global (/mcp-server, /hermes-agent, etc.)
// ==============================================================================
const server = http.createServer(async (req, res) => {
  try {
    const publicBase = (process.env.APP_PUBLIC_URL || "").trim().replace(/\/+$/, "");
    let fullUrl;
    if (publicBase && /^https?:\/\//i.test(publicBase)) {
      fullUrl = `${publicBase}${req.url || "/"}`;
    } else {
      const rawProto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
      const rawHost = String(
        req.headers["x-forwarded-host"] || req.headers.host || `127.0.0.1:${PORT}`,
      )
        .split(",")[0]
        .trim();
      fullUrl = `${rawProto}://${rawHost}${req.url || "/"}`;
    }

    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) {
        for (const item of v) headers.append(k, item);
      } else if (typeof v === "string") {
        headers.set(k, v);
      }
    }

    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const bodyChunks = [];
    if (hasBody) {
      for await (const chunk of req) {
        bodyChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
    }

    const webReq = new Request(fullUrl, {
      method: req.method || "GET",
      headers,
      body: hasBody && bodyChunks.length > 0 ? Buffer.concat(bodyChunks) : undefined,
    });

    const env = buildEnv();
    const middlewareMod = await loadFunctionModule("functions/_middleware.ts");
    const urlObj = new URL(fullUrl);

    const webRes = await middlewareMod.onRequest({
      request: webReq,
      env,
      next: () => resolveRouteHandler(urlObj.pathname, webReq, env),
    });

    res.statusCode = webRes.status;
    webRes.headers.forEach((val, key) => {
      res.setHeader(key, val);
    });

    if (webRes.body) {
      const arrayBuf = await webRes.arrayBuffer();
      res.end(Buffer.from(arrayBuf));
    } else {
      res.end();
    }
  } catch (err) {
    console.error("[VPS Server Error]", err);
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        error: err instanceof Error ? err.message : "Erro interno no servidor VPS",
      }),
    );
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`==================================================================`);
  console.log(` PostMulti IA — Servidor VPS Nativo (Zero Cloudflare) Ativo!`);
  console.log(` URL Web / API : http://0.0.0.0:${PORT}`);
  console.log(` MCP Server    : http://0.0.0.0:${PORT}/mcp-server`);
  console.log(` Agente Hermes : http://0.0.0.0:${PORT}/hermes-agent`);
  console.log(` Dados KV/Mídia: ${DATA_DIR}`);
  console.log(`==================================================================`);
});

// Agendador interno 24/7 na VPS (substitui Cloudflare Cron Triggers)
const cronSeconds = Number(process.env.VPS_CRON_INTERVAL_SECONDS || 60);
if (cronSeconds > 0) {
  setInterval(async () => {
    try {
      const cronSecret = process.env.CRON_SECRET || "";
      if (!cronSecret) return;
      const mod = await loadFunctionModule("functions/api/process-comment-queue.ts");
      if (mod?.onRequest) {
        await mod.onRequest({
          request: new Request(`http://127.0.0.1:${PORT}/api/process-comment-queue`, {
            method: "POST",
            headers: { "X-Cron-Secret": cronSecret },
          }),
          env: buildEnv(),
        });
      }
    } catch {
      // Ignora falhas silenciosas no ciclo de background
    }
  }, cronSeconds * 1000);
}
