# mcapitr-mcp

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-rynix01-mcapitr-minecraft-server-status-mcp-441adab9/badge.svg)](https://www.tensorblock.co/mcp/servers/github-rynix01-mcapitr-minecraft-server-status-mcp-441adab9)

[![mcapitr-mcp MCP server](https://glama.ai/mcp/servers/Rynix01/mcapitr-minecraft-server-status-mcp/badges/score.svg)](https://glama.ai/mcp/servers/Rynix01/mcapitr-minecraft-server-status-mcp)

Official **Model Context Protocol (MCP)** server for [MCAPI.TR](https://mcapi.tr) — let Claude, Cursor, Windsurf, VS Code, Antigravity, and any MCP-compatible AI assistant query live Minecraft server status, diagnose connection issues, inspect player history, browse trending servers, and generate live banners.

## Try Online on Glama

Browse all 8 tools, inspect the server quality score, or test the server live in your browser with the [MCP Inspector](https://glama.ai/mcp/inspector) on the [Glama MCP directory listing](https://glama.ai/mcp/servers/Rynix01/mcapitr-minecraft-server-status-mcp).

- **Free & zero-config:** No API key or account required (`500 status requests/min` per IP).
- **Full protocol coverage:** Java (1.7+), Legacy Java (< 1.7), Bedrock (**RakNet & NetherNet `/v1/join`**), Java UDP Query (`query=true` for plugins/software/map), Forge/FML mod lists, and **Minecraft 26.4** (`allowed-connection-ids` via `id@host` and `status-contact-details`).
- **8 read-only MCP tools + 1 docs resource + 2 troubleshooting/comparison prompts.**

## Quick Setup

Run directly via `npx` (Node.js 18+):

```bash
npx -y mcapitr-mcp
```

### Claude Desktop

Add to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "mcapi-tr": {
      "command": "npx",
      "args": ["-y", "mcapitr-mcp"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add mcapi-tr -- npx -y mcapitr-mcp
```

### Cursor / Windsurf / Antigravity

Add to `.cursor/mcp.json` (or your MCP server configuration):

```json
{
  "mcpServers": {
    "mcapi-tr": {
      "command": "npx",
      "args": ["-y", "mcapitr-mcp"]
    }
  }
}
```

### VS Code (`.vscode/mcp.json`)

```json
{
  "servers": {
    "mcapi-tr": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "mcapitr-mcp"]
    }
  }
}
```

## Available Tools

| Tool | Description |
| --- | --- |
| `get_server_status` | Live Java, Legacy, or Bedrock (RakNet + NetherNet) status, players, MOTD, version, latency, Forge mods, Java Query plugins (`query=true`), and Minecraft 26.4 `id@host` + `contact`. |
| `bulk_server_status` | Check 1–50 servers in a single request (`POST /api/v1/status/bulk`). |
| `diagnose_server` | Step-by-step DNS, SRV, TCP/UDP/NetherNet transport, and Minecraft protocol diagnostics. |
| `get_server_history` | Recorded 24h / 7d / 30d player counts, online ratio, and state changes. |
| `list_trending_servers` | Top trending Minecraft servers on MCAPI.TR over the last 24 hours. |
| `search_saved_servers` | Browse and filter MCAPI.TR's saved server catalog. |
| `get_platform_stats` | Global MCAPI.TR server and active player statistics. |
| `build_media_urls` | Generate live PNG banner, SVG badge, server icon, HTML widget iframe, and Markdown/HTML/BBCode snippets. |

## Resources & Prompts

- **Resource:** `mcapi://docs/overview` — API contract, rate limits, Bedrock NetherNet, Minecraft 26.4, and stale-data semantics.
- **Prompt:** `troubleshoot_minecraft_server` — runs diagnostics, live status, and 24h history to pinpoint why a server is unreachable.
- **Prompt:** `compare_minecraft_servers` — compares multiple servers side by side in a Markdown table.

## Environment Variables (Optional)

| Variable | Default | Description |
| --- | --- | --- |
| `MCAPI_BASE_URL` | `https://mcapi.tr/api/v1` | Override API base URL (for self-hosted mirrors or tests). |
| `MCAPI_SITE_ORIGIN` | `https://mcapi.tr` | Override site origin used by `build_media_urls`. |
| `MCAPI_TIMEOUT_MS` | `20000` | HTTP request timeout in milliseconds. |

## Official MCAPI.TR Ecosystem

- **Website & API Docs:** https://mcapi.tr/api-docs
- **Node.js SDK:** [`mcapitr` on npm](https://www.npmjs.com/package/mcapitr)
- **Python SDK:** [`mcapitr` on PyPI](https://pypi.org/project/mcapitr/)
- **Go SDK:** [`mcapitr-minecraft-server-status-go` on pkg.go.dev](https://pkg.go.dev/github.com/Rynix01/mcapitr-minecraft-server-status-go)
- **Rust SDK:** [`mcapitr` on crates.io](https://crates.io/crates/mcapitr)

## License

MIT
