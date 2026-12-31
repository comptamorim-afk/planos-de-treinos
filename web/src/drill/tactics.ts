// Tactical roles: what each position can be told to do. Off the ball, a role steers the player by
// itself (see `desire`, called by the simulation in model.ts). On the ball, a play writes the next
// step of the drill (see DrillEditor), so the coach can still edit it.
import type { Kind } from "./model";
import type { Tactics } from "./plans";

export type Role =
  | "marcar" | "antecipar" | "cobrir" | "pressionar" | "linha" | "apoiar" | "sobrepor" | "fechar" | "proteger" | "interceptar" | "cobrir_lateral"
  | "organizar" | "infiltrar" | "aproximar" | "pressionar_saida" | "amplitude" | "profundidade" | "pressionar_lateral" | "area" | "pressionar_zagueiros" | "abrir"
  | "sair" | "defender" | "orientar"
  // steered by brain.ts
  | "segurar" | "desmarcar" | "diagonal" | "trocar" | "tabelar"
  | "acompanhar" | "fechar_espacos" | "bloco" | "cobertura" | "cercar" | "seguir_infiltracao";
export type Play = "cruzar" | "distribuir" | "criar" | "cortar" | "finalizar" | "pivo" | "repor";

type RoleInfo = { name: string; text: string; /** can win the ball */ wins?: boolean; /** needs an opponent picked by the coach */ picks?: boolean };
export const ROLES: Record<Role, RoleInfo> = {
  marcar: { name: "Marcar", text: "Acompanha o adversário escolhido e tenta o desarme quando ele tem a bola.", wins: true, picks: true },
  antecipar: { name: "Antecipar", text: "Fica na frente do atacante mais próximo e ataca o passe antes que chegue nele.", wins: true },
  cobrir: { name: "Cobrir", text: "Recua para proteger as costas do defensor que saiu na bola." },
  pressionar: { name: "Pressionar", text: "Avança em quem está com a bola para travar a jogada.", wins: true },
  linha: { name: "Linha defensiva", text: "Mantém a linha com os outros defensores e desliza conforme a bola." },
  apoiar: { name: "Apoiar", text: "Avança pelo corredor para dar opção de passe." },
  sobrepor: { name: "Sobrepor", text: "Passa por fora de quem conduz a bola para receber na frente." },
  fechar: { name: "Fechar", text: "Aproxima-se dos zagueiros e protege o meio." },
  proteger: { name: "Proteger a defesa", text: "Fica à frente dos zagueiros, entre a bola e o gol." },
  interceptar: { name: "Interceptar", text: "Fecha a linha de passe mais próxima e ataca a bola.", wins: true },
  cobrir_lateral: { name: "Cobrir lateral", text: "Ocupa o espaço do lateral quando ele sobe." },
  organizar: { name: "Organizar", text: "Procura o espaço mais livre perto da bola para receber." },
  infiltrar: { name: "Infiltrar", text: "Espera na linha da defesa e entra na área pelas costas dela quando o passe sai ou a bola chega à frente." },
  aproximar: { name: "Aproximar", text: "Chega perto de quem tem a bola para dar opção de passe curto." },
  pressionar_saida: { name: "Pressionar saída", text: "Pressiona goleiro, zagueiros, laterais e volantes na construção.", wins: true },
  amplitude: { name: "Amplitude", text: "Fica aberto perto da linha lateral para abrir a defesa." },
  profundidade: { name: "Atacar profundidade", text: "Corre nas costas dos defensores para receber o lançamento." },
  pressionar_lateral: { name: "Pressionar lateral", text: "Persegue o lateral adversário quando ele tem a bola.", wins: true },
  area: { name: "Buscar a área", text: "Procura o espaço livre dentro da área para finalizar." },
  pressionar_zagueiros: { name: "Pressionar zagueiros", text: "Persegue o zagueiro ou goleiro que está com a bola.", wins: true },
  abrir: { name: "Abrir espaços", text: "Afasta-se para o lado, alarga o ataque e arrasta a marcação." },
  sair: { name: "Sair do gol", text: "Joga adiantado e sai nas bolas lançadas nas costas da defesa.", wins: true },
  defender: { name: "Defender", text: "Acompanha a bola fechando o ângulo do chute." },
  orientar: { name: "Orientar defesa", text: "Fecha o ângulo e alinha os zagueiros e laterais que estão sem função." },
  segurar: { name: "Ficar parado", text: "Não sai do lugar, mesmo com o movimento inteligente ligado." },
  desmarcar: { name: "Desmarcar", text: "Procura um espaço livre com linha de passe e corre para receber." },
  diagonal: { name: "Movimentação diagonal", text: "Corre em diagonal, por dentro e por fora, para escapar da marcação." },
  trocar: { name: "Trocar de posição", text: "Ocupa por alguns segundos o lugar do companheiro mais próximo e depois volta." },
  tabelar: { name: "Passar e movimentar", text: "Depois de passar, continua a corrida para receber mais à frente." },
  acompanhar: { name: "Acompanhar movimentação", text: "Segue o adversário mais próximo, mesmo quando ele sai da posição." },
  fechar_espacos: { name: "Fechar espaços", text: "Ocupa a região livre mais perigosa entre a bola e o gol." },
  bloco: { name: "Recuar em bloco", text: "Sobe e desce junto com a linha defensiva." },
  cobertura: { name: "Cobertura dinâmica", text: "Quando um companheiro é ultrapassado, ocupa o espaço que ele deixou." },
  cercar: { name: "Pressionar por aproximação", text: "Fecha o espaço de quem tem a bola aos poucos, sem dar o bote cedo demais.", wins: true },
  seguir_infiltracao: { name: "Acompanhar infiltração", text: "Reconhece quem corre para o gol e vai junto, para ele não receber livre." },
};
/** Roles any outfield player can take, besides the ones of his position. */
export const COMMON: { title: string; roles: Role[] }[] = [
  { title: "Mais movimentos de ataque", roles: ["desmarcar", "aproximar", "infiltrar", "diagonal", "trocar", "abrir", "area", "tabelar"] },
  { title: "Mais movimentos de defesa", roles: ["acompanhar", "fechar_espacos", "bloco", "cobertura", "cercar", "interceptar", "seguir_infiltracao"] },
];

