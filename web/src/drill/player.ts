// The 3D footballer: a skinned CC0 model (see assets/CREDITS.md) dressed per piece, moved by
// blended running clips plus code-driven poses (kick, ball control, keeper stance and dive).
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import eyeUrl from "../assets/eye.jpg";
import hairUrl from "../assets/hair.jpg";
import modelUrl from "../assets/player.glb?url";
import normalUrl from "../assets/skin-normal.jpg";
import skinUrl from "../assets/skin.jpg";
import { loosen, subdivide, surface, weave, type Loose } from "./fx";
import { QUALITY, type Quality } from "./look";
import { KINDS, kit, shirtText, type Action, type Move, type Piece } from "./model";

type Gait = "walk" | "jog" | "sprint" | "shuffleL" | "shuffleR";
type OneShot = "pass" | "drive" | "shot" | "slide" | "throw" | "stumble";
type Moment = { at: number; x: number; y: number; z: number };
type Assets = {
  scene: THREE.Object3D; clips: Record<Gait | OneShot | "idle" | "guard", THREE.AnimationClip>;
  /** Ground speed of each gait, travel direction of the shuffles, and when/where each one-shot meets the ball. */
  speeds: Record<Gait, number>; courses: Record<string, number>; moments: Record<string, Moment>;
  skin: THREE.Texture; normal: THREE.Texture; hair: THREE.Texture; eye: THREE.Texture;
};
export type Frame = {
  x: number; z: number; heading: number; seconds: number; dt: number; playing: boolean;
  /** Where the ball is (null: no ball). */
  ball: THREE.Vector3 | null;
  /** Marking an opponent who has the ball. */
  guard: boolean;
  /** Has the ball in the hands. */
  holding: boolean;
};
export type Player = {
  root: THREE.Object3D; tag: THREE.Sprite; keeper: boolean; actions: Action[]; update: (f: Frame) => void; dispose: () => void;
  /** World position between the hands. */
  hands: (out: THREE.Vector3) => THREE.Vector3;
  /** World position of a ball being dribbled: pushed ahead on every right-foot touch. */
  dribble: (out: THREE.Vector3) => THREE.Vector3;
};

