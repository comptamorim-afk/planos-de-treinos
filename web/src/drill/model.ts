// Drill data and movement math, ported from legacy/app.js.
// Coordinates are meters: x from the center of the goal, y from the goal line into the pitch.

import { steer, think } from "./brain";
import { BALANCED, type Plans } from "./plans";
import { ROLES, skillOf, type Body, type Role, type Skill, type World } from "./tactics";

export type Pt = { x: number; y: number; a: number; cx: number | null; cy: number | null; /** ball only: arrives through the air */ high?: boolean;
  /** Who decided this place, for players of a thinking team: the intelligence or the coach. Decided places do not change by themselves. */
  by?: "ia" | "eu" | null };
export type Kind = "g" | "z" | "l" | "v" | "m" | "p" | "a" | "t" | "b" | "s" | "c" | "o" | "w";
export type Piece = { k: Kind; pts: Pt[]; /** shirt number, or how many figures a wall has */ num?: number | null; team?: "a" | "b";
  /** Tactical role: he moves by himself from his place in the first step, instead of using his own points. */
  role?: Role | null;
  /** For the role "marcar": index of the opponent he follows. */
  mark?: number | null;
  /** Step where the role ends (none: until the end). If the ball is there with him, he won it. */
  role_until?: number | null;
  /** Individual attributes (none: the usual ones of his position). */
  skill?: Skill | null;
};
/** Teams whose players move by themselves when they have no role and no run drawn in a step. */
export type Smart = "" | "a" | "b" | "ab";
export type FieldMode = "area" | "meio" | "campo";
export type Drill = {
  name: string; minutes: number; goal: string; how: string[]; tips: string[]; material: string;
  field: FieldMode; pieces: Piece[]; smart?: Smart; tactics?: Plans | null;
};
export type SavedDrill = Drill & { id: string; updated_at: string };
export type DrillSummary = Pick<SavedDrill, "id" | "name" | "minutes" | "goal" | "updated_at">;

type KindInfo = { name: string; label?: string; color?: string; text?: string; moves?: boolean };
export const KINDS: Record<Kind, KindInfo> = {
  g: { name: "Goleiro", label: "GOL", color: "#ffd21f", text: "#111", moves: true },
  z: { name: "Zagueiro", label: "ZAG", color: "#1f4fd1", text: "#fff", moves: true },
  l: { name: "Lateral", label: "LAT", color: "#2a7de1", text: "#fff", moves: true },
  v: { name: "Volante", label: "VOL", color: "#143a8f", text: "#fff", moves: true },
  m: { name: "Meia", label: "MEI", color: "#5b3cc4", text: "#fff", moves: true },
  p: { name: "Ponta", label: "PON", color: "#e0762b", text: "#fff", moves: true },
  a: { name: "Atacante", label: "ATA", color: "#d63b2f", text: "#fff", moves: true },
  t: { name: "Treinador", label: "TR", color: "#2b2f33", text: "#fff", moves: true },
  b: { name: "Bola", moves: true },
  s: { name: "Bola parada" },
  c: { name: "Cone" },
  o: { name: "Mini-gol" },
  w: { name: "Barreira" },
};
export const KIND_LIST = Object.keys(KINDS) as Kind[];
export const isMoving = (k: Kind) => !!KINDS[k].moves;
export const isPerson = (k: Kind) => !!KINDS[k].label;
export const canHaveTeam = (k: Kind) => isPerson(k) && k !== "t";

/** Shirt colors. Opponents wear white, except their goalkeeper. */
export function kit(p: Pick<Piece, "k" | "team">): { color: string; text: string } {
  if (p.team === "b" && canHaveTeam(p.k)) return p.k === "g" ? { color: "#35c46a", text: "#08140d" } : { color: "#f5f5f2", text: "#111" };
  return { color: KINDS[p.k].color ?? "#fff", text: KINDS[p.k].text ?? "#111" };
}
export const shirtText = (p: Piece) => (p.num ? String(p.num) : KINDS[p.k].label ?? "");

/** SVG viewBox of each view: [x, y, width, height]. */
export const MODES: Record<FieldMode, { name: string; vb: [number, number, number, number] }> = {
  area: { name: "Área", vb: [-21, -22, 42, 25] },
  meio: { name: "Meio campo", vb: [-35, -54, 70, 57] },
  campo: { name: "Campo inteiro", vb: [-35, -108, 70, 111] },
};

/** Size of the 3D figures: larger than life when more of the pitch shows. The simulation always uses it, so 2D and 3D play the same drill. */
export const FIGURE: Record<FieldMode, number> = { area: 1.25, meio: 1.6, campo: 2.2 };
export const MAX_PIECES = 60;
export const pt = (x: number, y: number, a = 0): Pt => ({ x, y, a, cx: null, cy: null });
export const stepCount = (pieces: Piece[]) => Math.max(1, ...pieces.map((q) => q.pts.length));
export const at = (q: Piece, step: number) => q.pts[Math.min(step, q.pts.length - 1)];

/** h: height in meters; body: extra height in units of the figure's scale (1.28 = chest, 1.86 = head on a jump). */
export type Pose = { x: number; y: number; a: number; h: number; body: number };
export type Move =
  | "pass" | "drive" | "shot" | "cross" | "header" | "throw" // sends the ball away
  | "trap" | "chest" // receives it
  | "slide" | "poke" | "lunge" | "stumble" // tackles, one that misses, and being tackled
  | "catch" | "dive" | "beaten"; // keeper
/** Something a player does at `step`, `time` seconds into the drill. (dx, dy): where the ball goes; (bx, by): where it is. */
export type Action = { piece: number; step: number; time: number; type: Move; dx: number; dy: number; bx: number; by: number };
/** Who has the ball: at the feet or, for a keeper after a save, in the hands. */
export type Holder = { piece: number; hands: boolean; t: number };

export const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const REACH = 2.2; // a player this close to the ball (meters) controls it

/**
 * Turns the drawn steps into continuous motion, shared by the 2D and 3D views:
 * - players run through a step without stopping when the next one continues the run;
 * - a ball that stays with the same player is dribbled, otherwise it is passed (fast start, slowing down);
 * - passes, crosses, headers, tackles and saves are recognised from who is near the ball and which
 *   team they play for, and come out as actions for the 3D figures.
 * - each step lasts as long as its longest run or pass needs, so nobody moves faster than a person can.
 *
 * - players with a tactical role are simulated, reacting to the ball and to everybody else;
 * - so are the players of a `smart` team, who read the game together (see brain.ts). A step drawn by the coach
 *   still counts for them: they run to the drawn place and go back to thinking afterwards.
 *
 * `figure`: size of the 3D players. When given, a ball under control is brought to their feet.
 */
