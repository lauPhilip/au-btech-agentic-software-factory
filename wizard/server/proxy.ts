// Host proxy for connectors: a local HTTPS proxy that each connector reaches through HTTPS_PROXY, with its name and a token as the proxy
// login. It only opens tunnels to the hosts the connector lists in connector.yaml (a leading "*." matches any subdomain), refuses
// everything else, and logs each refusal. Plain HTTP is refused: connectors talk HTTPS only. Agents go through the same proxy as
// "wizard-agent" with the hosts in agent_hosts, and may still reach this machine directly, for local models.
// A 407 names Basic as the login scheme, and git is told to use Basic, so git push works through the proxy on Windows too
// (git asks curl for any scheme, and curl with SSPI first tries without a login and needs the scheme named).
import { createServer, type Server } from "node:http";
import { connect, type Socket } from "node:net";
import { randomBytes } from "node:crypto";
import type { Log } from "./log.ts";

export const AGENT = "wizard-agent";

export interface HostProxy {
  port: number;
  env: (connector: string) => { name: string; value: string }[];
  close: () => void;
}

export function allowed(host: string, hosts: string[]): boolean {
  return hosts.some((h) => (h.startsWith("*.") ? host.endsWith(h.slice(1)) : host === h));
}

function login(header: string | undefined, token: string): string | undefined {
  const [scheme, value] = (header ?? "").split(" ");
  if (scheme?.toLowerCase() !== "basic" || !value) return undefined;
  const [name, secret] = Buffer.from(value, "base64").toString().split(":");
  return secret === token ? name : undefined;
}

export function startProxy(hostsOf: (connector: string) => string[], log: Log): Promise<HostProxy> {
  const token = randomBytes(16).toString("hex");
  const server: Server = createServer((_req, res) => res.writeHead(403).end("connectors use HTTPS only\n"));
  server.on("connect", (req, client: Socket) => {
    const name = login(req.headers["proxy-authorization"], token);
    const [host, port] = (req.url ?? "").split(":");
    if (!name) return void client.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="Factory Wizard"\r\n\r\n');
    if (!allowed(host, hostsOf(name))) {
      if (name === AGENT) log(AGENT, "agent.blocked", { host }, { actor: "wizard", source: "host proxy" });
      else log(`connector-${name}`, "connector.blocked", { connector: name, host }, { actor: "wizard", source: "host proxy" });
      return void client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    }
    const upstream = connect(Number(port) || 443, host, () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      upstream.pipe(client).pipe(upstream);
    });
    upstream.on("error", () => client.destroy());
    client.on("error", () => upstream.destroy());
  });
  return new Promise((done) =>
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      const env = (connector: string) => {
        const url = `http://${connector}:${token}@127.0.0.1:${port}`;
        const local = connector === AGENT ? "localhost,127.0.0.1,::1" : "";
        const vars = { HTTPS_PROXY: url, https_proxy: url, HTTP_PROXY: url, http_proxy: url, NO_PROXY: local, no_proxy: local, NODE_USE_ENV_PROXY: "1", GIT_HTTP_PROXY_AUTHMETHOD: "basic" };
        return Object.entries(vars).map(([name, value]) => ({ name, value }));
      };
      done({ port, env, close: () => server.close() });
    }),
  );
}
