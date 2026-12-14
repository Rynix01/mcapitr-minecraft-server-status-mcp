import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { McapiClient, McapiError, SERVER_VERSION } from "./client.js";

const OVERVIEW_MARKDOWN = `# MCAPI.TR — Official Minecraft Server Status API

- **Website:** https://mcapi.tr
- **OpenAPI:** https://mcapi.tr/openapi.json
- **Documentation:** https://mcapi.tr/api-docs
- **Auth:** None required (free public API, no API key)

## Supported Protocols & Features
- **Java Edition:** Modern SLP (1.7+), Legacy SLP (< 1.7), Forge/FML 1/2/3 mod list, optional Java UDP Query (\`query=true\`) for software/plugins/map/full player list.
- **Bedrock Edition:** RakNet UDP ping with automatic fallback to **Bedrock NetherNet** (\`/v1/join\` HTTPS/HTTP) for servers behind NetherNet.
- **Minecraft 26.4+:** Supports \`allowed-connection-ids\` via \`id@host\` address syntax (returned with \`Cache-Control: private, no-store\`, never recorded in public history/catalog) and \`status-contact-details\` (\`contact\` field).
- **Diagnostics & History:** Step-by-step DNS/SRV/TCP/UDP/NetherNet/protocol diagnostics (\`/diagnostics/{address}\`) and 24h/7d/30d recorded observations (\`/history/{address}\`).
- **Rate Limits (per IP):** Status 500/min, Bulk & Diagnostics 30/min, History/Catalog 180/min, Trends/Stats 300/min. Cache window is 60 seconds (15 seconds for transient errors/stale fallback).
- **Important Interpretation Notes:** \`stale: true\` means the latest probe failed and the response shows the last known observation (\`observed_at\` vs \`last_attempt_at\`). Always check \`reason_code\` before assuming a server is down.
`;

const READ_ONLY_WORLD = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

const READ_ONLY_LOCAL = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

function jsonResult(payload: unknown, summary?: string) {
  const jsonText = JSON.stringify(payload, null, 2);
  const text = summary ? `${summary}\n\n\`\`\`json\n${jsonText}\n\`\`\`` : jsonText;
  return {
    content: [{ type: "text" as const, text }],
  };
}

function errorResult(error: unknown) {
  if (error instanceof McapiError) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              error: error.message,
              http_status: error.status,
              retry_after: error.retryAfter,
              details: error.payload,
            },
            null,
            2
          ),
        },
      ],
    };
  }
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: error instanceof Error ? error.message : String(error),
      },
    ],
  };
}

function summarizeStatus(address: string, data: Record<string, unknown>, httpStatus: number): string {
  const online = Boolean(data.online);
  const stale = Boolean(data.stale);
  const players = data.players as { online?: number; max?: number } | undefined;
  const version = data.version as { name?: string } | undefined;
  const latency = typeof data.roundTripLatency === "number" ? `${data.roundTripLatency} ms` : null;
  const reason = typeof data.reason_code === "string" ? data.reason_code : null;

  if (!online) {
    return `${address}: OFFLINE (HTTP ${httpStatus}${reason ? `, reason: ${reason}` : ""})`;
  }
  const parts = [`${address}: ${stale ? "STALE (last known online)" : "ONLINE"}`];
  if (players && typeof players.online === "number" && typeof players.max === "number") {
    parts.push(`${players.online}/${players.max} players`);
  }
  if (version?.name) {
    parts.push(`version: ${version.name}`);
  }
  if (latency) {
    parts.push(`latency: ${latency}`);
  }
  return parts.join(" · ");
}