let loading: Promise<Assets> | null = null;
/** Downloaded once and shared by every player; stays in memory after the view closes. */
export function loadPlayer(): Promise<Assets> {
  const texture = async (url: string, color: boolean) => {
    const t = await new THREE.TextureLoader().loadAsync(url);
    t.flipY = false; // glTF convention
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  loading ??= Promise.all([
    new GLTFLoader().loadAsync(modelUrl), texture(skinUrl, true), texture(normalUrl, false), texture(hairUrl, true), texture(eyeUrl, true),
    document.fonts.load('700 40px "Barlow Condensed"'), // shirt numbers are painted on a canvas
  ]).then(([gltf, skin, normal, hair, eye]) => {
    const model = gltf.scene.getObjectByName("player")!;
    const clips = Object.fromEntries(gltf.animations.map((c) => [c.name, c])) as Assets["clips"];
    return { scene: model, clips, speeds: model.userData.speeds, courses: model.userData.courses, moments: model.userData.moments, skin, normal, hair, eye };
  }).catch((e) => {
    loading = null; // let the next visit try again
    throw e;
  });
  return loading;
}

const TONES = ["#ffffff", "#c99a7f", "#8f6552", "#ffe6d8", "#6b4a3d"];
const HAIR = ["#5c4636", "#2a211c", "#1a1615", "#a5835c", "#1f1a18"];

/** Paints shirt, shorts and socks. The layout is defined in tools/build-player.mjs. */
function paintKit(piece: Piece, pixels: number, anisotropy: number) {
  const { color, text } = kit(piece), away = piece.team === "b", coach = piece.k === "t", keeper = piece.k === "g";
  const S = 1024, cv = document.createElement("canvas");
  cv.width = cv.height = pixels;
  const c = cv.getContext("2d")!;
  c.scale(pixels / S, pixels / S);
  const trim = away ? "#20242a" : text === "#fff" ? "#ffffff" : "#16181a";
  const shorts = coach ? "#1b1e21" : keeper ? "#16181a" : away ? "#20242a" : "#f7f7f4";
  const X = (back: number, x: number) => (back * 0.5 + ((back ? -x : x) / 1.04 + 0.5) * 0.5) * S;
  const V = (v: number) => (1 - v) * S;
  const shirtY = (y: number) => V(0.5 + ((y - 0.85) / 0.75) * 0.5), shortsY = (y: number) => V(0.2 + ((y - 0.45) / 0.6) * 0.28), sockY = (y: number) => V((y / 0.5) * 0.19);
  const box = (back: number, x1: number, x2: number, y1: number, y2: number) => {
    const a = X(back, x1), b = X(back, x2);
    c.fillRect(Math.min(a, b), y2, Math.abs(b - a), y1 - y2);
  };
  const write = (t: string, back: number, x: number, y: number, meters: number, fill: string) => {
    c.save();
    c.translate(X(back, x), shirtY(y));
    c.scale(492 / 1000, 683 / 1000); // the atlas has more pixels per meter vertically
    c.fillStyle = fill; c.font = `700 ${meters * 1000}px "Barlow Condensed", sans-serif`;
    c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(t, 0, 0);
    c.restore();
  };
  c.fillStyle = color; c.fillRect(0, 0, S, S / 2);
  c.fillStyle = shorts; c.fillRect(0, S / 2, S, S * 0.31);
  c.fillStyle = coach ? shorts : away ? "#f5f5f2" : color; c.fillRect(0, S * 0.805, S, S * 0.2);
  for (const back of [0, 1]) {
    c.fillStyle = trim;
    if (!keeper && !coach) for (const s of [-1, 1]) box(back, s * 0.358, s * 0.5, shirtY(0.85), shirtY(1.6)); // cuffs
    c.globalAlpha = 0.16; c.fillStyle = "#000";
    for (const s of [-1, 1]) box(back, s * 0.115, s * 0.2, shirtY(0.85), shirtY(1.33)); // darker side panels
    c.globalAlpha = 1; c.fillStyle = trim;
    c.beginPath(); // collar
    c.ellipse(X(back, 0), shirtY(1.53), 0.105 * 492, (back ? 0.03 : 0.085) * 683, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = away || coach ? "#0f6b3e" : color;
    for (const s of [-1, 1]) box(back, s * 0.135, s * 0.165, shortsY(0.45), shortsY(1.05));
    if (!coach) { c.fillStyle = trim; box(back, -0.3, 0.3, sockY(0.4), sockY(0.425)); box(back, -0.3, 0.3, sockY(0.355), sockY(0.38)); }
  }
  const label = shirtText(piece);
  write(label, 1, 0, 1.19, label.length > 2 ? 0.17 : 0.3, text);
  write(KINDS[piece.k].name.toUpperCase(), 1, 0, 1.385, 0.062, text);
  if (!coach) write(label, 0, 0, 1.17, label.length > 2 ? 0.08 : 0.12, text);
  c.fillStyle = text; c.beginPath(); c.ellipse(X(0, 0.075), shirtY(1.33), 11, 17, 0, 0, Math.PI * 2); c.fill(); // crest
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return { texture: t, shorts, trim };
}

function buildTag(piece: Piece, scale: number) {
  const { color, text } = kit(piece), cv = document.createElement("canvas");
  cv.width = 160; cv.height = 96;
  const c = cv.getContext("2d")!;
  c.fillStyle = color; c.strokeStyle = "#0b1a10"; c.lineWidth = 5;
  c.beginPath(); c.roundRect(20, 5, 120, 60, 26); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(66, 74); c.lineTo(94, 74); c.lineTo(80, 92); c.closePath(); c.fill();
  c.fillStyle = text; c.font = '700 46px "Barlow Condensed", sans-serif';
  c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(shirtText(piece), 80, 37);
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
  tag.scale.set(0.62 * scale, 0.37 * scale, 1);
  return tag;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Eased interpolation through [time, value] keys. */
function keys(t: number, k: [number, number][]) {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (t < k[i][0]) return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * smooth(k[i - 1][0], k[i][0], t);
  return k[k.length - 1][1];
}
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

let knit: THREE.Texture | null = null;
export function createPlayer(assets: Assets, piece: Piece, index: number, scale: number, quality: Quality): Player {
  const Q = QUALITY[quality], rich = quality !== "leve";
  const keeper = piece.k === "g", coach = piece.k === "t", body = clone(assets.scene);
  const paint = paintKit(piece, Q.texture, Q.anisotropy), { color } = kit(piece), owned: { dispose: () => void }[] = [paint.texture];
  const loose: Loose = { sway: { value: new THREE.Vector3() }, clock: { value: 0 } };
  const mat = (o: THREE.MeshPhysicalMaterialParameters, part?: "cloth" | "hair") => { const m = surface({ roughness: 0.82, metalness: 0, ...o }, rich); if (part) loosen(m, part, loose); owned.push(m); return m; };
  knit ??= weave();
  const cloth = mat({ map: paint.texture, side: THREE.DoubleSide, normalMap: knit, normalScale: new THREE.Vector2(0.35, 0.35), sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color("#ffffff"), specularIntensity: 0.5 }, "cloth");
  const hair = mat({ map: assets.hair, color: HAIR[index % HAIR.length], side: THREE.DoubleSide, roughness: 0.6 }, "hair");
  const buzz = index % 2 === 1;
  const wear: Record<string, THREE.Material | null> = {
    Skin: mat({ map: assets.skin, normalMap: assets.normal, color: TONES[(index * 2 + 1) % TONES.length], roughness: 0.55, specularIntensity: 0.6 }),
    Shirt: cloth, Shorts: cloth, Socks: coach ? null : cloth,
    Boots: mat({ color: ["#15181a", "#f2f2ee", "#d8ff3e", "#ff5a36"][coach ? 0 : index % 4], roughness: 0.4, clearcoat: 0.7, clearcoatRoughness: 0.25 }),
    Sleeves: keeper || coach ? mat({ color }) : null, Gloves: keeper ? mat({ color: "#f4f4f0" }) : null, Pants: coach ? mat({ color: paint.shorts }) : null,
    Eyes: mat({ map: assets.eye, roughness: 0.08, clearcoat: 1 }), Brows: hair, Hair: buzz ? null : hair, Buzz: buzz ? mat({ color: "#1d1714", roughness: 1 }) : null,
  };
  const drop: THREE.Object3D[] = [], bones: Record<string, THREE.Bone> = {};
  body.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones[o.name] = o as THREE.Bone;
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    const w = wear[m.name];
    if (!w) return void drop.push(m);
    m.material = w;
    if (Q.smoothBody) m.geometry = subdivide(m.geometry);
    m.castShadow = true;
    m.receiveShadow = m.name !== "Eyes";
    m.frustumCulled = false; // bounds come from the rest pose
  });
  drop.forEach((o) => o.removeFromParent());

  const lean = new THREE.Group(), root = new THREE.Group();
  lean.add(body);
  root.add(lean);
  const size = scale * (0.97 + ((index * 7) % 5) * 0.012); // not everybody is the same height
  root.scale.setScalar(size);
  const tag = buildTag(piece, scale);

  const mixer = new THREE.AnimationMixer(body), D = (n: keyof Assets["clips"]) => assets.clips[n].duration;
  const play = (n: keyof Assets["clips"]) => { const a = mixer.clipAction(assets.clips[n]); a.play(); a.timeScale = 0; a.setEffectiveWeight(0); return a; };
  const GAITS: Gait[] = ["walk", "jog", "sprint", "shuffleL", "shuffleR"];
  const idle = play("idle"), guardPose = play("guard"), gaits = Object.fromEntries(GAITS.map((g) => [g, play(g)])) as Record<Gait, THREE.AnimationAction>;
  const shots = Object.fromEntries((["pass", "drive", "shot", "slide", "throw", "stumble"] as OneShot[]).map((n) => [n, play(n)])) as Record<OneShot, THREE.AnimationAction>;

  // Extra rotations on top of the clips, given in the player's own axes (x left, y up, z forward).
  const base = new Map<THREE.Bone, THREE.Quaternion>(), hipBase = new THREE.Vector3();
  const parent = new THREE.Quaternion(), extra = new THREE.Quaternion();
  let posed = false;
  function turn(name: string, axis: THREE.Vector3, angle: number) {
    if (Math.abs(angle) < 1e-4) return;
    const b = bones[name];
    parent.identity();
    for (let p = b.parent; p && p !== lean; p = p.parent) parent.premultiply(p.quaternion);
    extra.setFromAxisAngle(axis, angle);
    b.quaternion.premultiply(parent).premultiply(extra).premultiply(parent.invert());
  }

  // Two-bone inverse kinematics: puts a hand on a point of the world.
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), axis = new THREE.Vector3();
  const spin = new THREE.Quaternion(), worldQ = new THREE.Quaternion(), keep = new THREE.Quaternion();
  function rotateWorld(b: THREE.Bone, q: THREE.Quaternion) {
    b.parent!.getWorldQuaternion(worldQ);
    b.quaternion.premultiply(worldQ).premultiply(q).premultiply(worldQ.invert());
    b.updateMatrixWorld(true);
  }
  function reach(side: "l" | "r", target: THREE.Vector3, weight: number) {
    if (weight < 0.01) return;
    const upper = bones["upperarm_" + side], lower = bones["lowerarm_" + side], hand = bones["hand_" + side];
    const upperBefore = upper.quaternion.clone(), lowerBefore = lower.quaternion.clone();
    upper.getWorldPosition(va); lower.getWorldPosition(vb); hand.getWorldPosition(vc);
    const l1 = va.distanceTo(vb), l2 = vb.distanceTo(vc), d = clamp(va.distanceTo(target), Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.995);
    u.subVectors(vb, va); w.subVectors(vc, vb);
    axis.crossVectors(u, w);
    if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0).applyQuaternion(body.getWorldQuaternion(worldQ)).negate();
    axis.normalize();
    const bend = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
    rotateWorld(lower, spin.setFromAxisAngle(axis, bend - u.angleTo(w)));
    hand.getWorldPosition(vc);
    rotateWorld(upper, spin.setFromUnitVectors(u.subVectors(vc, va).normalize(), w.subVectors(target, va).normalize()));
    if (weight < 1) {
      keep.copy(upper.quaternion); upper.quaternion.copy(upperBefore).slerp(keep, weight);
      keep.copy(lower.quaternion); lower.quaternion.copy(lowerBefore).slerp(keep, weight);
      upper.updateMatrixWorld(true);
    }
  }

  // How each move is played: clip (if any) and seconds of fade around the moment of contact.
  const CLIP: Partial<Record<Move, OneShot>> = { pass: "pass", drive: "drive", cross: "drive", shot: "shot", slide: "slide", throw: "throw", stumble: "stumble" };
  const WINDOW: Record<Move, [number, number]> = {
    pass: [-0.5, 0.6], drive: [-0.5, 0.7], cross: [-0.5, 0.7], shot: [-0.55, 0.8], header: [-0.5, 0.45], throw: [-0.3, 0.75],
    trap: [-0.25, 0.3], chest: [-0.35, 0.4], slide: [-0.8, 0.4], poke: [-0.35, 0.4], lunge: [-0.35, 0.45], stumble: [-0.05, 2.25], catch: [-0.45, 1.1], dive: [-0.45, 2.1], beaten: [-0.45, 9],
  };
  const STRIKES: Move[] = ["pass", "drive", "cross", "shot"];

  const vel = new THREE.Vector2(), acc = new THREE.Vector2(), aimAt = new THREE.Vector3(), chest = new THREE.Vector3(), palm = new THREE.Vector3();
  let last: Frame | null = null, facing = 0, twist = 0, phase = (index * 0.37) % 1, clock = index * 0.9, tiltX = 0, tiltZ = 0, marking = 0, hold = 0, look = 0, nod = 0, pace = 0;
  const actions: Action[] = [], lag = new THREE.Vector3(), lagSpeed = new THREE.Vector3(), lagGoal = new THREE.Vector3();
  let thud = 0, high = 0;

  function update(f: Frame) {
    const dt = Math.max(f.dt, 1e-3), ease = (rate: number) => 1 - Math.exp(-dt * rate);
    const heading = Math.PI - f.heading; // heading 0 looks into the pitch (-z); the model looks to +z
    if (!last) facing = heading;
    clock += dt;

    // --- ground movement
    const vx = f.playing && last ? (f.x - last.x) / dt / size : 0, vz = f.playing && last ? (f.z - last.z) / dt / size : 0;
    const px = vel.x, pz = vel.y;
    vel.x += (vx - vel.x) * ease(14); vel.y += (vz - vel.y) * ease(14);
    acc.x += ((vel.x - px) / dt - acc.x) * ease(7); acc.y += ((vel.y - pz) / dt - acc.y) * ease(7);
    const speed = vel.length(), course = speed > 0.15 ? Math.atan2(vel.x, vel.y) : heading;
    pace = speed;

    // --- the move happening now: the one closest to its moment
    let act: Action | null = null, t = 0;
    if (f.playing) for (const a of player.actions) {
      const s = f.seconds - a.time, [from, to] = WINDOW[a.type];
      if (s > from && s < to && (!act || Math.abs(s) < Math.abs(t))) { act = a; t = s; }
    }
    const type = act?.type, [from, to] = act ? WINDOW[act.type] : [0, 1];
    const env = act ? smooth(from, from + 0.2, t) * (1 - smooth(to - 0.3, to, t)) : 0; // 0 to 1 and back around the move
    const saving = type === "catch" || type === "dive" || type === "beaten";

    marking += ((f.guard && !act ? 1 : 0) - marking) * ease(5);
    hold += ((f.holding ? 1 : 0) - hold) * ease(f.holding ? 9 : 5);

    // --- facing. Players look where they run; only the keeper and markers move sideways or backwards.
    const toBall = f.ball ? Math.atan2(f.ball.x - f.x, f.ball.z - f.z) : heading;
    let want = heading + wrap(course - heading) * (keeper ? smooth(3, 5.5, speed) * 0.4 : smooth(0.6, 1.8, speed));
    want += wrap(toBall - want) * marking * (1 - smooth(5, 7.5, speed)) * 0.9;
    if (act && !saving) {
      const target = type === "trap" || type === "chest" || type === "slide" || type === "poke" || type === "lunge" || type === "header" && t < 0 ? Math.atan2(act.dx, -act.dy) : type === "stumble" ? facing : Math.atan2(act.dx, -act.dy);
      want += clamp(wrap(target - want), -1.7, 1.7) * env * (type === "trap" ? 0.6 : 1);
    }
    facing += wrap(want - facing) * ease(act ? 14 : 9);

    let side = speed > 0.4 ? wrap(course - facing) : 0, forward = 1;
    const lateral = marking * smooth(0.6, 1.0, Math.abs(side)) * (1 - smooth(2.2, 2.6, Math.abs(side))), shuffle: Gait = side > 0 ? "shuffleL" : "shuffleR";
    if (lateral < 0.5 && Math.abs(side) > 1.75) { side = wrap(side - Math.PI); forward = -1; }
    const hipTurn = lateral >= 0.5 ? side - assets.courses[shuffle] : side;
    twist += (clamp(hipTurn, -1.2, 1.2) - twist) * ease(9);

    // --- clips: gaits advance exactly with the ground covered, one-shots with the clock of the drill
    const clip = type && CLIP[type], over = clip ? env : type === "header" || type === "chest" || type === "poke" || type === "lunge" || saving ? env * 0.75 : 0;
    const s = assets.speeds, toJog = smooth(s.walk, 3.6, speed), toSprint = smooth(s.jog, s.sprint, speed), go = smooth(0.1, 0.9, speed) * (1 - over);
    const mix: Record<Gait, number> = {
      walk: go * (1 - lateral) * (1 - toJog), jog: go * (1 - lateral) * toJog * (1 - toSprint), sprint: go * (1 - lateral) * toJog * toSprint,
      shuffleL: shuffle === "shuffleL" ? go * lateral : 0, shuffleR: shuffle === "shuffleR" ? go * lateral : 0,
    };
    const total = GAITS.reduce((m, g) => m + mix[g], 0);
    if (total > 0.001) {
      const stride = GAITS.reduce((m, g) => m + (mix[g] / total) * s[g] * D(g), 0);
      phase = (phase + (forward * speed * dt) / stride + 1) % 1;
    }
    if (posed) { // the mixer only rewrites bones whose clip value changed, so undo our extras first
      base.forEach((q, b) => b.quaternion.copy(q));
      bones.pelvis.position.copy(hipBase);
    }
    for (const g of GAITS) { gaits[g].time = phase * D(g); gaits[g].setEffectiveWeight(mix[g]); }
    for (const n in shots) shots[n as OneShot].setEffectiveWeight(0);
    const solo = clip ? env : 0, rest = Math.max(0, 1 - total - solo);
    if (clip) { shots[clip].time = clamp((type === "stumble" ? 0 : assets.moments[clip].at) + t, 0, D(clip) - 0.001); shots[clip].setEffectiveWeight(solo); }
    idle.time = clock % D("idle"); idle.setEffectiveWeight(rest * (1 - marking));
    guardPose.time = (clock * 0.55) % D("guard"); guardPose.setEffectiveWeight(rest * marking);
    mixer.update(0);
    for (const n in bones) { const b = bones[n], q = base.get(b); if (q) q.copy(b.quaternion); else base.set(b, b.quaternion.clone()); }
    hipBase.copy(bones.pelvis.position);
    posed = true;
    let drop = 0, roll = 0, hop = 0, shiftX = 0, shiftZ = 0;

    // --- hips follow the run, chest stays on the play, eyes on the ball
    const free = 1 - solo;
    turn("pelvis", Y, twist * free);
    for (const b of ["spine_01", "spine_02", "spine_03"]) turn(b, Y, -twist * 0.31 * free);
    const far = f.ball ? Math.hypot(f.ball.x - f.x, f.ball.z - f.z) : 0;
    const gaze = f.ball && far > 0.3 ? clamp(wrap(toBall - facing), -1.25, 1.25) : 0, down = f.ball ? clamp(Math.atan2(1.6 * size - f.ball.y, Math.max(far, 0.6)), -0.6, 0.55) : 0;
    look += (gaze - look) * ease(6); nod += (down - nod) * ease(6);
    const eyes = type === "dive" || type === "beaten" || type === "stumble" ? 0 : 1;
    turn("spine_03", Y, look * 0.15 * eyes); turn("neck_01", Y, look * 0.35 * eyes); turn("Head", Y, look * 0.4 * eyes); turn("Head", X, nod * 0.6 * eyes);

    // Moves the body so that `local` (player axes) is where the ball is: feet and head really meet it.
    const c = Math.cos(facing), n = Math.sin(facing);
    const meet = (lx: number, lz: number, amount: number, most = 1) => {
      const wx = act!.bx - f.x, wz = -act!.by - f.z, x = (wx * c - wz * n) / size - lx, z = (wx * n + wz * c) / size - lz, k = Math.min(1, most / (Math.hypot(x, z) || 1));
      shiftX += x * k * amount; shiftZ += z * k * amount;
    };
    if (type && STRIKES.includes(type)) { const m = assets.moments[clip!]; meet(m.x, m.z + 0.16, smooth(-0.45, -0.05, t) * (1 - smooth(0.05, 0.6, t))); }
    if (type === "slide") { const m = assets.moments.slide; meet(m.x, m.z + 0.1, smooth(-0.6, 0, t) * (1 - smooth(0.05, 0.4, t)), 1.3); }

    // --- keeper on his toes
    const ready = keeper ? (f.ball ? 1 - smooth(22, 32, far) * 0.8 : 0.4) * (1 - smooth(0.8, 3, speed)) * (1 - hold) * (saving ? 1 - smooth(-0.35, -0.1, t) : 1 - solo) : 0;
    if (ready > 0.01) {
      for (const l of ["l", "r"]) {
        const o = l === "l" ? 1 : -1;
        turn("thigh_" + l, X, -0.6 * ready); turn("thigh_" + l, Z, 0.16 * o * ready); turn("calf_" + l, X, 1.0 * ready); turn("foot_" + l, X, -0.4 * ready);
        turn("upperarm_" + l, X, -0.5 * ready); turn("upperarm_" + l, Z, 0.4 * o * ready); turn("lowerarm_" + l, X, -0.75 * ready);
      }
      turn("spine_01", X, 0.3 * ready); turn("neck_01", X, -0.22 * ready);
      drop += (0.12 + Math.abs(Math.sin(clock * 5)) * 0.02) * ready;
    }

    const arms = (raise: number, open: number) => { for (const l of ["l", "r"]) { turn("upperarm_" + l, X, -raise); turn("upperarm_" + l, Z, (l === "l" ? 1 : -1) * open); } };
    const legs = (thigh: number, calf: number) => { for (const l of ["l", "r"]) { turn("thigh_" + l, X, -thigh); turn("calf_" + l, X, calf); } };
    if (type === "trap") { // cushion with the inside of the right foot
      const e = keys(t, [[-0.25, 0], [0, 1], [0.3, 0]]);
      turn("thigh_r", X, -0.55 * e); turn("thigh_r", Y, -0.5 * e); turn("calf_r", X, 0.45 * e); turn("calf_l", X, 0.25 * e); turn("thigh_l", X, -0.12 * e);
      arms(0, 0.45 * e);
      meet(-0.12, 0.42, e * 0.8, 0.8);
    } else if (type === "chest") { // lean back, arms wide, give with the ball
      const e = keys(t, [[-0.35, 0], [-0.02, 1], [0.12, 0.8], [0.4, 0]]);
      turn("spine_01", X, -0.28 * e); turn("spine_03", X, -0.2 * e); arms(0.2 * e, 0.85 * e); turn("lowerarm_l", X, -0.6 * e); turn("lowerarm_r", X, -0.6 * e);
      legs(0.35 * e, 0.65 * e); drop += 0.07 * e;
      meet(0, 0.24, e, 1.1);
    } else if (type === "poke" || type === "lunge") { // standing tackle: long step into the ball
      const e = keys(t, [[-0.35, 0], [0, 1], [0.12, 1], [0.4, 0]]);
      turn("thigh_r", X, -0.95 * e); turn("calf_r", X, 0.35 * e); turn("thigh_l", X, 0.35 * e); turn("calf_l", X, 0.6 * e);
      turn("spine_01", X, 0.25 * e); arms(0.1 * e, 0.65 * e); drop += 0.16 * e;
      meet(-0.1, 0.8, e, type === "lunge" ? 0.3 : 1); // a lunge falls short
    } else if (type === "header") { // crouch, jump, arch, snap through the ball
      const arch = keys(t, [[-0.5, 0], [-0.12, -0.5], [0.04, 0.45], [0.25, 0.2], [0.45, 0]]), load = keys(t, [[-0.5, 0], [-0.32, 1], [-0.18, 0], [0.24, 0], [0.32, 0.6], [0.45, 0]]), air = keys(t, [[-0.24, 0], [0, 1], [0.27, 0]]);
      turn("spine_01", X, arch * 0.5); turn("spine_02", X, arch * 0.4); turn("neck_01", X, arch * 0.6);
      legs(0.75 * load - 0.25 * air, 1.35 * load + 0.75 * air); arms(0.75 * air - 0.5 * load, 0.55 * air); turn("lowerarm_l", X, -1.1 * air); turn("lowerarm_r", X, -1.1 * air);
      drop += 0.17 * load; hop = 0.34 * air;
      meet(0, 0.14, keys(t, [[-0.4, 0], [-0.02, 1], [0.05, 1], [0.45, 0]]), 1.2);
    }

    // --- saves. The arms are solved below, onto the ball itself.
    let grip = 0;
    if (act && saving) {
      const across = (act.dx * c + act.dy * n) / size, up = f.ball ? f.ball.y / size : 0.5; // across: ball to the keeper's left (+) or right (-)
      if (type === "catch") {
        const e = keys(t, [[-0.45, 0], [-0.02, 1], [0.35, 0.8], [1.1, 0]]), bow = smooth(1.3, 0.3, up);
        legs(0.8 * e * bow, 1.45 * e * bow); turn("spine_01", X, 0.55 * e * bow); drop += 0.3 * e * bow;
        hop = up > 1.7 ? 0.35 * keys(t, [[-0.25, 0], [0, 1], [0.27, 0]]) : 0;
        meet(0, 0.42, e, 0.9);
        grip = smooth(-0.4, -0.05, t);
      } else {
        const d = Math.sign(across) || 1, down = type === "beaten" ? 1 : 1 - smooth(1.05, 1.75, t), fly = smooth(-0.42, 0.08, t) * down, near = d > 0 ? "l" : "r", away = d > 0 ? "r" : "l";
        roll = -d * 1.42 * fly;
        meet(d * 1.95, 0.1, fly, 1.7);
        hop = keys(t, [[-0.42, 0], [-0.06, Math.max(0.42, clamp(up, 0, 1.3))], [0.26, 0.13], [1.05, 0.13], [1.7, 0]]);
        if (type === "beaten") hop = keys(t, [[-0.42, 0], [-0.06, 0.45], [0.26, 0.13], [9, 0.13]]);
        arms(2.75 * fly, -0.1 * fly);
        turn("thigh_" + near, X, -0.75 * fly); turn("calf_" + near, X, 1.1 * fly); turn("thigh_" + away, X, 0.15 * fly); turn("calf_" + away, X, 0.35 * fly);
        const rise = keys(t, [[1.05, 0], [1.4, 1], [2.0, 0]]) * (type === "beaten" ? 0 : 1); // gets up through a crouch
        legs(0.9 * rise, 1.6 * rise); turn("spine_01", X, 0.5 * rise); drop += 0.32 * rise;
        grip = type === "dive" ? smooth(-0.3, -0.03, t) : 0;
      }
    }
    bones.pelvis.position.z -= drop; // the armature is z-up

    // --- whole body leans into acceleration and turns
    const calm = act ? 1 - env : 1, push = acc.y * c + acc.x * n, sway = acc.x * c - acc.y * n;
    tiltX += (clamp(push * 0.016, -0.2, 0.24) * calm - tiltX) * ease(8);
    tiltZ += (clamp(-sway * 0.018, -0.3, 0.3) * calm - tiltZ) * ease(8);
    lean.rotation.set(tiltX, 0, tiltZ + roll);
    lean.position.set(shiftX, hop, shiftZ);
    root.position.set(f.x, 0, f.z);
    root.rotation.y = facing;

    // --- weight: longer in the air, compressed when he lands
    if (f.playing && high > 0.12 && hop < high * 0.5) { thud = Math.min(1, high * 2.4); high = 0; } else high = Math.max(hop, high * (hop > 0.01 ? 1 : 0));
    thud *= Math.exp(-dt * 9);
    const heavy = Math.max(thud * 0.13, type === "header" || type === "dive" ? 0 : drop * 0.12) - Math.min(0.05, hop * 0.1);
    lean.scale.set(1 + heavy * 0.5, 1 - heavy, 1 + heavy * 0.5);

    // --- secondary movement: a spring drags cloth and hair behind the body
    lagGoal.set(-vel.x * 0.007 - acc.x * 0.0035, hop * -0.1, -vel.y * 0.007 - acc.y * 0.0035).multiplyScalar(size).clampLength(0, 0.1 * size);
    for (let left = dt; left > 0; left -= 0.016) { const h = Math.min(left, 0.016); lagSpeed.addScaledVector(va.subVectors(lagGoal, lag), 140 * h).multiplyScalar(Math.exp(-7 * h)); lag.addScaledVector(lagSpeed, h); }
    loose.sway.value.copy(lag);
    loose.clock.value = clock;

    // --- hands: meet the ball, then bring it to the chest
    const grab = Math.max(grip * (saving && t < 0 ? 1 : 0), hold * (type === "throw" ? 1 - smooth(-0.3, -0.12, t) : 1));
    if (grab > 0.01) {
      root.updateMatrixWorld(true);
      bones.spine_03.getWorldPosition(chest);
      const hug = saving ? smooth(0.12, 0.6, t) : 1;
      chest.addScaledVector(va.set(0, 0, 1).transformDirection(lean.matrixWorld), 0.34 * size).addScaledVector(vb.set(0, 1, 0).transformDirection(lean.matrixWorld), 0.02 * size);
      if (act && saving && t >= 0) aimAt.lerpVectors(palm, chest, hug); // palm: where it was caught
      else if (act && saving && f.ball) aimAt.copy(f.ball);
      else aimAt.copy(chest);
      if (act && saving && t < 0 && f.ball) palm.copy(f.ball);
      const half = va.set(1, 0, 0).transformDirection(lean.matrixWorld).multiplyScalar(0.13 * size).clone(), left = aimAt.clone().add(half), right = aimAt.clone().sub(half);
      reach("l", left, grab); reach("r", right, grab);
    }
    tag.position.set(f.x + (shiftX * c + shiftZ * n) * size, 2.12 * size + hop * size * (roll ? 0 : 1), f.z + (-shiftX * n + shiftZ * c) * size);
    last = f;
  }

  const player: Player = {
    root, tag, keeper, actions, update,
    hands(out) {
      bones.middle_01_l.getWorldPosition(va); bones.middle_01_r.getWorldPosition(vb);
      return out.addVectors(va, vb).multiplyScalar(0.5);
    },
    dribble(out) {
      const since = (phase + 0.5) % 1, ahead = 0.5 + 4 * since * (1 - since) * 0.55 * smooth(0.5, 5, pace); // the right foot leads at phase .5
      return out.set(root.position.x + (Math.sin(facing) * ahead - Math.cos(facing) * 0.1) * size, 0, root.position.z + (Math.cos(facing) * ahead + Math.sin(facing) * 0.1) * size);
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(body);
      owned.forEach((o) => o.dispose());
      body.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).skeleton.dispose(); });
      root.removeFromParent(); // geometry and skin textures are shared: they stay loaded
    },
  };
  return player;
}
