// `factory token oauth`: a built-in mint command for connectors (see src/credentials.ts). It swaps a client ID and secret, read from the
// environment variables the flags name, for an access token, and prints {"value", "expires_at"} capped at MAX_MINUTES. Flags name
// variables, never values, so keys never show up in a command line. --auth basic sends the client in a Basic header; --grant password
// also sends a user name and password (Dinero's API key flow). --key signs a JWT client assertion with a private key instead of sending a
// secret (NetSuite), with --kid, --alg and --jwt-scope. --refresh <VAR> uses the refresh grant when that key is saved (after a browser
// sign-in) and prints the new refresh token under "keys", so the Wizard can save it; --grant refresh_token makes that key required.
// Only https token URLs are allowed.
import { MAX_MINUTES } from "./credentials.js";
import { clientAssertion } from "./jwt.js";

export type Post = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string }) => Promise<Response>;

const FLAGS = [
  "--url",
  "--client-id",
  "--client-secret",
  "--scope",
  "--auth",
  "--grant",
  "--username",
  "--password",
  "--key",
  "--kid",
  "--alg",
  "--jwt-scope",
  "--refresh",
] as const;

export function tokenFlags(argv: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (!(FLAGS as readonly string[]).includes(flag) || value === undefined) throw new Error(`unknown or empty flag ${flag}; use ${FLAGS.join(", ")}`);
    flags[flag.slice(2)] = value;
  }
  for (const need of ["url", "client-id", flags.key ? "kid" : "client-secret"]) if (!flags[need]) throw new Error(`--${need} is required`);
  if (!flags.url.startsWith("https://")) throw new Error("--url must start with https://");
  if (flags.grant === "refresh_token" && !flags.refresh) throw new Error("--grant refresh_token needs --refresh <VAR>");
  return flags;
}

function read(env: NodeJS.ProcessEnv, name: string | undefined, flag: string): string {
  const value = name ? env[name] : undefined;
  if (!value) throw new Error(`--${flag} names ${name}, which is not set; save it in the Connect form`);
  return value;
}

export async function oauthToken(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
  post: Post = fetch,
  now = new Date(),
): Promise<{ value: string; expires_at: string; keys?: Record<string, string> }> {
  const flags = tokenFlags(argv);
  const id = read(env, flags["client-id"], "client-id");
  const body = new URLSearchParams({ grant_type: flags.grant === "password" ? "password" : "client_credentials" });
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded", accept: "application/json" };
  if (flags.key) {
    const key = read(env, flags.key, "key");
    const kid = read(env, flags.kid, "kid");
    body.set("client_assertion_type", "urn:ietf:params:oauth:client-assertion-type:jwt-bearer");
    body.set("client_assertion", clientAssertion({ alg: flags.alg ?? "PS256", kid, iss: id, aud: flags.url, scope: flags["jwt-scope"], key, now }));
    return swap({ url: flags.url, headers, body }, post, now);
  }
  const secret = read(env, flags["client-secret"], "client-secret");
  const refresh = flags.refresh ? env[flags.refresh] : undefined;
  if (flags.grant === "refresh_token" && !refresh) throw new Error(`${flags.refresh} is not saved yet; sign in with the browser in the Connect form`);
  if (refresh) {
    body.set("grant_type", "refresh_token");
    body.set("refresh_token", refresh);
  } else if (flags.scope) body.set("scope", flags.scope);
  if (flags.grant === "password") {
    body.set("username", read(env, flags.username, "username"));
    body.set("password", read(env, flags.password, "password"));
  }
  if (flags.auth === "basic") headers.authorization = `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`;
  else {
    body.set("client_id", id);
    body.set("client_secret", secret);
  }
  return swap({ url: flags.url, headers, body, keep: refresh ? flags.refresh : undefined }, post, now);
}

interface Swap {
  url: string;
  headers: Record<string, string>;
  body: URLSearchParams;
  keep?: string;
}

async function swap({ url, headers, body, keep }: Swap, post: Post, now: Date) {
  const response = await post(url, { method: "POST", headers, body: body.toString() });
  type Answer = { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
  const json = (await response.json().catch(() => ({}))) as Answer;
  if (!response.ok || !json.access_token)
    throw new Error(`token request failed: ${response.status} ${json.error_description ?? json.error ?? response.statusText}`);
  const seconds = Math.min(Number(json.expires_in) || MAX_MINUTES * 60, MAX_MINUTES * 60) - 30;
  const expires_at = new Date(now.getTime() + seconds * 1000).toISOString();
  return keep && json.refresh_token ? { value: json.access_token, expires_at, keys: { [keep]: json.refresh_token } } : { value: json.access_token, expires_at };
}