export function choreograph(drawn: Piece[], mode: FieldMode, figure = 0, smart: Smart = "", plans: Plans | null = null) {
  const pieces = [...drawn], n = stepCount(pieces), actions: Action[] = [];
  const RUN = 6.5, PASS = 16; // meters per second

  const until = (i: number) => Math.min(drawn[i].role_until ?? n - 1, n - 1);
  // Things are never in a team. The coach is outside the game until the ball comes to his feet: then he plays for his team, like anybody else.
  const theBall = drawn.find((q) => q.k === "b"), joins = drawn.map((q) => isPerson(q.k) && (q.k !== "t" || q.role_until != null || !!theBall?.pts.some((p, k) => dist(at(q, k), p) < 1.3)));
  const team = (i: number) => (joins[i] ? drawn[i].team ?? "a" : "coach");
  // A keeper who organises the defence lines up the defenders nobody gave a role or a run to.
  const led = new Set(drawn.filter((q) => q.role === "orientar").map((q) => q.team ?? "a"));
  const roleOf = (q: Piece): Role | null => q.role ?? ((q.k === "z" || q.k === "l") && led.has(q.team ?? "a") && !travels(q) ? "linha" : null);
  const roles = drawn.map((q) => (n > 1 && canHaveTeam(q.k) ? roleOf(q) : null));
  // Reading the game takes an opponent: without one, players only do what was drawn.
  const faced = (t: string) => drawn.some((q) => canHaveTeam(q.k) && q.k !== "g" && (q.team ?? "a") !== t);
  const thinks = drawn.map((q) => n > 1 && canHaveTeam(q.k) && smart.includes(q.team ?? "a") && faced(q.team ?? "a"));
  /** Is it already decided where i goes in step k? */
  const ordered = (i: number, k: number) => { const A = drawn[i].pts[k], B = drawn[i].pts[k + 1]; return !!B && (!!B.by || A.x !== B.x || A.y !== B.y || B.cx != null); };
  /** Is i moved by his role in step k? Otherwise, by the drawing or by the collective intelligence. */
  const onRole = (i: number, k: number) => !!roles[i] && (k < until(i) || until(i) >= n - 1);

  const lasts = Array.from({ length: n - 1 }, (_, k) => Math.min(5, pieces.reduce((most, q, i) => {
    if (!isMoving(q.k) || !q.pts[k + 1] || (roles[i] && k < until(i)) || thinks[i]) return most; // these are timed as they run
    return Math.max(most, dist(q.pts[k], q.pts[k + 1]) / (q.k === "b" ? PASS : RUN));
  }, 1.1)));
  const times = [0];
  for (const d of lasts) times.push(times[times.length - 1] + d);
  let total = times[n - 1];
  /** Step under way at a given second, and how much of it is done (0 to 1). */
  function locate(sec: number) {
    if (n < 2) return { k: 0, t: 0 };
    let k = 0;
    while (k < n - 2 && sec >= times[k + 1]) k++;
    return { k, t: Math.min(1, Math.max(0, (sec - times[k]) / lasts[k])) };
  }

  const curve = (q: Piece, k: number, s: number) => {
    const A = q.pts[k], B = q.pts[k + 1], m = 1 - s, cx = B.cx ?? (A.x + B.x) / 2, cy = B.cy ?? (A.y + B.y) / 2;
    return { x: m * m * A.x + 2 * m * s * cx + s * s * B.x, y: m * m * A.y + 2 * m * s * cy + s * s * B.y };
  };

  // Speed (m/s) kept while crossing each step: none on sharp turns or when stopping.
  const paceOf = (q: Piece) => q.pts.map((p, i) => {
    if (i === 0 || i >= q.pts.length - 1) return 0;
    const a = q.pts[i - 1], b = q.pts[i + 1], l0 = dist(a, p), l1 = dist(p, b);
    if (Math.min(l0, l1) < 0.3) return 0;
    const from = curve(q, i - 1, 0.95), to = curve(q, i, 0.05), d0 = dist(from, p) || 1, d1 = dist(p, to) || 1;
    const cos = ((p.x - from.x) * (to.x - p.x) + (p.y - from.y) * (to.y - p.y)) / (d0 * d1);
    const v0 = l0 / lasts[i - 1], v1 = l1 / lasts[i];
    return ((2 * v0 * v1) / (v0 + v1)) * Math.max(0, cos);
  });
  let pace = pieces.map(paceOf);

  function run(i: number, sec: number): Pose {
    const q = pieces[i], P = q.pts;
    if (P.length < 2) return { ...P[0], h: 0, body: 0 };
    const { k, t } = locate(sec), len = Math.max(0.01, dist(P[k], P[k + 1])) / lasts[k], t2 = t * t, t3 = t2 * t;
    const s = (t3 - 2 * t2 + t) * (pace[i][k] / len) + 3 * t2 - 2 * t3 + (t3 - t2) * (pace[i][k + 1] / len);
    const turn = ((P[k + 1].a - P[k].a + 540) % 360) - 180, e = t2 * (3 - 2 * t);
    return { ...curve(q, k, s), a: P[k].a + turn * e, h: 0, body: 0 };
  }

  // --- Players with a role or a mind of their own run in one simulation, 30 times a second.
  const HZ = 30, view = MODES[mode].vb, wide = -view[0] - 2, deep = -view[1] - 1.5;
  type Chase = { end: number; path: Pose[]; intent: string[] };
  const chases = new Map<number, Chase>(), acting = drawn.map((_, i) => i).filter((i) => roles[i] || thinks[i]);
  const ballPiece = drawn.find((q) => q.k === "b"), people = drawn.map((_, i) => i).filter((i) => isPerson(drawn[i].k));
  /** Can he win the ball at this step because the coach said so? */
  /** Who has the ball at each step according to the simulation (-1: nobody). Only for drills with thinking players. */
  const owners: number[] = [];
  const steals = (i: number, k: number) => drawn[i].role_until === k && ((!!roles[i] && !!ROLES[roles[i]!].wins) || ((thinks[i] || drawn[i].k === "t") && !roles[i]));
  if (acting.length) {
    // Which goal is whose. Only the full pitch has two; otherwise everything happens around the near one.
    const keeper = drawn.find((q) => q.k === "g"), first = keeper ? keeper.team ?? "a" : "a", end = keeper && keeper.pts[0].y > 52.5 ? 105 : 0;
    const own = (t: string) => (mode !== "campo" ? 0 : t === first ? end : 105 - end), goal = (t: string) => (mode !== "campo" ? 0 : 105 - own(t));
    const stop = (i: number) => (thinks[i] || until(i) >= n - 1 ? total + 3 : times[until(i)]);
    type State = Pt & { vx: number; vy: number; energy: number };
    const state = new Map<number, State>(acting.map((i) => [i, { ...drawn[i].pts[0], vx: 0, vy: 0, energy: 1 }]));
    acting.forEach((i) => chases.set(i, { end: stop(i), path: [], intent: [] }));
    const spots = drawn.map((q, i): Body => ({
      x: q.pts[0].x, y: q.pts[0].y, vx: 0, vy: 0, k: q.k, team: team(i), home: q.pts[0], skill: skillOf(q), smart: thinks[i] && !roles[i],
      mind: { want: null, pace: 99, intent: "", next: 0, lock: -1, from: roles[i] ? 0 : -99 },
    }));

    // With one goal in sight, the team that stands closer to it protects it.
    const kickoff = ballPiece?.pts[0], starter = kickoff ? people.filter((i) => team(i) !== "coach").sort((i, j) => dist(drawn[i].pts[0], kickoff) - dist(drawn[j].pts[0], kickoff))[0] : undefined;
    const height = (t: string) => { const l = people.filter((i) => team(i) === t && drawn[i].k !== "g" && drawn[i].k !== "t"); return l.length ? l.reduce((m, i) => m + drawn[i].pts[0].y, 0) / l.length : null; };
    const ha = height("a"), hb = height("b"), begins = starter == null ? "a" : team(starter);
    const low = ha != null && hb != null ? (Math.abs(ha - hb) < 2 && keeper ? first : ha < hb ? "a" : "b") : starter != null && drawn[starter].k === "g" ? begins : begins === "a" ? "b" : "a";
    const defends = (t: string) => (mode === "campo" && keeper ? own(t) : t === low ? 0 : 105);

    const world: World = {
      all: spots, ball: null, flying: null, owner: -1, side: "", own, goal, body: Math.max(1, FIGURE[mode] * 0.85), wide, deep,
      defends, plan: (t) => plans?.[t as "a"] ?? BALANCED, sec: 0, since: 0, passer: -1, passedAt: -99, receiver: -1, start: kickoff ? { ball: kickoff, side: begins } : null, dead: false,
    };
    const teams = [...new Set(acting.filter((i) => spots[i].smart).map((i) => team(i)))];
    let knot = -1, carried = false, called = -1; // called: who should have the ball at the end of the step
    const leaves = acting.map(() => ({ x: 0, y: 0, vx: 0, vy: 0 })); // where a drawn run began
    const inGoal = (p: { x: number; y: number }) => Math.abs(p.x) < 4 && (p.y < 0.3 || p.y > 104.7);
    const guarded = (p: { x: number; y: number }) => inGoal(p) || (Math.abs(p.x) < 5 && (p.y < 4 || p.y > 101) && people.some((i) => drawn[i].k === "g" && spots[i].team !== world.side && dist(spots[i], p) < 6));
    /** Who the coach drew arriving where the ball is at step k, or -1. */
    const appointed = (k: number) => {
      const p = ballPiece?.pts[k];
      return !p || !k ? -1 : people.reduce((m, i) => {
        const q = drawn[i].pts[k];
        if (!thinks[i] || q?.by !== "eu" || onRole(i, k - 1) || dist(q, p) > 1.3) return m;
        return m < 0 || dist(q, p) < dist(drawn[m].pts[k], p) ? i : m;
      }, -1);
    };
    /** Who of the team with the ball goes to meet a pass. Thinking players come from further away. */
    const meets = (p: { x: number; y: number }, but = -1) => (guarded(p) ? -1 : called >= 0 && called !== but ? (spots[called].team === world.side ? called : -1) : people.reduce((m, i) => {
      if (spots[i].team !== world.side || i === but || dist(spots[i], p) > (thinks[i] ? 25 : 5)) return m;
      return m < 0 || dist(spots[i], p) < dist(spots[m], p) ? i : m;
    }, -1));

    for (let f = 0; f / HZ <= total + 3; f++) {
      const sec = f / HZ, { k } = locate(sec), over = sec >= total, now = over ? n - 1 : k;
      for (const i of people) {
        const p = !state.has(i) ? run(i, sec) : thinks[i] || sec < stop(i) || (drawn[i].role_until != null && sec < times[until(i)] + 0.05) ? state.get(i)! : run(i, sec), o = spots[i];
        if (f) { o.vx += ((p.x - o.x) * HZ - o.vx) * 0.4; o.vy += ((p.y - o.y) * HZ - o.vy) * 0.4; }
        o.x = p.x; o.y = p.y;
      }
      world.sec = sec;
      if (now !== knot) { // a new step: possession is settled, and it lasts as long as the runs in it need
        knot = now;
        acting.forEach((i, j) => { const p = state.get(i)!; leaves[j] = { x: p.x, y: p.y, vx: p.vx, vy: p.vy }; });
        const p = ballPiece?.pts[now], next = over ? undefined : ballPiece?.pts[now + 1];
        if (p) {
          const expected = appointed(now) >= 0 ? appointed(now) : world.receiver;
          called = over ? -1 : appointed(now + 1);
          const closest = (ok: (i: number) => boolean) => people.reduce((m, i) => (spots[i].team !== "coach" && ok(i) && dist(spots[i], p) < (m < 0 ? 2.8 : dist(spots[m], p)) ? i : m), -1);
          // Whoever only came to press does not get the ball for being near: the coach decides when it is won.
          world.owner = closest((i) => !(world.side && thinks[i] && spots[i].team !== world.side && !(now && ordered(i, now - 1))));
          if (world.owner < 0) world.owner = closest(() => true);
          if (expected >= 0 && dist(spots[expected], p) < 2.8) world.owner = expected;
          const thief = drawn.findIndex((_, i) => steals(i, now) && dist(spots[i], p) < 4);
          if (thief >= 0) world.owner = thief;
          const side = world.owner >= 0 ? spots[world.owner].team : world.side;
          if (side !== world.side) { world.side = side; world.since = sec; for (const o of spots) o.mind.next = sec + (100 - o.skill.mar) * 0.008; } // everybody takes a moment to notice
          world.dead = inGoal(p);
          if (thinks.some(Boolean)) owners[now] = world.owner;
          const o = drawn[world.owner], i = world.owner;
          carried = !next || dist(p, next) < 0.8 || (!!o && (!onRole(i, now) && (!thinks[i] || ordered(i, now)) ? dist(at(o, now + 1), next) < REACH : thinks[i] && meets(next) === i));
          if (!carried && i >= 0) { world.passer = i; world.passedAt = sec; }
        }
        if (!over && thinks.some(Boolean)) {
          let need = lasts[now];
          for (const i of acting) if (thinks[i] && !onRole(i, now) && ordered(i, now)) need = Math.max(need, dist(spots[i], drawn[i].pts[now + 1]) / (drawn[i].pts[now + 1].by === "ia" ? 5.8 : 5.2));
          const to = p && next && !carried ? meets(next, world.owner) : -1;
          if (to >= 0 && thinks[to]) need = Math.max(need, dist(spots[to], next!) / RUN + 0.3);
          need = Math.min(5, need);
          if (need > lasts[now] + 0.01) {
            lasts[now] = need;
            for (let q = now; q < n - 1; q++) times[q + 1] = times[q] + lasts[q];
            total = times[n - 1];
            pace = pieces.map(paceOf);
          }
        }
      }
      const t = over ? 1 : (sec - times[k]) / lasts[k];
      if (ballPiece) {
        world.ball = over ? ballPiece.pts[n - 1] : curve(ballPiece, k, t);
        world.flying = carried ? null : ballPiece.pts[Math.min(k + 1, n - 1)];
        if (!carried && t > 0.12) world.owner = -1;
      }
      world.receiver = world.flying ? meets(world.flying, dist(ballPiece!.pts[k], world.flying) > 4 ? world.passer : -1) : -1;
      if (f % 4 === 0) for (const t of teams) if (over || acting.some((i) => spots[i].smart && spots[i].team === t && !ordered(i, k))) think(t, world); // nothing to think about when everybody has his place

      for (const [j, i] of acting.entries()) {
        const c = chases.get(i)!, me = state.get(i)!, q = drawn[i], body = spots[i], mind = body.mind, { skill } = body;
        if (sec > stop(i) + 1 / HZ) continue;
        c.path.push({ x: me.x, y: me.y, a: me.a, h: 0, body: 0 });
        const role = onRole(i, now) ? roles[i] : null, last = until(i), theft = q.role_until != null && ballPiece && steals(i, last) ? ballPiece.pts[last] : null;
        const wins = theft && sec > times[last] - 1.1 && sec < times[last] + 0.05 && dist(theft, me) < 9 ? theft : null;
        if (!role && !wins && !over && ordered(i, k)) { // the coach drew this step
          const from = leaves[j], B = q.pts[k + 1], T = lasts[k], len = dist(from, B) || 0.01, s0 = Math.min(1.5, Math.max(0, ((from.vx * (B.x - from.x) + from.vy * (B.y - from.y)) / len / len) * T)), s1 = k + 2 < n && ordered(i, k + 1) ? 0.7 : 0;
          const e = Math.min(1, t + 1 / HZ / T), e2 = e * e, e3 = e2 * e, u = (e3 - 2 * e2 + e) * s0 + 3 * e2 - 2 * e3 + (e3 - e2) * s1, m = 1 - u, cx = B.cx ?? (from.x + B.x) / 2, cy = B.cy ?? (from.y + B.y) / 2;
          let x = m * m * from.x + 2 * m * u * cx + u * u * B.x, y = m * m * from.y + 2 * m * u * cy + u * u * B.y;
          if (B.cx == null) { // straight: enters with the speed he had and leaves heading for the next place, without stopping at every step
            const C = k + 2 < n && ordered(i, k + 1) ? q.pts[k + 2] : null, ax = (B.x - from.x) / T, ay = (B.y - from.y) / T, bx = C ? (C.x - B.x) / lasts[k + 1] : 0, by = C ? (C.y - B.y) / lasts[k + 1] : 0;
            const mean = Math.hypot(ax, ay), some = (v: number, most: number) => Math.min(1, (most * mean) / (v || 1)); // never past the place and back
            const go = C && ax * bx + ay * by > 0 ? 0.5 * some(Math.hypot(ax + bx, ay + by) / 2, 1.25) : 0, start = some(Math.hypot(from.vx, from.vy), 1.8), h1 = (e3 - 2 * e2 + e) * T, h2 = 3 * e2 - 2 * e3, h3 = (e3 - e2) * T;
            x = from.x + h1 * start * from.vx + h2 * (B.x - from.x) + h3 * go * (ax + bx); y = from.y + h1 * start * from.vy + h2 * (B.y - from.y) + h3 * go * (ay + by);
          }
          me.vx = (x - me.x) * HZ; me.vy = (y - me.y) * HZ; me.x = x; me.y = y;
          me.a = (me.a + (((B.a - me.a + 900) % 360) - 180) * 0.18 + 360) % 360;
          mind.want = null; mind.next = 0;
          c.intent.push(B.by === "ia" ? "" : "Fazendo a corrida desenhada");
          continue;
        }
        let want: { x: number; y: number; pace?: number };
        if (wins) { want = wins; c.intent.push("Roubando a bola"); }
        else if (world.owner === i && world.ball) { want = world.ball; mind.want = null; c.intent.push("Com a bola"); }
        else if (world.receiver === i) { want = world.flying!; mind.want = null; c.intent.push("Indo receber a bola"); }
        else if (role) { want = steer(role, i, q.mark ?? -1, world); c.intent.push(ROLES[role].name); }
        else { want = { ...(mind.want ?? me), pace: mind.pace }; c.intent.push(mind.intent); }
        want = { ...want, x: Math.max(-wide, Math.min(wide, want.x)), y: Math.max(q.k === "g" ? 0.3 : 1, Math.min(deep, want.y)) };
        let wx = want.x - me.x, wy = want.y - me.y;
        if (!wins && role !== "segurar") for (const o of people) { // do not stand on top of anybody
          const d = dist(spots[o], me);
          if (o !== i && d < 1.5 * world.body && d > 0.01) { const away = ((1.5 * world.body - d) / d) * 0.9; wx += (me.x - spots[o].x) * away; wy += (me.y - spots[o].y) * away; }
        }
        // Speed and take-off come from his attributes; reading the game also helps him start (as defender or attacker).
        const read = world.side === body.team ? skill.ata : skill.mar, top = (5.4 + skill.vel * 0.026) * (0.8 + 0.2 * me.energy), burst = (6 + skill.ace * 0.08 + read * 0.02) / HZ;
        const d = Math.hypot(wx, wy), v = d < 0.15 ? 0 : Math.min(top, want.pace ?? 99, d * 3), ax = (d ? (wx / d) * v : 0) - me.vx, ay = (d ? (wy / d) * v : 0) - me.vy, can = Math.min(1, burst / (Math.hypot(ax, ay) || 1));
        me.vx += ax * can; me.vy += ay * can; me.x += me.vx / HZ; me.y += me.vy / HZ;
        const speed = Math.hypot(me.vx, me.vy);
        me.energy = Math.min(1, Math.max(0, me.energy + (speed > 4.5 ? -((speed / 7) ** 2) * (0.09 - skill.res * 0.0008) : 0.02) / HZ));
        const eyes = world.ball ?? { x: 0, y: goal(body.team) }, look = speed > 2.5 ? Math.atan2(me.vx, me.vy) : Math.atan2(eyes.x - me.x, eyes.y - me.y);
        me.a = (me.a + ((((look * 180) / Math.PI - me.a + 900) % 360) - 180) * 0.18 + 360) % 360;
      }
    }
    // Their points become where the simulation takes them, so the rest (ball, tackles, 2D lines) sees the real place.
    for (const i of acting) {
      const q = drawn[i], last = until(i), old = at(q, last), c = chases.get(i)!, { path } = c;
      c.end = stop(i);
      const pts = q.pts.map((p, k) => {
        if (!thinks[i] && k > last && !q.pts.slice(last, k + 1).every((o) => o.x === old.x && o.y === old.y)) return p;
        const o = path[Math.min(path.length - 1, Math.round(times[thinks[i] ? k : Math.min(k, last)] * HZ))], a = Math.round(o.a) % 360;
        if (thinks[i] && k > 0 && !onRole(i, k - 1) && ordered(i, k - 1) && !steals(i, k)) return p.by ? p : { ...p, a };
        return { x: Math.round(o.x * 10) / 10, y: Math.round(o.y * 10) / 10, a, cx: null, cy: null };
      });
      pieces[i] = { ...q, pts };
    }
    pace = pieces.map(paceOf);
  }
  const chasing = (i: number, sec: number) => { const c = chases.get(i); return c && sec < c.end ? c : null; };
  function move(i: number, sec: number): Pose {
    const c = chasing(i, sec);
    if (!c) return run(i, sec);
    const f = Math.max(0, sec) * HZ, k = Math.min(c.path.length - 1, Math.floor(f)), A = c.path[k], B = c.path[Math.min(c.path.length - 1, k + 1)], t = Math.min(1, f - k);
    return { ...A, x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t };
  }
  /** Player whose role ends at step k by winning the ball, or -1. */
  const thief = (k: number) => drawn.findIndex((_, i) => steals(i, k) && !!ballPiece && dist(at(ballPiece, k), at(pieces[i], k)) < 3);

  const nearest = (p: Pt, step: number, ok = (_: number) => true, reach = REACH) => {
    const known = owners[step] ?? -1;
    if (known >= 0 && ok(known) && dist(at(pieces[known], step), p) < reach + 0.6) return known;
    let best = -1, d = reach;
    pieces.forEach((q, i) => { if (isPerson(q.k) && ok(i) && dist(at(q, step), p) < d) { d = dist(at(q, step), p); best = i; } });
    return best;
  };

  const ball = pieces.findIndex((q) => q.k === "b");
  /** The ball as played: at the feet of whoever controls it, however far from him it was drawn. */
  const played: Piece | null = ball < 0 ? null : { ...pieces[ball], pts: pieces[ball].pts.map((p, k) => {
    const i = !figure ? -1 : thief(k) >= 0 ? thief(k) : nearest(p, k);
    if (i < 0 || pieces[i].k === "g") return p;
    const me = at(pieces[i], k), d = dist(me, p), a = d > 0.05 ? Math.atan2(p.x - me.x, p.y - me.y) : (me.a * Math.PI) / 180, close = Math.min(Math.max(d, 0.3), 0.6 * figure);
    return { ...p, x: me.x + Math.sin(a) * close, y: me.y + Math.cos(a) * close };
  }) };
  /** from/to: ball height at both ends, in meters (m) and in player sizes (b). arc: extra height halfway. */
  type Height = { m: number; b: number };
  type Segment = { carrier: number; hands: boolean; arc: number; from: Height; to: Height };
  const segments: Segment[] = [], low: Height = { m: 0, b: 0 };
  if (played) {
    const P = pieces[ball].pts, Q = played.pts, last = P.length - 1;
    let hands = -1; // whoever holds the ball: a keeper, or a player about to take a throw-in
    if (Math.abs(P[0].x) >= 33.7 && P[0].y > 3 && P[0].y < 102 && last > 0 && dist(P[0], P[1]) < 0.1) hands = nearest(P[0], 0);
    for (let k = 0; k < last; k++) {
      const A = P[k], B = P[k + 1], len = dist(A, B), before = segments[k - 1];
      const stays = (i: number) => dist(at(pieces[i], k + 1), B) < REACH && dist(at(pieces[i], k), A) < REACH + 0.8;
      let carrier = -1;
      if (B.cx == null && !B.high) {
        const won = thief(k);
        if (won >= 0 && stays(won)) carrier = won;
        else if (hands >= 0 && stays(hands)) carrier = hands;
        else if (before?.carrier >= 0 && stays(before.carrier)) carrier = before.carrier;
        else carrier = nearest(A, k, stays);
      }
      const from = before?.to ?? low;
      if (carrier >= 0) {
        const owner = before?.carrier ?? -1;
        if (owner >= 0 && owner !== carrier && (team(owner) !== team(carrier) || steals(carrier, k))) { // the ball changed sides: a tackle
          const ran = dist(pieces[carrier].pts[k - 1], pieces[carrier].pts[k]) > 4.5, me = at(pieces[carrier], k);
          const act = { step: k, time: times[k], dx: Q[k].x - me.x, dy: Q[k].y - me.y, bx: Q[k].x, by: Q[k].y };
          actions.push({ ...act, piece: carrier, type: ran ? "slide" : "poke" });
          const fallen = pieces[owner].pts; // only falls when there is time to get up
          if (ran && (!fallen[k + 1] || dist(fallen[k], fallen[k + 1]) < 1.6)) actions.push({ ...act, piece: owner, type: "stumble" });
        }
        segments.push({ carrier, hands: carrier === hands, arc: 0, from, to: carrier === hands ? { m: 0, b: 1.5 } : low });
        if (carrier !== hands) hands = -1;
        continue;
      }
      if (len < 0.8) { segments.push({ carrier, hands: false, arc: 0, from, to: low }); hands = -1; continue; }

      // --- the ball is played
      const aim = curve(played, k, 0.1), d = dist(Q[k], aim) || 1, dx = (aim.x - Q[k].x) / d, dy = (aim.y - Q[k].y) / d;
      const goalward = Math.abs(B.x) < 5 && (B.y < 4 || B.y > 101) && len > 5;
      const kicker = hands >= 0 ? hands : nearest(A, k);
      if (kicker >= 0) {
        const type: Move = from.b > 1.5 ? "header" : hands >= 0 && !(B.high && len > 30) ? "throw" : goalward ? "shot" : B.high ? "cross" : len > 16 ? "drive" : "pass";
        actions.push({ piece: kicker, step: k, time: times[k], type, dx, dy, bx: Q[k].x, by: Q[k].y });
      }
      hands = -1;

      const inside = Math.abs(B.x) < 3.66 && (B.y < 0.2 || B.y > 104.8); // crossed the line: goal
      const keeper = goalward ? pieces.findIndex((q, i) => q.k === "g" && i !== kicker && dist(at(q, k + 1), B) < 6) : -1;
      let to = low;
      const arrive = { step: k + 1, time: times[k + 1], bx: Q[k + 1].x, by: Q[k + 1].y };
      if (goalward) to = { m: B.high ? 1.6 : 0.4, b: 0 };
      if (keeper >= 0) {
        const g = at(pieces[keeper], k + 1), gap = dist(g, B), act = { ...arrive, piece: keeper, dx: B.x - g.x, dy: B.y - g.y };
        if (!inside && gap < 3.4) { hands = keeper; actions.push({ ...act, type: gap < 1.1 ? "catch" : "dive" }); }
        else actions.push({ ...act, type: "beaten" });
      } else if (!goalward) {
        const target = nearest(B, k + 1, (i) => i !== kicker);
        if (target >= 0) {
          const after = P[k + 2], again = after && !(dist(at(pieces[target], k + 2), after) < REACH) && dist(B, after) > 0.8; // played first time
          const catcher = pieces[target].k === "g" && B.high && !again;
          if (catcher) { hands = target; to = { m: 0, b: 1.5 }; }
          else if (B.high) to = { m: 0, b: again ? 1.86 : 1.28 };
          if (!again) actions.push({ ...arrive, piece: target, type: catcher ? "catch" : B.high ? "chest" : "trap", dx: -dx, dy: -dy });
        }
      }
      segments.push({ carrier, hands: false, arc: B.high ? Math.min(6, 1.2 + len * 0.12) : from.b > 1.5 ? 0.3 : 0, from, to });
    }
    const won = last > 0 ? thief(last) : -1;
    const from = last > 0 ? segments[last - 1].carrier : -1;
    if (won >= 0 && from >= 0 && from !== won) { // the drill ends with the tackle
      const me = at(pieces[won], last);
      actions.push({ piece: won, step: last, time: total, type: "poke", dx: Q[last].x - me.x, dy: Q[last].y - me.y, bx: Q[last].x, by: Q[last].y });
    }
    if (won >= 0) hands = won;
    if (last > 0) segments.push({ carrier: hands, hands: hands >= 0 && won < 0, arc: 0, from: segments[last - 1].to, to: low }); // after the last step
  }

  function roll(sec: number): Pose {
    const q = played!, P = q.pts, last = P.length - 1;
    if (last < 1) return { ...P[0], h: 0, body: 0 };
    const { k, t } = locate(sec);
    const { carrier, arc, from, to } = segments[k];
    if (sec > total) { // a shot that was not held drops to the ground
      const f = Math.max(0, 1 - ((sec - total) / 0.4) ** 2);
      return { ...P[last], a: 0, h: to.m * f, body: to.b * f };
    }
    if (carrier >= 0) {
      const c = pieces[carrier], a = at(c, k), b = at(c, k + 1), me = move(carrier, sec), f = Math.max(0, 1 - (t / 0.3) ** 2);
      const off = (i: number, j: number) => i + (j - i) * t;
      return { x: me.x + off(P[k].x - a.x, P[k + 1].x - b.x), y: me.y + off(P[k].y - a.y, P[k + 1].y - b.y), a: 0, h: from.m * f, body: from.b * f };
    }
    const mix = (i: number, j: number) => i + (j - i) * t;
    return { ...curve(q, k, t * (1.35 - 0.35 * t)), a: 0, h: mix(from.m, to.m) + 4 * arc * t * (1 - t), body: mix(from.b, to.b) };
  }

  /** Who has the ball at a given second, if anybody. */
  function holder(sec: number): Holder | null {
    if (ball < 0 || !segments.length) return null;
    const now = locate(sec), over = sec > total, s = segments[over ? segments.length - 1 : now.k];
    return s.carrier >= 0 ? { piece: s.carrier, hands: s.hands, t: over ? 0.5 : now.t } : null;
  }

  /** What a player who moves by himself is up to at a given second. */
  const doing = (i: number, sec: number) => { const c = chasing(i, sec); return c?.intent[Math.min(c.intent.length - 1, Math.max(0, Math.round(sec * HZ)))] ?? ""; };

  // Close to an opponent with the ball, whoever can win it goes for it every couple of seconds.
  // These miss: the drill decides who keeps the ball.
  chases.forEach((c, i) => {
    if (!played || pieces[i].k === "g" || (roles[i] ? !ROLES[roles[i]!].wins : !thinks[i])) return;
    let free = 0.6;
    for (let s = 0.6; s < Math.min(c.end - 0.7, total + 1.5); s += 0.1) {
      const h = holder(s);
      if (!roles[i] && doing(i, s) && !doing(i, s).startsWith("Pressionando")) continue;
      if (s < free || !h || h.hands || team(h.piece) === team(i)) continue;
      const b = roll(s), me = move(i, s);
      if (dist(me, b) > 2.2 * Math.max(1, figure * 0.85) || actions.some((a) => (a.piece === i || a.piece === h.piece) && Math.abs(a.time - s) < 0.75)) continue;
      actions.push({ piece: i, step: locate(s).k, time: s, type: "lunge", dx: b.x - me.x, dy: b.y - me.y, bx: b.x, by: b.y });
      free = s + (roles[i] ? 1.9 : { cauteloso: 3.6, normal: 1.9, agressivo: 1.2 }[(plans?.[team(i) as "a"] ?? BALANCED).tackling]);
    }
  });

  /** Player being marked by i at a given second, or -1. */
  const marking = (i: number, sec: number) => (chasing(i, sec) && roles[i] === "marcar" ? drawn[i].mark ?? -1 : -1);
  /** Is player i moving by himself at that second? */
  const auto = (i: number, sec: number) => !!chasing(i, sec);
  /** Does his role, and not the coach, decide where he is at that step? */
  const bound = (i: number, k: number) => k > 0 && onRole(i, k - 1);

  return { pieces, owners, marking, auto, bound, thinks, doing, roles, actions, ball, team, holder, times, total, pose: (i: number, sec: number): Pose => (i === ball ? roll(sec) : move(i, sec)) };
}
/** Keeps what the intelligence decided, so that later changes to the drill do not move anybody else. */
export function decide(drawn: Piece[], mode: FieldMode, smart: Smart, plans: Plans | null = null): Piece[] {
  if (!smart || stepCount(drawn) < 2) return drawn;
  const { pieces, thinks, roles } = choreograph(drawn, mode, 0, smart, plans);
  return drawn.map((q, i) => (!thinks[i] || roles[i] ? q : { ...q, pts: q.pts.map((p, k) => (!k || p.by || p.x !== q.pts[k - 1].x || p.y !== q.pts[k - 1].y ? (k && !p.by ? { ...p, by: "eu" as const } : p) : { ...pieces[i].pts[k], by: "ia" as const })) }));
}
/** Before players are moved again: whoever has the ball at a step has to be there, or the play would break. */
export const holdPlay = (drawn: Piece[], owners: number[]): Piece[] => drawn.map((q, i) => ({ ...q, pts: q.pts.map((p, k) => (k && owners[k] === i && p.by === "ia" ? { ...p, by: "eu" as const } : p)) }));
/** Forgets what the intelligence decided for some teams: those players stay where the coach left them. */
export const undecide = (drawn: Piece[], teams: string): Piece[] => drawn.map((q) => {
  if (!canHaveTeam(q.k) || !teams.includes(q.team ?? "a")) return q;
  const pts: Pt[] = [];
  q.pts.forEach((p, k) => pts.push(k && p.by === "ia" ? { ...pts[k - 1], cx: null, cy: null, by: null } : p));
  return { ...q, pts };
});
export type Choreography = ReturnType<typeof choreograph>;

