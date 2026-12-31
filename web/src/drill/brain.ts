// Collective movement: how a team without orders spreads, supports, presses and covers.
// `think` looks at the whole team a few times a second and leaves in each player's `mind` where to go,
// how fast and why. `steer` moves the players who were given one of the roles that need this reading.
// Nothing here is random: the same drill always plays the same way.
import { clamp, desire, freedom, gap, onLine, ring, towards, type P, type Role, type World } from "./tactics";

const WALK = 1.9, JOG = 4, RUN = 6, SPRINT = 99; // meters per second he bothers to use
type Aim = P & { pace: number; intent: string };
const aim = (p: P, pace: number, intent: string): Aim => ({ x: p.x, y: p.y, pace, intent });

/** A team's view of the pitch: depths are meters from the goal it attacks (`far`) or protects (`deep`). */
function sight(team: string, w: World) {
  const G = w.defends(team), back = G > 52.5 ? -1 : 1, own = { x: 0, y: G }, goal = { x: 0, y: 105 - G };
  const rivals = w.all.filter((o) => o.team !== team && o.team !== "coach"), field = rivals.filter((o) => o.k !== "g");
  const ball = w.flying ?? w.ball ?? { x: 0, y: 52.5 };
  const deep = (p: P) => (p.y - G) * back, far = (p: P) => 105 - deep(p), level = (d: number) => G + back * d;
  // Offside: nobody waits beyond the second last opponent and the ball. Needs two opponents to exist.
  const last = rivals.map(far).sort((a, b) => a - b)[1];
  const line = last == null ? 0 : Math.min(last, far(w.ball ?? ball), 52.5);
  const fit = (p: P): P => ({ x: clamp(p.x, -w.wide, w.wide), y: clamp(p.y, 2, w.deep) });
  const onside = (p: P): P => (far(p) < line + 0.6 && !w.flying ? { x: p.x, y: level(105 - line - 0.6) } : p);
  return { own, goal, rivals, field, ball, back, deep, far, level, line, fit, onside, ours: w.side === team, plan: w.plan(team) };
}
type Sight = ReturnType<typeof sight>;

/** His place in the team block: where he started, carried along by the ball and by who has it. */
function anchor(i: number, w: World, s: Sight): P {
  const me = w.all[i], from = w.start?.ball ?? s.ball, began = w.start ? w.start.side === me.team : s.ours;
  const change = began === s.ours ? 0 : s.ours ? 1 : -1; // the team turned from defending to attacking, or the reverse
  const { plan } = s, wide = me.k === "p" || me.k === "l";
  const push = { g: 0, z: 5, l: 11, v: 6, m: 9, p: 11, a: 8 }[me.k as "z"] ?? 5;
  const open = !s.ours ? 1 : { estreito: 0.76, normal: 1, aberto: 1.2 }[plan.width] * (plan.style === "pontas" && wide ? 1.15 : plan.style === "meio" && me.k === "p" ? 0.68 : 1);
  const x = me.home.x * (change < 0 ? 0.78 : change > 0 ? 1.12 : 1) * open + (s.ball.x - from.x) * (s.ours ? 0.18 : 0.32);
  const d = s.deep(me.home) + (s.deep(s.ball) - s.deep(from)) * 0.68 + change * push + plan.mentality * (me.k === "z" ? 2 : 3.5) + (s.ours && me.k === "l" ? { ficam: -9, equilibrio: 0, sobem: 9 }[plan.backs] : 0) + (s.ours ? 0 : { area: -5, meio: 0, alta: 7 }[plan.press]);
  return s.fit({ x, y: s.level(clamp(d, 5, me.k === "z" ? 62 : 96)) });
}

/** Distance from the nearest opponent to the path of a pass between a and b. */
const lane = (a: P, b: P, rivals: P[]) => rivals.reduce((m, r) => Math.min(m, gap(r, onLine(r, a, b, 0.12, 0.92))), 6);
/** Small steady disturbance, larger for players who read the game worse. */
const doubt = (i: number, k: number, w: World, read: number) => {
  const v = Math.sin(i * 12.9898 + k * 78.233 + Math.floor(w.sec / 2) * 37.719) * 43758.5453;
  return (v - Math.floor(v) - 0.5) * (100 - read) * 0.06;
};

