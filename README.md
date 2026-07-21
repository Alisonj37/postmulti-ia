# PostMulti IA

Publique em todas as redes sociais com inteligência artificial.

## Stack
React + Vite + TypeScript + Tailwind + shadcn/ui + Supabase

## Desenvolvimento local
```sh
npm install
npm run dev
```

## Build
```sh
npm run build
```
Saída em `dist/`.

## Deploy (Cloudflare Pages)
- Build command: `npm run build`
- Output directory: `dist`
- Variáveis de ambiente obrigatórias:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_PUBLISHABLE_KEY`

## Integração MCP — conectar IAs externas

O app expõe um servidor MCP (Model Context Protocol) que permite a IAs como
Claude Code, Claude.ai, ChatGPT/Codex e Cursor criarem, agendarem e publicarem
posts nas redes conectadas sem abrir o aplicativo.

O servidor roda como uma **Cloudflare Pages Function** (`functions/mcp-server.ts`),
publicada automaticamente junto com o site a cada push — não depende do
Supabase Dashboard. Ele reaproveita as edge functions já existentes
(`late-proxy`, `fetch-analytics`) usando a chave pública (anon).

**Endpoint:** `https://<seu-site>/mcp-server`

**Ferramentas disponíveis:** `list_accounts`, `create_post` (publicar agora ou
agendar), `list_posts` (pesquisa) e `get_analytics`.

### Configuração (uma vez)
1. No Cloudflare (**Workers & Pages → seu projeto → Settings → Variables and
   Secrets**), adicione a variável `MCP_ACCESS_TOKEN` com um token secreto
   (gere um em **Configurações → Integração MCP** no próprio app) e faça um novo
   deploy. Sem essa variável o servidor responde `503` e recusa conexões.
2. Na ferramenta de IA, adicione um servidor MCP HTTP com a URL acima e o
   header `Authorization: Bearer <token>` (o mesmo valor de `MCP_ACCESS_TOKEN`).

Claude Code:
```sh
claude mcp add --transport http postmulti \
  https://<seu-site>/mcp-server \
  --header "Authorization: Bearer <token>"
```

Para clientes que não suportam headers, o token também pode ir na URL:
`https://<seu-site>/mcp-server?token=<token>` (menos seguro — a URL pode vazar
em logs).

> Ao migrar a hospedagem (ex.: para a Hostinger), reimplemente `functions/mcp-server.ts`
> no novo ambiente e redefina a variável `MCP_ACCESS_TOKEN` lá.