export function createMcpServer(client: McapiClient = new McapiClient()): McpServer {
  const server = new McpServer({
    name: "mcapitr-mcp",
    version: SERVER_VERSION,
  });

  server.registerTool(
    "get_server_status",
    {
      title: "Get Minecraft Server Status",
      description:
        "Query live status for any Minecraft Java, Legacy Java (< 1.7), or Bedrock (RakNet & NetherNet /v1/join) server via MCAPI.TR. Supports optional Java UDP Query (plugins/software/map), Forge mods, response field filtering, and Minecraft 26.4 allowed-connection-ids (id@host syntax).",
      inputSchema: {
        address: z
          .string()
          .min(1)
          .max(255)
          .describe("Server hostname or IP with optional port (e.g. mc.hypixel.net, play.example.com:19132, or Minecraft 26.4 id@host)."),
        edition: z
          .enum(["auto", "java", "bedrock", "legacy"])
          .optional()
          .describe("Server protocol edition. Defaults to auto."),
        query: z
          .boolean()
          .optional()
          .describe("Enable Java UDP Query to fetch server software, plugin list, map name, and extended player list."),
        queryPort: z
          .number()
          .int()
          .min(1)
          .max(65535)
          .optional()
          .describe("Optional UDP Query port when different from the Java server port."),
        fields: z
          .string()
          .max(200)
          .optional()
          .describe("Comma-separated response fields to keep payload compact (e.g. online,players,version,motd)."),
      },
      annotations: READ_ONLY_WORLD,
    },
    async ({ address, edition, query, queryPort, fields }) => {
      try {
        const result = await client.getStatus({ address, edition, query, queryPort, fields });
        return jsonResult(
          { http_status: result.status, cache_state: result.cacheState, ...result.data },
          summarizeStatus(address, result.data, result.status)
        );
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "bulk_server_status",
    {
      title: "Bulk Minecraft Server Status",
      description:
        "Check up to 50 Minecraft Java, Legacy, or Bedrock servers in a single MCAPI.TR request (POST /api/v1/status/bulk).",
      inputSchema: {
        servers: z
          .array(
            z.object({
              address: z.string().min(3).max(255).describe("Hostname or IP with optional port."),
              bedrock: z.boolean().optional().describe("Query as Bedrock Edition."),
              legacy: z.boolean().optional().describe("Query as Legacy Java (< 1.7). Cannot be combined with bedrock=true."),
            })
          )
          .min(1)
          .max(50)
          .describe("List of 1 to 50 servers to check."),
      },
      annotations: READ_ONLY_WORLD,
    },
    async ({ servers }) => {
      try {
        const result = await client.bulkStatus(servers);
        return jsonResult(result.data, `Checked ${servers.length} server(s) via MCAPI.TR bulk status.`);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "diagnose_server",
    {
      title: "Diagnose Minecraft Server Connection",
      description:
        "Run step-by-step connection diagnostics (DNS A/AAAA, SRV record, TCP/UDP/NetherNet HTTPS transport, and Minecraft protocol handshake) to explain why a server appears offline or unreachable.",
      inputSchema: {
        address: z.string().min(1).max(255).describe("Server hostname or IP with optional port."),
        edition: z.enum(["auto", "java", "bedrock", "legacy"]).optional().describe("Protocol edition to diagnose."),
      },
      annotations: READ_ONLY_WORLD,
    },
    async ({ address, edition }) => {
      try {
        const result = await client.diagnose(address, edition);
        return jsonResult({ http_status: result.status, ...result.data }, `Connection diagnostics for ${address}.`);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "get_server_history",
    {
      title: "Get Minecraft Server History",
      description:
        "Fetch recorded player counts, online ratios, and observed state transitions for a server over 24h, 7d, or 30d.",
      inputSchema: {
        address: z.string().min(1).max(255).describe("Server hostname or IP with optional port."),
        period: z.enum(["24h", "7d", "30d"]).optional().describe("Observation window. Defaults to 24h."),
        bedrock: z.boolean().optional().describe("Set true for Bedrock servers using default port 19132."),
      },
      annotations: READ_ONLY_WORLD,
    },
    async ({ address, period, bedrock }) => {
      try {
        const window = period || "24h";
        const result = await client.getHistory(address, window, Boolean(bedrock));
        return jsonResult({ http_status: result.status, ...result.data }, `Recorded ${window} history for ${address}.`);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "list_trending_servers",
    {
      title: "List Trending Minecraft Servers",
      description: "Get the most checked active Minecraft servers on MCAPI.TR over the last 24 hours.",
      inputSchema: {
        limit: z.number().int().min(1).max(50).optional().describe("Number of servers to return (1-50). Defaults to 10."),
        page: z.number().int().min(1).optional().describe("Page number for pagination."),
        cursor: z.string().optional().describe("Cursor returned by a previous call."),
      },
      annotations: READ_ONLY_WORLD,
    },
    async ({ limit, page, cursor }) => {
      try {
        const result = await client.getTrends(limit ?? 10, page, cursor);
        return jsonResult(result.data, "Trending Minecraft servers on MCAPI.TR (24h).");
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "search_saved_servers",
    {
      title: "Browse Saved Minecraft Servers",
      description: "Browse and filter MCAPI.TR's public catalog of saved Minecraft servers by edition, online status, minimum player count, and sort order.",
      inputSchema: {
        limit: z.number().int().min(1).max(50).optional().describe("Page size (1-50)."),
        page: z.number().int().min(1).optional().describe("Page number."),
        cursor: z.string().optional().describe("Pagination cursor."),
        edition: z.enum(["java", "bedrock", "legacy"]).optional().describe("Filter by server edition."),
        status: z.enum(["online", "offline", "all"]).optional().describe("Filter by online status."),
        minPlayers: z.number().int().min(0).optional().describe("Minimum online player count."),
        sort: z.string().optional().describe("Sort order supported by /api/v1/servers."),
      },
      annotations: READ_ONLY_WORLD,
    },
    async (params) => {
      try {
        const result = await client.listServers(params);
        return jsonResult(result.data, "MCAPI.TR saved server catalog.");
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "get_platform_stats",
    {
      title: "Get MCAPI.TR Platform Statistics",
      description: "Fetch global MCAPI.TR statistics including total tracked servers, active players, online rate, and workload counters.",
      inputSchema: {},
      annotations: READ_ONLY_WORLD,
    },
    async () => {
      try {
        const result = await client.getStats();
        return jsonResult(result.data, "MCAPI.TR platform statistics.");
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "build_media_urls",
    {
      title: "Build Live Banner, Badge, Icon & Widget URLs",
      description:
        "Generate ready-to-embed live PNG banner, SVG badge, server icon, HTML widget iframe, and Markdown/HTML/BBCode snippets for any Minecraft server.",
      inputSchema: {
        address: z.string().min(1).max(255).describe("Server hostname or IP with optional port."),
        edition: z.enum(["auto", "java", "bedrock", "legacy"]).optional().describe("Edition query hint for badges and icons."),
        lang: z.enum(["en", "tr", "de", "es"]).optional().describe("Display language for banners and widgets. Defaults to en."),
        theme: z.enum(["dark", "light"]).optional().describe("Widget color theme."),
        widgetSize: z.enum(["small", "medium", "large"]).optional().describe("Widget size preset."),
        bannerStyle: z.enum(["default", "modern", "minimal"]).optional().describe("Banner style preset."),
      },
      annotations: READ_ONLY_LOCAL,
    },
    async (params) => {
      try {
        const media = client.buildMediaUrls(params);
        return jsonResult(media, `Generated MCAPI.TR media & embed URLs for ${media.address}.`);
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerResource(
    "mcapi-overview",
    "mcapi://docs/overview",
    {
      title: "MCAPI.TR API Overview & Protocol Guide",
      description: "Concise reference covering MCAPI.TR endpoints, Bedrock NetherNet, Minecraft 26.4 connection IDs, rate limits, and stale-data semantics.",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: OVERVIEW_MARKDOWN,
        },
      ],
    })
  );

  server.registerPrompt(
    "troubleshoot_minecraft_server",
    {
      title: "Troubleshoot Minecraft Server",
      description: "Diagnose why a Minecraft server is unreachable or reporting issues using diagnostics, live status, and recent history.",
      argsSchema: {
        address: z.string().describe("Minecraft server address to troubleshoot (e.g. play.example.com)."),
        edition: z.enum(["auto", "java", "bedrock", "legacy"]).optional().describe("Optional server edition."),
      },
    },
    ({ address, edition }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Troubleshoot the Minecraft server "${address}"${edition ? ` (edition: ${edition})` : ""}. Call diagnose_server, get_server_status, and get_server_history (24h). Explain clearly whether DNS, SRV, port reachability, Bedrock NetherNet, or the Minecraft protocol failed, note any stale fallback or reason_code, and give concrete next steps for the server admin.`,
          },
        },
      ],
    })
  );

  server.registerPrompt(
    "compare_minecraft_servers",
    {
      title: "Compare Minecraft Servers",
      description: "Compare multiple Minecraft servers side by side on online status, players, version, MOTD, and latency.",
      argsSchema: {
        addresses: z.string().describe("Comma-separated list of Minecraft server addresses (e.g. mc.hypixel.net, play.cubecraft.net)."),
      },
    },
    ({ addresses }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Compare these Minecraft servers using bulk_server_status: ${addresses}. Present a clean Markdown table with Status, Players (online/max), Version, Edition, and Latency (ms), and highlight any stale or unreachable entries.`,
          },
        },
      ],
    })
  );

  return server;
}
