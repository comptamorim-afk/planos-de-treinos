import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { Msg, errorText } from "../components/ui";
import Field2D, { type FieldView } from "../drill/Field2D";
import { KindIcon } from "../drill/icons";
import {
  EXAMPLES, KINDS, KIND_LIST, MAX_PIECES, MODES, at, bearing, bendShot, canHaveTeam, choreograph, decide, dist, hitsWall, holdPlay, isMoving, isPerson, movePoint, newDrill, normalize, pt, stepCount, undecide, wallSize,
  type Drill, type FieldMode, type Kind, type Piece, type Pt, type SavedDrill, type Smart,
} from "../drill/model";

import { initialQuality, keepQuality, type Quality } from "../drill/look";
import { ATTACK, BALANCED, DEFENCE, MENTALITY, STYLES, SWITCHES, samePlan, type Tactics } from "../drill/plans";
import { GROUPS, SITUATIONS, buildSituation } from "../drill/situations";
import { BY_KIND, COMMON, PLAYS, ROLES, SKILLS, freedom, skillOf, type Play, type Role, type Skill } from "../drill/tactics";

const Field3D = lazy(() => import("../drill/Field3D")); // three.js only loads when someone opens the 3D view

/** Marks point to pieces by position in the list, so they shift when one leaves. */
const removePiece = (list: Piece[], gone: number) => list.filter((_, i) => i !== gone).map((q) => (q.mark == null || q.mark < gone ? q : q.mark === gone ? { ...q, role: null, mark: null, role_until: null } : { ...q, mark: q.mark - 1 }));
type Tab = "peca" | "colocar" | "situacoes" | "tatica" | "dados";
const TABS: [Tab, string][] = [["peca", "Peça"], ["colocar", "Colocar"], ["situacoes", "Situações"], ["tatica", "Tática"], ["dados", "Dados"]];
const FEET = 0.8; // meters between a player and the ball he controls
const clean = (lines: string[]) => lines.map((t) => t.trim().slice(0, 400)).filter(Boolean).slice(0, 20);

export default function DrillEditorPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const [drill, setDrill] = useState<Drill | null>(null);
  const [error, setError] = useState("");
  const example = params.get("exemplo"), situation = params.get("situacao");

  useEffect(() => {
    setDrill(null);
    setError("");
    if (!id) return setDrill(normalize((situation && buildSituation(situation)) || (EXAMPLES[Number(example ?? -1)] ?? newDrill())));
    let live = true;
    api<SavedDrill>(`/api/drills/${id}`).then((d) => live && setDrill(normalize(d))).catch((e) => live && setError(errorText(e)));
    return () => { live = false; };
  }, [id, example, situation]);

  if (error) return <div className="stack"><Msg text={error} /><Link to="/treinos">Voltar aos treinos</Link></div>;
  if (!drill) return <p className="mute">Carregando…</p>;
  return <Editor key={id ?? `novo${example}${situation}`} id={id} initial={drill} opened={(!id && situation) || ""} />;
}

