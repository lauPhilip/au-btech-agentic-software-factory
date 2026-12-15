// Session sign-in for systems that hand out a cookie instead of a token, such as SAP Business One's Service Layer: POST the login body
// once, keep the session cookie, and log in again when the system answers 401. The password stays in this process; it is never logged.
import type { Fetch } from "./http.mts";

export interface Session {
  headers: () => Promise<Record<string, string>>;
  renew: () => Promise<void>;
}

export function cookieSession(loginUrl: string, body: Record<string, string>, fetcher: Fetch = fetch): Session {
  let cookie = "";
  const renew = async () => {
    const response = await fetcher(loginUrl, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`login failed: ${response.status} ${response.statusText}`);
    const set = response.headers.getSetCookie?.() ?? [response.headers.get("set-cookie") ?? ""];
    cookie = set
      .map((c) => c.split(";")[0]?.trim())
      .filter(Boolean)
      .join("; ");
    if (!cookie) throw new Error("login gave no session cookie");
  };
  return {
    renew,
    headers: async () => {
      if (!cookie) await renew();
      return { cookie };
    },
  };
}
