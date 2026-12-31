import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { Msg, errorText } from "../components/ui";
import { EXAMPLES, type DrillSummary } from "../drill/model";
import { GROUPS, SITUATIONS } from "../drill/situations";

export default function Drills() {
  const [list, setList] = useState<DrillSummary[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<DrillSummary[]>("/api/drills").then(setList).catch((e) => setError(errorText(e)));
  }, []);

  async function remove(d: DrillSummary) {
    if (!confirm(`Excluir “${d.name}”? Não dá para desfazer.`)) return;
    try {
      await api(`/api/drills/${d.id}`, { method: "DELETE" });
      setList((l) => l!.filter((x) => x.id !== d.id));
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className="stack">
      <div className="row between head">
        <h1>Treinos e táticas</h1>
        <Link className="button primary" to="/treinos/novo">Criar do zero</Link>
      </div>
      <Msg text={error} />
      <section className="card stack">
        <h2>Meus exercícios</h2>
        {!list && !error && <p className="mute">Carregando…</p>}
        {list?.length === 0 && <p className="mute">Nada salvo ainda. Crie do zero ou abra um exemplo.</p>}
        <ul className="list">
          {list?.map((d) => (
            <li key={d.id} className="row between">
              <div>
                <Link to={`/treinos/${d.id}`}><b>{d.name}</b></Link>
                <p className="note">{d.minutes} min{d.goal && ` · ${d.goal}`}</p>
              </div>
              <button className="ghost small danger" onClick={() => void remove(d)}>Excluir</button>
            </li>
          ))}
        </ul>
      </section>
      <section className="card stack">
        <h2>Situações de jogo</h2>
        <p className="note">Abrem montadas; é só clicar em Animar. No editor você escolhe a favor ou contra, o lado do campo, e muda o que quiser.</p>
        {GROUPS.map((g) => (
          <div key={g} className="stack">
            <h3>{g}</h3>
            <div className="situations">
              {SITUATIONS.filter((s) => s.group === g).map((s) => <Link key={s.id} to={`/treinos/novo?situacao=${s.id}`}><b>{s.name}</b><span className="note">{s.goal}</span></Link>)}
            </div>
          </div>
        ))}
      </section>
      <section className="card stack">
        <h2>Exemplos</h2>
        <ul className="list">
          {EXAMPLES.map((d, i) => (
            <li key={d.name}>
              <Link to={`/treinos/novo?exemplo=${i}`}><b>{d.name}</b></Link>
              <p className="note">{d.minutes} min · {d.goal}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
