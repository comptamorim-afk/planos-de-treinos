import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { AuthCard, Field, Msg, errorText } from "../components/ui";

const USER_RE = /^[A-Za-z0-9_]{3,20}$/;

export default function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [free, setFree] = useState<boolean | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setFree(null);
    if (!USER_RE.test(username)) return;
    const t = window.setTimeout(() => {
      api<{ available: boolean }>(`/api/auth/username-available?u=${encodeURIComponent(username)}`)
        .then((r) => setFree(r.available))
        .catch(() => setFree(null));
    }, 450);
    return () => window.clearTimeout(t);
  }, [username]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    if (password !== confirm) return setErr("As senhas não são iguais.");
    setBusy(true);
    try {
      await register(username, email, password);
      nav("/", { replace: true });
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const userHint = !username
    ? "De 3 a 20 letras, números ou _. Ele aparece para outros treinadores e não muda depois."
    : !USER_RE.test(username)
      ? "Use de 3 a 20 letras, números ou _."
      : free === null
        ? "Verificando…"
        : free
          ? "Disponível."
          : "Esse nome já está em uso.";

  return (
    <AuthCard title="Criar conta">
      <form onSubmit={submit} className="stack">
        <Field label="Nome de usuário" value={username} onChange={(e) => setUsername(e.target.value.trim())} autoComplete="username" required maxLength={20} hint={userHint} autoFocus />
        <Field label="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required maxLength={254} hint="Usado para entrar e recuperar a senha. Fica criptografado e nunca é mostrado a outros." />
        <Field label="Senha" type="password" reveal value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required minLength={10} maxLength={128} hint="Pelo menos 10 caracteres. Uma frase longa é mais segura e mais fácil de lembrar." />
        <Field label="Repita a senha" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required maxLength={128} />
        <Msg text={err} />
        <button className="primary" disabled={busy || free === false}>{busy ? "Criando…" : "Criar conta"}</button>
      </form>
      <div className="auth-links">
        <Link to="/entrar">Já tenho conta</Link>
      </div>
    </AuthCard>
  );
}
