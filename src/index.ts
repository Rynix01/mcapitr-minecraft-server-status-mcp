#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { McapiClient } from "./client.js";
import { createMcpServer } from "./server.js";

async function main() {
  const timeoutRaw = process.env.MCAPI_TIMEOUT_MS ? Number(process.env.MCAPI_TIMEOUT_MS) : undefined;
  const client = new McapiClient({
    baseUrl: process.env.MCAPI_BASE_URL,
    siteOrigin: process.env.MCAPI_SITE_ORIGIN,
    timeoutMs: Number.isFinite(timeoutRaw) && (timeoutRaw as number) > 0 ? timeoutRaw : undefined,
  });

  const server = createMcpServer(client);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error("[mcapitr-mcp] Fatal error:", error);
  process.exit(1);
});
