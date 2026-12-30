import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { post } from "../api";
import { AuthCard, Field, Msg, errorText } from "../components/ui";

export function Forgot() {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<{ t: string; ok?: boolean }>({ t: "" });
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await post<{ detail: string }>("/api/auth/password/forgot", { email });
      setMsg({ t: r.detail, ok: true });
    } catch (e) {
      setMsg({ t: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Esqueci minha senha" lead="Enviamos um link para você criar uma nova senha.">
      <form onSubmit={submit} className="stack">
        <Field label="E-mail da conta" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus maxLength={254} />
        <Msg text={msg.t} ok={msg.ok} />
        <button className="primary" disabled={busy}>{busy ? "Enviando…" : "Enviar link"}</button>
      </form>
      <div className="auth-links">
        <Link to="/entrar">Voltar para entrar</Link>
      </div>
    </AuthCard>
  );
}

export function Reset() {
  // The token arrives in the #fragment, so it never reaches any server log. Read it once, then wipe it.
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "");
  useEffect(() => history.replaceState(null, "", window.location.pathname), []);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<{ t: string; ok?: boolean }>({ t: token ? "" : "Link incompleto. Peça um novo." });
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) return setMsg({ t: "As senhas não são iguais." });
    setBusy(true);
    try {
      const r = await post<{ detail: string }>("/api/auth/password/reset", { token, new_password: password });
      setMsg({ t: r.detail, ok: true });
      setDone(true);
    } catch (e) {
      setMsg({ t: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Nova senha">
      {done ? (
        <div className="stack">
          <Msg text={msg.t} ok />
          <Link className="button primary" to="/entrar">Entrar</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="stack">
          <Field label="Nova senha" type="password" reveal value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={10} maxLength={128} hint="Pelo menos 10 caracteres." autoFocus />
          <Field label="Repita a nova senha" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required maxLength={128} />
          <Msg text={msg.t} ok={msg.ok} />
          <button className="primary" disabled={busy || !token}>{busy ? "Salvando…" : "Salvar nova senha"}</button>
          <p className="note">Por segurança, todos os aparelhos conectados à conta vão sair.</p>
        </form>
      )}
    </AuthCard>
  );
}
