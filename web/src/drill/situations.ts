// Ready-made match situations. "Us" attacks the goal at y = 0 unless the situation starts at our own goal.
// Whoever takes part in the play has his runs written here; the others move by the team intelligence.
import { bendShot, dist, normalize, pt, type Drill, type FieldMode, type Kind, type Piece, type Pt } from "./model";

type Spot = [number, number];
/** Position, shirt number, x, y. */
type Man = [Kind, number, number, number];
/** Where the ball is at a step: with a player ("9" of ours, "b4" of theirs) or on a spot. */
type Touch = string | Spot | { at: string | Spot; /** comes through the air */ high?: boolean; /** bends around the wall */ bend?: boolean };
type Plan = {
  id: string; group: string; name: string; goal: string; how: string[]; tips: string[]; field: FieldMode;
  us: Man[]; them: Man[];
  /** Places of a player from the second step on; after the last one he is free again. */
  runs?: Record<string, Spot[]>;
  /** Steps where somebody wins the ball. */
  wins?: Record<string, number>;
  /** Players forming the wall. */
  wall?: string[];
  ball: Touch[];
};

const G = { stop: "Bola parada", build: "Construção", attack: "Ataque e transição" };
const THEIR_442: Man[] = [["g", 1, 0, 1.5], ["l", 2, -17, 17], ["z", 3, -5, 15], ["z", 4, 5, 15], ["l", 6, 17, 17], ["p", 7, -17, 27], ["v", 5, -5, 25], ["m", 8, 5, 25], ["p", 11, 17, 27], ["a", 9, -4, 40], ["a", 10, 6, 42]];
const BOX: Man[] = [["g", 1, 0, 1], ["l", 6, 4.4, 1.6], ["l", 2, -4, 1.8], ["z", 3, 2.6, 5.2], ["z", 4, -2.4, 5.6], ["v", 5, 0.6, 9.4], ["m", 8, -6.5, 8.6], ["p", 7, 7, 10.5], ["m", 10, -1, 15], ["a", 9, 3, 33]];

