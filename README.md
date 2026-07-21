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