function Editor({ id, initial, opened }: { id?: string; initial: Drill; /** situation it starts with */ opened: string }) {
  const nav = useNavigate();
  const [drill, setDrill] = useState(() => ({ ...initial, pieces: decide(initial.pieces, initial.field, initial.smart ?? "", initial.tactics) }));
  const [undo, setUndo] = useState<Pick<Drill, "pieces" | "field" | "smart" | "tactics">[]>([]);
  const [bench, setBench] = useState<"a" | "b">("a"); // team whose tactics are shown
  const [setup, setSetup] = useState({ id: opened, against: false, left: false });
  const [stepRaw, setStep] = useState(0);
  const [selected, setSelected] = useState(-1);
  const [team, setTeam] = useState<"a" | "b">("a");
  const [view, setView] = useState<"2d" | "3d">("2d");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [quality, setQuality] = useState<Quality>(initialQuality);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<"pass" | "cross" | "mark" | null>(null); // waiting for a tap on another player
  const [tab, setTab] = useState<Tab>("colocar"); // on a phone the panels take turns below the pitch
  const board = useRef<HTMLDivElement>(null), strip = useRef<HTMLSpanElement>(null), tactics = useRef<HTMLDetailsElement>(null);
  const [msg, setMsg] = useState({ text: "", ok: false });
  const field = useRef<FieldView>(null);

  const { pieces } = drill;
  const steps = stepCount(pieces), step = Math.min(stepRaw, steps - 1);
  const piece: Piece | undefined = pieces[selected];
  const smart = drill.smart ?? "", plans = drill.tactics ?? null, simulate = (list: Piece[]) => choreograph(list, drill.field, 0, smart, plans);
  const motion = useMemo(() => choreograph(pieces, drill.field, 0, smart, plans), [pieces, drill.field, smart, plans]);
  const { times, total, pieces: live, bound, thinks } = motion; // live: players with a role where it takes them
  const time = useRef(0);
  if (!playing) time.current = times[step];

  useEffect(() => {
    if (!playing) return;
    const lead = 0.5, tail = 2.3; // room for the first kick to load and the last move to finish
    let raf = 0, before = performance.now(), u = -lead;
    const frame = (now: number) => {
      u += ((now - before) / 1000) * speed;
      before = now;
      if (u > total + tail) u = -lead;
      time.current = u;
      field.current?.place(time.current);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, total]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => { // messages float over the page, so they leave by themselves
    if (!msg.text) return;
    const t = setTimeout(() => setMsg({ text: "", ok: false }), 5000);
    return () => clearTimeout(t);
  }, [msg]);

  useEffect(() => { // keeps the current step in sight without moving the page
    const box = strip.current, button = box?.children[step] as HTMLElement | undefined;
    if (box && button) box.scrollTo({ left: button.offsetLeft - box.offsetLeft - box.clientWidth / 2 + button.clientWidth / 2, top: button.offsetTop - box.offsetTop - box.clientHeight / 2 + button.clientHeight / 2 });
  }, [step, steps]);
  useEffect(() => { // somebody has to be tapped: bring the pitch back if it scrolled away
    const top = board.current?.getBoundingClientRect().top ?? 0;
    if (ask && top < 0) board.current!.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [ask]);
  const tabbed = (id: Tab) => `tab${tab === id ? " on" : ""}`;

  function edit(change: Partial<Drill>) {
    setDrill((d) => ({ ...d, ...change }));
    setDirty(true);
    setMsg({ text: "", ok: false });
  }
  const snapshot = () => setUndo((u) => [...u.slice(-49), { pieces, field: drill.field, smart, tactics: plans }]);
  function setPieces(next: Piece[]) {
    setPlaying(false);
    snapshot();
    edit({ pieces: decide(next, drill.field, smart, plans) });
  }
  const changePoint = (i: number, change: Partial<Pt>) => pieces.map((q, j) => (j === i ? movePoint(q, step, change) : q));
  const ball = pieces.findIndex((q) => q.k === "b");

  /** Dragging a player also turns him to where he runs and takes the ball at his feet along. */
  function drag(i: number, change: Partial<Pt>) {
    const q = pieces[i];
    if (bound(i, step)) return setMsg({ text: "Ele tem uma função e se move sozinho. No passo 1 você escolhe de onde ele sai.", ok: false });
    let next = pieces;
    if (thinks[i] && step > 0) { // moving a player who thinks turns this step into an order; the others he still decides
      if (change.a != null && change.x == null) return setMsg({ text: "Com o movimento inteligente ele escolhe para onde olhar. No passo 1 você pode girar.", ok: false });
      if (change.x == null) change = { ...change, x: at(live[i], step).x, y: at(live[i], step).y };
      change = { ...change, by: "eu" };
    }
    const { x, y } = change;
    if (x != null && y != null && isPerson(q.k)) {
      const old = at(live[i], step), prev = step > 0 && isMoving(q.k) ? live[i].pts[step - 1] : null;
      if (prev && q.k !== "g" && q.k !== "t" && dist(prev, change as Pt) > 1) change = { ...change, a: bearing(prev, change as Pt) };
      if (ball >= 0 && dist(at(pieces[ball], step), old) < 1.6 && !live.some((o, j) => j !== i && isPerson(o.k) && dist(at(o, step), at(pieces[ball], step)) < dist(old, at(pieces[ball], step)))) {
        const a = ((change.a ?? old.a) * Math.PI) / 180, feet = { x: Math.round((x + Math.sin(a) * FEET) * 10) / 10, y: Math.round((y + Math.cos(a) * FEET) * 10) / 10 };
        next = next.map((o, j) => (j === ball ? movePoint(o, step, feet) : o));
      }
    }
    edit({ pieces: next.map((o, j) => (j === i ? movePoint(o, step, change) : o)) });
  }

  /** Ends the role of a player at this step, leaving him where it had taken him. */
  const settle = (list: Piece[], i: number) => list.map((q, j) => {
    if (j !== i || !q.role) return q;
    if (step === 0) return { ...q, role: null, mark: null, role_until: null };
    if (q.role_until != null && q.role_until <= step) return { ...q, pts: live[i].pts };
    const here = at(live[i], step);
    return { ...q, role_until: step, pts: q.pts.map((p, k) => (k < step ? p : { ...here })) };
  });
  const withStep = (list: Piece[]) => step < steps - 1 ? list : list.map((q) => (isMoving(q.k) ? { ...q, pts: [...q.pts, { ...at(q, step), cx: null, cy: null, high: false, by: null }] } : q));

  function give(role: Role, target: number | null = null) {
    // A role needs time to happen: a drill with a single step gets two more.
    const list = steps > 1 ? pieces : pieces.map((q) => (isMoving(q.k) ? { ...q, pts: [q.pts[0], ...[1, 2].map(() => ({ ...q.pts[0], cx: null, cy: null }))] } : q));
    setPieces(list.map((q, i) => (i === selected ? { ...q, role, mark: target, role_until: null } : target != null && q.mark === selected ? { ...q, role: null, mark: null, role_until: null } : q)));
    setAsk(null);
    setMsg({ text: `${ROLES[role].name}: ${ROLES[role].text} Clique em Animar para ver.`, ok: true });
  }
  /** Turns the collective movement of a team on or off. */
  function think(side: "a" | "b") {
    const next = (["a", "b"] as const).filter((t) => (t === side) !== smart.includes(t)).join("") as Smart, on = next.includes(side);
    setPlaying(false);
    snapshot();
    edit({ smart: next, pieces: on ? decide(pieces, drill.field, next, plans) : undecide(pieces, side) });
    setMsg({ text: on ? "Movimento inteligente ligado: a cada passo novo, quem não tem ordem sua se movimenta. Precisa de adversário em campo." : "Movimento inteligente desligado: esse time só faz o que você desenhar.", ok: true });
  }
  /** Puts a ready-made situation on the pitch in place of what is there. */
  function assemble(next: typeof setup) {
    setSetup(next);
    const d = buildSituation(next.id, next.against, next.left);
    if (!d) return;
    const { name, goal, how, tips, material, minutes, ...board } = d, titles = SITUATIONS.flatMap((s) => [s.name, `${s.name} (contra)`]);
    setPlaying(false); snapshot(); setSelected(-1); setStep(0); setAsk(null);
    edit({ ...board, pieces: decide(board.pieces, board.field, board.smart ?? "", plans), ...((!drill.name.trim() || titles.includes(drill.name)) && { name, goal, how, tips, material, minutes }) });
    setMsg({ text: `${name}: tudo pode ser editado. Use Desfazer para voltar ao que estava antes.`, ok: true });
  }
  /** New orders for a whole team: its players without a run of their own are moved again. The other team stays as it is. */
  function command(change: Partial<Tactics>) {
    const next = { ...plans, [bench]: { ...(plans?.[bench] ?? BALANCED), ...change } }, on = (["a", "b"] as const).filter((t) => t === bench || smart.includes(t)).join("") as Smart;
    setPlaying(false); snapshot();
    const list = decide(undecide(holdPlay(pieces, motion.owners), bench), drill.field, on, next);
    edit({ tactics: next, smart: on, pieces: list });
    const rivals = pieces.some((q) => canHaveTeam(q.k) && q.k !== "g" && (q.team ?? "a") !== bench);
    setMsg(!rivals ? { text: "Tática guardada. Ela aparece quando houver adversário em campo.", ok: true } : steps < 2 ? { text: "Tática guardada. Crie um passo para ver o time se mover.", ok: true } : { text: "Tática aplicada. Clique em Animar para ver.", ok: true });
  }
  /** Asks the intelligence again, keeping everything the coach drew. */
  function rethink() {
    setPieces(undecide(holdPlay(pieces, motion.owners), smart));
    setMsg({ text: "Movimentos refeitos. O que você desenhou foi mantido. Use Desfazer para voltar.", ok: true });
  }
  const changeSkill = (key: keyof Skill, v: number) => edit({ pieces: pieces.map((q, i) => (i === selected ? { ...q, skill: { ...skillOf(q), [key]: v } } : q)) });
  const roleButton = (id: Role) => {
    const on = piece!.role === id;
    return (
      <button key={id} className="small" title={ROLES[id].text} aria-pressed={on || (id === "marcar" && ask === "mark")}
        onClick={() => (on ? changePiece({ role: null, mark: null, role_until: null }) : ROLES[id].picks ? setAsk(ask === "mark" ? null : "mark") : give(id))}>{ROLES[id].name}</button>
    );
  };
  function mark(target: number) {
    const o = pieces[target];
    if (!canHaveTeam(o.k) || (o.team ?? "a") === (piece!.team ?? "a")) return setMsg({ text: "Escolha um jogador do outro time.", ok: false });
    give("marcar", target);
  }

  /** The player wins the ball in the next step: tackles whoever has it, or cuts the pass already drawn. */
  function steal() {
    if (ball < 0) return setMsg({ text: "Coloque uma bola no campo primeiro.", ok: false });
    const list = withStep(pieces), next = simulate(list).pieces, me = next[selected].pts[step + 1], A = at(next[ball], step), B = at(next[ball], step + 1);
    const holder = next.findIndex((q, i) => i !== selected && isPerson(q.k) && (q.k === "t" || (q.team ?? "a") !== (piece!.team ?? "a")) && dist(at(q, step), A) < 2.2);
    if (holder < 0) return setMsg({ text: "Só dá para roubar a bola quando outro jogador está com ela neste passo.", ok: false });
    const o = at(next[holder], step + 1), passed = dist(A, B) > 3 && dist(o, B) > 2.2, dx = B.x - A.x, dy = B.y - A.y;
    const t = passed ? Math.min(0.95, Math.max(0.25, ((me.x - A.x) * dx + (me.y - A.y) * dy) / (dx * dx + dy * dy))) : 0, d = dist(o, me) || 1, near = Math.min(0.9, d);
    const r1 = (v: number) => Math.round(v * 10) / 10, spot = passed ? { x: r1(A.x + dx * t), y: r1(A.y + dy * t) } : { x: r1(o.x + ((me.x - o.x) / d) * near), y: r1(o.y + ((me.y - o.y) / d) * near) };
    if (dist(me, spot) > 7) return setMsg({ text: "Ele está longe demais da bola neste passo. Tente no passo seguinte ou comece mais perto.", ok: false });
    setPieces(list.map((q, i) => (i !== selected && i !== ball ? q : { ...q, ...(i === selected && { role_until: step + 1 }), pts: q.pts.map((p, k) => (k > step ? { ...p, ...spot, cx: null, cy: null, high: false, ...(i === selected && thinks[i] && { by: "eu" as const }) } : p)) })));
    setStep(step + 1);
    setMsg({ text: `${passed ? "Interceptação criada" : "Desarme criado"}. Agora ele tem a bola: use as ações com a bola.`, ok: true });
  }

  /** Position plays: pick the target by themselves, then write the step like the basic buttons. */
  function special(play: Play) {
    const me = at(live[selected], step), mine = piece!.team ?? "a", everyone = live.map((q, i) => ({ i, q, ...at(q, step) })).filter((o) => o.i !== selected && canHaveTeam(o.q.k));
    if (ball < 0 || dist(at(live[ball], step), me) > 2.5) return setMsg({ text: "Ele precisa estar com a bola neste passo. Passe para ele ou use Conduzir primeiro.", ok: false });
    const rivals = everyone.filter((o) => (o.q.team ?? "a") !== mine), mates = everyone.filter((o) => (o.q.team ?? "a") === mine && o.q.k !== "g");
    const keeper = live.find((q) => q.k === "g" && (q.team ?? "a") !== mine) ?? live.find((q) => q.k === "g"), theirs = keeper && (keeper.team ?? "a") !== mine;
    const goalY = drill.field !== "campo" ? 0 : keeper ? ((at(keeper, step).y > 52.5) === !!theirs ? 105 : 0) : me.y > 52.5 ? 105 : 0, away = Math.sign(52.5 - goalY);
    const toGoal = (p: { x: number; y: number }) => dist(p, { x: 0, y: goalY }), room = (p: { x: number; y: number }) => Math.min(12, freedom(p, rivals));
    const pick = (list: typeof mates, score: (o: (typeof mates)[number]) => number) => list.reduce<{ i: number; v: number }>((m, o) => (score(o) > m.v ? { i: o.i, v: score(o) } : m), { i: -1, v: -Infinity }).i;
    const none = (text: string) => setMsg({ text, ok: false });

    if (play === "cruzar") {
      const i = pick(mates.filter((o) => Math.abs(o.x) < 15 && Math.abs(o.y - goalY) < 19), room);
      return i < 0 ? none("Nenhum companheiro na área. Dê a um atacante a função Buscar a área ou leve alguém para lá.") : playBall("cross", i);
    }
    if (play === "distribuir") {
      const i = pick(mates, (o) => room(o) - Math.abs(dist(o, me) - 13) * 0.25);
      return i < 0 ? none("Não há companheiro para receber.") : playBall("pass", i);
    }
    if (play === "criar") {
      const i = pick(mates.filter((o) => toGoal(o) < toGoal(me) + 2), (o) => room(o) * 0.8 - toGoal(o));
      return i < 0 ? none("Nenhum companheiro à frente em condição de finalizar.") : playBall("pass", i);
    }
    if (play === "repor") {
      const i = pick(mates.filter((o) => room(o) > 3), (o) => dist(o, me) * 0.6 + room(o));
      return i < 0 ? none("Não há companheiro livre para receber.") : playBall(dist(at(live[i], step), me) > 28 ? "cross" : "pass", i);
    }
    if (play === "cortar") return playBall("carry", -1, { x: me.x * 0.3, y: goalY + away * Math.max(13, Math.abs(me.y - goalY) - 5) });
    if (play === "pivo") return playBall("carry", -1, { x: me.x, y: me.y }, (Math.atan2(me.x, me.y - goalY) * 180) / Math.PI);
    if (toGoal(me) > 21) { // finalizar, still far: bring it into range first
      const d = toGoal(me);
      return playBall("carry", -1, { x: (me.x / d) * 15, y: goalY + ((me.y - goalY) / d) * 15 });
    }
    playBall("shoot");
  }

  /** Lances: writes the next step for the selected player with the ball. */
  function playBall(kind: "carry" | "shoot" | "curl" | "pass" | "cross", target = -1, dest?: { x: number; y: number }, turn?: number) {
    const here = at(live[selected], step);
    let list = settle(pieces, selected);
    if (ball < 0) list = [...list, { k: "b" as const, pts: Array.from({ length: steps }, () => pt(here.x, here.y)) }];
    const b = ball >= 0 ? ball : list.length - 1;
    list = withStep(list);
    const foe = pieces.find((q) => q.k === "g" && (q.team ?? "a") !== (piece!.team ?? "a"));
    const far = drill.field === "campo" && (foe ? at(foe, step).y > 52.5 : here.y > 52.5), goalY = far ? 105 : 0, vb = MODES[drill.field].vb, r1 = (v: number) => Math.round(v * 10) / 10;
    const feet = (p: Pt, a: number) => ({ x: r1(p.x + Math.sin((a * Math.PI) / 180) * FEET), y: r1(p.y + Math.cos((a * Math.PI) / 180) * FEET) });
    let to: Partial<Pt> = {}, face = here.a, blocked = false;

    if (kind === "carry") {
      const next = list[selected].pts[step + 1], drawn = !thinks[selected] || next.by === "eu"; // where the intelligence would take him is no order
      let run = dest ? { ...next, x: r1(dest.x), y: r1(dest.y) } : drawn && dist(next, here) > 1 ? next : null;
      if (!run) { // nothing drawn yet: 7 m towards the goal, to be dragged into place
        const d = dist(here, { x: 0, y: goalY }) || 1, go = Math.min(7, Math.max(2, d - 5));
        run = { ...next, x: r1(Math.max(vb[0] + 1, Math.min(-vb[0] - 1, here.x - (here.x / d) * go))), y: r1(here.y + ((goalY - here.y) / d) * go) };
      }
      face = turn != null ? Math.round(turn + 360) % 360 : bearing(here, run);
      const place = { x: run.x, y: run.y, a: face, cx: run === next ? next.cx : null, cy: run === next ? next.cy : null, ...(thinks[selected] && { by: "eu" as const }) };
      list = list.map((q, i) => (i === selected ? movePoint(q, step + 1, place) : q));
      to = feet({ ...here, ...place }, face);
    } else if (kind === "shoot" || kind === "curl") {
      const keeper = pieces.find((q) => q.k === "g" && Math.abs(at(q, step).y - goalY) < 15), gx = keeper ? at(keeper, step).x : 0;
      to = { x: gx > 0.2 || (Math.abs(gx) <= 0.2 && here.x > 0) ? -2.6 : 2.6, y: far ? 106 : -1 };
      face = bearing(here, to as Pt);
      if (kind === "curl") {
        const s = bendShot(here, [to as Pt, { x: -to.x!, y: to.y! }], pieces, drill.field);
        to = { ...s.to, cx: r1(s.c.x), cy: r1(s.c.y), high: s.high };
        face = bearing(here, s.c);
      } else blocked = hitsWall(here, { x: (here.x + to.x!) / 2, y: (here.y + to.y!) / 2 }, to as Pt, pieces, drill.field);
    } else {
      const there = at(simulate(list).pieces[target], step + 1);
      face = bearing(here, there);
      to = { ...feet(there, bearing(there, here)), high: kind === "cross" };
    }
    list = list.map((q, i) => {
      if (i === b) return movePoint(movePoint(q, step, feet(here, face)), step + 1, { cx: null, cy: null, high: false, ...to });
      return i === selected && (step === 0 || turn != null) ? movePoint(q, step, { a: face }) : q;
    });
    setPieces(list);
    setStep(step + 1);
    setAsk(null);
    if (kind !== "carry") setSelected(kind === "shoot" || kind === "curl" ? b : target);
    setMsg({ ok: true, text: {
      carry: turn != null ? "Pivô criado: ele protege a bola de costas para o gol." : "Condução criada. Arraste o jogador para onde ele leva a bola; ela vai junto.",
      shoot: blocked ? "O chute reto passa pela barreira. Use Chutar com curva, ou marque Bola alta." : "Chute criado. Arraste a bola para escolher o canto. Antes da linha, o goleiro defende.",
      curl: to.high ? "Chute com curva por cima da barreira. Puxe a bolinha amarela para mudar a curva." : "Chute com curva criado. Puxe a bolinha amarela para mudar a curva ou arraste a bola para escolher o canto.",
      pass: "Passe criado.", cross: "Bola alta criada.",
    }[kind] });
  }
  const changePiece = (change: Partial<Piece>) => setPieces(pieces.map((q, i) => (i === selected ? { ...q, ...change } : q)));

  function add(k: Kind) {
    if (pieces.length >= MAX_PIECES) return setMsg({ text: `Máximo de ${MAX_PIECES} peças.`, ok: false });
    if (k === "b" && pieces.some((q) => q.k === "b")) return setMsg({ text: "Já há uma bola em movimento. Use “Bola parada” para outras.", ok: false });
    const away = team === "b" && canHaveTeam(k);
    const p = pt(0, 0, k === "t" || (away && k !== "g") ? 180 : 0), used = live.map((q) => at(q, step)); // the first free place, so nobody lands on somebody else
    for (let j = 0; j < 80; j++) {
      p.x = k === "g" && j === 0 ? 0 : -9 + (j % 9) * 2.25; p.y = (k === "g" ? 2 : away ? 12 : 7) + Math.floor(j / 9) * 2.25;
      if (used.every((o) => dist(o, p) > 1.6)) break;
    }
    if (k === "w") { // a wall goes 9.15 m from the ball, between it and the goal
      const b = ball >= 0 ? at(live[ball], step) : { x: 0, y: 20 }, goalY = drill.field === "campo" && b.y > 52.5 ? 105 : 0, d = dist(b, { x: 0, y: goalY }) || 1, m = Math.min(9.15, d * 0.5);
      const spot = pt(Math.round((b.x - (b.x / d) * m) * 10) / 10, Math.round((b.y + ((goalY - b.y) / d) * m) * 10) / 10);
      setPieces([...pieces, { k, num: 4, pts: [{ ...spot, a: bearing(spot, b) }] }]);
      return setSelected(pieces.length);
    }
    setPieces([...pieces, { k, pts: Array.from({ length: isMoving(k) ? steps : 1 }, (_, j) => ({ ...p, ...(j > 0 && j <= step && canHaveTeam(k) && { by: "eu" as const }) })), ...(away && { team: "b" as const }) }]);
    setSelected(pieces.length);
  }
  function addStep() {
    setPieces(pieces.map((q) => (isMoving(q.k) ? { ...q, pts: [...q.pts.slice(0, step + 1), { ...at(q, step), cx: null, cy: null, high: false, by: null }, ...q.pts.slice(step + 1)], ...(q.role_until != null && q.role_until > step && { role_until: q.role_until + 1 }) } : q)));
    setStep(step + 1);
  }
  function removeStep() {
    setPieces(pieces.map((q) => (isMoving(q.k) ? { ...q, pts: q.pts.filter((_, i) => i !== step), ...(q.role_until != null && q.role_until >= step && { role_until: Math.max(0, q.role_until - 1) }) } : q)));
    setStep(Math.max(0, step - 1));
  }
  function goBack() {
    setPlaying(false);
    edit(undo[undo.length - 1]);
    setUndo(undo.slice(0, -1));
    setSelected(-1);
  }

  async function save() {
    if (!drill.name.trim()) return setMsg({ text: "Dê um nome ao exercício.", ok: false });
    if (!pieces.length) return setMsg({ text: "Coloque ao menos uma peça no campo.", ok: false });
    setBusy(true);
    try {
      const json = { ...drill, how: clean(drill.how), tips: clean(drill.tips) };
      const saved = await api<SavedDrill>(id ? `/api/drills/${id}` : "/api/drills", { method: id ? "PUT" : "POST", json });
      setDirty(false);
      setMsg({ text: "Exercício salvo.", ok: true });
      if (!id) nav(`/treinos/${saved.id}`, { replace: true });
    } catch (e) {
      setMsg({ text: errorText(e), ok: false });
    } finally {
      setBusy(false);
    }
  }

  const orders = plans?.[bench] ?? BALANCED;
  const brain = (
    <div className="row smart" role="group" aria-label="Movimento inteligente">
      <b>Movimento inteligente</b>
      <label><input type="checkbox" checked={smart.includes("a")} onChange={() => think("a")} />Meu time</label>
      <label><input type="checkbox" checked={smart.includes("b")} onChange={() => think("b")} />Adversário</label>
      <button className="small" disabled={steps < 2 || !thinks.some(Boolean)} onClick={rethink}>Refazer movimentos</button>
    </div>
  );
  const pick = (c: { key: keyof Tactics; name: string; text: string; options: [Tactics[keyof Tactics], string][] }) => (
    <label key={c.key} title={c.text}>{c.name}
      <select value={String(orders[c.key])} onChange={(e) => command({ [c.key]: c.options.find(([v]) => String(v) === e.target.value)![0] })}>{c.options.map(([v, n]) => <option key={String(v)} value={String(v)}>{n}</option>)}</select>
    </label>
  );
  const toggle = (s: (typeof SWITCHES)[number]) => (
    <label key={s.key} title={s.text}>{s.name}<input type="checkbox" checked={orders[s.key]} onChange={() => command({ [s.key]: !orders[s.key] })} /></label>
  );
  const owner = motion.owners[step] ?? -1, canSteal = !!piece && (piece.role ? !!ROLES[piece.role].wins : thinks[selected] && piece.k !== "g" && owner >= 0 && motion.team(owner) !== motion.team(selected));
  const moving = !!piece && isMoving(piece.k), current = piece && at(piece, step);
  return (
    <div className="stack">
      <div className="row between head">
        <div>
          <Link to="/treinos" onClick={(e) => { if (dirty && !confirm("Sair sem salvar as alterações?")) e.preventDefault(); }}>← Treinos</Link>
          <h1>{drill.name || "Novo exercício"}</h1>
        </div>
        <button className="primary" disabled={busy} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar"}</button>
      </div>
      <div className="notice"><Msg text={msg.text} ok={msg.ok} /></div>

      <div className="editor">
        <section className="card stack board" ref={board}>
          <div className="row between head">
            <div className="seg" role="group" aria-label="Visão">
              <button aria-pressed={view === "2d"} onClick={() => setView("2d")}>2D<span className="wide-only">· editar</span></button>
              <button aria-pressed={view === "3d"} onClick={() => setView("3d")}>3D<span className="wide-only">· assistir</span></button>
            </div>
            <select aria-label="Parte do campo" value={drill.field} onChange={(e) => edit({ field: e.target.value as FieldMode })}>
              {Object.entries(MODES).map(([k, m]) => <option key={k} value={k}>{m.name}</option>)}
            </select>
          </div>

          {view === "2d" ? (
            <Field2D ref={field} motion={motion} mode={drill.field} step={step} selected={playing ? -1 : selected} time={time}
              onSelect={(i) => {
                setPlaying(false);
                if (ask && i >= 0 && i !== selected && isPerson(pieces[i].k)) { if (ask === "mark") mark(i); else playBall(ask, i); }
                else { setAsk(null); setSelected(i); if (i >= 0) setTab("peca"); }
              }} onDragStart={snapshot} onDrag={drag} />
          ) : (
            <Suspense fallback={<div className="scene3d" />}><Field3D pieces={pieces} mode={drill.field} smart={smart} plans={plans} time={time} quality={quality} onQuality={(q) => { setQuality(q); keepQuality(q); }} onPhoto={() => setPlaying(false)} /></Suspense>
          )}

          <div className="row controls">
            <button className="primary" disabled={steps < 2} onClick={() => setPlaying((p) => !p)}>{playing ? "Pausar" : "Animar"}</button>
            <select aria-label="Velocidade" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              <option value={0.5}>Lento</option><option value={1}>Normal</option><option value={1.8}>Rápido</option>
            </select>
            <span ref={strip} className="row steps" role="group" aria-label="Passos">
              {Array.from({ length: steps }, (_, i) => (
                <button key={i} className="small" aria-label={`Passo ${i + 1}`} aria-pressed={!playing && i === step} onClick={() => { setPlaying(false); setStep(i); }}>{i + 1}</button>
              ))}
            </span>
            <button className="small" disabled={!pieces.some((q) => isMoving(q.k))} onClick={addStep}>+ Passo</button>
            <button className="small ghost" disabled={steps < 2} onClick={removeStep}>Apagar<span className="wide-only">passo</span></button>
          </div>
          <div className="wide-only">{brain}</div>
        </section>

        <aside className="stack">
          <div className="tabs" role="group" aria-label="Painéis">
            {TABS.map(([id, name]) => <button key={id} aria-pressed={tab === id} onClick={() => { setTab(id); if (id === "tatica" && tactics.current) tactics.current.open = true; }}>{name}</button>)}
          </div>
          <section className={`card stack ${tabbed("situacoes")}`}>
            <h2>Situações de jogo</h2>
            <select aria-label="Situação" value={setup.id} onChange={(e) => assemble({ ...setup, id: e.target.value })}>
              <option value="">Escolha uma situação…</option>
              {GROUPS.map((g) => <optgroup key={g} label={g}>{SITUATIONS.filter((s) => s.group === g).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>)}
            </select>
            <div className="row">
              <div className="seg" role="group" aria-label="De quem é a jogada">
                <button aria-pressed={!setup.against} onClick={() => assemble({ ...setup, against: false })}>A favor</button>
                <button aria-pressed={setup.against} onClick={() => assemble({ ...setup, against: true })}>Contra</button>
              </div>
              <div className="seg" role="group" aria-label="Lado do campo">
                <button aria-pressed={setup.left} onClick={() => assemble({ ...setup, left: true })}>Esquerda</button>
                <button aria-pressed={!setup.left} onClick={() => assemble({ ...setup, left: false })}>Direita</button>
              </div>
            </div>
          </section>
          <details ref={tactics} className={`card tactics ${tabbed("tatica")}`}>
            <summary><h2>Táticas do time</h2></summary>
            <div className="stack">
              <div className="narrow-only">{brain}</div>
              <div className="seg" role="group" aria-label="Time da tática">
                <button aria-pressed={bench === "a"} onClick={() => setBench("a")}>Meu time</button>
                <button aria-pressed={bench === "b"} onClick={() => setBench("b")}>Adversário</button>
              </div>
              <div className="skills">
                <label>Modelo pronto
                  <select value={STYLES.find((s) => samePlan(s.plan, orders))?.id ?? ""} onChange={(e) => { const s = STYLES.find((o) => o.id === e.target.value); if (s) command(s.plan); }}>
                    <option value="" disabled>Personalizado</option>
                    {STYLES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
                {pick(MENTALITY)}
              </div>
              <h3>Ataque</h3>
              <div className="skills">{ATTACK.map(pick)}{SWITCHES.filter((s) => s.side === "attack").map(toggle)}</div>
              <h3>Defesa</h3>
              <div className="skills">{DEFENCE.map(pick)}{SWITCHES.filter((s) => s.side === "defence").map(toggle)}</div>
              <p className="note">Mudar uma opção refaz só os movimentos automáticos deste time. O que você desenhou fica igual.</p>
            </div>
          </details>
          <section className={`card stack ${tabbed("colocar")}`}>
            <div className="row between">
              <h2>Colocar</h2>
              <div className="seg" role="group" aria-label="Time">
                <button aria-pressed={team === "a"} onClick={() => setTeam("a")}>Meu time</button>
                <button aria-pressed={team === "b"} onClick={() => setTeam("b")}>Adversário</button>
              </div>
            </div>
            <div className="palette">
              {KIND_LIST.map((k) => (
                <button key={k} onClick={() => add(k)}><KindIcon kind={k} team={team} size={34} />{KINDS[k].name}</button>
              ))}
            </div>
          </section>

          <section className={`card stack ${tabbed("peca")}`}>
            <h2>{piece ? KINDS[piece.k].name : "Peça selecionada"}</h2>
            {!piece && <p className="mute">Toque em uma peça no campo 2D para conduzir, chutar, passar, girar, numerar ou remover.</p>}
            {piece && current && (
              <>
                {isPerson(piece.k) && (
                  <div className="stack plays">
                    <b>Com a bola, a partir do passo {step + 1}</b>
                    <div className="row">
                      <button className="small" onClick={() => playBall("carry")}>Conduzir</button>
                      <button className="small" onClick={() => playBall("shoot")}>Chutar ao gol</button>
                      <button className="small" onClick={() => playBall("curl")}>Chutar com curva</button>
                      <button className="small" aria-pressed={ask === "pass"} onClick={() => setAsk(ask === "pass" ? null : "pass")}>Passar</button>
                      <button className="small" aria-pressed={ask === "cross"} onClick={() => setAsk(ask === "cross" ? null : "cross")}>Cruzar</button>
                      {BY_KIND[piece.k]?.plays.map((id) => <button key={id} className="small" title={PLAYS[id].text} onClick={() => special(id)}>{PLAYS[id].name}</button>)}
                    </div>
                    {piece.k === "t" && (
                      <p className="note">O treinador joga pelo {piece.team === "b" ? "adversário" : "seu time"} quando está com a bola.</p>
                    )}
                    {(ask === "pass" || ask === "cross") && <p className="note" role="status"><b>Toque no jogador que vai receber.</b></p>}
                  </div>
                )}
                {BY_KIND[piece.k] && (
                  <div className="stack plays">
                    <b>Função sem a bola</b>
                    <div className="row">
                      {[...BY_KIND[piece.k]!.roles, "segurar" as const].map(roleButton)}
                    </div>
                    {piece.k !== "g" && COMMON.map((group) => {
                      const more = group.roles.filter((id) => !BY_KIND[piece.k]!.roles.includes(id));
                      return (
                        <details key={group.title + selected} open={(piece.role && more.includes(piece.role)) || undefined}>
                          <summary>{group.title}</summary>
                          <div className="row">{more.map(roleButton)}</div>
                        </details>
                      );
                    })}
                    {!piece.role && ask !== "mark" && thinks[selected] && (
                      <p className="note">{at(piece, step).by === "ia" ? "Lugar escolhido pelo movimento inteligente. Arraste-o para mudar só este passo." : "Lugar escolhido por você. Nos passos novos ele se movimenta sozinho."}</p>
                    )}
                    {ask === "mark" && <p className="note" role="status"><b>Toque no adversário que ele vai marcar.</b></p>}
                    {piece.role && ask !== "mark" && (
                      <p className="note">
                        {ROLES[piece.role].text}
                        {piece.role === "marcar" && piece.mark != null && pieces[piece.mark] && <> Marcando <b>{KINDS[pieces[piece.mark].k].name}{pieces[piece.mark].num ? ` ${pieces[piece.mark].num}` : ""}</b>.</>}
                        {piece.role_until != null && ` Vale até o passo ${piece.role_until + 1}.`} Clique de novo na função para tirar.
                      </p>
                    )}
                    {canSteal && (piece.role_until == null || piece.role_until > step) && (
                      <div className="row"><button className="small primary" onClick={steal}>Roubar a bola no próximo passo</button></div>
                    )}
                  </div>
                )}
                {canHaveTeam(piece.k) && (
                  <details key={"skill" + selected} className="plays">
                    <summary><b>Atributos do atleta</b></summary>
                    <div className="skills">
                      {(Object.keys(SKILLS) as (keyof Skill)[]).map((key) => (
                        <label key={key} title={SKILLS[key].text}>{SKILLS[key].name}
                          <input type="range" min={1} max={99} value={skillOf(piece)[key]} onPointerDown={() => { setPlaying(false); snapshot(); }} onChange={(e) => changeSkill(key, Number(e.target.value))} />
                          <output>{skillOf(piece)[key]}</output>
                        </label>
                      ))}
                      <p className="note">Valem quando ele se move sozinho: por função ou pelo movimento inteligente.</p>
                      {piece.skill && <button className="small ghost" onClick={() => changePiece({ skill: null })}>Voltar ao padrão da posição</button>}
                    </div>
                  </details>
                )}
                {piece.k === "w" && (
                  <label className="row">Bonecos na barreira
                    <input className="num" type="number" min={1} max={6} value={wallSize(piece)} onChange={(e) => changePiece({ num: Math.min(6, Math.max(1, Math.trunc(Number(e.target.value)) || 1)) })} />
                  </label>
                )}
                {isPerson(piece.k) && (
                  <div className="row">
                    {piece.k === "t" && <button className="small" onClick={() => changePiece({ team: piece.team === "b" ? "a" : "b" })}>{piece.team === "b" ? "Jogar pelo meu time" : "Jogar pelo adversário"}</button>}
                    {canHaveTeam(piece.k) && (
                      <>
                        <label className="row">Número
                          <input className="num" type="number" min={1} max={99} value={piece.num ?? ""} placeholder="–"
                            onChange={(e) => { const n = Math.trunc(Number(e.target.value)); changePiece({ num: n >= 1 && n <= 99 ? n : null }); }} />
                        </label>
                        <button className="small" onClick={() => changePiece({ team: piece.team === "b" ? "a" : "b" })}>{piece.team === "b" ? "Passar para o meu time" : "Passar para o adversário"}</button>
                      </>
                    )}
                  </div>
                )}
                <div className="row">
                  <button className="small" aria-label="Girar 45 graus para a esquerda" onClick={() => setPieces(changePoint(selected, { a: (current.a + 315) % 360 }))}>⟲ 45°</button>
                  <button className="small" aria-label="Girar 45 graus para a direita" onClick={() => setPieces(changePoint(selected, { a: (current.a + 45) % 360 }))}>⟳ 45°</button>
                  {moving && step > 0 && current.cx != null && <button className="small" onClick={() => setPieces(changePoint(selected, { cx: null, cy: null }))}>Deixar reto</button>}
                  {moving && step > 0 && current.cx != null && current.cy != null && (
                    <button className="small" onClick={() => { // the control point goes to the other side of the straight line
                      const A = at(live[selected], step - 1), B = current, dx = B.x - A.x, dy = B.y - A.y, t = ((current.cx! - A.x) * dx + (current.cy! - A.y) * dy) / (dx * dx + dy * dy || 1), r1 = (v: number) => Math.round(v * 10) / 10;
                      setPieces(changePoint(selected, { cx: r1(2 * (A.x + dx * t) - current.cx!), cy: r1(2 * (A.y + dy * t) - current.cy!) }));
                    }}>Inverter curva</button>
                  )}
                  {piece.k === "b" && step > 0 && (
                    <button className="small" aria-pressed={!!current.high} onClick={() => setPieces(changePoint(selected, { high: !current.high }))}>Bola alta</button>
                  )}
                  <button className="small ghost danger" onClick={() => { setPieces(removePiece(pieces, selected)); setSelected(-1); }}>Remover</button>
                </div>
                <p className="note">
                  {moving && step > 0 ? "Para curvar o caminho, puxe a bolinha amarela no meio da linha. " : moving && steps > 1 ? "Para curvar o caminho, vá ao passo 2 ou seguinte. " : ""}
                  A bolinha branca gira a peça.
                </p>
              </>
            )}
            <button className="small ghost" disabled={!undo.length} onClick={goBack}>Desfazer</button>
          </section>

          <details className={`card ${tabbed("dados")}`}>
            <summary><b>Como fazer cada lance no 3D</b></summary>
            <ul className="lances">
              <li><b>Condução, chute, passe e cruzamento:</b> selecione o jogador e use os botões. Cada um cria o passo seguinte.</li>
              <li><b>Chute com curva:</b> desvia sozinho da barreira. Puxe a bolinha amarela para curvar mais ou menos, ou use Inverter curva.</li>
              <li><b>Barreira:</b> entra a 9,15 m da bola, virada para ela. Escolha de 1 a 6 bonecos e arraste ou gire como quiser.</li>
              <li><b>Bola alta:</b> para trocar um passe por lançamento, selecione a bola no passo em que ela chega.</li>
              <li><b>Cabeceio:</b> faça uma bola alta chegar a um jogador e, no passo seguinte, mande-a para longe dele. Se ele ficar com ela, domina no peito.</li>
              <li><b>Gol:</b> o chute termina depois da linha, dentro do gol.</li>
              <li><b>Defesa:</b> termine o chute antes da linha, a até 3 m do goleiro. Perto ele encaixa, longe ele salta. Se a bola seguir com ele, sai com a mão.</li>
              <li><b>Treinador:</b> também conduz, passa, cruza e chuta. Sem a bola ele fica fora do jogo e ninguém o marca.</li>
              <li><b>Desarme:</b> a bola conduzida passa a ser conduzida por um adversário. Se ele vier de longe (mais de 4,5 m), dá carrinho.</li>
              <li><b>Movimento inteligente:</b> quem não tem função nem corrida desenhada se movimenta quando você cria um passo, se houver adversário. Depois disso nada muda sozinho: arraste quem quiser ou use Refazer movimentos.</li>
              <li><b>Funções:</b> cada posição tem as suas. O jogador com função (anel amarelo) sai do lugar onde está no passo 1 e se move sozinho.</li>
              <li><b>Roubar a bola:</b> quem marca, pressiona, antecipa ou intercepta tenta a bola, mas só fica com ela quando você clica em Roubar.</li>
            </ul>
          </details>
        </aside>
      </div>

      <section className={`card form ${tabbed("dados")}`}>
        <label>Nome<input maxLength={50} value={drill.name} onChange={(e) => edit({ name: e.target.value })} /></label>
        <label>Duração (min)<input type="number" min={1} max={90} value={drill.minutes || ""} onChange={(e) => edit({ minutes: Number(e.target.value) })}
          onBlur={() => edit({ minutes: Math.min(90, Math.max(1, Math.round(drill.minutes) || 10)) })} /></label>
        <label className="wide">Objetivo<input maxLength={140} value={drill.goal} onChange={(e) => edit({ goal: e.target.value })} /></label>
        <label>Como fazer (um por linha)<textarea rows={4} value={drill.how.join("\n")} onChange={(e) => edit({ how: e.target.value.split("\n") })} /></label>
        <label>O que corrigir (um por linha)<textarea rows={4} value={drill.tips.join("\n")} onChange={(e) => edit({ tips: e.target.value.split("\n") })} /></label>
        <label className="wide">Material<input maxLength={100} value={drill.material} onChange={(e) => edit({ material: e.target.value })} /></label>
      </section>
    </div>
  );
}
