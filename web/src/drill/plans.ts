// Team tactics, as in manager games: what the coach asks of a whole team with and without the ball.
// brain.ts reads them; the same lists are checked by server/schemas.py.
export type Tactics = {
  mentality: -2 | -1 | 0 | 1 | 2;
  // with the ball
  style: "misto" | "pontas" | "meio" | "longa";
  passing: "curto" | "misto" | "longo";
  width: "estreito" | "normal" | "aberto";
  tempo: "lento" | "normal" | "rapido";
  backs: "ficam" | "equilibrio" | "sobem";
  counter: boolean;
  // without it
  press: "area" | "meio" | "alta";
  line: "baixa" | "normal" | "alta";
  marking: "zona" | "individual";
  tackling: "cauteloso" | "normal" | "agressivo";
  trap: boolean;
};
export type Plans = { a?: Tactics | null; b?: Tactics | null };
export const BALANCED: Tactics = { mentality: 0, style: "misto", passing: "misto", width: "normal", tempo: "normal", backs: "equilibrio", counter: false, press: "meio", line: "normal", marking: "zona", tackling: "normal", trap: false };

type Choice<K extends keyof Tactics> = { key: K; name: string; text: string; options: [Tactics[K], string][] };
const choice = <K extends keyof Tactics>(key: K, name: string, text: string, options: [Tactics[K], string][]): Choice<K> => ({ key, name, text, options });
export const MENTALITY = choice("mentality", "Mentalidade", "Quanto o time arrisca: sobe ou recua todas as linhas.", [[-2, "Muito defensiva"], [-1, "Defensiva"], [0, "Equilibrada"], [1, "Ofensiva"], [2, "Muito ofensiva"]]);
export const ATTACK = [
  choice("style", "Estilo de ataque", "Por onde o time procura chegar.", [["misto", "Misto"], ["pontas", "Pelas pontas"], ["meio", "Pelo meio"], ["longa", "Bola longa"]]),
  choice("passing", "Passe", "Distância de quem dá opção para receber.", [["curto", "Curto"], ["misto", "Misto"], ["longo", "Longo"]]),
  choice("width", "Largura", "Quanto o time se abre com a bola.", [["estreito", "Estreito"], ["normal", "Normal"], ["aberto", "Aberto"]]),
  choice("tempo", "Ritmo", "Velocidade dos movimentos com a bola.", [["lento", "Lento"], ["normal", "Normal"], ["rapido", "Rápido"]]),
  choice("backs", "Laterais", "Se apoiam o ataque ou ficam atrás.", [["ficam", "Ficam atrás"], ["equilibrio", "Equilíbrio"], ["sobem", "Sobem sempre"]]),
];
export const DEFENCE = [
  choice("press", "Pressão", "Onde o time começa a pressionar.", [["area", "Só perto da área"], ["meio", "No meio de campo"], ["alta", "No campo todo"]]),
  choice("line", "Linha defensiva", "Altura dos zagueiros e laterais.", [["baixa", "Baixa"], ["normal", "Normal"], ["alta", "Alta"]]),
  choice("marking", "Marcação", "Por zona guarda o espaço; individual segue o adversário.", [["zona", "Por zona"], ["individual", "Individual"]]),
  choice("tackling", "Desarme", "Quão perto e quantas vezes dão o bote.", [["cauteloso", "Cauteloso"], ["normal", "Normal"], ["agressivo", "Agressivo"]]),
];
export const SWITCHES: { key: "counter" | "trap"; name: string; text: string; side: "attack" | "defence" }[] = [
  { key: "counter", name: "Contra-ataque", text: "Ao roubar a bola, os da frente disparam.", side: "attack" },
  { key: "trap", name: "Linha de impedimento", text: "A linha não recua junto com o atacante que tenta passar.", side: "defence" },
];
export const STYLES: { id: string; name: string; plan: Tactics }[] = [
  { id: "equilibrado", name: "Equilibrado", plan: BALANCED },
  { id: "retranca", name: "Retranca", plan: { ...BALANCED, mentality: -2, width: "estreito", backs: "ficam", tempo: "lento", press: "area", line: "baixa", tackling: "cauteloso" } },
  { id: "contra", name: "Contra-ataque", plan: { ...BALANCED, mentality: -1, style: "longa", passing: "longo", tempo: "rapido", counter: true, line: "baixa" } },
  { id: "posse", name: "Posse de bola", plan: { ...BALANCED, mentality: 1, style: "meio", passing: "curto", tempo: "lento", line: "alta" } },
  { id: "pressao", name: "Pressão alta", plan: { ...BALANCED, mentality: 1, passing: "curto", tempo: "rapido", press: "alta", line: "alta", tackling: "agressivo", counter: true, trap: true } },
  { id: "pontas", name: "Jogo pelas pontas", plan: { ...BALANCED, mentality: 1, style: "pontas", width: "aberto", backs: "sobem" } },
  { id: "tudo", name: "Tudo ao ataque", plan: { ...BALANCED, mentality: 2, width: "aberto", tempo: "rapido", backs: "sobem", press: "alta", line: "alta", tackling: "agressivo" } },
];
export const samePlan = (a: Tactics, b: Tactics) => (Object.keys(BALANCED) as (keyof Tactics)[]).every((k) => a[k] === b[k]);
