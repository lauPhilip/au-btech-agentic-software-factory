// e-conomic REST API client for the connector. It sends the two tokens, builds paged and filtered paths, and calls only
// restapi.e-conomic.com. It only sends GET requests: write tools will add their own calls, each listed in its class in connector.yaml.
export const BASE = "https://restapi.e-conomic.com";

export type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<Response>;
export type Tokens = { app: string; grant: string };
export type ListQuery = { page?: number; pageSize?: number; filter?: string };
export type Get = (path: string) => Promise<unknown>;

export function tokensFrom(env: Record<string, string | undefined>): Tokens {
  return { app: env.ECONOMIC_APP_SECRET_TOKEN ?? "", grant: env.ECONOMIC_AGREEMENT_GRANT_TOKEN ?? "" };
}

export function listPath(path: string, query: ListQuery = {}): string {
  const params = new URLSearchParams();
  params.set("skippages", String(Math.max(0, Math.floor(query.page ?? 0))));
  params.set("pagesize", String(Math.min(1000, Math.max(1, Math.floor(query.pageSize ?? 20)))));
  if (query.filter) params.set("filter", query.filter);
  return `${path}?${params}`;
}

const SPECIAL = ["<", ">", "*", "%", ":", "&", "/", "\\", "_", " ", "?", ".", "#", "+"];

export function encodeId(id: string | number): string {
  return [...String(id)].map((c) => (SPECIAL.includes(c) ? `_${SPECIAL.indexOf(c)}_` : encodeURIComponent(c))).join("");
}

export function itemPath(path: string, id: string | number): string {
  return `${path}/${encodeId(id)}`;
}

export function slim(body: unknown): unknown {
  if (!body || typeof body !== "object" || !("collection" in body)) return body;
  const { collection, pagination } = body as { collection: unknown[]; pagination?: Record<string, unknown> };
  return { items: collection, pagination: pagination && { page: pagination.skipPages, pageSize: pagination.pageSize, total: pagination.results } };
}

async function reason(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string; errorCode?: string };
    return [body.errorCode, body.message].filter(Boolean).join(": ") || response.statusText;
  } catch {
    return response.statusText;
  }
}

export function makeClient(tokens: Tokens, fetcher: Fetch = fetch): Get {
  return async (path) => {
    if (!tokens.app || !tokens.grant) throw new Error("set ECONOMIC_APP_SECRET_TOKEN and ECONOMIC_AGREEMENT_GRANT_TOKEN (use a sandbox agreement)");
    const url = new URL(path, BASE);
    if (url.origin !== BASE) throw new Error(`refusing to call ${url.origin}: only ${BASE} is allowed`);
    const response = await fetcher(url.href, {
      headers: { "X-AppSecretToken": tokens.app, "X-AgreementGrantToken": tokens.grant, accept: "application/json" },
    });
    if (!response.ok) throw new Error(`GET ${url.pathname}: ${response.status} ${await reason(response)}`);
    return slim(await response.json());
  };
}