type Taste = { shape: number; /** worth of each meter gained */ gain: number; /** ideal distance from the ball, or 0 */ near: number; taken: P[]; apart: number };
/** The best of some places to receive the ball: room, an open lane, not on top of a team mate, not offside. */
function best(i: number, spots: P[], w: World, s: Sight, home: P, t: Taste): P {
  const me = w.all[i], now = me.mind.want;
  let top = -Infinity, pick: P = me;
  [...spots, ...(now ? [now] : []), { x: me.x, y: me.y }].forEach((raw, k) => {
    const p = s.fit(s.onside(raw));
    let v = Math.min(9, freedom(p, s.field)) + Math.min(t.near ? 6 : 2.5, lane(s.ball, p, s.field)) * 1.1 - gap(p, home) * (1 + gap(p, home) / 10) * t.shape - gap(p, me) * 0.12 + (s.far(home) - s.far(p)) * t.gain;
    if (t.near) v -= Math.abs(gap(p, s.ball) - t.near) * (s.plan.passing === "misto" ? 0.9 : 1.8);
    for (const q of t.taken) { const d = gap(p, q); if (d < t.apart) v -= (t.apart - d) * 1.6; }
    if (now && raw === now) v += 1.6; // changing one's mind has a price
    v += doubt(i, k, w, me.skill.ata);
    if (v > top) { top = v; pick = p; }
  });
  return pick;
}
const pull = (o: P & { vx: number; vy: number }, s: Sight) => -o.vy * s.back; // speed towards the goal protected
const goalSide = (o: P, own: P, m: number) => towards(o, own, Math.min(m, gap(o, own) * 0.8));

/** Depth of the defensive line: common to everybody who is in it. */
function lineDepth(team: string, w: World, s: Sight): number {
  const backs = w.all.map((_, j) => j).filter((j) => w.all[j].team === team && (w.all[j].k === "z" || w.all[j].k === "l"));
  const usual = backs.length ? backs.reduce((m, j) => m + s.deep(anchor(j, w, s)), 0) / backs.length : 16, wish = clamp(s.deep(s.ball) - 11, 5, 42), { line, trap } = s.plan;
  let d = Math.max(5, Math.min((usual + wish) / 2 + { baixa: -7, normal: 0, alta: 8 }[line], Math.max(5, s.deep(s.ball) - 3)));
  if (trap && !w.flying && s.deep(s.ball) > 24) return d; // holds: whoever goes past it is offside
  for (const r of s.field) { const at = s.deep(r); if (at > d - 6 && at < d + 0.7) d = Math.max(5, at - 0.7); } // drops with whoever tries to get behind, all together
  return d;
}

