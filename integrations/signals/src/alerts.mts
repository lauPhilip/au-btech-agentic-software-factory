// Turns Alertmanager API v2 alerts into small signals: only the fingerprint, name, severity, summary, start time and allow-listed labels.
// Raw payloads, annotations other than the summary, and every other label are dropped, so no customer data leaves the alert system.
export interface Alert {
  fingerprint: string;
  startsAt: string;
  labels: Record<string, string>;
  annotations?: Record<string, string>;
  status?: { state?: string };
}

export interface Signal {
  fingerprint: string;
  name: string;
  severity: string;
  summary: string;
  startsAt: string;
  labels: Record<string, string>;
}

export const KEEP = ["environment", "env", "service", "job", "team"];

export function toSignals(alerts: Alert[]): Signal[] {
  return alerts
    .filter((a) => (a.status?.state ?? "active") === "active")
    .map((a) => ({
      fingerprint: a.fingerprint,
      name: a.labels.alertname ?? "unnamed alert",
      severity: a.labels.severity ?? "unknown",
      summary: (a.annotations?.summary ?? "").slice(0, 300),
      startsAt: a.startsAt,
      labels: Object.fromEntries(KEEP.filter((k) => a.labels[k]).map((k) => [k, a.labels[k]])),
    }));
}

export function alertsUrl(base: string): URL {
  const url = new URL("/api/v2/alerts", base);
  for (const [k, v] of Object.entries({ active: "true", silenced: "false", inhibited: "false" })) url.searchParams.set(k, v);
  return url;
}
