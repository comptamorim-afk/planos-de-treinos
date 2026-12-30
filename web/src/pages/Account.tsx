import QRCode from "qrcode";
import { useEffect, useState, type FormEvent } from "react";
import { api, post, type TokenOut, type User } from "../api";
import { useAuth } from "../auth";
import { Avatar, Field, Msg, errorText } from "../components/ui";

type Note = { t: string; ok?: boolean };

// Crops to a centered square and re-encodes as a small JPEG (also strips EXIF/GPS metadata).
function shrink(file: File, size = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) return reject(new Error("Escolha uma imagem."));
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const c = document.createElement("canvas");
      c.width = c.height = size;
      c.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      let q = 0.85, out = c.toDataURL("image/jpeg", q);
      while (out.length > 58000 && q > 0.4) out = c.toDataURL("image/jpeg", (q -= 0.1));
      resolve(out);
    };
    img.onerror = () => reject(new Error("Não foi possível ler a imagem."));
    img.src = url;
  });
}

function Photo() {
  const { user, setUser } = useAuth();
  const [note, setNote] = useState<Note>({ t: "" });
  async function save(avatar: string | null) {
    try {
      setUser(await api<User>("/api/me", { method: "PATCH", json: { avatar } }));
      setNote({ t: avatar ? "Foto salva." : "Foto removida.", ok: true });
    } catch (e) {
      setNote({ t: e instanceof Error && !("status" in e) ? e.message : errorText(e) });
    }
  }
  return (
    <section className="card stack">
      <h2>Perfil</h2>
      <div className="row">
        <Avatar src={user!.avatar} name={user!.username} size={72} />
        <div>
          <b>@{user!.username}</b>
          <p className="mute">{user!.email}</p>
        </div>
      </div>
      <div className="row">
        <label className="button">
          Trocar foto
          <input type="file" accept="image/*" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) await shrink(f).then(save, (err: Error) => setNote({ t: err.message }));
          }} />
        </label>
        {user!.avatar && <button className="ghost" onClick={() => save(null)}>Remover foto</button>}
      </div>
      <Msg text={note.t} ok={note.ok} />
    </section>
  );
}