function defend(team: string, ids: number[], w: World, s: Sight, put: (i: number, a: Aim) => void) {
  const { own, deep, level } = s, foe = w.owner >= 0 && w.all[w.owner].team !== team ? w.all[w.owner] : null, threat: P = foe ?? s.ball;
  const left = new Set(ids), lost = w.sec - w.since, depth = deep(threat), size = w.body, mates = w.all.filter((o) => o.team === team && o.k !== "g");
  const take = (cost: (i: number) => number, limit: number) => {
    let who = -1, least = limit;
    for (const i of left) { const c = cost(i); if (c < least) { least = c; who = i; } }
    if (who >= 0) left.delete(who);
    return who;
  };
  // More of them than of us between the ball and the goal: hold them up instead of diving in.
  const short = s.field.filter((r) => deep(r) < depth + 4 && gap(r, threat) < 26).length > mates.filter((o) => deep(o) < depth && gap(o, threat) < 26).length;

  // 1. The nearest one closes the ball down; right after losing it, a second one helps.
  const ordered = mates.some((o) => !o.smart && gap(o, threat) < 3.5 * size); // somebody with a role or a drawn run is already there
  const { press: where, tackling, marking } = s.plan, reach = where === "alta" ? 38 : where === "area" ? (depth < 38 ? 24 : 0) : depth < 35 ? 26 : lost < 5 ? 22 : 17;
  const chase = (i: number) => {
    const me = w.all[i];
    return gap(me, threat) + (deep(me) > depth + 1 ? 6 : 0) + (me.k === "z" ? 3 : 0) + (me.k === "a" && depth < 50 ? 4 : 0) - (me.mind.intent.startsWith("Pressionando") ? 2.5 : 0);
  };
  const press = ordered ? -1 : take(chase, reach);
  if (press >= 0) {
    const d = gap(w.all[press], threat), off = Math.max((short ? 2.6 : { cauteloso: 2.5, normal: 1.6, agressivo: 1.25 }[tackling]) * size, Math.min(6, d * 0.32));
    put(press, aim(goalSide(threat, own, off), d > 8 ? SPRINT : RUN, "Pressionando por aproximação"));
  }
  const second = where === "alta" ? take(chase, 20) : where === "meio" && lost < 4 && w.start && w.since > 0 ? take(chase, 13) : -1;
  if (second >= 0) {
    const out = s.field.filter((r) => r !== foe).sort((a, b) => gap(a, threat) - gap(b, threat))[0];
    put(second, aim(where === "alta" && lost >= 4 ? towards(threat, out ?? own, 3 * size) : out ? onLine(w.all[second], threat, out, 0.25, 0.5) : goalSide(threat, own, 4 * size), SPRINT, lost < 4 ? "Pressionando depois da perda" : "Pressionando em dupla"));
  }
  // 2. The next one covers him, ready for when he is beaten.
  if (left.size > 1 && (press >= 0 || ordered)) {
    const spot = goalSide(threat, own, (short ? 7.5 : 5.5) * size), i = take((j) => gap(w.all[j], spot) + (w.all[j].k === "a" ? 8 : 0) - (w.all[j].mind.intent === "Na cobertura" ? 2 : 0), 16);
    if (i >= 0) put(i, aim(spot, gap(w.all[i], spot) > 6 ? SPRINT : RUN, "Na cobertura"));
  }
  // 3. The others pick up whoever is dangerous near them, the closest to the goal first.
  const L = lineDepth(team, w, s), inLine = (i: number) => w.all[i].k === "z" || w.all[i].k === "l";
  /** His place in the block, always ahead of the line he protects. */
  const place = (i: number) => { const p = anchor(i, w, s), ahead = { v: 6, m: 8, p: 9, a: 18 }[w.all[i].k as "v"] ?? 0; return ahead && deep(p) < L + ahead ? { x: p.x, y: level(L + ahead) } : p; };
  const held = new Set(w.all.flatMap((o) => (o.team === team && !o.smart && o.mind.lock >= 0 ? [o.mind.lock] : [])));
  for (const r of s.field.filter((o) => o !== foe && !held.has(w.all.indexOf(o)) && (marking === "individual" || deep(o) < L + 14)).sort((a, b) => deep(a) - deep(b))) {
    const runs = pull(r, s) > 3.2 && deep(r) < L + 6, close = marking === "individual" || deep(r) < 20;
    const i = take((j) => gap(w.all[j], r) + (inLine(j) === deep(r) < L + 7 ? 0 : 5) - (w.all[j].mind.lock === w.all.indexOf(r) ? 3 : 0), marking === "individual" ? 32 : runs ? 16 : 13);
    if (i < 0) continue;
    const home = place(i);
    if (runs || close) put(i, aim(goalSide(r, own, 1.7 * size), runs ? SPRINT : RUN, runs ? "Acompanhando a infiltração" : deep(r) < 20 ? "Marcando perto da área" : "Marcação individual"));
    else if (inLine(i)) put(i, aim({ x: home.x * 0.45 + r.x * 0.55, y: level(L) }, JOG, "Na linha defensiva"));
    else put(i, aim(onLine(home, threat, r, 0.45, 0.8), JOG, "Fechando linha de passe"));
    w.all[i].mind.lock = w.all.indexOf(r);
  }
  // 4. The rest goes back to the block: the line together, each one in his own strip.
  for (const i of left) {
    const me = w.all[i], home = place(i), p = inLine(i) ? { x: home.x, y: level(L) } : home, late = deep(me) - deep(p);
    me.mind.lock = -1;
    put(i, aim(p, late > 8 && me.k !== "a" ? (me.skill.mar > 55 ? SPRINT : RUN) : gap(me, p) > 5 ? JOG : WALK, late > 5 ? "Recompondo a defesa" : inLine(i) ? "Na linha defensiva" : "Fechando espaços"));
  }
}

