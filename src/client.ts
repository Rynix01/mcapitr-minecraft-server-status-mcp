export const DEFAULT_BASE_URL = "https://mcapi.tr/api/v1";
export const DEFAULT_SITE_ORIGIN = "https://mcapi.tr";
export const DEFAULT_TIMEOUT_MS = 20_000;
export const SERVER_VERSION = "0.1.0";

export type Edition = "auto" | "java" | "bedrock" | "legacy";
export type HistoryPeriod = "24h" | "7d" | "30d";
export type MediaLang = "en" | "tr" | "de" | "es";

export interface McapiClientOptions {
  baseUrl?: string;
  siteOrigin?: string;
  timeoutMs?: number;
  userAgent?: string;
}

export interface ApiResult<T = unknown> {
  status: number;
  ok: boolean;
  data: T;
  retryAfter?: string | null;
  cacheState?: string | null;
}

export interface StatusParams {
  address: string;
  edition?: Edition;
  query?: boolean;
  queryPort?: number;
  fields?: string;
}

export interface BulkServerTarget {
  address: string;
  bedrock?: boolean;
  legacy?: boolean;
}

export interface ListServersParams {
  limit?: number;
  page?: number;
  cursor?: string;
  edition?: "java" | "bedrock" | "legacy";
  status?: "online" | "offline" | "all";
  minPlayers?: number;
  sort?: string;
}

export interface MediaUrlParams {
  address: string;
  edition?: Edition;
  lang?: MediaLang;
  theme?: "dark" | "light";
  widgetSize?: "small" | "medium" | "large";
  bannerStyle?: "default" | "modern" | "minimal";
}

export class McapiError extends Error {
  readonly status: number;
  readonly retryAfter: string | null;
  readonly payload: unknown;

  constructor(message: string, status: number, payload: unknown, retryAfter: string | null = null) {
    super(message);
    this.name = "McapiError";
    this.status = status;
    this.payload = payload;
    this.retryAfter = retryAfter;
  }
}

export function cleanAddress(address: string): string {
  const trimmed = address.trim();
  if (!trimmed || trimmed.length > 255) {
    throw new Error("Server address must be between 1 and 255 characters.");
  }
  return trimmed;
}

export class McapiClient {
  readonly baseUrl: string;
  readonly siteOrigin: string;
  readonly timeoutMs: number;
  readonly userAgent: string;

