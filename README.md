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

**Endpoint:** `https://<seu-projeto>.supabase.co/functions/v1/mcp-server`

**Ferramentas disponíveis:** `list_accounts`, `create_post` (publicar agora ou
agendar), `list_posts` (pesquisa) e `get_analytics`.

### Como conectar
1. No app, abra **Configurações → Integração MCP** e gere um token de acesso.
2. Na ferramenta de IA, adicione um servidor MCP HTTP com a URL acima e o
   header `Authorization: Bearer <token>`.

Claude Code:
```sh
claude mcp add --transport http postmulti \
  https://<seu-projeto>.supabase.co/functions/v1/mcp-server \
  --header "Authorization: Bearer <token>"
```

Para clientes que não suportam headers, o token também pode ir na URL:
`.../mcp-server?token=<token>` (menos seguro — a URL pode vazar em logs).

### Deploy da função
```sh
supabase functions deploy mcp-server --no-verify-jwt
```
O token é validado pela própria função (tabela `user_api_keys` ou secret
`MCP_ACCESS_TOKEN`), por isso o `--no-verify-jwt` é necessário.