/** Where a run behind the defence goes through: the widest gap of the line near him. */
function gapInLine(me: P, w: World, s: Sight): number | null {
  const wall = s.field.filter((r) => s.far(r) < s.line + 6).map((r) => r.x).sort((a, b) => a - b), edges = [-w.wide, ...wall, w.wide];
  let top = -Infinity, x: number | null = null;
  for (let k = 1; k < edges.length; k++) {
    const wide = edges[k] - edges[k - 1], v0 = Math.min(14, wide); // outside the line: just past its last man
    const mid = k === 1 && wall.length ? Math.max(edges[1] - 5, -w.wide) : k === edges.length - 1 && wall.length ? Math.min(edges[k - 1] + 5, w.wide) : (edges[k] + edges[k - 1]) / 2;
    const v = v0 - Math.abs(mid - me.x) * 0.45 - Math.abs(mid) * 0.3;
    if (wide > 5 && v > top) { top = v; x = mid; }
  }
  return x;
}

function attack(team: string, ids: number[], w: World, s: Sight, put: (i: number, a: Aim) => void) {
  const { ball, far, level, onside, plan } = s, lead = w.flying ? w.receiver : w.owner, left = new Set(ids);
  const mates = w.all.map((_, j) => j).filter((j) => w.all[j].team === team && w.all[j].k !== "g"), taken: P[] = [ball];
  for (const j of mates) if (!left.has(j) && j !== lead) taken.push(w.all[j].smart ? w.all[j].mind.want ?? w.all[j] : w.all[j]);
  const breaks = plan.counter && w.since > 0 && w.sec - w.since < 6, quick = { lento: 0.72, normal: 1, rapido: 1.3 }[plan.tempo]; // breaks: just won it, everybody forward
  const give = (i: number, a: Aim) => { left.delete(i); taken.push(a); put(i, a.pace < SPRINT ? { ...a, pace: a.pace * quick } : a); };
  const apart = w.wide > 30 ? 9 : 6, at = (d: number) => level(105 - d), kind = (i: number) => w.all[i].k;
  const near = (list: number[], p: P) => list.reduce((m, j) => (m < 0 || gap(w.all[j], p) < gap(w.all[m], p) ? j : m), -1);
  const D = far(ball), crowd = s.field.filter((r) => gap(r, ball) < 5.5).length;
  const ahead = mates.filter((j) => j !== lead && far(w.all[j]) < D - 3), open = ahead.some((j) => freedom(w.all[j], s.field) > 3 && lane(ball, w.all[j], s.field) > 1.5);
  const stuck = crowd > 0 && !open && s.field.length > 0; // nothing on: come back and start again
  const extra = mates.filter((j) => far(w.all[j]) < D + 6).length > s.field.filter((r) => far(r) < D).length && s.field.length > 0;

  // 1. Somebody went up: the nearest holding player takes over his strip, so a counter-attack finds it closed.
  for (const j of mates) {
    if (kind(j) !== "z" && kind(j) !== "l") continue;
    const hole = anchor(j, w, s);
    if (far(hole) - far(w.all[j]) < 9 || far(hole) < D - 4) continue;
    const i = near([...left].filter((c) => c !== j && (kind(c) === "v" || kind(c) === "z")), hole);
    if (i >= 0 && gap(w.all[i], hole) < 32) give(i, aim({ x: hole.x * 0.8, y: hole.y }, RUN, "Cobrindo quem subiu"));
  }
  // 2. Just passed: keeps going to get it back further on.
  const p = w.passer;
  if (left.has(p) && w.sec - w.passedAt < 2.6 && kind(p) !== "z" && !stuck) {
    const me = w.all[p], go = [-7, -3, 3, 7].map((x) => ({ x: me.x + x, y: me.y - (me.y - at(Math.max(6, far(me) - 11))) }));
    give(p, aim(best(p, go, w, s, me, { shape: 0, gain: 0.25, near: 0, taken, apart }), SPRINT, "Passou e se movimentou"));
  }
  // 3. Ball near the end: the attackers fill the box, each one a different part of it.
  const front = () => [...left].filter((i) => kind(i) === "a" || kind(i) === "p" || kind(i) === "m");
  const box = D < 32 && (D < 21 || Math.abs(ball.x) > 11);
  if (box) {
    const side = Math.sign(ball.x) || 1, wide = Math.abs(ball.x) > 11;
    const zones: P[] = [{ x: side * 3.5, y: at(6) }, { x: -side * 5.5, y: at(8) }, { x: 0, y: at(11.5) }, { x: -side * 11, y: at(14) }];
    const count = Math.max(1, Math.min(4, (wide ? 4 : 2) + Math.sign(plan.mentality), Math.max(1, front().length - 1)));
    for (const z of zones.slice(0, count)) {
      const i = near(front().filter((j) => far(w.all[j]) < 42), z);
      if (i >= 0) give(i, aim(onside(z), SPRINT, "Atacando a área"));
    }
  }
  // 4. One run behind the defence at a time; the others see it and use what it opens.
  const direct = plan.style === "longa" || breaks;
  if (!box && !stuck && s.line > (direct ? 9 : 13) && crowd < (direct ? 3 : 2)) for (let runs = direct ? 2 : 1; runs > 0; runs--) {
    const can = front().filter((i) => far(w.all[i]) < s.line + (direct ? 26 : 13) && far(w.all[i]) < D + 2);
    const running = can.find((i) => w.all[i].mind.intent === "Infiltrando" && w.sec - w.all[i].mind.from < 4.5);
    const i = running ?? can.filter((j) => w.sec - w.all[j].mind.from > 8).sort((a, b) => far(w.all[a]) - w.all[a].skill.ata * 0.05 - far(w.all[b]) + w.all[b].skill.ata * 0.05)[0];
    const x = i == null ? null : gapInLine(w.all[i], w, s);
    if (i != null && x != null) {
      const me = w.all[i];
      if (running == null) me.mind.from = w.sec;
      const go = w.flying && far(w.flying) < s.line + 4; // the pass left: now he can go
      give(i, aim(go ? { x, y: at(Math.max(6, s.line - 10)) } : onside({ x, y: at(s.line + 0.7) }), go || far(me) > s.line + 4 ? SPRINT : RUN, "Infiltrando"));
    }
  }
  // 5. The nearest ones offer a short pass; one more when the ball is under pressure.
  if (lead >= 0 || w.flying) for (let n = Math.min((crowd > 1 || stuck ? 3 : 2) + { curto: 1, misto: 0, longo: -1 }[plan.passing], Math.max(1, Math.floor((left.size + 1) / 3))); n > 0; n--) {
    const pool = [...left].filter((i) => kind(i) !== "z" || left.size < 4 || D > 75);
    const i = pool.reduce((m, j) => { const c = (q: number) => gap(w.all[q], ball) + (kind(q) === "p" || kind(q) === "l" ? 6 : kind(q) === "a" ? 3 : 0) - (w.all[q].mind.intent === "Oferecendo passe curto" ? 3 : 0); return m < 0 || c(j) < c(m) ? j : m; }, -1);
    if (i < 0 || gap(w.all[i], ball) + (kind(i) === "p" || kind(i) === "l" ? 6 : 0) > 24) break; // a wide player far from the ball keeps the width
    const r = { curto: 7.5, misto: crowd > 1 ? 8 : 10.5, longo: 15 }[plan.passing];
    give(i, aim(best(i, ring(ball, r), w, s, anchor(i, w, s), { shape: plan.passing === "misto" ? 0.22 : 0.08, gain: stuck ? -0.1 : 0.12, near: r, taken, apart }), gap(w.all[i], ball) > 14 ? RUN : 4.8, "Oferecendo passe curto"));
  }
  // 6. The others spread out: far ones look for room to receive a long ball, the last ones keep the balance.
  for (const i of [...left].sort((a, b) => gap(w.all[a], ball) - gap(w.all[b], ball))) {
    const home = anchor(i, w, s), hold = kind(i) === "z";
    if (hold) { // stays goal side of the ball and of at least one opponent
      const d = Math.max(far(home), D + 6 - plan.mentality * 3);
      give(i, aim(s.fit({ x: home.x, y: at(Math.min(98, d)) }), gap(w.all[i], home) > 9 ? RUN : JOG, "Mantendo o equilíbrio atrás"));
      continue;
    }
    const gain = stuck ? 0 : breaks ? 0.7 : ((extra ? 0.3 : 0.16) + plan.mentality * 0.05) * (kind(i) === "v" ? 0.3 : 1), wing = kind(i) === "p" || kind(i) === "l";
    const spots = [home, ...ring(home, 4.5), ...ring(home, 9), ...(wing ? [{ x: Math.sign(home.x || 1) * w.wide, y: home.y }] : [])];
    const to = best(i, spots, w, s, home, { shape: kind(i) === "v" ? 0.5 : 0.3, gain, near: 0, taken, apart }), d = gap(w.all[i], to);
    give(i, aim(to, breaks && kind(i) !== "v" && kind(i) !== "l" ? SPRINT : d > 9 ? RUN : d > 3.5 ? JOG : WALK, stuck ? "Reorganizando a jogada" : breaks ? "Saindo em contra-ataque" : extra && d > 5 && far(to) < far(w.all[i]) ? "Aproveitando a superioridade" : "Procurando espaço"));
  }
}

