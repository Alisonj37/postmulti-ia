// Run only in the authenticated CI environment. Credentials remain in memory.
import fs from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { pathToFileURL } from "node:url";
import os from "node:os";
import path from "node:path";
process.chdir(path.resolve(path.dirname(new URL(import.meta.url).pathname), ".."));
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!account || !token) throw new Error("Faltam credenciais do ambiente de validação.");
const config = await fs.readFile("workers/hyperframes/wrangler.toml", "utf8");
const namespace = config.match(/binding = "PMIA_KV"\s+id = "([a-zA-Z0-9]+)"/)?.[1];
if (!namespace) throw new Error("Namespace de configuração não encontrado.");
const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/storage/kv/namespaces/${namespace}/values/api_keys`, {
  headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000),
});
if (!response.ok) throw new Error(`Não foi possível ler a configuração da conta no ambiente de validação (HTTP ${response.status}).`);
const stored = await response.json();
const key = typeof stored.openai === "string" ? stored.openai.trim() : "";
if (!key) throw new Error("A configuração global da conta não contém a chave OpenAI. Teste pela sessão da conta no Pages.");
const dir = await fs.mkdtemp(path.join(os.tmpdir(), "openai-voice-test-"));
try {
  for (const name of ["openaiNarration", "narration", "timeout"]) {
    const code = stripTypeScriptTypes(await fs.readFile(`cf-shared/${name}.ts`, "utf8"), { mode:"transform" })
      .replace(/from "\.\/([^".]+)"/g, 'from "./$1.mjs"');
    await fs.writeFile(path.join(dir, `${name}.mjs`), code);
  }
  const {openaiNarration} = await import(pathToFileURL(path.join(dir,"openaiNarration.mjs")));
  const result = await openaiNarration("Olá! Este vídeo tem voz e legendas sincronizadas.", "francisca", key);
  await fs.writeFile("/tmp/preview-edge-tts.json", JSON.stringify(result));
  console.log(JSON.stringify({provider:result.provider,seconds:result.seconds,captions:result.captions.length,paidCreditsRequired:true}));
} finally { await fs.rm(dir,{recursive:true,force:true}); }
