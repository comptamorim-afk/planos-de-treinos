import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { AuthCard, Field, Msg, errorText } from "../components/ui";

export default function Login() {
  const { login, loginMfa } = useAuth();
  const nav = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      if (mfaToken) {
        await loginMfa(mfaToken, code);
        nav(from, { replace: true });
      } else {
        const mfa = await login(email, password);
        if (mfa) setMfaToken(mfa.mfa_token);
        else nav(from, { replace: true });
      }
    } catch (e) {
      setErr(errorText(e));
      if (mfaToken && (e as { status?: number }).status === 401 && /tempo/.test(errorText(e))) setMfaToken(null);
    } finally {
      setBusy(false);
    }
  }

  if (mfaToken)
    return (
      <AuthCard title="Verificação em duas etapas" lead={useRecovery ? "Digite um dos seus códigos de recuperação." : "Abra o app autenticador e digite o código de 6 dígitos."}>
        <form onSubmit={submit} className="stack">
          {useRecovery ? (
            <Field label="Código de recuperação" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" placeholder="xxxxx-xxxxx" required autoFocus maxLength={11} />
          ) : (
            <Field label="Código" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus />
          )}
          <Msg text={err} />
          <button className="primary" disabled={busy}>{busy ? "Verificando…" : "Entrar"}</button>
          <button type="button" className="link" onClick={() => { setUseRecovery((v) => !v); setCode(""); setErr(""); }}>
            {useRecovery ? "Usar o app autenticador" : "Perdi o celular: usar código de recuperação"}
          </button>
          <button type="button" className="link" onClick={() => { setMfaToken(null); setCode(""); setErr(""); }}>Voltar</button>
        </form>
      </AuthCard>
    );

  return (
    <AuthCard title="Entrar" lead="Treinos, escolinha e arena em um só lugar.">
      <form onSubmit={submit} className="stack">
        <Field label="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus maxLength={254} />
        <Field label="Senha" type="password" reveal value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required maxLength={128} />
        <Msg text={err} />
        <button className="primary" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button>
      </form>
      <div className="auth-links">
        <Link to="/esqueci-senha">Esqueci minha senha</Link>
        <Link to="/cadastro">Criar conta</Link>
      </div>
    </AuthCard>
  );
}
