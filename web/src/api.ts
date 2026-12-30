// API client. The access token lives only in memory (never localStorage, where an XSS could
// read it). The refresh token is an httpOnly cookie the browser handles; JS never sees it.

export type User = {
  id: string;
  username: string;
  email: string;
  avatar: string | null;
  totp_enabled: boolean;
  created_at: string;
};
export type TokenOut = { access_token: string; expires_in: number; user: User };
export type MfaRequired = { mfa_required: true; mfa_token: string };

export class ApiError extends Error {
  constructor(message: string, public status: number, public field?: string) {
    super(message);
  }
}

let accessToken: string | null = null;
let onSession: (t: TokenOut | null) => void = () => {};

export function setSessionListener(fn: (t: TokenOut | null) => void) {
  onSession = fn;
}
export function setAccessToken(t: string | null) {
  accessToken = t;
}

async function request(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("X-Requested-With", "fetch");
  if (init.json !== undefined) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  return fetch(path, {
    ...init,
    headers,
    body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    credentials: "same-origin",
  });
}

async function parse<T>(r: Response): Promise<T> {
  if (r.status === 204) return undefined as T;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    let msg = typeof data.detail === "string" ? data.detail : "Algo deu errado. Tente de novo.";
    if (r.status === 429) {
      const s = Number(r.headers.get("Retry-After"));
      if (s > 0) msg += ` (aguarde ${s > 90 ? Math.ceil(s / 60) + " min" : s + " s"})`;
    }
    throw new ApiError(msg, r.status, data.field);
  }
  return data as T;
}

// One refresh at a time, even if several requests hit 401 together.
let refreshing: Promise<TokenOut | null> | null = null;
export function refreshSession(): Promise<TokenOut | null> {
  refreshing ??= request("/api/auth/refresh", { method: "POST" })
    .then(async (r) => (r.ok ? ((await r.json()) as TokenOut) : null))
    .catch(() => null)
    .then((t) => {
      accessToken = t?.access_token ?? null;
      onSession(t);
      return t;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  let r = await request(path, init);
  if (r.status === 401 && accessToken && !path.startsWith("/api/auth/")) {
    const t = await refreshSession();
    if (t) r = await request(path, init);
  }
  return parse<T>(r);
}

export const post = <T>(path: string, json?: unknown) => api<T>(path, { method: "POST", json: json ?? {} });