const PLANS: Plan[] = [
  {
    id: "escanteio", group: G.stop, name: "Escanteio na área", field: "meio",
    goal: "Atacar a primeira trave e o meio da área com corridas cruzadas.",
    how: ["O 7 cobra na direção da marca do gol.", "O 9 arrasta a marcação para a primeira trave.", "O 4 ataca o meio e cabeceia."],
    tips: ["Comece a corrida quando o batedor sai para a bola.", "Dois jogadores ficam atrás para evitar o contra-ataque."],
    us: [["p", 7, 34.6, -0.6], ["a", 9, 4, 13], ["z", 4, -3, 14.5], ["z", 3, 1.5, 16], ["m", 8, -7, 13], ["m", 10, 4, 22], ["p", 11, -10, 10], ["v", 5, -5, 26], ["l", 2, 11, 34], ["l", 6, -9, 38]], them: BOX,
    runs: { 9: [[4.6, 5.4]], 4: [[-1.2, 7.6]], 3: [[2, 9.5]], 8: [[-5.5, 6]] }, ball: [[33.6, 0.5], { at: "4", high: true }, [2.7, -1]],
  },
  {
    id: "escanteio-curto", group: G.stop, name: "Escanteio curto", field: "meio",
    goal: "Tirar a defesa da área com um passe curto antes de cruzar.",
    how: ["O 10 aproxima e recebe.", "Ele devolve para o 7, que entrou no campo.", "O 7 cruza de um ângulo melhor para o 9."],
    tips: ["Quem está na área espera o cruzamento para atacar.", "Se ninguém sair na bola, conduza para a área."],
    us: [["p", 7, 34.6, -0.6], ["m", 10, 23, 11], ["a", 9, 3, 13], ["z", 4, -3, 14], ["z", 3, 0, 16], ["p", 11, -9, 11], ["m", 8, 3, 23], ["v", 5, -5, 27], ["l", 2, 12, 34], ["l", 6, -9, 38]], them: BOX,
    runs: { 10: [[27.5, 5.5], [26, 7]], 7: [[33, 3.5], [27.5, 11]], 9: [[3, 14], [4, 13], [1.5, 7]] }, ball: [[33.6, 0.5], "10", "7", { at: "9", high: true }, [-2.7, -1]],
  },
  {
    id: "falta-frontal", group: G.stop, name: "Falta frontal com barreira", field: "meio",
    goal: "Bater por fora da barreira com curva e chegar no rebote.",
    how: ["O 10 bate com curva por fora da barreira.", "O 9 e o 11 atacam o rebote.", "A barreira adversária fica a 9,15 m."],
    tips: ["Olhe a posição do goleiro antes de correr.", "Entre no rebote só depois do chute, para não ficar impedido."],
    us: [["m", 10, -4.6, 24.2], ["p", 7, -7.5, 24.5], ["a", 9, 5, 16.5], ["p", 11, -11, 17], ["z", 4, 8, 17.5], ["m", 8, 4, 27], ["v", 5, -3, 33], ["l", 2, 17, 32], ["l", 6, -18, 33], ["z", 3, 0, 43]],
    them: [["g", 1, 1.3, 1], ["z", 3, -4.3, 14.5], ["m", 8, -3.3, 14.3], ["m", 10, -2.3, 14.1], ["a", 9, -1.3, 13.9], ["z", 4, 6, 14.5], ["l", 6, 10, 15], ["l", 2, -11.5, 14.6], ["v", 5, 1.5, 19], ["p", 7, -14, 24], ["p", 11, 14, 24]],
    wall: ["b3", "b8", "b10", "b9"], ball: [[-4.2, 23.3], { at: [-2.7, -1], bend: true }],
  },
  {
    id: "falta-lateral", group: G.stop, name: "Falta lateral cruzada", field: "meio",
    goal: "Cruzar entre o goleiro e a linha defensiva.",
    how: ["O 10 cruza forte para a segunda trave.", "O 4 e o 9 atacam a bola vindos de trás da linha.", "O 8 fica no rebote."],
    tips: ["Alinhe a corrida com o último defensor.", "O cruzamento deve cair entre a marca do pênalti e a pequena área."],
    us: [["m", 10, 25.8, 23], ["a", 9, 3, 18.5], ["z", 4, -3, 18.5], ["z", 3, 0, 19], ["p", 11, -9, 18.5], ["m", 8, 4, 26], ["p", 7, 20, 26], ["v", 5, -4, 33], ["l", 2, 13, 37], ["l", 6, -11, 39]],
    them: [["g", 1, 0.6, 2], ["l", 6, 8, 16.5], ["z", 3, 3.5, 16.6], ["z", 4, -1, 16.6], ["l", 2, -6, 16.6], ["v", 5, 0.8, 17], ["m", 8, -10.5, 17], ["m", 10, 5, 23], ["p", 11, 18.5, 17.6], ["p", 7, -8, 27], ["a", 9, 2, 42]],
    runs: { 4: [[-3, 7]], 9: [[2.5, 6.5]], 3: [[0, 10]], 11: [[-7.5, 8]] }, ball: [[25.2, 22.5], { at: "4", high: true }, [2.7, -1]],
  },
  {
    id: "penalti", group: G.stop, name: "Pênalti", field: "area",
    goal: "Bater com calma e atacar o rebote.",
    how: ["O 9 escolhe o canto antes de correr.", "Os outros esperam fora da área.", "Depois do chute, todos atacam o rebote."],
    tips: ["Não mude de ideia na corrida.", "O goleiro fica na linha até o chute."],
    us: [["a", 9, 0.7, 12], ["p", 7, 8, 18], ["p", 11, -8, 18], ["m", 10, 3, 20.5], ["m", 8, -4, 20.5]], them: [["g", 1, 0, 0.4], ["z", 3, -6, 17.6], ["z", 4, 6, 17.6], ["l", 2, -11, 18], ["l", 6, 11, 18], ["v", 5, 0, 20.6]],
    runs: { b1: [[1.6, 0.6]] }, ball: [[0, 11], [-2.7, -1]],
  },
  {
    id: "lateral", group: G.stop, name: "Lateral no ataque", field: "meio",
    goal: "Sair da marcação no lateral com a devolução para quem cobrou.",
    how: ["O 2 cobra no pé do 8.", "O 8 devolve de primeira.", "O 2 acha o 7 nas costas do lateral, e ele cruza para o 9."],
    tips: ["Quem recebe deve se aproximar da bola, não esperar.", "Quem cobra entra logo no campo."],
    us: [["l", 2, 34.5, 25], ["m", 8, 22, 28], ["p", 7, 28, 19], ["a", 9, 4, 18], ["p", 11, -9, 19], ["m", 10, 10, 24], ["v", 5, 6, 35], ["z", 4, 14, 43], ["z", 3, -3, 45], ["l", 6, -17, 36]],
    them: [["g", 1, 0.5, 2], ["l", 6, 25.5, 16.5], ["z", 4, 6, 15], ["z", 3, -2, 15.5], ["l", 2, -11, 17], ["p", 11, 25, 27], ["m", 8, 15, 22], ["v", 5, 5, 21], ["m", 10, -4, 24], ["p", 7, -13, 26], ["a", 9, 4, 40]],
    runs: { 2: [[34.5, 25], [31.5, 26.5], [31, 26]], 8: [[24, 28], [27, 27]], 7: [[28, 20], [27.5, 21], [29.5, 11]], 9: [[4, 18], [4, 18], [4, 16], [1.5, 7.5]] }, ball: [[33.9, 25], [33.9, 25], "8", "2", "7", { at: "9", high: true }, [-2.7, -1]],
  },
  {
    id: "lateral-longo", group: G.stop, name: "Lateral longo na área", field: "meio",
    goal: "Usar o lateral como um cruzamento, com desvio na primeira trave.",
    how: ["O 2 lança a bola na primeira trave.", "O 4 desvia de cabeça.", "O 9 completa na segunda trave."],
    tips: ["O 4 ataca a bola na frente do marcador.", "Dois jogadores ficam no rebote fora da área."],
    us: [["l", 2, 34.5, 11], ["z", 4, 10, 13], ["a", 9, 1, 12], ["p", 11, -7, 12], ["z", 3, 5, 14.5], ["m", 10, 8, 21], ["m", 8, -2, 22], ["p", 7, 24, 16], ["v", 5, 0, 34], ["l", 6, -10, 38]], them: BOX,
    runs: { 2: [[34.5, 11], [34, 11.5]], 4: [[10, 13], [10.5, 6.5]], 9: [[1, 12], [1.5, 10], [-1.5, 5.5]] }, ball: [[33.9, 11], [33.9, 11], { at: "4", high: true }, { at: "9", high: true }, [-2.8, -1]],
  },
  {
    id: "tiro-de-meta", group: G.stop, name: "Tiro de meta curto", field: "meio",
    goal: "Sair jogando pelo chão contra a pressão do adversário.",
    how: ["O goleiro toca para o 3, aberto na área.", "O 3 encontra o 5 entre as linhas.", "O 5 vira para o 2, que lança o 7."],
    tips: ["Abra os zagueiros antes da cobrança.", "O 5 recebe já de lado para ver o campo."],
    us: [["g", 1, 3.2, 4.2], ["z", 3, -13, 8], ["z", 4, 13, 8], ["v", 5, 1, 21], ["l", 6, -28, 20], ["l", 2, 28, 20], ["m", 8, -10, 31], ["m", 10, 10, 31], ["p", 11, -28, 42], ["a", 9, 0, 47], ["p", 7, 28, 40]],
    them: [["a", 9, -6, 18], ["a", 10, 7, 18], ["p", 7, -21, 26], ["p", 11, 21, 26], ["m", 8, -4, 28], ["v", 5, 5, 32], ["l", 2, -26, 45], ["z", 3, -6, 50], ["z", 4, 6, 50], ["l", 6, 26, 47]],
    runs: { 5: [[0, 21], [-1, 19.5]], 2: [[28.5, 21], [29, 23], [29, 26]] }, ball: [[2.6, 5.2], "3", "5", "2", { at: "7", high: false }],
  },
  {
    id: "tiro-de-meta-longo", group: G.stop, name: "Tiro de meta longo", field: "campo",
    goal: "Ganhar a primeira e a segunda bola depois do lançamento.",
    how: ["O goleiro lança o 9.", "O 9 escora de cabeça para o 10.", "O 10 solta o 11 nas costas da defesa."],
    tips: ["Feche o meio para ganhar a segunda bola.", "Os pontas já saem quando o 9 disputa."],
    us: [["g", 1, 3.4, 101.2], ["l", 6, -20, 74], ["z", 3, -7, 80], ["z", 4, 7, 80], ["l", 2, 20, 74], ["v", 5, 0, 68], ["m", 8, -8, 60], ["m", 10, 6, 58], ["p", 11, -20, 50], ["a", 9, 2, 50], ["p", 7, 20, 50]],
    them: [["g", 1, 0, 6], ["l", 2, -19, 40], ["z", 3, -5, 41], ["z", 4, 5, 42], ["l", 6, 19, 40], ["p", 7, -18, 56], ["v", 5, -3, 53], ["m", 8, 7, 54], ["p", 11, 18, 56], ["a", 9, -5, 74], ["a", 10, 6, 74]],
    runs: { 9: [[2, 51]], 10: [[4, 58], [4, 57]], 11: [[-18, 48], [-16, 43], [-11, 25], [-7, 13]] }, ball: [[2.8, 99.6], { at: "9", high: true }, "10", "11", "11", [2.7, -1]],
  },
  {
    id: "meio-de-campo", group: G.stop, name: "Saída do meio de campo", field: "campo",
    goal: "Começar com posse, atrair o adversário e acelerar pelo lado.",
    how: ["O 9 sai para trás com o 10.", "O 10 recua para o 5, que abre no 2.", "O 2 lança o 7 no corredor."],
    tips: ["Todos ficam no próprio campo até a bola rolar.", "Faça o adversário correr antes do lançamento."],
    us: [["g", 1, 0, 101], ["l", 6, -24, 72], ["z", 3, -8, 78], ["z", 4, 8, 78], ["l", 2, 24, 72], ["v", 5, 0, 68], ["m", 8, -9, 62], ["m", 10, 3, 60], ["p", 11, -24, 54], ["a", 9, 0.4, 53.3], ["p", 7, 24, 54]],
    them: [["g", 1, 0, 4], ["l", 2, -22, 30], ["z", 3, -7, 26], ["z", 4, 7, 26], ["l", 6, 22, 30], ["p", 7, -20, 43], ["v", 5, -6, 39], ["m", 8, 6, 39], ["p", 11, 20, 43], ["a", 9, -7, 45.5], ["a", 10, 10, 47]],
    runs: { 2: [[25, 70], [27, 66], [27, 63]], 7: [[25, 51], [26, 49], [27, 46], [27, 34]] }, ball: [[0, 52.5], "10", "5", "2", { at: "7", high: true }],
  },
  {
    id: "bola-ao-chao", group: G.stop, name: "Bola ao chão", field: "meio",
    goal: "Recomeçar rápido, com o adversário a 4 m da bola.",
    how: ["O 5 recebe a bola ao chão.", "Ele joga no 10, que gira.", "O 10 acelera para o 7."],
    tips: ["Espere a bola tocar no chão.", "Tenha duas opções de passe prontas."],
    us: [["v", 5, 0, 39], ["m", 10, 5, 29], ["m", 8, -9, 32], ["p", 7, 24, 25], ["p", 11, -24, 25], ["a", 9, 0, 19], ["l", 2, 25, 40], ["l", 6, -25, 40], ["z", 3, -7, 49], ["z", 4, 7, 49]], them: [...THEIR_442.slice(0, 9), ["a", 9, -4, 35.6], ["a", 10, 5, 37]],
    runs: { 10: [[6, 30], [7, 28]], 7: [[24, 24], [23, 15]] }, ball: [[0, 38.2], "10", "7"],
  },
  {
    id: "saida-pressao", group: G.build, name: "Saída de bola sob pressão", field: "meio",
    goal: "Sair da pressão com o terceiro homem.",
    how: ["O goleiro toca no 4, que atrai o atacante.", "O 4 joga no 5, que devolve de primeira para o 3.", "O 3 conduz e encontra o 8."],
    tips: ["Passe para o pé mais longe do marcador.", "O 5 não gira quando está marcado: ele serve de parede."],
    us: [["g", 1, 0, 5], ["z", 3, -11, 13], ["z", 4, 11, 13], ["l", 6, -27, 24], ["l", 2, 27, 24], ["v", 5, 0, 24], ["m", 8, -10, 35], ["m", 10, 10, 35], ["p", 11, -27, 44], ["a", 9, 0, 49], ["p", 7, 27, 44]],
    them: [["a", 9, -4, 22], ["a", 10, 6, 21], ["p", 11, 20, 28], ["p", 7, -20, 29], ["m", 8, 2, 31], ["v", 5, -5, 34], ["l", 2, -24, 46], ["z", 3, -6, 50], ["z", 4, 6, 50], ["l", 6, 24, 46]],
    runs: { 5: [[1, 23], [2, 21]], 3: [[-11, 14], [-10, 15], [-10, 16], [-10, 24]], 8: [[-10, 35], [-9, 36], [-8, 36], [-7, 36], [-7, 37]] }, ball: ["1", "4", "5", "3", "3", "8"],
  },
  {
    id: "virada", group: G.build, name: "Virada de jogo contra bloco baixo", field: "meio",
    goal: "Atrair o adversário de um lado e atacar o outro.",
    how: ["O 8 atrai a marcação e toca no 5.", "O 5 vira para o 6, livre do outro lado.", "O 6 avança e cruza para o 9."],
    tips: ["Vire a bola rápido, com poucos toques.", "O lado contrário deve estar sempre aberto."],
    us: [["m", 8, 14, 27], ["v", 5, 2, 35], ["l", 6, -25, 31], ["p", 11, -13, 20], ["a", 9, 0, 18], ["p", 7, 24, 21], ["l", 2, 23, 33], ["m", 10, 8, 23], ["z", 3, -7, 44], ["z", 4, 8, 44]], them: THEIR_442,
    runs: { 6: [[-27, 28], [-28, 25], [-28, 13]], 9: [[1, 17], [2, 17], [3, 14], [0.5, 7.5]] }, ball: ["8", "5", { at: "6", high: true }, "6", { at: "9", high: true }, [2.7, -1]],
  },
  {
    id: "contra-ataque", group: G.attack, name: "Contra-ataque", field: "campo",
    goal: "Roubar a bola e chegar ao gol em poucos passes.",
    how: ["O 5 desarma no meio.", "Ele lança o 7 nas costas da defesa.", "O 7 conduz e serve o 9, que chega de frente."],
    tips: ["O primeiro passe é para a frente.", "Quem corre sem a bola abre o campo."],
    us: [["g", 1, 0, 102], ["l", 6, -17, 84], ["z", 3, -6, 87], ["z", 4, 6, 87], ["l", 2, 17, 84], ["v", 5, 1, 77], ["m", 8, -8, 72], ["m", 10, 8, 68], ["p", 11, -20, 62], ["a", 9, -2, 57], ["p", 7, 20, 60]],
    them: [["m", 10, 5, 73], ["g", 1, 0, 16], ["l", 2, -22, 62], ["z", 3, -6, 48], ["z", 4, 7, 47], ["l", 6, 23, 66], ["v", 5, 0, 60], ["m", 8, -9, 66], ["p", 7, -19, 78], ["p", 11, 19, 78], ["a", 9, 1, 82]],
    runs: { 5: [[4.4, 74.6], [4, 73]], b10: [[5, 74]], 7: [[21, 58], [21, 50], [20, 38], [15, 18]], 9: [[-2, 56], [-2, 51], [-2, 38], [-1, 20], [0, 12]] }, wins: { 5: 1 },
    ball: ["b10", "5", "5", "7", "7", "9", [-2.7, -1]],
  },
  {
    id: "contra-escanteio", group: G.attack, name: "Contra-ataque depois do escanteio", field: "campo",
    goal: "Transformar o escanteio do adversário em ataque.",
    how: ["O goleiro sai e encaixa o cruzamento.", "Ele solta rápido com o 10.", "O 10 lança o 7, que finaliza."],
    tips: ["Deixe um jogador rápido na frente.", "O goleiro procura o passe antes de cair no chão."],
    us: [["g", 1, 0, 103.4], ["l", 6, -4, 103], ["l", 2, 4, 103], ["z", 3, -3, 99], ["z", 4, 3, 99], ["v", 5, 0, 95], ["m", 8, -7, 96], ["m", 10, 9, 89], ["p", 11, -9, 86], ["a", 9, 0, 71], ["p", 7, 17, 70]],
    them: [["p", 11, 34.6, 105.6], ["a", 9, -1, 92.5], ["z", 3, 3.5, 91], ["z", 4, -5, 91], ["m", 8, -9, 95], ["a", 10, 6, 94], ["p", 7, -12, 89], ["v", 5, 3, 80], ["l", 2, -9, 62], ["l", 6, 9, 60], ["g", 1, 0, 18]],
    runs: { 1: [[1.2, 100.6], [1.6, 98.4]], 10: [[10, 87], [11, 84], [12, 80], [13, 72]], 7: [[18, 68], [18.5, 66], [19, 63], [20, 60], [19, 36], [9, 15]] }, ball: [[33.6, 104.5], { at: "1", high: true }, "1", "10", "10", { at: "7", high: false }, "7", [-2.7, -1]],
  },
  {
    id: "pressao-perda", group: G.attack, name: "Pressão depois da perda", field: "meio",
    goal: "Recuperar a bola nos primeiros segundos e finalizar.",
    how: ["O 10 erra o passe e o adversário recupera.", "Os três mais próximos fecham a bola.", "O 8 desarma e serve o 9."],
    tips: ["Reaja na hora: não reclame do erro.", "Feche primeiro o passe para a frente."],
    us: [["m", 10, 4, 27], ["m", 8, -5, 28], ["a", 9, 1, 18.5], ["p", 7, 20, 22], ["p", 11, -20, 22], ["v", 5, 0, 36], ["l", 2, 22, 36], ["l", 6, -22, 36], ["z", 3, -7, 46], ["z", 4, 7, 46]], them: THEIR_442,
    runs: { b5: [[-2, 23], [-2.5, 24.5], [-2.5, 24.5]], 8: [[-4, 27.5], [-2.8, 25.2], [-2.5, 24.5]], 9: [[1, 18], [2, 17.5], [3, 16.5], [2.5, 12]] }, wins: { 8: 2 },
    ball: ["10", "b5", "8", "8", "9", [-2.7, -1]],
  },
  {
    id: "linha-de-fundo", group: G.attack, name: "Ultrapassagem e linha de fundo", field: "meio",
    goal: "Chegar ao fundo com a ultrapassagem do lateral e cruzar para trás.",
    how: ["O 7 recebe aberto e conduz para dentro.", "O 2 passa por fora e recebe no fundo.", "O 2 cruza rasteiro para o 9."],
    tips: ["Ultrapasse quando o marcador olhar para a bola.", "Cruze para trás, longe do goleiro."],
    us: [["m", 10, 11, 29], ["p", 7, 26, 25], ["l", 2, 28, 36], ["a", 9, 2, 18], ["p", 11, -12, 20], ["m", 8, -4, 26], ["v", 5, 3, 36], ["l", 6, -18, 36], ["z", 3, -7, 46], ["z", 4, 8, 46]], them: THEIR_442,
    runs: { 7: [[25, 24], [20.5, 20]], 2: [[29, 30], [30, 20], [29.5, 11], [28, 5]], 9: [[2, 18], [2, 17.5], [2, 15.5], [2, 12], [1, 8.5]] }, ball: ["10", "7", "7", "2", "2", "9", [2.7, -1]],
  },
  {
    id: "dois-contra-um", group: G.attack, name: "Dois contra um", field: "area",
    goal: "Fixar o defensor e soltar a bola na hora certa.",
    how: ["O 10 conduz na direção do zagueiro.", "Quando ele sai, o 10 toca no 9.", "O 9 finaliza."],
    tips: ["Não passe cedo demais.", "Quem está sem a bola mantém distância do companheiro."],
    us: [["m", 10, -5, 20], ["a", 9, 6, 19.5]], them: [["g", 1, 0, 1.5], ["z", 4, 0, 11]],
    runs: { 10: [[-3, 14.5]], 9: [[6, 14.5], [5, 10]], b4: [[-1.6, 12]] }, ball: ["10", "10", "9", [-2.7, -1]],
  },
  {
    id: "cara-a-cara", group: G.attack, name: "Cara a cara com o goleiro", field: "area",
    goal: "Receber nas costas da defesa e decidir com calma.",
    how: ["O 10 enfia a bola entre os zagueiros.", "O 9 parte em diagonal e domina para a frente.", "Ele finaliza antes de o goleiro fechar o ângulo."],
    tips: ["Parta só quando o passe sai.", "Levante a cabeça antes de chutar."],
    us: [["m", 10, -3, 21.5], ["a", 9, 4, 18.5]], them: [["g", 1, 0, 1.5], ["z", 3, -3, 16], ["z", 4, 4.5, 16.5]],
    runs: { 9: [[1, 12.5], [0.6, 9.5]], b1: [[0.3, 2.5], [0.4, 4]] }, ball: ["10", "9", "9", [2.7, -1]],
  },
];

