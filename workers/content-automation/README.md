# Content Automation Worker

This Worker is the persistent scheduler for Content Studio. It runs every minute, but individual rules execute only on their configured hourly interval or fixed local time.

## Required Cloudflare bindings

1. In `wrangler.toml`, replace the KV placeholder with the exact ID of the **same `PMIA_KV` namespace** bound to the Pages project.
2. Set two Worker secrets:
   ```bash
   npx wrangler secret put MCP_URL
   npx wrangler secret put MCP_ACCESS_TOKEN
   ```
   `MCP_URL` is the deployed Pages MCP endpoint, for example `https://multipost-ai-suite.pages.dev/mcp-server`. The access token must be the existing Pages `MCP_ACCESS_TOKEN` value.
3. Deploy:
   ```bash
   npm install
   npx wrangler deploy
   ```

The Worker writes rules, duplicate fingerprints and execution state only to `PMIA_KV`. It never stores WordPress passwords or AI keys.
