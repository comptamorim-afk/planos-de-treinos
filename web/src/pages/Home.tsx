import { Link } from "react-router-dom";
import { useAuth } from "../auth";

const MODULES = [
  { title: "Treinos", text: "Planos de treino, editor de exercícios animados no campo, comunidade e fichas de atletas.", soon: "Próxima fase" },
  { title: "Escolinha e clube", text: "Turmas, alunos e responsáveis, chamada e mensalidades.", soon: "Em breve" },
  { title: "Arena e quadras", text: "Agenda de horários, reservas, clientes e pagamentos.", soon: "Em breve" },
];

export default function Home() {
  const { user } = useAuth();
  return (
    <div className="stack">
      <div>
        <h1>Olá, @{user!.username}</h1>
        <p className="mute">Escolha uma área para começar.</p>
      </div>
      {!user!.totp_enabled && (
        <div className="card banner row between">
          <p><b>Proteja sua conta:</b> ative a verificação em duas etapas.</p>
          <Link className="button primary" to="/conta">Ativar</Link>
        </div>
      )}
      <div className="grid">
        {MODULES.map((m) => (
          <article key={m.title} className="card stack module">
            <span className="tag">{m.soon}</span>
            <h2>{m.title}</h2>
            <p className="mute">{m.text}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
