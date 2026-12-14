import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McapiClient } from "../dist/client.js";
import { createMcpServer } from "../dist/server.js";

describe("mcapitr-mcp server", () => {
  let mockHttp;
  let baseUrl;
  let lastRequest = null;
  let mcpClient;
  let mcpServer;

  before(async () => {
    mockHttp = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks).toString("utf8");
      lastRequest = {
        method: req.method,
        pathname: url.pathname,
        searchParams: Object.fromEntries(url.searchParams.entries()),
        body: rawBody ? JSON.parse(rawBody) : null,
        userAgent: req.headers["user-agent"],
      };

      res.setHeader("Content-Type", "application/json");

      if (url.pathname === "/api/v1/status/mc.hypixel.net") {
        res.setHeader("X-MCAPI-State", "fresh");
        res.end(
          JSON.stringify({
            online: true,
            stale: false,
            players: { online: 34210, max: 200000 },
            version: { name: "Requires MC 1.8 / 1.21", protocol: 767 },
            roundTripLatency: 14,
          })
        );
        return;
      }

      if (url.pathname === "/api/v1/status/offline.example.com") {
        res.statusCode = 404;
        res.end(
          JSON.stringify({
            online: false,
            stale: false,
            reason_code: "DNS_NO_RECORD",
            error: "DNS_LOOKUP_FAILED",
          })
        );
        return;
      }

      if (url.pathname === "/api/v1/status/ratelimited.example.com") {
        res.statusCode = 429;
        res.setHeader("Retry-After", "42");
        res.end(JSON.stringify({ status: "error", error: "Rate limit exceeded" }));
        return;
      }

      if (url.pathname === "/api/v1/status/secret-id%40mc264.example.com") {
        res.setHeader("Cache-Control", "private, no-store");
        res.end(
          JSON.stringify({
            online: true,
            stale: false,
            players: { online: 5, max: 20 },
            contact: { email: "admin@example.com" },
          })
        );
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/v1/status/bulk") {
        res.end(
          JSON.stringify({
            results: lastRequest.body.servers.map((s) => ({ address: s.address, online: true })),
          })
        );
        return;
      }

      if (url.pathname === "/api/v1/diagnostics/play.example.com") {
        res.end(JSON.stringify({ state: "reachable", steps: [{ step: "dns", status: "ok" }] }));
        return;
      }

      if (url.pathname === "/api/v1/history/mc.hypixel.net") {
        res.end(JSON.stringify({ period: url.searchParams.get("period"), observations: 24, peak: 42000 }));
        return;
      }

      if (url.pathname === "/api/v1/trends") {
        res.end(JSON.stringify({ success: true, data: [{ hostname: "mc.hypixel.net", players_online: 34210 }] }));
        return;
      }

      if (url.pathname === "/api/v1/servers") {
        res.end(JSON.stringify({ success: true, data: [{ hostname: "mc.hypixel.net", edition: "java" }] }));
        return;
      }

      if (url.pathname === "/api/v1/stats") {
        res.end(JSON.stringify({ onlineServers: 500, activePlayers: 200000 }));
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ error: "Not mocked" }));
    });

    await new Promise((resolve) => mockHttp.listen(0, "127.0.0.1", resolve));
    const addr = mockHttp.address();
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    const client = new McapiClient({ baseUrl });
    mcpServer = createMcpServer(client);
    mcpClient = new Client({ name: "test-client", version: "1.0.0" });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([mcpServer.connect(serverTransport), mcpClient.connect(clientTransport)]);
  });

  after(async () => {
    await mcpClient?.close();
    await mcpServer?.close();
    await new Promise((resolve) => mockHttp?.close(resolve));
  });

  it("lists all 8 tools with read-only annotations", async () => {
    const { tools } = await mcpClient.listTools();
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      "build_media_urls",
      "bulk_server_status",
      "diagnose_server",
      "get_platform_stats",
      "get_server_history",
      "get_server_status",
      "list_trending_servers",
      "search_saved_servers",
    ]);
    for (const tool of tools) {
      assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} should be readOnlyHint`);
    }
  });

  it("reads the overview resource and renders prompts", async () => {
    const res = await mcpClient.readResource({ uri: "mcapi://docs/overview" });
    assert.match(res.contents[0].text, /Bedrock NetherNet/);
    assert.match(res.contents[0].text, /Minecraft 26\.4/);

    const prompt = await mcpClient.getPrompt({
      name: "troubleshoot_minecraft_server",
      arguments: { address: "play.example.com", edition: "bedrock" },
    });
    assert.match(prompt.messages[0].content.text, /play\.example\.com/);
    assert.match(prompt.messages[0].content.text, /diagnose_server/);

    const compare = await mcpClient.getPrompt({
      name: "compare_minecraft_servers",
      arguments: { addresses: "mc.hypixel.net, play.cubecraft.net" },
    });
    assert.match(compare.messages[0].content.text, /bulk_server_status/);
  });

  it("fetches Java server status with query parameters", async () => {
    const res = await mcpClient.callTool({
      name: "get_server_status",
      arguments: { address: "mc.hypixel.net", edition: "java", query: true, queryPort: 25565, fields: "online,players" },
    });
    assert.equal(res.isError, undefined);
    assert.match(res.content[0].text, /34210\/200000 players/);
    assert.equal(lastRequest.searchParams.edition, "java");
    assert.equal(lastRequest.searchParams.query, "true");
    assert.equal(lastRequest.searchParams.queryPort, "25565");
    assert.equal(lastRequest.searchParams.fields, "online,players");
    assert.match(lastRequest.userAgent, /^mcapitr-mcp\//);
  });

  it("properly URL-encodes Minecraft 26.4 id@host addresses", async () => {
    const res = await mcpClient.callTool({
      name: "get_server_status",
      arguments: { address: "secret-id@mc264.example.com" },
    });
    assert.equal(res.isError, undefined);
    assert.equal(lastRequest.pathname, "/api/v1/status/secret-id%40mc264.example.com");
    assert.match(res.content[0].text, /admin@example\.com/);
  });

  it("returns structured offline JSON for 404 without setting isError", async () => {
    const res = await mcpClient.callTool({
      name: "get_server_status",
      arguments: { address: "offline.example.com" },
    });
    assert.equal(res.isError, undefined);
    assert.match(res.content[0].text, /OFFLINE/);
    assert.match(res.content[0].text, /DNS_NO_RECORD/);
  });

  it("surfaces 429 rate limit with Retry-After as an MCP error", async () => {
    const res = await mcpClient.callTool({
      name: "get_server_status",
      arguments: { address: "ratelimited.example.com" },
    });
    assert.equal(res.isError, true);
    assert.match(res.content[0].text, /Retry-After: 42s/);
  });

  it("runs bulk status and rejects bedrock+legacy conflict", async () => {
    const ok = await mcpClient.callTool({
      name: "bulk_server_status",
      arguments: {
        servers: [
          { address: "mc.hypixel.net" },
          { address: "play.example.com:19132", bedrock: true },
        ],
      },
    });
    assert.equal(ok.isError, undefined);
    assert.equal(lastRequest.method, "POST");
    assert.equal(lastRequest.body.servers.length, 2);

    const conflict = await mcpClient.callTool({
      name: "bulk_server_status",
      arguments: {
        servers: [{ address: "mc.hypixel.net", bedrock: true, legacy: true }],
      },
    });
    assert.equal(conflict.isError, true);
    assert.match(conflict.content[0].text, /cannot set both bedrock=true and legacy=true/);
  });

  it("queries diagnostics, history, trends, saved servers, and stats", async () => {
    const diag = await mcpClient.callTool({
      name: "diagnose_server",
      arguments: { address: "play.example.com", edition: "bedrock" },
    });
    assert.match(diag.content[0].text, /reachable/);
    assert.equal(lastRequest.searchParams.edition, "bedrock");

    const hist = await mcpClient.callTool({
      name: "get_server_history",
      arguments: { address: "mc.hypixel.net", period: "7d" },
    });
    assert.match(hist.content[0].text, /42000/);
    assert.equal(lastRequest.searchParams.period, "7d");

    const trends = await mcpClient.callTool({
      name: "list_trending_servers",
      arguments: { limit: 5 },
    });
    assert.match(trends.content[0].text, /mc\.hypixel\.net/);
    assert.equal(lastRequest.searchParams.limit, "5");

    const catalog = await mcpClient.callTool({
      name: "search_saved_servers",
      arguments: { edition: "java", status: "online", minPlayers: 10 },
    });
    assert.match(catalog.content[0].text, /mc\.hypixel\.net/);
    assert.equal(lastRequest.searchParams.min_players, "10");

    const stats = await mcpClient.callTool({ name: "get_platform_stats", arguments: {} });
    assert.match(stats.content[0].text, /200000/);
  });

  it("builds media URLs and embed snippets offline", async () => {
    const res = await mcpClient.callTool({
      name: "build_media_urls",
      arguments: { address: "mc.hypixel.net", lang: "tr", bannerStyle: "modern", theme: "light", widgetSize: "large" },
    });
    assert.equal(res.isError, undefined);
    assert.match(res.content[0].text, /https:\/\/mcapi\.tr\/api\/banner\/mc\.hypixel\.net\?style=modern&lang=tr/);
    assert.match(res.content[0].text, /https:\/\/mcapi\.tr\/api\/widget\/large\/mc\.hypixel\.net\?theme=light&lang=tr/);
    assert.match(res.content[0].text, /\[!\[mc\.hypixel\.net Minecraft server status\]/);
  });
});
