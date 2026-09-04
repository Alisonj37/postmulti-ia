#!/usr/bin/env node
// Recusa um build que leve chave de API dentro do JavaScript entregue ao navegador.
//
// POR QUE ISTO EXISTE:
//
// O aplicativo resolve chaves com `import.meta.env[VITE_...]` antes de olhar o
// cofre. Isso é conveniente e é uma armadilha: uma variável VITE_ definida no
// build do Cloudflare Pages é COLADA no bundle, e o bundle é público. A chave
// vira parte do site — sem sessão, sem 401, sem log. Quem abrir o JavaScript lê.
//
// Nenhuma verificação de variável de ambiente pega isso de verdade, porque a
// chave pode chegar ao bundle por outros caminhos: uma constante esquecida, um
// arquivo de exemplo importado, um teste que virou import. Por isso a checagem
// é sobre o RESULTADO — o que realmente saiu em dist/ — e não sobre a origem.
//
// Roda depois do build. Falhar aqui é barato; descobrir depois que a chave está
// pública não tem desfazer: a chave vazada continua vazada mesmo corrigida.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const DIST = process.argv[2] || "dist";

/**
 * Padrões de chave de verdade, com prefixo conhecido.
 *
 * Deliberadamente ESPECÍFICOS. Um padrão largo como "string de 32 hex" acusaria
 * todo hash de build e todo id do React, e um verificador que grita à toa é
 * desligado na primeira semana — que é o mesmo que não existir.
 */
const PADROES = [
  { nome: "OpenAI", re: /\bsk-[A-Za-z0-9_-]{20,}/ },
  { nome: "OpenAI (projeto)", re: /\bsk-proj-[A-Za-z0-9_-]{20,}/ },
  { nome: "OpenRouter", re: /\bsk-or-v1-[A-Za-z0-9]{32,}/ },
  { nome: "Google", re: /\bAIza[0-9A-Za-z_-]{35}/ },
  { nome: "Anthropic", re: /\bsk-ant-[A-Za-z0-9_-]{24,}/ },
  { nome: "AWS", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { nome: "Stripe", re: /\b[sr]k_live_[A-Za-z0-9]{20,}/ },
  { nome: "GitHub", re: /\bgh[pousr]_[A-Za-z0-9]{36}/ },
  { nome: "Slack", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
  { nome: "Token da Meta", re: /\bEAA[A-Za-z0-9]{60,}/ },
];

/** Nomes de variável VITE_ que carregam chave: presentes no bundle já é alerta. */
const VARIAVEIS_PROIBIDAS = /VITE_[A-Z0-9_]*(API_KEY|SECRET|TOKEN|PASSWORD)/;

function arquivos(dir) {
  const saida = [];
  for (const nome of readdirSync(dir)) {
    const alvo = path.join(dir, nome);
    if (statSync(alvo).isDirectory()) saida.push(...arquivos(alvo));
    else if (/\.(js|mjs|cjs|css|html|map)$/.test(nome)) saida.push(alvo);
  }
  return saida;
}

let lista;
try {
  lista = arquivos(DIST);
} catch {
  console.error(`checar-bundle: não encontrei "${DIST}". Rode o build antes.`);
  process.exit(1);
}

const achados = [];
for (const arquivo of lista) {
  const texto = readFileSync(arquivo, "utf-8");
  for (const { nome, re } of PADROES) {
    const m = texto.match(re);
    // Só o PREFIXO é mostrado. Imprimir a chave inteira num log de CI seria
    // publicá-la de novo, no lugar onde este script existe para evitar isso.
    if (m) achados.push(`${arquivo}: possível chave ${nome} (${m[0].slice(0, 12)}…)`);
  }
  const v = texto.match(VARIAVEIS_PROIBIDAS);
  if (v) achados.push(`${arquivo}: referência a ${v[0]} — variável de chave chegou ao bundle`);
}

if (achados.length > 0) {
  console.error("\nBUILD RECUSADO — segredo no pacote entregue ao navegador:\n");
  for (const a of achados) console.error(`  ${a}`);
  console.error(
    "\nChaves ficam no cofre do servidor (Configurações → KV) e nos secrets do\n" +
      "Cloudflare, nunca em variável VITE_. Se uma chave apareceu aqui, ela deve\n" +
      "ser considerada vazada: troque-a no provedor antes de qualquer outra coisa.\n",
  );
  process.exit(1);
}

console.log(`checar-bundle: ${lista.length} arquivos conferidos, nenhum segredo no pacote.`);
