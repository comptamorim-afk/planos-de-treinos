import { useEffect, useRef, useState } from "react";
import { QUALITY, type Quality } from "./look";
import type { FieldMode, Piece, Smart } from "./model";
import type { Plans } from "./plans";
import { createScene, type Camera } from "./scene3d";

const CAMERAS: [Camera, string][] = [["tv", "Seguir a bola"], ["jogador", "Seguir o jogador"], ["ataque", "Ataque"], ["lateral", "Lateral"], ["gol", "Atrás do gol"], ["cima", "De cima"]];
type Scene = Awaited<ReturnType<typeof createScene>>;
type Props = { pieces: Piece[]; mode: FieldMode; smart: Smart; plans: Plans | null; time: { current: number }; quality: Quality; onQuality: (q: Quality) => void; onPhoto: () => void };

export default function Field3D({ pieces, mode, smart, plans, time, quality, onQuality, onPhoto }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<Scene | null>(null);
  const [failed, setFailed] = useState(false);
  const [camera, setCamera] = useState<Camera>("tv");
  const [photo, setPhoto] = useState(-1); // progress of the picture being made, or -1
  const [note, setNote] = useState("");
  const shot = useRef(camera);
  shot.current = camera;

  useEffect(() => { // quality changes how everything is built, so the scene starts over
    let live = true, made: Scene | null = null;
    createScene(host.current!, time, quality)
      .then((s) => { if (live) { s.look(shot.current); setScene((made = s)); } else s.dispose(); })
      .catch((e) => { console.error(e); if (live) setFailed(true); });
    return () => { live = false; made?.dispose(); setScene(null); };
  }, [time, quality]);
  useEffect(() => scene?.setPieces(pieces, mode, smart, plans), [scene, pieces, mode, smart, plans]);

  async function take() {
    if (!scene) return;
    onPhoto(); // stops the animation at this moment
    setPhoto(0); setNote("");
    try {
      const { blob, used } = await scene.photo(setPhoto);
      if (!blob) throw new Error("empty picture");
      const a = document.createElement("a"), url = URL.createObjectURL(blob);
      a.href = url; a.download = "facility-soccer.png"; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNote(`Foto salva com ${used} amostras por pixel.`);
    } catch (e) {
      console.error(e);
      setNote("Não foi possível criar a foto. Tente em uma qualidade menor.");
    } finally {
      setPhoto(-1);
    }
  }

  if (failed) return <p className="note">Não foi possível abrir o 3D. Confira a conexão e se o navegador tem WebGL ligado. A visão 2D continua funcionando.</p>;
  return (
    <div className="stack">
      <div ref={host} className="scene3d" role="img" aria-label="Campo em 3D com os jogadores">
        {!scene && <p>Carregando jogadores…</p>}
      </div>
      <div className="row cameras" role="group" aria-label="Câmera">
        {CAMERAS.map(([c, name]) => (
          <button key={c} type="button" className="small" aria-pressed={camera === c} onClick={() => { setCamera(c); scene?.look(c); }}>{name}</button>
        ))}
      </div>
      <span className="note">Arraste para girar, role ou use dois dedos para aproximar.</span>
      <div className="row">
        <label className="row">Qualidade <select value={quality} onChange={(e) => onQuality(e.target.value as Quality)}>{Object.entries(QUALITY).map(([k, q]) => <option key={k} value={k}>{q.name}</option>)}</select></label>
        <button type="button" className="small" disabled={!scene || photo >= 0} onClick={() => void take()}>{photo >= 0 ? `Criando foto… ${Math.round(photo * 100)}%` : "Foto em alta"}</button>
        <span className="note" role="status">{note || "Se ficar lento, diminua a qualidade."}</span>
      </div>
    </div>
  );
}
