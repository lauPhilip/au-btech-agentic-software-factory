// Shared HTTP client for our connectors: JSON only, and only to the one origin the connector was started for (its host from
// connector.yaml, filled from settings). makeGet reads: GET, or POST when a read tool gives a body it built itself, for systems that only
// read over POST (a GraphQL query, a SuiteQL select, an Odoo search_read). makeSend is for write tools (POST, PATCH or PUT with a JSON body).
// Headers come from a function, so a connector can send a minted bearer token, an API key or a session cookie. A 204 answer with a
// Location header (a new record) gives back { location }. An error names the status and the system's own message, never the headers.
export type Fetch = (url: string, init: { method?: string; headers: Record<string, string>; body?: string }) => Promise<Response>;
export type Get = (path: string, body?: unknown) => Promise<unknown>;
export type Method = "POST" | "PATCH" | "PUT";
export type Send = (method: Method, path: string, body: unknown) => Promise<unknown>;
export type Headers = () => Promise<Record<string, string>> | Record<string, string>;

export function need(env: Record<string, string | undefined>, names: string[]): Record<string, string> {
  const missing = names.filter((n) => !env[n]);
  if (missing.length > 0) throw new Error(`set ${missing.join(", ")} in the connector's Connect form (use a test or sandbox account)`);
  return Object.fromEntries(names.map((n) => [n, env[n] as string]));
}

export function origin(host: string): string {
  const url = new URL(/^https?:\/\//.test(host) ? host : `https://${host}`);
  if (url.protocol !== "https:") throw new Error(`${host}: only https is allowed`);
  return url.origin;
}

export function query(path: string, params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== "") search.set(key, String(value));
  const text = search.toString();
  return text ? `${path}${path.includes("?") ? "&" : "?"}${text}` : path;
}

async function reason(response: Response): Promise<string> {
  const text = await response.text().catch(() => "");
  try {
    const body = JSON.parse(text) as Record<string, unknown>;
    const error = body.error as Record<string, unknown> | string | undefined;
    const message = typeof error === "object" ? (error.message as { value?: string } | string | undefined) : error;
    const found = [
      body.message,
      typeof message === "object" ? message?.value : message,
      body.error_description,
      (body.errorMessages as string[] | undefined)?.[0],
    ].find((m) => typeof m === "string" && m);
    return String(found ?? response.statusText);
  } catch {
    return text.slice(0, 200) || response.statusText;
  }
}

function client(base: string, headers: Headers, fetcher: Fetch, retry?: () => Promise<void>) {
  const allowed = origin(base);
  return async (method: "GET" | Method, path: string, body?: unknown) => {
    const url = new URL(path, `${base.replace(/\/$/, "")}/`);
    if (url.origin !== allowed) throw new Error(`refusing to call ${url.origin}: only ${allowed} is allowed`);
    const json = body === undefined ? {} : { "content-type": "application/json" };
    const init = async () => ({
      ...(method === "GET" ? {} : { method, body: JSON.stringify(body) }),
      headers: { accept: "application/json", ...json, ...(await headers()) },
    });
    let response = await fetcher(url.href, await init());
    if (response.status === 401 && retry) {
      await retry();
      response = await fetcher(url.href, await init());
    }
    if (!response.ok) throw new Error(`${method} ${url.pathname}: ${response.status} ${await reason(response)}`);
    const location = response.headers.get("location");
    if (response.status === 204) return location ? { location } : {};
    const text = await response.text();
    return text ? JSON.parse(text) : {};
  };
}

export function makeGet(base: string, headers: Headers, fetcher: Fetch = fetch, retry?: () => Promise<void>): Get {
  const call = client(base, headers, fetcher, retry);
  return (path, body) => call(body === undefined ? "GET" : "POST", path, body);
}

export function makeSend(base: string, headers: Headers, fetcher: Fetch = fetch, retry?: () => Promise<void>): Send {
  const call = client(base, headers, fetcher, retry);
  return (method, path, body) => call(method, path, body);
}