function keeper(i: number, w: World, s: Sight): Aim {
  const me = w.all[i], near = me.home.y > 52.5 ? 105 : 0, guards = Math.abs(near - s.own.y) < 1;
  if (guards && s.ours) return aim(desire("sair", i, -1, w), JOG, "Dando opção atrás");
  if (guards && w.flying && w.receiver < 0) return aim(desire("sair", i, -1, w), SPRINT, "Saindo do gol"); // nobody will get there: his ball
  return aim(desire("defender", i, -1, w), RUN, "Fechando o ângulo");
}

/** Updates the minds of the players of one team who have no orders. */
export function think(team: string, w: World) {
  const s = sight(team, w), ids = w.all.map((_, i) => i).filter((i) => w.all[i].smart && w.all[i].team === team && i !== w.owner && i !== w.receiver);
  const put = (i: number, a: Aim) => {
    const m = w.all[i].mind;
    if (w.sec < m.next && m.want) return; // still acting on what he saw before
    const read = s.ours ? w.all[i].skill.ata : w.all[i].skill.mar;
    m.want = { x: a.x, y: a.y }; m.pace = a.pace; m.intent = a.intent;
    // Going after somebody is updated all the time; choosing a place in attack holds for a while.
    m.next = w.sec + (s.ours && a.intent !== "Infiltrando" ? 0.5 : 0) + (100 - read) * 0.006;
  };
  const field = ids.filter((i) => w.all[i].k !== "g");
  ids.filter((i) => w.all[i].k === "g").forEach((i) => put(i, keeper(i, w, s)));
  if (w.dead || !w.side || !w.ball) field.forEach((i) => put(i, aim(w.all[i], WALK, "Esperando")));
  else if (s.ours) attack(team, field, w, s, put);
  else defend(team, field, w, s, put);
}

