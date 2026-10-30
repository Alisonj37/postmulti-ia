# PostMulti IA

Publique em todas as redes sociais com inteligência artificial.

## Stack
React + Vite + TypeScript + Tailwind + shadcn/ui + Cloudflare Pages Functions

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
- O frontend usa as Pages Functions no mesmo domínio e não depende de variáveis
  `VITE_SUPABASE_*`.
- Configure no Cloudflare os bindings e secrets exigidos pelas integrações que
  forem habilitadas (KV, R2, autenticação e provedores externos).

## Integração MCP — conectar IAs externas

O app expõe um servidor MCP (Model Context Protocol) que permite a IAs como
Claude Code, Claude.ai, ChatGPT/Codex e Cursor criarem, agendarem e publicarem
posts nas redes conectadas sem abrir o aplicativo.

O servidor roda como uma **Cloudflare Pages Function** (`functions/_middleware.ts`),
publicada automaticamente junto com o site a cada push. Ele reaproveita as
Pages Functions já existentes (`late-proxy`, `fetch-analytics`) no mesmo
domínio, com credenciais configuradas em Settings e nos bindings/secrets do
Cloudflare.

**Endpoint:** `https://<seu-site>/mcp-server`

**Ferramentas disponíveis:** `list_accounts`, `create_post` (publicar agora ou
agendar), `list_posts` (pesquisa) e `get_analytics`.

### Configuração (uma vez)
No Cloudflare (**Workers & Pages → seu projeto → Settings → Variables and
Secrets**), adicione a variável `MCP_ACCESS_TOKEN` com um token secreto (gere um
em **Configurações → Integração MCP** no app) e faça um novo deploy. Sem essa
variável o servidor responde `503`. Esse token é o segredo único: valida o
acesso direto e também assina os tokens do fluxo OAuth.

### Dois modos de autenticação (coexistem)

**1. OAuth — claude.ai e ChatGPT** (exigem OAuth, não aceitam token manual).
Adicione um conector MCP HTTP usando só a URL do endpoint. Na conexão, o cliente
descobre o OAuth via `/.well-known/oauth-*`, registra-se em `/oauth/register` e
redireciona você para `/oauth/authorize`, uma tela de consentimento onde você
cola o `MCP_ACCESS_TOKEN` para autorizar. O `/oauth/token` então emite um access
token assinado (HMAC, stateless — sem banco/KV). PKCE S256 é obrigatório.

**2. Token no header — Claude Code e Codex.**
```sh
claude mcp add --transport http postmulti \
  https://<seu-site>/mcp-server \
  --header "Authorization: Bearer <token>"
```
O mesmo `MCP_ACCESS_TOKEN` vai no header `Authorization: Bearer`.

O formato antigo `?token=<token>` na URL está **desligado por padrão**. Uma URL
vai para o log de acesso do servidor, para o histórico do navegador e para o
cabeçalho `Referer` de qualquer link seguido a partir dela — e este token abre
84 ferramentas, incluindo publicar e apagar. Se algum cliente seu realmente não
mandar header, defina `MCP_ALLOW_URL_TOKEN=true` no Cloudflare e trate esse
token como exposto: rotacione-o com frequência.

> Ao migrar a hospedagem (ex.: para a Hostinger), reimplemente
> `functions/_middleware.ts` no novo ambiente e redefina `MCP_ACCESS_TOKEN` lá.

## Migração para VPS com OpenBot

A configuração para hospedar os dois serviços está em `docker-compose.vps.yml`. Siga [o procedimento de cópia, validação e corte](docs/migracao-vps.md). O instalador mantém os agendamentos desativados até a validação.
