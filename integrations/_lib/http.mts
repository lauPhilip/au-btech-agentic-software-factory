// Shared HTTP client for our connectors: GET only, JSON only, and only to the one origin the connector was started for (its host from
// connector.yaml, filled from settings). Headers come from a function, so a connector can send a minted bearer token, an API key or a
// session cookie. An error names the status and the system's own message, never the headers.
export type Fetch = (url: string, init: { method?: string; headers: Record<string, string>; body?: string }) => Promise<Response>;
export type Get = (path: string) => Promise<unknown>;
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

export function makeGet(base: string, headers: Headers, fetcher: Fetch = fetch, retry?: () => Promise<void>): Get {
  const allowed = origin(base);
  const call = async (url: URL) => fetcher(url.href, { headers: { accept: "application/json", ...(await headers()) } });
  return async (path) => {
    const url = new URL(path, `${base.replace(/\/$/, "")}/`);
    if (url.origin !== allowed) throw new Error(`refusing to call ${url.origin}: only ${allowed} is allowed`);
    let response = await call(url);
    if (response.status === 401 && retry) {
      await retry();
      response = await call(url);
    }
    if (!response.ok) throw new Error(`GET ${url.pathname}: ${response.status} ${await reason(response)}`);
    return response.status === 204 ? {} : response.json();
  };
}