const ATTACKING = new Set<Role>(["desmarcar", "aproximar", "infiltrar", "diagonal", "trocar", "tabelar", "area", "organizar", "abrir"]);
/** Where a player with a role wants to be. Roles not listed here are the simple ones of tactics.ts. */
export function steer(role: Role, i: number, man: number, w: World): P & { pace?: number } {
  const me = w.all[i], m = me.mind, s = sight(me.team, w), { own, ball, far, deep, level } = s, at = (d: number) => level(105 - d);
  const home = anchor(i, w, s), foe = w.owner >= 0 && w.all[w.owner].team !== me.team ? w.all[w.owner] : null;
  const mates = w.all.map((_, j) => j).filter((j) => j !== i && w.all[j].team === me.team && w.all[j].k !== "g"), taken: P[] = mates.map((j) => w.all[j]);
  const hold = (pick: () => P, sec = 0.7): P => { if (!m.want || w.sec >= m.next) { m.want = pick(); m.next = w.sec + sec + (100 - me.skill.ata) * 0.006; } return m.want; };
  const free = (spots: P[], near = 0, gain = 0.15) => best(i, spots, w, s, home, { shape: 0.1, gain, near, taken, apart: 6 });
  const rivalNear = (ok = (_: P) => true) => s.field.filter((r) => r !== foe && ok(r)).sort((a, b) => gap(a, me) - gap(b, me))[0];

  switch (role) {
    case "segurar": return me.home;
    case "desmarcar": return s.ours ? hold(() => free([...ring(me, 8), ...ring(home, 5), ...ring(home, 11)])) : home;
    case "infiltrar": {
      if (!s.ours) return home;
      const go = (w.flying && far(w.flying) < s.line + 6) || far(ball) < s.line + 1, x = gapInLine(me, w, s) ?? clamp(me.home.x * 0.45, -9, 9);
      return go ? { x: clamp(x, -11, 11), y: at(8) } : s.onside({ x, y: at(Math.max(8, s.line + 0.7)) });
    }
    case "diagonal": {
      if (!s.ours) return home;
      if (m.lock < 0) { m.lock = 0; m.want = null; }
      if (!m.want || gap(me, m.want) < 1.8 || w.sec > m.next) { // in, out, in again: a new angle every time
        const inward = -(Math.sign(me.x) || 1), x = clamp(me.x + (m.lock % 2 ? -inward : inward) * 11, -w.wide, w.wide);
        m.want = s.fit(s.onside({ x, y: at(Math.max(7, far(me) - (far(me) < s.line + 4 ? -5 : 9))) }));
        m.lock++; m.next = w.sec + 3;
      }
      return m.want;
    }
    case "trocar": {
      if (m.lock < 0 || w.all[m.lock].team !== me.team) m.lock = mates.sort((a, b) => gap(w.all[a].home, me.home) - gap(w.all[b].home, me.home))[0] ?? -1;
      return s.ours && m.lock >= 0 && (w.sec % 11) < 7 ? s.onside(anchor(m.lock, w, s)) : home;
    }
    case "tabelar": {
      if (!s.ours) return home;
      if (w.passer === i && w.sec - w.passedAt < 4) return hold(() => free([-8, -4, 0, 4, 8].map((x) => ({ x: me.x + x, y: at(Math.max(6, far(me) - 10)) })), 0, 0.5), 0.4);
      return hold(() => free(ring(ball, 10), 10));
    }
    case "acompanhar": {
      if (m.lock < 0) m.lock = s.field.length ? w.all.indexOf(s.field.reduce((a, b) => (gap(b, me) < gap(a, me) ? b : a))) : -1;
      return m.lock >= 0 ? goalSide(w.all[m.lock], own, 2 * w.body) : home;
    }
    case "fechar_espacos": {
      if (s.ours) return home;
      return hold(() => [home, ...ring(home, 5), ...ring(home, 9)].map(s.fit).filter((p) => deep(p) < deep(ball) - 1).reduce<{ p: P; v: number }>((top, p) => {
        const danger = gap(p, onLine(p, ball, own)) * 0.35 + gap(p, own) * 0.08, v = Math.min(12, freedom(p, taken)) - danger - gap(p, home) * 0.25;
        return v > top.v ? { p, v } : top;
      }, { p: home, v: -Infinity }).p, 0.4);
    }
    case "bloco": return { x: home.x, y: level(lineDepth(me.team, w, s)) };
    case "cobertura": {
      if (s.ours) return home;
      const past = mates.filter((j) => deep(w.all[j]) > deep(ball) + 0.5 && gap(w.all[j], ball) < 14 && w.all[j].k !== "a");
      return goalSide(ball, own, (past.length ? 3 : 7) * w.body); // a mate was beaten: step up to the ball he let through
    }
    case "cercar": {
      if (!foe || gap(foe, me.home) > 24) { m.from = w.sec; return home; }
      return { ...goalSide(foe, own, Math.max(1.6 * w.body, 6.5 - (w.sec - m.from) * 1.1)), pace: gap(me, foe) > 9 ? SPRINT : RUN };
    }
    case "seguir_infiltracao": {
      const old = m.lock >= 0 ? w.all[m.lock] : null;
      if (!old || deep(old) > deep(me) + 9) { const r = rivalNear((p) => pull(p as never, s) > 2.8 && gap(p, me) < 20 && deep(p) < deep(ball) + 14); m.lock = r ? w.all.indexOf(r) : -1; }
      return m.lock >= 0 ? goalSide(w.all[m.lock], own, 1.6 * w.body) : home;
    }
    default: {
      const p = desire(role, i, man, w);
      return ATTACKING.has(role) && s.ours ? s.onside(p) : p;
    }
  }
}