/** What makes one player different from another, from 1 to 99. */
export type Skill = { vel: number; ace: number; res: number; ata: number; mar: number };
export const SKILLS: Record<keyof Skill, { name: string; text: string }> = {
  vel: { name: "Velocidade", text: "Velocidade máxima na corrida." },
  ace: { name: "Aceleração", text: "Quanto tempo leva para arrancar e mudar de direção." },
  res: { name: "Resistência", text: "Quanto demora para cansar e perder velocidade." },
  ata: { name: "Leitura de ataque", text: "Acha espaços melhores, decide mais cedo e arranca melhor nas corridas." },
  mar: { name: "Leitura de defesa", text: "Reage mais cedo ao adversário e arranca melhor ao marcar." },
};
const skill = (vel: number, ace: number, res: number, ata: number, mar: number): Skill => ({ vel, ace, res, ata, mar });
const SKILL_BY_KIND: Partial<Record<Kind, Skill>> = {
  g: skill(55, 65, 60, 40, 75), z: skill(66, 64, 70, 45, 80), l: skill(76, 75, 80, 65, 70), v: skill(68, 68, 82, 60, 78),
  m: skill(70, 72, 78, 78, 60), p: skill(82, 82, 74, 76, 48), a: skill(76, 76, 68, 82, 40),
};
export const skillOf = (q: { k: Kind; skill?: Skill | null }): Skill => q.skill ?? SKILL_BY_KIND[q.k] ?? skill(70, 70, 70, 70, 70);
export const PLAYS: Record<Play, { name: string; text: string }> = {
  cruzar: { name: "Cruzar na área", text: "Cruza para o companheiro mais livre dentro da área." },
  distribuir: { name: "Distribuir", text: "Passa para o companheiro mais livre." },
  criar: { name: "Criar jogada", text: "Passa para quem está em melhor condição de finalizar." },
  cortar: { name: "Cortar para dentro", text: "Conduz em diagonal para o meio." },
  finalizar: { name: "Finalizar", text: "Leva a bola até a distância de chute e finaliza." },
  pivo: { name: "Fazer pivô", text: "Protege a bola de costas para o gol e espera a aproximação." },
  repor: { name: "Repor rápido", text: "Lança logo para o companheiro livre mais adiantado." },
};
export const BY_KIND: Partial<Record<Kind, { roles: Role[]; plays: Play[] }>> = {
  z: { roles: ["marcar", "antecipar", "cobrir", "pressionar", "linha"], plays: [] },
  l: { roles: ["apoiar", "sobrepor", "fechar", "marcar"], plays: ["cruzar"] },
  v: { roles: ["proteger", "pressionar", "interceptar", "cobrir_lateral", "marcar"], plays: ["distribuir"] },
  m: { roles: ["organizar", "infiltrar", "aproximar", "pressionar_saida"], plays: ["criar"] },
  p: { roles: ["amplitude", "profundidade", "pressionar_lateral"], plays: ["cortar", "cruzar"] },
  a: { roles: ["area", "profundidade", "pressionar_zagueiros", "abrir"], plays: ["finalizar", "pivo"] },
  g: { roles: ["sair", "defender", "orientar"], plays: ["distribuir", "repor"] },
};