  constructor(options: McapiClientOptions = {}) {
    this.baseUrl = (options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.siteOrigin = (options.siteOrigin || DEFAULT_SITE_ORIGIN).replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.userAgent = options.userAgent || `mcapitr-mcp/${SERVER_VERSION} (+https://mcapi.tr)`;
  }

  private async request<T = Record<string, unknown>>(
    path: string,
    init: { method?: string; query?: Record<string, string | number | boolean | undefined>; body?: unknown; allow404?: boolean } = {}
  ): Promise<ApiResult<T>> {
    const url = new URL(`${this.baseUrl}${path}`);
    if (init.query) {
      for (const [key, value] of Object.entries(init.query)) {
        if (value !== undefined && value !== "") {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": this.userAgent,
    };
    let serializedBody: string | undefined;
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
      serializedBody = JSON.stringify(init.body);
    }

    const response = await fetch(url, {
      method: init.method || "GET",
      headers,
      body: serializedBody,
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    const retryAfter = response.headers.get("retry-after");
    const cacheState = response.headers.get("x-mcapi-state");
    const raw = await response.text();
    let data: unknown = null;
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch {
        data = { raw };
      }
    }

    if (response.ok || (init.allow404 && response.status === 404 && data && typeof data === "object")) {
      return { status: response.status, ok: response.ok, data: data as T, retryAfter, cacheState };
    }

    const detail =
      data && typeof data === "object" && "error" in data && typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : `MCAPI.TR HTTP ${response.status}`;
    const suffix = response.status === 429 && retryAfter ? ` (Retry-After: ${retryAfter}s)` : "";
    throw new McapiError(`${detail}${suffix}`, response.status, data, retryAfter);
  }

  async getStatus(params: StatusParams): Promise<ApiResult<Record<string, unknown>>> {
    const address = cleanAddress(params.address);
    const query: Record<string, string | number | boolean | undefined> = {};
    if (params.edition && params.edition !== "auto") {
      query.edition = params.edition;
    }
    if (params.query) {
      query.query = true;
    }
    if (params.queryPort !== undefined) {
      query.queryPort = params.queryPort;
    }
    if (params.fields) {
      query.fields = params.fields;
    }
    return this.request(`/status/${encodeURIComponent(address)}`, { query, allow404: true });
  }

  async bulkStatus(servers: BulkServerTarget[]): Promise<ApiResult<Record<string, unknown>>> {
    if (servers.length < 1 || servers.length > 50) {
      throw new Error("Bulk status accepts between 1 and 50 servers.");
    }
    const normalized = servers.map((item) => {
      if (item.bedrock && item.legacy) {
        throw new Error(`Server "${item.address}" cannot set both bedrock=true and legacy=true.`);
      }
      return {
        address: cleanAddress(item.address),
        ...(item.bedrock ? { bedrock: true } : {}),
        ...(item.legacy ? { legacy: true } : {}),
      };
    });
    return this.request("/status/bulk", { method: "POST", body: { servers: normalized } });
  }

  async diagnose(address: string, edition?: Edition): Promise<ApiResult<Record<string, unknown>>> {
    const clean = cleanAddress(address);
    const query: Record<string, string | undefined> = {};
    if (edition && edition !== "auto") {
      query.edition = edition;
    }
    return this.request(`/diagnostics/${encodeURIComponent(clean)}`, { query, allow404: true });
  }

  async getHistory(address: string, period: HistoryPeriod = "24h", bedrock = false): Promise<ApiResult<Record<string, unknown>>> {
    const clean = cleanAddress(address);
    return this.request(`/history/${encodeURIComponent(clean)}`, {
      query: { period, bedrock: bedrock ? true : undefined },
      allow404: true,
    });
  }

  async getTrends(limit = 10, page?: number, cursor?: string): Promise<ApiResult<Record<string, unknown>>> {
    return this.request("/trends", {
      query: { limit, page, cursor },
    });
  }

  async listServers(params: ListServersParams = {}): Promise<ApiResult<Record<string, unknown>>> {
    return this.request("/servers", {
      query: {
        limit: params.limit,
        page: params.page,
        cursor: params.cursor,
        edition: params.edition,
        status: params.status,
        min_players: params.minPlayers,
        sort: params.sort,
      },
    });
  }

  async getStats(): Promise<ApiResult<Record<string, unknown>>> {
    return this.request("/stats");
  }

  buildMediaUrls(params: MediaUrlParams) {
    const address = cleanAddress(params.address);
    const encoded = encodeURIComponent(address);
    const langParam = params.lang && params.lang !== "en" ? `lang=${params.lang}` : "";
    const editionParam = params.edition && params.edition !== "auto" ? `edition=${params.edition}` : "";

    const bannerQuery = [
      params.bannerStyle && params.bannerStyle !== "default" ? `style=${params.bannerStyle}` : "",
      langParam,
    ]
      .filter(Boolean)
      .join("&");

    const widgetSize = params.widgetSize || "medium";
    const widgetQuery = [
      params.theme && params.theme !== "dark" ? `theme=${params.theme}` : "",
      langParam,
    ]
      .filter(Boolean)
      .join("&");

    const profileUrl = `${this.siteOrigin}/${encoded}`;
    const bannerUrl = `${this.siteOrigin}/api/banner/${encoded}${bannerQuery ? `?${bannerQuery}` : ""}`;
    const badgeUrl = `${this.siteOrigin}/api/v1/badge/${encoded}${editionParam ? `?${editionParam}` : ""}`;
    const iconUrl = `${this.siteOrigin}/api/v1/icon/sharp?address=${encoded}${editionParam ? `&${editionParam}` : ""}`;
    const widgetUrl = `${this.siteOrigin}/api/widget/${widgetSize}/${encoded}${widgetQuery ? `?${widgetQuery}` : ""}`;

    return {
      address,
      profileUrl,
      bannerUrl,
      badgeUrl,
      iconUrl,
      widgetUrl,
      embeds: {
        markdownBanner: `[![${address} Minecraft server status](${bannerUrl})](${profileUrl})`,
        htmlBanner: `<a href="${profileUrl}"><img src="${bannerUrl}" alt="${address} Minecraft server status" /></a>`,
        bbcodeBanner: `[url=${profileUrl}][img]${bannerUrl}[/img][/url]`,
        widgetIframe: `<iframe src="${widgetUrl}" width="460" height="190" frameborder="0" title="${address} status"></iframe>`,
      },
    };
  }
}