export const SITUATIONS = PLANS.map(({ id, group, name, goal }) => ({ id, group, name, goal }));
export const GROUPS = Object.values(G);

/** Builds a situation. `against`: the other team has it. `left`: played on the other side of the pitch. */
export function buildSituation(id: string, against = false, left = false): Drill | null {
  const plan = PLANS.find((p) => p.id === id);
  if (!plan) return null;
  const side = left ? -1 : 1, n = plan.ball.length, touches = plan.ball.map((t) => (typeof t === "string" || Array.isArray(t) ? { at: t } : t) as Exclude<Touch, string | Spot>);
  const towards = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.round(((Math.atan2(b.x - a.x, b.y - a.y) * 180) / Math.PI + 360) % 360);
  const men = [...plan.us.map((m) => ({ m, key: String(m[1]), team: "a" as const })), ...plan.them.map((m) => ({ m, key: "b" + m[1], team: "b" as const }))];

  const start = touches[0].at, origin = Array.isArray(start) ? { x: start[0], y: start[1] } : (() => { const o = men.find((q) => q.key === start)!.m; return { x: o[2], y: o[3] }; })();
  const pieces: Piece[] = men.map(({ m: [k, num, x, y], key, team }) => {
    const runs = plan.runs?.[key] ?? [], used = touches.reduce((l, t, i) => (t.at === key ? i : l), 0), until = Math.max(runs.length, used, plan.wall?.includes(key) ? n - 1 : 0);
    const pts: Pt[] = [pt(x, y, towards({ x, y }, origin))];
    for (let i = 1; i < n; i++) {
      const [px, py] = runs[Math.min(i, runs.length) - 1] ?? [x, y], last = pts[i - 1];
      pts.push(i <= until ? { ...pt(px, py, dist(last, { x: px, y: py }) > 1 ? towards(last, { x: px, y: py }) : last.a), by: "eu" } : { ...last, by: null });
    }
    return { k, num, team, pts, ...(plan.wins?.[key] != null && { role_until: plan.wins[key] }) };
  });
  const who = (key: string) => pieces[men.findIndex((q) => q.key === key)];
  const ball: Pt[] = [];
  touches.forEach(({ at, high }, i) => { // at the feet, on the side the ball comes from or goes to
    if (Array.isArray(at)) return void ball.push({ ...pt(at[0], at[1]), high: !!high });
    const me = who(at).pts[i], next = touches.slice(i + 1).find((t) => t.at !== at), other = i && touches[i - 1].at !== at ? ball[i - 1] : next ? (Array.isArray(next.at) ? { x: next.at[0], y: next.at[1] } : who(next.at).pts[Math.min(n - 1, i + 1)]) : { x: 0, y: 0 };
    const d = dist(me, other) || 1, round = (v: number) => Math.round(v * 10) / 10;
    ball.push({ ...pt(round(me.x + ((other.x - me.x) / d) * 0.8), round(me.y + ((other.y - me.y) / d) * 0.8)), high: !!high });
  });
  touches.forEach((t, i) => { // around the wall, which is as wide as the players in it
    if (!t.bend || !plan.wall) return;
    const wall = plan.wall.map((key) => who(key).pts[0]), a = wall[0], b = wall[wall.length - 1], mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const solid: Piece = { k: "w", num: 5, pts: [{ ...pt(mid.x, mid.y), a: towards(mid, ball[i - 1]) }] }, s = bendShot(ball[i - 1], [ball[i], { x: -ball[i].x, y: ball[i].y }], [solid], plan.field);
    ball[i] = { ...ball[i], ...s.to, cx: Math.round(s.c.x * 10) / 10, cy: Math.round(s.c.y * 10) / 10, high: s.high };
  });
  pieces.push({ k: "b", pts: ball });

  const flip = (p: Pt): Pt => (side > 0 ? p : { ...p, x: -p.x || 0, a: (360 - p.a) % 360, cx: p.cx == null ? null : -p.cx });
  const swap = (q: Piece): Piece => ({ ...q, pts: q.pts.map(flip), ...(q.k !== "b" && { team: (q.team === "b") !== against ? "b" : "a" }) });
  return normalize({ name: plan.name + (against ? " (contra)" : ""), minutes: 12, field: plan.field, smart: "ab", goal: plan.goal, how: plan.how, tips: plan.tips, material: "1 bola, coletes de 2 cores", pieces: pieces.map(swap) });
}