export type P = { x: number; y: number };
export type Body = P & { k: Kind; team: string; home: P; vx: number; vy: number; skill: Skill;
  /** Moves by the collective intelligence, without a role or a drawn run. */
  smart: boolean;
  /** What he is up to. Lives as long as the simulation. */
  mind: Mind };
export type Mind = { want: P | null; /** top speed he bothers to use */ pace: number; intent: string; /** next time he may change his mind */ next: number; /** opponent or mate he is tied to */ lock: number; /** when his run or role began */ from: number };
export type World = {
  all: Body[];
  ball: P | null;
  /** Where the ball is being passed to, or null when somebody has it. */
  flying: P | null;
  /** Index of who has the ball, or -1. */
  owner: number;
  /** Team that had it last. */
  side: string;
  /** Goal line (y) a team defends and attacks. */
  own: (team: string) => number;
  goal: (team: string) => number;
  /** Size factor: 3D figures are larger than life, so distances between players grow with them. */
  body: number;
  /** Half width of the visible pitch, and how far from the first goal line it goes. */
  wide: number;
  deep: number;
  /** Goal line a team really protects: unlike `own`, it also tells the teams apart when only one goal is shown. */
  defends: (team: string) => number;
  sec: number;
  /** What the coach asks of each team. */
  plan: (team: string) => Tactics;
  /** When the ball last changed sides, and who played the last pass and when. */
  since: number;
  passer: number;
  passedAt: number;
  /** Who is about to get the ball in flight, or -1. */
  receiver: number;
  /** The ball and the team that had it when the drill began: starting places are read against them. */
  start: { ball: P; side: string } | null;
  /** The ball is in the goal. */
  dead: boolean;
};
export const gap = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** The point `m` meters from a towards b. */
export const towards = (a: P, b: P, m: number): P => { const d = gap(a, b) || 1; return { x: a.x + ((b.x - a.x) / d) * m, y: a.y + ((b.y - a.y) / d) * m }; };
/** Closest point to p on the segment a-b, between lo and hi of its length. */
export function onLine(p: P, a: P, b: P, lo = 0, hi = 1): P {
  const dx = b.x - a.x, dy = b.y - a.y, t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), lo, hi);
  return { x: a.x + dx * t, y: a.y + dy * t };
}
export const freedom = (p: P, rivals: P[]) => rivals.reduce((m, r) => Math.min(m, gap(p, r)), 20);

