import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { ApiError } from "../api";

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return "Sem conexão. Confira a internet e tente de novo.";
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode; reveal?: boolean };

export function Field({ label, hint, reveal, type, ...rest }: FieldProps) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="field-row">
        <input id={id} type={reveal && show ? "text" : type} aria-describedby={hint ? id + "-h" : undefined} {...rest} />
        {reveal && (
          <button type="button" className="ghost small" onClick={() => setShow((s) => !s)} aria-pressed={show}>
            {show ? "Ocultar" : "Mostrar"}
          </button>
        )}
      </div>
      {hint && (
        <p className="note" id={id + "-h"}>
          {hint}
        </p>
      )}
    </div>
  );
}

export function Msg({ text, ok }: { text: string; ok?: boolean }) {
  return (
    <p className={ok ? "msg ok" : "msg"} role={ok ? "status" : "alert"} aria-live="polite">
      {text}
    </p>
  );
}

export function Avatar({ src, name, size = 36 }: { src: string | null; name: string; size?: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.45 }} aria-hidden="true">
      {src ? <img src={src} alt="" /> : name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function AuthCard({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return (
    <main className="auth">
      <div className="card auth-card">
        <div className="brand">
          <img src="/icon.svg" alt="" width={40} height={40} />
          <span>Facility Soccer</span>
        </div>
        <h1>{title}</h1>
        {lead && <p className="mute">{lead}</p>}
        {children}
      </div>
    </main>
  );
}
