import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, post, refreshSession, setAccessToken, setSessionListener, type MfaRequired, type TokenOut, type User } from "./api";

type Status = "loading" | "in" | "out";
type Ctx = {
  user: User | null;
  status: Status;
  login: (email: string, password: string) => Promise<MfaRequired | null>;
  loginMfa: (mfaToken: string, code: string) => Promise<void>;
  register: (username: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  accept: (t: TokenOut) => void;
  setUser: (u: User) => void;
};

const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const timer = useRef<number>(undefined);

  const apply = useCallback((t: TokenOut | null) => {
    window.clearTimeout(timer.current);
    if (!t) {
      setAccessToken(null);
      setUser(null);
      setStatus("out");
      return;
    }
    setAccessToken(t.access_token);
    setUser(t.user);
    setStatus("in");
    // renew a minute before the access token expires
    timer.current = window.setTimeout(() => void refreshSession(), Math.max(30, t.expires_in - 60) * 1000);
  }, []);

  useEffect(() => {
    setSessionListener(apply);
    void refreshSession(); // restores the session from the httpOnly cookie, if any
    return () => window.clearTimeout(timer.current);
  }, [apply]);

  const value: Ctx = {
    user,
    status,
    accept: apply,
    setUser,
    async login(email, password) {
      const r = await post<TokenOut | MfaRequired>("/api/auth/login", { email, password });
      if ("mfa_required" in r) return r;
      apply(r);
      return null;
    },
    async loginMfa(mfa_token, code) {
      apply(await post<TokenOut>("/api/auth/login/mfa", { mfa_token, code }));
    },
    async register(username, email, password) {
      apply(await post<TokenOut>("/api/auth/register", { username, email, password }));
    },
    async logout() {
      try {
        await api("/api/auth/logout", { method: "POST" });
      } finally {
        apply(null);
      }
    },
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}