/** Where player i wants to be right now, or null to stay with what he has. */
export function desire(role: Role, i: number, man: number, w: World): P {
  const me = w.all[i], own = { x: 0, y: w.own(me.team) }, goal = { x: 0, y: w.goal(me.team) }, ball = w.ball ?? me.home;
  const up = Math.sign(goal.y - 52.5) || 1, back = Math.sign(52.5 - own.y) || 1; // up: way to the goal attacked; back: away from the goal defended
  const mates = w.all.filter((o, j) => j !== i && o.team === me.team), rivals = w.all.filter((o) => o.team !== me.team && o.team !== "coach"), outfield = rivals.filter((o) => o.k !== "g");
  const flank = Math.sign(me.home.x) || 1, ours = w.side === me.team, holder = w.owner >= 0 ? w.all[w.owner] : null, theirs = holder && holder.team !== me.team ? holder : null;
  const nearest = <T extends P>(list: T[], p: P = me): T | null => list.reduce<T | null>((m, o) => (!m || gap(o, p) < gap(m, p) ? o : m), null);
  const backs = mates.filter((o) => o.k === "z" || o.k === "l"), stoppers = mates.filter((o) => o.k === "z");
  const goalSide = (o: P, tight: boolean) => towards(o, own, Math.min((tight ? 1.55 : 2.1) * w.body, gap(o, own) * 0.8));
  /** Keep the starting place, sliding a little with the ball. */
  const shape = (share = 0.2): P => ({ x: me.home.x + (ball.x - me.home.x) * share, y: me.home.y + (ball.y - me.home.y) * share });
  const line = (): number => own.y + back * clamp(Math.abs(ball.y - own.y) - 11, 6, 38);
  /** Attack a pass that comes near. */
  const cutOff = (reach: number): P | null => { if (!w.flying || ours) return null; const p = onLine(me, ball, w.flying); return gap(p, me) < reach ? p : null; };
  const press = (kinds?: Kind[]): P => (theirs && (!kinds || kinds.includes(theirs.k)) ? goalSide(theirs, true) : shape(0.25));
  /** The spot with most room around `center`, not too far to run. */
  const space = (spots: P[], cost = 0.35, stay = true): P => spots.reduce((m, p) => {
    const v = freedom(p, outfield) - gap(p, me) * cost - (gap(p, nearest(mates, p) ?? { x: 99, y: 99 }) < 4 ? 4 : 0);
    return v > m.v ? { p, v } : m;
  }, { p: me as P, v: stay ? freedom(me, outfield) + 0.5 : -Infinity }).p;

  switch (role) {
    case "marcar": { const o = w.all[man]; return o ? goalSide(o, w.owner === man) : shape(); }
    case "antecipar": {
      const cut = cutOff(9); if (cut) return cut;
      const o = nearest(rivals.filter((r) => r !== theirs && r.k !== "g"));
      return o ? towards(o, ball, Math.min(1.9 * w.body, gap(o, ball) * 0.4)) : shape();
    }
    case "interceptar": {
      const cut = cutOff(11); if (cut) return cut;
      if (!theirs) return shape(0.3);
      const o = nearest(rivals.filter((r) => r !== theirs && r.k !== "g"));
      return o ? onLine(me, ball, o, 0.35, 0.75) : shape(0.3);
    }
    case "pressionar": return press();
    case "pressionar_saida": return press(["g", "z", "l", "v"]);
    case "pressionar_lateral": return press(["l"]);
    case "pressionar_zagueiros": return press(["z", "g"]);
    case "cobrir": {
      const out = nearest(backs.length ? backs : mates.filter((o) => o.k !== "g"), ball);
      return out ? towards(out, own, Math.min(5.5 * w.body, gap(out, own) * 0.6)) : towards(ball, own, gap(ball, own) * 0.6);
    }
    case "linha": return { x: me.home.x + (ball.x - me.home.x * 0.4) * 0.16, y: line() };
    case "fechar": {
      const mid = stoppers.length ? stoppers.reduce((m, o) => m + o.y, 0) / stoppers.length : line();
      return { x: flank * 8 + ball.x * 0.12, y: mid + back };
    }
    case "proteger": {
      const deep = clamp(Math.abs(ball.y - own.y) * 0.6, 10, 26);
      return { x: ball.x * 0.45 + me.home.x * 0.2, y: own.y + back * deep };
    }
    case "cobrir_lateral": {
      const l = nearest(mates.filter((o) => o.k === "l"), me.home);
      return l && (l.y - l.home.y) * back > 4 ? { x: l.home.x * 0.9, y: l.home.y } : shape(0.15);
    }
    case "apoiar": return ours ? { x: flank * Math.min(w.wide, 30), y: clampY(ball.y + up * 7, goal.y, 7) } : shape(0.15);
    case "sobrepor": {
      if (!ours) return shape(0.15);
      const lead = holder ?? ball, out = Math.sign(lead.x || flank), x = clamp(lead.x + out * 5 * w.body, -w.wide, w.wide);
      return { x, y: clampY((me.y - lead.y) * up < -3 ? lead.y + up * 2 : lead.y + up * 10, goal.y, 5) };
    }
    case "organizar": return space(ring(ball, 10).filter((p) => (p.y - ball.y) * up < 6));
    case "aproximar": { const a = towards(ball, me, 6 * Math.min(w.body, 1.4)); return holder === me ? me : a; }
    case "infiltrar": return ours ? { x: clamp(me.home.x * 0.45, -9, 9), y: goal.y - up * 8 } : shape();
    case "amplitude": return { x: flank * w.wide, y: ours ? clampY(ball.y + up * 4, goal.y, 8) : me.home.y };
    case "profundidade": {
      if (!ours) return shape(0.1);
      const last = outfield.length ? outfield.reduce((m, o) => (Math.abs(o.y - goal.y) < Math.abs(m.y - goal.y) ? o : m)).y : ball.y + up * 8;
      const go = w.flying && gap(w.flying, me) < 25; // waits level with the last defender, breaks when the pass leaves
      return { x: me.home.x * 0.75, y: clampY(go ? last + up * 9 : last - up * 0.5, goal.y, 6) };
    }
    case "area": return ours ? space([-9, -5, 0, 5, 9].flatMap((x) => [6.5, 10, 14].map((d) => ({ x, y: goal.y - up * d }))), 0.2, Math.abs(me.y - goal.y) < 17 && Math.abs(me.x) < 14) : shape();
    default: return shape(); // the others are in brain.ts
    case "abrir": return { x: clamp(me.home.x + flank * 10, -w.wide, w.wide), y: me.home.y + up * 1.5 };
    case "defender": case "orientar": return towards(own, ball, clamp(gap(ball, own) * 0.13, 0.8, 5));
    case "sair": {
      const far = gap(ball, own);
      if (w.flying && !ours && gap(w.flying, own) < 24 && gap(w.flying, me) < Math.min(...outfield.map((o) => gap(o, w.flying!)), 99) + 6) return w.flying;
      return towards(own, ball, clamp(far * 0.26, 1, 15));
    }
  }
}
export const ring = (c: P, r: number): P[] => Array.from({ length: 12 }, (_, k) => ({ x: c.x + Math.cos((k * Math.PI) / 6) * r, y: c.y + Math.sin((k * Math.PI) / 6) * r }));
/** Keeps y at least `m` meters in front of a goal line. */
const clampY = (y: number, goal: number, m: number) => (goal > 52.5 ? Math.min(y, goal - m) : Math.max(y, goal + m));