export const travels = (q: Piece) => isMoving(q.k) && q.pts.some((p) => p.x !== q.pts[0].x || p.y !== q.pts[0].y);

/** Trail color: dark shirts get a lighter tone so they show on the grass. */
export function trailColor(q: Piece): string {
  if (q.k === "b") return "#ffffff";
  const c = kit(q).color;
  return ({ "#2b2f33": "#dddddd", "#143a8f": "#8fb0ff" } as Record<string, string>)[c] ?? c;
}

/**
 * Changes a piece at one step. Later steps where it had stayed put follow along, so moving it does not
 * make it run back to the old place afterwards.
 */
export function movePoint(q: Piece, step: number, change: Partial<Pt>): Piece {
  const i = Math.min(step, q.pts.length - 1), old = q.pts[i], next = { ...old, ...change }, pts = [...q.pts];
  pts[i] = next;
  for (let k = i + 1; k < pts.length && pts[k].x === old.x && pts[k].y === old.y; k++) pts[k] = { ...pts[k], x: next.x, y: next.y, ...(pts[k].a === old.a && { a: next.a }) };
  return { ...q, pts };
}
export const bearing = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.round(((Math.atan2(b.x - a.x, b.y - a.y) * 180) / Math.PI + 360) % 360);

/** Point halfway along the path that arrives at `step`: the handle that bends it. */
export function bendPoint(q: Piece, step: number) {
  const A = q.pts[step - 1], B = q.pts[step];
  return { x: (A.x + B.x) / 4 + (B.cx ?? (A.x + B.x) / 2) / 2, y: (A.y + B.y) / 4 + (B.cy ?? (A.y + B.y) / 2) / 2 };
}
/** Control point that makes the path pass through m halfway; null (straight) when m is almost on the line. */
export function bendThrough(q: Piece, step: number, m: { x: number; y: number }, snap: number): Pick<Pt, "cx" | "cy"> {
  const A = q.pts[step - 1], B = q.pts[step], len = dist(A, B) || 1;
  if (Math.abs((m.x - A.x) * (B.y - A.y) - (m.y - A.y) * (B.x - A.x)) / len < snap) return { cx: null, cy: null };
  const round = (v: number) => Math.round(v * 10) / 10;
  return { cx: round(2 * m.x - (A.x + B.x) / 2), cy: round(2 * m.y - (A.y + B.y) / 2) };
}