function ChangePassword() {
  const { accept } = useAuth();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [note, setNote] = useState<Note>({ t: "" });
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      accept(await post<TokenOut>("/api/me/password", { current_password: cur, new_password: next }));
      setCur(""); setNext("");
      setNote({ t: "Senha alterada. Os outros aparelhos foram desconectados.", ok: true });
    } catch (e) {
      setNote({ t: errorText(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card">
      <h2>Senha</h2>
      <form onSubmit={submit} className="stack">
        <Field label="Senha atual" type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" required maxLength={128} />
        <Field label="Nova senha" type="password" reveal value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required minLength={10} maxLength={128} hint="Pelo menos 10 caracteres." />
        <Msg text={note.t} ok={note.ok} />
        <button className="primary" disabled={busy}>Alterar senha</button>
      </form>
    </section>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = codes.join("\n");
  return (
    <div className="stack">
      <p><b>Guarde estes códigos de recuperação.</b> Cada um entra uma vez, caso você perca o celular. Eles não serão mostrados de novo.</p>
      <pre className="codes">{text}</pre>
      <div className="row">
        <button className="ghost" onClick={() => navigator.clipboard?.writeText(text)}>Copiar</button>
        <a className="button ghost" download="facility-soccer-codigos.txt" href={"data:text/plain;charset=utf-8," + encodeURIComponent(text)}>Baixar .txt</a>
        <button className="primary" onClick={onDone}>Já guardei</button>
      </div>
    </div>
  );
}

function TwoFactor() {
  const { user, setUser } = useAuth();
  const [stage, setStage] = useState<"idle" | "password" | "scan" | "codes" | "disable" | "regen">("idle");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [note, setNote] = useState<Note>({ t: "" });
  const [busy, setBusy] = useState(false);

  const reset = () => { setStage("idle"); setPassword(""); setCode(""); setSetup(null); };
  async function run(fn: () => Promise<void>) {
    setBusy(true); setNote({ t: "" });
    try { await fn(); } catch (e) { setNote({ t: errorText(e) }); } finally { setBusy(false); }
  }

  const start = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    const r = await post<{ secret: string; otpauth_uri: string }>("/api/me/2fa/setup", { password });
    // QR generated locally: the secret never goes to a third-party QR service.
    setSetup({ secret: r.secret, qr: await QRCode.toDataURL(r.otpauth_uri, { margin: 1, width: 220 }) });
    setPassword(""); setStage("scan");
  }); };
  const enable = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    const r = await post<{ recovery_codes: string[] }>("/api/me/2fa/enable", { code });
    setCodes(r.recovery_codes); setUser({ ...user!, totp_enabled: true }); setCode(""); setSetup(null); setStage("codes");
  }); };
  const disable = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    await post("/api/me/2fa/disable", { password, code });
    setUser({ ...user!, totp_enabled: false }); reset(); setNote({ t: "Verificação em duas etapas desativada.", ok: true });
  }); };
  const regen = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    const r = await post<{ recovery_codes: string[] }>("/api/me/2fa/recovery-codes", { password, code });
    setCodes(r.recovery_codes); setPassword(""); setCode(""); setStage("codes");
  }); };

  const codeField = (
    <Field label="Código do app (ou de recuperação)" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" required maxLength={11} />
  );

  return (
    <section className="card stack">
      <h2>Verificação em duas etapas</h2>
      <p className="mute">
        {user!.totp_enabled
          ? "Ativa. Ao entrar, além da senha, pedimos o código do app autenticador."
          : "Além da senha, peça um código do celular ao entrar (Google Authenticator, Authy, 1Password, Microsoft Authenticator)."}
      </p>

      {stage === "idle" && !user!.totp_enabled && <button className="primary" onClick={() => setStage("password")}>Ativar</button>}
      {stage === "idle" && user!.totp_enabled && (
        <div className="row">
          <button className="ghost" onClick={() => setStage("regen")}>Gerar novos códigos de recuperação</button>
          <button className="ghost danger" onClick={() => setStage("disable")}>Desativar</button>
        </div>
      )}

      {stage === "password" && (
        <form onSubmit={start} className="stack">
          <Field label="Confirme sua senha" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required autoFocus />
          <div className="row"><button className="primary" disabled={busy}>Continuar</button><button type="button" className="ghost" onClick={reset}>Cancelar</button></div>
        </form>
      )}

      {stage === "scan" && setup && (
        <form onSubmit={enable} className="stack">
          <p>1. No app autenticador, escaneie o QR code:</p>
          <img className="qr" src={setup.qr} alt="QR code para o app autenticador" width={220} height={220} />
          <details>
            <summary>Não consigo escanear</summary>
            <p className="note">Digite esta chave no app: <code className="secret">{setup.secret.match(/.{1,4}/g)!.join(" ")}</code></p>
          </details>
          <p>2. Digite o código de 6 dígitos que aparece no app:</p>
          <Field label="Código" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required />
          <div className="row"><button className="primary" disabled={busy}>Ativar</button><button type="button" className="ghost" onClick={reset}>Cancelar</button></div>
        </form>
      )}

      {stage === "codes" && <RecoveryCodes codes={codes} onDone={() => { setCodes([]); reset(); }} />}

      {(stage === "disable" || stage === "regen") && (
        <form onSubmit={stage === "disable" ? disable : regen} className="stack">
          <Field label="Sua senha" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required autoFocus />
          {codeField}
          <div className="row">
            <button className={stage === "disable" ? "primary danger" : "primary"} disabled={busy}>{stage === "disable" ? "Desativar" : "Gerar códigos"}</button>
            <button type="button" className="ghost" onClick={reset}>Cancelar</button>
          </div>
        </form>
      )}
      <Msg text={note.t} ok={note.ok} />
    </section>
  );
}

type Sess = { id: string; user_agent: string; created_at: string; last_used_at: string; current: boolean };

function device(ua: string) {
  const os = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Aparelho";
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return br ? `${br} · ${os}` : os;
}

function Devices() {
  const [list, setList] = useState<Sess[]>([]);
  const [note, setNote] = useState<Note>({ t: "" });
  const load = () => api<Sess[]>("/api/me/sessions").then(setList).catch((e) => setNote({ t: errorText(e) }));
  useEffect(() => { void load(); }, []);
  return (
    <section className="card stack">
      <h2>Aparelhos conectados</h2>
      <ul className="list">
        {list.map((s) => (
          <li key={s.id} className="row between">
            <div>
              <b>{device(s.user_agent)}</b> {s.current && <span className="tag">este aparelho</span>}
              <p className="note">Último uso: {new Date(s.last_used_at).toLocaleString("pt-BR")}</p>
            </div>
            {!s.current && <button className="ghost small" onClick={() => api(`/api/me/sessions/${s.id}`, { method: "DELETE" }).then(load)}>Desconectar</button>}
          </li>
        ))}
      </ul>
      {list.length > 1 && (
        <button className="ghost" onClick={() => post<{ detail: string }>("/api/me/sessions/revoke-others").then((r) => { setNote({ t: r.detail, ok: true }); void load(); })}>
          Desconectar todos os outros
        </button>
      )}
      <Msg text={note.t} ok={note.ok} />
    </section>
  );
}

export default function Account() {
  return (
    <div className="grid">
      <Photo />
      <TwoFactor />
      <ChangePassword />
      <Devices />
    </div>
  );
}
