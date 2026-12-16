// Settings and keys a user brings for a connector (connector.yaml `settings` and `keys`). ${NAME} in hosts and mint commands is filled
// from settings, so one connector serves every company's own instance. A filled host must still be a plain host name, so a setting cannot
// widen the host list with a wildcard, a path or a second host.
export type Values = Record<string, string>;

const PLACEHOLDER = /\$\{([A-Z0-9_]+)\}/g;
const HOST = /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export function placeholders(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => m[1] as string);
}

export function fill(text: string, values: Values): string {
  return text.replace(PLACEHOLDER, (_, name: string) => {
    const value = values[name];
    if (value === undefined || value === "") throw new Error(`setting ${name} is not filled in`);
    return value;
  });
}

export function fillHosts(hosts: string[], values: Values): string[] {
  return hosts.map((h) => {
    const host = fill(h, values).toLowerCase();
    if (host.startsWith("*.") && !h.startsWith("*.")) throw new Error(`setting in ${h} may not make a wildcard`);
    if (!HOST.test(host)) throw new Error(`"${host}" from ${h} is not a host name`);
    return host;
  });
}

export function withDefaults(fields: Record<string, { default?: string }> | undefined, values: Values): Values {
  const out: Values = {};
  for (const [name, field] of Object.entries(fields ?? {})) {
    const value = values[name] ?? field.default;
    if (value !== undefined) out[name] = value;
  }
  return out;
}