type Spot = { x: number; y: number };
export const wallSize = (q: Piece) => Math.min(6, Math.max(1, q.num ?? 4));
/** Both ends of a wall on the ground. The figures grow with the view, and so does the wall. */
export function wallEnds(q: Piece, mode: FieldMode): [Spot, Spot] {
  const p = q.pts[0], a = (p.a * Math.PI) / 180, half = wallSize(q) * 0.25 * FIGURE[mode];
  return [{ x: p.x - Math.cos(a) * half, y: p.y + Math.sin(a) * half }, { x: p.x + Math.cos(a) * half, y: p.y - Math.sin(a) * half }];
}
/** Does a ball rolling from A to B, bent by the control point c, go through a wall? */
export function hitsWall(A: Spot, c: Spot, B: Spot, pieces: Piece[], mode: FieldMode): boolean {
  return pieces.some((q) => {
    if (q.k !== "w") return false;
    const [e, f] = wallEnds(q, mode), dx = f.x - e.x, dy = f.y - e.y, room = 0.3 * FIGURE[mode];
    for (let i = 1; i < 60; i++) {
      const t = i / 60, m = 1 - t, x = m * m * A.x + 2 * m * t * c.x + t * t * B.x, y = m * m * A.y + 2 * m * t * c.y + t * t * B.y;
      const s = Math.min(1, Math.max(0, ((x - e.x) * dx + (y - e.y) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(x - e.x - dx * s, y - e.y - dy * s) < room) return true;
    }
    return false;
  });
}
/** A bent shot from A to one of the corners: the gentlest bend that goes around the walls, or over them when none does. */
export function bendShot(A: Spot, corners: Spot[], pieces: Piece[], mode: FieldMode): { to: Spot; c: Spot; high: boolean } {
  let best: { to: Spot; c: Spot; v: number } | null = null;
  corners.forEach((to, k) => {
    const len = dist(A, to) || 1, nx = -(to.y - A.y) / len, ny = (to.x - A.x) / len;
    for (const share of [0.1, 0.13, 0.17, 0.21, 0.26]) for (const s of [-1, 1]) {
      const h = len * share * 2 * s, c = { x: (A.x + to.x) / 2 + nx * h, y: (A.y + to.y) / 2 + ny * h };
      const v = share + k * 0.05 + (Math.sign(c.x - (A.x + to.x) / 2) === Math.sign(to.x) ? 0 : 0.03); // comes back in from outside, towards the first corner
      if ((!best || v < best.v) && !hitsWall(A, c, to, pieces, mode)) best = { to, c, v };
    }
  });
  if (best) { const { to, c } = best as { to: Spot; c: Spot }; return { to, c, high: false }; }
  const to = corners[0], len = dist(A, to) || 1, out = (Math.sign(to.x) || 1) * len * 0.2;
  return { to, c: { x: (A.x + to.x) / 2 + out, y: (A.y + to.y) / 2 }, high: true };
}

export const newDrill = (): Drill => ({
  name: "", minutes: 10, goal: "", how: [], tips: [], material: "", field: "area", smart: "ab",
  pieces: [{ k: "g", pts: [pt(0, 2)] }, { k: "b", pts: [pt(0, 8)] }, { k: "t", pts: [pt(2, 9, 180)] }],
});

// --- Examples from the original site, to open and edit.
type P3 = [number, number, number?];
const still = (k: Kind, x: number, y: number, a = 0): Piece => ({ k, pts: [pt(x, y, a)] });
/** Heading follows the path unless `lock`; a third value in a point forces the heading. */
function move(k: Kind, path: P3[], a0 = 0, lock = false): Piece {
  let last = a0;
  return {
    k,
    pts: path.map((p, i) => {
      if (!lock) {
        const nx = path.slice(i + 1).find((q) => q[0] !== p[0] || q[1] !== p[1]);
        if (p[2] != null) last = p[2];
        else if (nx) last = Math.round(((Math.atan2(nx[0] - p[0], nx[1] - p[1]) * 180) / Math.PI + 360) % 360);
      }
      return pt(p[0], p[1], last);
    }),
  };
}

const lineup = (team: "a" | "b", a: number, list: [Kind, number, number, number][]): Piece[] => list.map(([k, x, y, num]) => ({ ...still(k, x, y, a), num, ...(team === "b" && { team }) }));

export const EXAMPLES: Drill[] = [
  {
    name: "Tabela e finalização", minutes: 12, field: "area", material: "6 bolas, 1 gol com goleiro, 1 marcador (colete)",
    goal: "Combinar com o companheiro, passar pelo marcador e finalizar.",
    how: ["O meia conduz e toca para o atacante.", "O atacante devolve de primeira (parede) e já parte para o espaço.", "O meia corre para a bola devolvida, passando pelo marcador, e finaliza."],
    tips: ["Devolva de primeira e na direção da corrida do parceiro.", "Quem passa arranca imediatamente depois do passe."],
    pieces: [
      { ...move("g", [[0, 2], [0, 2], [0, 2.4], [-1, 2.6], [1.5, 2.2]], 0, true), num: 1, team: "b" },
      { ...move("z", [[-4, 17], [-4, 16.5], [-3, 15.5], [-2, 14], [-2, 13]], 0, true), num: 4, team: "b" },
      { ...move("a", [[0, 15, 180], [0, 15, 180], [2, 13], [3, 10], [3, 8]]), num: 9 },
      { ...move("m", [[-8, 19.5], [-8, 19.5], [-5, 15], [-3, 11], [-2, 10]]), num: 10 },
      move("b", [[-8, 18.6], [0, 14.1], [-5, 14.1], [-3, 10.1], [-2.2, -1]]),
    ],
  },
  {
    name: "Saída de bola com a defesa", minutes: 15, field: "meio", material: "6 bolas, coletes para os 2 atacantes",
    goal: "Sair jogando desde o goleiro, escolhendo o passe certo sob pressão.",
    how: ["O goleiro inicia com o pé para o zagueiro da esquerda.", "O zagueiro toca para o volante, que baixa para receber.", "O volante inverte para o zagueiro da direita, que acha o lateral subindo."],
    tips: ["Zagueiros abertos, dando largura e ângulo de passe ao goleiro.", "Peça a bola com o corpo aberto para ver o campo todo."],
    pieces: [
      { ...still("g", 0, 3), num: 1 }, { ...still("z", -9, 10), num: 3 }, { ...still("z", 9, 10), num: 4 },
      { ...move("l", [[-26, 14], [-26, 16], [-26, 20], [-26, 24], [-26, 26]], 0, true), num: 6 },
      { ...move("l", [[26, 14], [26, 14], [26, 16], [26, 20], [26, 26]], 0, true), num: 2 },
      { ...move("v", [[0, 24], [0, 24], [0, 22], [0, 22], [0, 26]], 0, true), num: 5 },
      { ...move("a", [[-4, 38], [-4, 36], [-6, 32], [-2, 31], [3, 31]], 180, true), num: 9, team: "b" },
      { ...move("a", [[5, 38], [5, 36], [2, 32], [4, 30], [8, 29]], 180, true), num: 11, team: "b" },
      move("b", [[0, 4.6], [-9, 11.6], [0, 23.6], [9, 11.6], [26, 27.6]]),
    ],
  },
  {
    name: "Jogada completa", minutes: 10, field: "meio", material: "1 bola, coletes de 2 cores, 1 gol com goleiro",
    goal: "Desarmar, sair em velocidade pela ponta, cruzar e finalizar de cabeça.",
    how: ["O meia acompanha o volante adversário e dá o carrinho na bola.", "Conduz e abre o jogo com passe forte para a ponta.", "O ponta conduz até o fundo e cruza para o atacante cabecear.", "O goleiro defende e repõe com a mão."],
    tips: ["No desarme, chegue pelo lado e mire a bola.", "O atacante só ataca o espaço quando o ponta levanta a cabeça."],
    pieces: [
      { ...move("g", [[0, 1.5], [0, 1.5], [0, 1.5], [0, 1.5], [1.5, 1.5], [1.8, 1.4], [0.2, 1.2], [0, 1.3], [0.6, 4], [0.4, 3.6]], 0, true), num: 1, team: "b" },
      { ...move("v", [[-2, 38], [-5, 34], [-7, 30], [-7.5, 29], [-6, 27], [-4, 25], [-3, 24], [-3, 24], [-4, 25], [-6, 27]], 200), num: 5, team: "b" },
      { ...move("z", [[-4, 13], [-4, 13], [-3, 13], [-1, 13], [2, 11], [3.5, 9.5], [4.5, 8.5], [4, 7.5], [2, 8], [-1, 10]], 0, true), num: 3, team: "b" },
      { ...move("l", [[-20, 14], [-20, 14], [-19, 15], [-17, 15], [-15, 14], [-14, 13], [-14, 13], [-14, 14], [-15, 17], [-15, 21]], 0, true), num: 2, team: "b" },
      { ...move("m", [[1, 31], [0, 26], [-6, 28.6], [-2, 23], [-1, 21], [0, 18], [0, 15], [0, 15], [-2, 17], [-5, 20]], 330), num: 8 },
      { ...move("p", [[22, 34], [22, 33], [22, 31], [23, 26], [24, 21], [28.5, 11.3], [28, 11], [27, 12], [25, 15], [22, 19]], 180), num: 7 },
      { ...move("a", [[4, 28], [3, 27], [3, 25], [2, 21], [1, 16], [1.5, 11.5], [3, 8.8], [3, 8], [3, 9], [2, 12]], 180), num: 9 },
      { ...move("b", [[-2, 37.1], [-5, 33.1], [-7, 29.1], [-2, 22.1], [24, 20.1], [28.5, 10.4], [3, 8.4], [2.3, 0.9], [1, 4.8], [-15, 20.2]]),
        pts: move("b", [[-2, 37.1], [-5, 33.1], [-7, 29.1], [-2, 22.1], [24, 20.1], [28.5, 10.4], [3, 8.4], [2.3, 0.9], [1, 4.8], [-15, 20.2]]).pts.map((p, i) => (i === 6 ? { ...p, high: true } : p)) },
    ],
  },
  {
    name: "Jogo inteligente 11 x 11", minutes: 15, field: "campo", smart: "ab", material: "1 bola, coletes de 2 cores, 2 gols com goleiros",
    goal: "Ver os dois times lendo o jogo: apoio, infiltração, cobertura, bloco e pressão depois da perda.",
    how: ["O 4-3-3 sai jogando pelo meio e acelera pela direita.", "O ponta cruza e o centroavante cabeceia.", "O goleiro repõe rápido e o 4-4-2 sai para o contra-ataque."],
    tips: ["Quem não está na jogada mantém o equilíbrio atrás.", "Perdeu a bola: os dois mais próximos pressionam, os outros recompõem."],
    pieces: [
      ...lineup("a", 180, [["g", 0, 102, 1], ["l", -25, 80, 6], ["z", -8, 85, 3], ["z", 8, 85, 4], ["l", 25, 80, 2], ["v", 0, 72, 5], ["m", -11, 63, 8]]),
      { ...move("m", [[11, 63, 180], [11, 63], [11, 63], [12.6, 54.5]]), num: 10 }, ...lineup("a", 180, [["p", -26, 50, 11], ["a", 0, 46, 9]]),
      { ...move("p", [[26, 50, 180], [26, 50], [26, 50], [26, 50], [26, 50], [32.2, 20.5]]), num: 7 },
      ...lineup("b", 0, [["g", 0, 3, 1], ["l", -22, 27, 2], ["z", -7, 24, 3], ["z", 7, 24, 4], ["l", 22, 27, 6], ["p", -22, 42, 7]]),
      { ...move("v", [...Array.from({ length: 10 }, (): P3 => [-7, 40]), [-11.6, 15.8]]), num: 5, team: "b" }, ...lineup("b", 0, [["m", 7, 40, 8], ["p", 22, 42, 11], ["a", -6, 57, 9], ["a", 6, 59, 10]]),
      { k: "b", pts: ([[8, 84.2], [2.9, 75.5], [10.8, 62.2], [12.8, 53.7], [30.3, 34.4], [32.3, 19.7], [-4.3, 13.2], [-2.2, 1.6], [-23.1, 7.4], [-12.6, 2.3], [-11.5, 16.6]] as P3[]).map(([x, y], i) => ({ ...pt(x, y), high: i === 6 })) },
    ],
  },
];
/** Every moving piece needs one point per step; still players from the examples get them here. */
export function normalize<T extends Drill>(d: T): T {
  const n = stepCount(d.pieces);
  return {
    ...d,
    pieces: d.pieces.map((q) => {
      if (!isMoving(q.k) || q.pts.length === n) return q;
      const last = q.pts[q.pts.length - 1];
      return { ...q, pts: [...q.pts, ...Array.from({ length: n - q.pts.length }, () => pt(last.x, last.y, last.a))] };
    }),
  };
}
