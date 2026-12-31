// 3D view of a drill: pitch, goals, ball and cameras. The figures live in player.ts.
// Scene axes: x = drill x, z = -drill y (the goal line is z = 0), y = up. Units are meters.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { LightProbeGridWebGL } from "three/addons/lighting/LightProbeGridWebGL.js";
import { FIGURE, choreograph, isPerson, trailColor, travels, wallSize, type Choreography, type FieldMode, type Piece, type Smart } from "./model";
import { ballMaps, surface, turf } from "./fx";
import type { Plans } from "./plans";
import { QUALITY, type Quality } from "./look";
import { createPlayer, loadPlayer, type Player } from "./player";
import { createPipeline } from "./render";

export type Camera = "tv" | "jogador" | "ataque" | "lateral" | "gol" | "cima";
type Actor = { index: number; root: THREE.Object3D; player?: Player; spin?: (dx: number, dz: number) => void; stretch?: (dir: THREE.Vector3, k: number) => void };

/** Figures are drawn a bit larger than life on bigger views, or they would vanish. */
const CENTER: Record<FieldMode, number> = { area: -10, meio: -25, campo: -52 };
const REACH: Record<FieldMode, number> = { area: 1, meio: 1.9, campo: 3.3 };

const mat = (color: string, roughness = 0.75) => new THREE.MeshStandardMaterial({ color, roughness });
function mesh(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  return o;
}
function group(x: number, y: number, z: number, ...children: THREE.Object3D[]) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (children.length) g.add(...children);
  return g;
}
function canvasTexture(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  paint(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function buildBall(radius: number, detail: number) {
  const maps = ballMaps(detail >= 96 ? 1024 : 512), geo = new THREE.SphereGeometry(radius, detail, Math.round(detail * 0.75));
  const ball = mesh(geo, surface({
    map: maps.color, normalMap: maps.normal, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.3,
    displacementMap: maps.seam, displacementScale: radius * 0.035, displacementBias: -radius * 0.035, // the seams really sink in
  }));
  // The outer group stretches along the flight without disturbing how the ball turns inside it.
  const inner = group(0, 0, 0, ball), shape = group(0, radius, 0, inner), axis = new THREE.Vector3(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 0, 1);
  const spin = (dx: number, dz: number) => {
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-5) return;
    ball.quaternion.premultiply(turn.setFromAxisAngle(axis.set(dz / dist, 0, -dx / dist), dist / radius));
  };
  const stretch = (dir: THREE.Vector3, k: number) => { // k > 0: drawn out along dir; k < 0: squashed against it
    if (dir.lengthSq() > 1e-8) { shape.quaternion.setFromUnitVectors(up, axis.copy(dir).normalize()); inner.quaternion.copy(shape.quaternion).invert(); }
    shape.scale.set(1 - k * 0.45, 1 - k * 0.45, 1 + k);
  };
  return { root: group(0, 0, 0, shape), spin, stretch };
}

function buildCone(scale: number) {
  const orange = mat("#ff6a00", 0.55);
  const root = group(0, 0, 0,
    mesh(new THREE.BoxGeometry(0.36, 0.03, 0.36), orange, 0, 0.015),
    mesh(new THREE.CylinderGeometry(0.03, 0.14, 0.42, 24), orange, 0, 0.23),
    mesh(new THREE.CylinderGeometry(0.075, 0.104, 0.11, 24), mat("#ffffff"), 0, 0.24));
  root.scale.setScalar(scale);
  return root;
}

function buildGoal(w: number, h: number, d: number, bar: number) {
  const white = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.28, metalness: 0.35 }), root = new THREE.Group();
  const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const o = mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 12), white);
    o.position.copy(a).add(b).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    root.add(o);
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), top = d * 0.45;
  for (const s of [-1, 1]) {
    rod(V((s * w) / 2, 0, 0), V((s * w) / 2, h, 0), bar);
    rod(V((s * w) / 2, h, 0), V((s * w) / 2, h, top), bar * 0.5);
    rod(V((s * w) / 2, h, top), V((s * w) / 2, 0, d), bar * 0.5);
  }
  rod(V(-w / 2, h, 0), V(w / 2, h, 0), bar);
  rod(V(-w / 2, 0, d), V(w / 2, 0, d), bar * 0.5);

  const net: number[] = [], gap = Math.max(0.12, w / 34), line = (a: number[], b: number[]) => net.push(...a, ...b);
  const depth = (y: number) => d + (top - d) * (y / h);
  const nx = Math.round(w / gap), ny = Math.round(h / gap), nz = Math.max(2, Math.round(top / gap));
  for (let i = 0; i <= nx; i++) { const x = -w / 2 + (w * i) / nx; line([x, 0, d], [x, h, top]); line([x, h, top], [x, h, 0]); }
  for (let i = 0; i <= ny; i++) {
    const y = (h * i) / ny, z = depth(y);
    line([-w / 2, y, z], [w / 2, y, z]);
    for (const s of [-1, 1]) line([(s * w) / 2, y, 0], [(s * w) / 2, y, z]);
  }
  for (let i = 0; i <= nz; i++) {
    const z = (top * i) / nz;
    line([-w / 2, h, z], [w / 2, h, z]);
    for (const s of [-1, 1]) line([(s * w) / 2, 0, z], [(s * w) / 2, h, z]);
  }
  const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(net, 3));
  root.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.5, depthWrite: false })));
  return root;
}

/** Free kick wall: training figures side by side, facing z. */
function buildWall(count: number, f: number) {
  const root = new THREE.Group(), body = new THREE.MeshStandardMaterial({ color: "#f2b705", roughness: 0.55 }), base = mat("#23282b", 0.6);
  const torso = new THREE.CapsuleGeometry(0.19, 0.42, 6, 20).scale(1, 1, 0.55), head = new THREE.SphereGeometry(0.115, 20, 16), leg = new THREE.CapsuleGeometry(0.065, 0.66, 4, 12), foot = new THREE.CylinderGeometry(0.2, 0.22, 0.05, 24);
  for (let i = 0; i < count; i++) root.add(group((i - (count - 1) / 2) * 0.5, 0, 0, mesh(torso, body, 0, 1.2), mesh(head, body, 0, 1.69), mesh(leg, body, -0.09, 0.47), mesh(leg, body, 0.09, 0.47), mesh(foot, base, 0, 0.025)));
  root.scale.setScalar(f);
  return root;
}

function buildPitch(quality: Quality) {
  const root = new THREE.Group();
  const flat = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(geo.rotateX(-Math.PI / 2), m);
    o.position.set(x, y, z);
    o.receiveShadow = true;
    root.add(o);
  };
  flat(new THREE.PlaneGeometry(700, 700), mat("#2f6643", 1), 0, -0.02, -52);
  const blades = canvasTexture(256, 256, (c) => {
    c.fillStyle = "#dfeadb";
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const g = 205 + Math.random() * 50;
      c.fillStyle = `rgb(${g - 12},${g},${g - 18})`;
      c.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 3.5);
    }
  });
  blades.wrapS = blades.wrapT = THREE.RepeatWrapping;
  blades.repeat.set(26, 2.5);
  blades.anisotropy = QUALITY[quality].anisotropy;
  const Q = QUALITY[quality], relief = quality === "leve" ? null : turf(Q.texture / 2);
  for (const t of relief ? [relief.normal, relief.rough] : []) { t.repeat.set(26, 2.5); t.anisotropy = Q.anisotropy; }
  const grass = (color: string) => surface({ color, map: blades, roughness: 1, ...(relief && { normalMap: relief.normal, normalScale: new THREE.Vector2(0.55, 0.55), roughnessMap: relief.rough }) }, false);
  const light = grass("#47885a"), dark = grass("#3a774c"); // the bounced light adds to the green
  for (let i = -1; i < 15; i++) flat(new THREE.PlaneGeometry(78, 7.5), i % 2 ? dark : light, 0, 0, -(i + 0.5) * 7.5);

  const white = new THREE.MeshBasicMaterial({ color: "#f4f8f4" }), W = 0.12, Y = 0.012;
  const h = (x1: number, x2: number, y: number) => flat(new THREE.PlaneGeometry(Math.abs(x2 - x1) + W, W), white, (x1 + x2) / 2, Y, -y);
  const v = (x: number, y1: number, y2: number) => flat(new THREE.PlaneGeometry(W, Math.abs(y2 - y1) + W), white, x, Y, -(y1 + y2) / 2);
  const arc = (x: number, y: number, r: number, from = 0, len = Math.PI * 2) => flat(new THREE.RingGeometry(r - W / 2, r + W / 2, 72, 1, from, len), white, x, Y, -y);
  h(-34, 34, 0); h(-34, 34, 105); h(-34, 34, 52.5); v(-34, 0, 105); v(34, 0, 105);
  arc(0, 52.5, 9.15);
  flat(new THREE.CircleGeometry(0.2, 20), white, 0, Y, -52.5);
  const open = Math.acos(5.5 / 9.15); // the "D" is the part of the circle outside the box
  for (const s of [1, -1]) {
    const y = (d: number) => (s === 1 ? d : 105 - d);
    v(-20.16, y(0), y(16.5)); v(20.16, y(0), y(16.5)); h(-20.16, 20.16, y(16.5));
    v(-9.16, y(0), y(5.5)); v(9.16, y(0), y(5.5)); h(-9.16, 9.16, y(5.5));
    flat(new THREE.CircleGeometry(0.18, 20), white, 0, Y, -y(11));
    arc(0, y(11), 9.15, (s * Math.PI) / 2 - open, open * 2);
    const goal = buildGoal(7.32, 2.44, 2, 0.07);
    if (s === -1) { goal.position.z = -105; goal.rotation.y = Math.PI; }
    root.add(goal);
  }
  return root;
}

/** Path on the grass: solid for people, dashed for the ball. */
function buildTrail(q: Piece, width: number) {
  const pts: THREE.Vector2[] = [];
  q.pts.forEach((p, i) => {
    if (!i) return;
    const a = q.pts[i - 1], n = p.cx != null ? 16 : 1;
    if (a.x === p.x && a.y === p.y) return;
    const c = new THREE.QuadraticBezierCurve(new THREE.Vector2(a.x, -a.y), new THREE.Vector2(p.cx ?? (a.x + p.x) / 2, -(p.cy ?? (a.y + p.y) / 2)), new THREE.Vector2(p.x, -p.y));
    pts.push(...c.getPoints(n).slice(pts.length ? 1 : 0));
  });
  const root = new THREE.Group(), dash = q.k === "b" ? width * 5 : Infinity;
  const m = new THREE.MeshBasicMaterial({ color: trailColor(q), transparent: true, opacity: 0.6, depthWrite: false });
  const put = (geo: THREE.BufferGeometry, x: number, z: number, angle: number) => {
    const o = new THREE.Mesh(geo.rotateX(-Math.PI / 2), m);
    o.position.set(x, 0.025, z);
    o.rotation.y = angle;
    root.add(o);
  };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], len = a.distanceTo(b), ang = Math.atan2(-(b.y - a.y), b.x - a.x);
    const parts = Number.isFinite(dash) ? Math.max(1, Math.round(len / (dash * 1.8))) : 1;
    for (let j = 0; j < parts; j++) {
      const f = (j + 0.5) / parts;
      put(new THREE.PlaneGeometry(parts > 1 ? (len / parts) * 0.55 : len, width), a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, ang);
    }
    if (i === pts.length - 1) put(new THREE.CircleGeometry(width * 4, 3), b.x, b.y, ang);
  }
  return root;
}

function free(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    for (const x of ([] as THREE.Material[]).concat(m.material ?? [])) {
      for (const t of ["map", "normalMap", "roughnessMap", "displacementMap"] as const) (x as THREE.MeshStandardMaterial)[t]?.dispose();
      x.dispose();
    }
  });
}

/** A plain sky over grass: what shiny things reflect. */
function reflections(renderer: THREE.WebGLRenderer) {
  const maker = new THREE.PMREMGenerator(renderer), room = new THREE.Scene(), geo = new THREE.SphereGeometry(50, 32, 16), p = geo.attributes.position, col: number[] = [], c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 50; c.set(y < 0 ? "#2b6b41" : "#dff0fb").lerp(new THREE.Color(y < 0 ? "#24583a" : "#5fa3d8"), Math.abs(y)); col.push(c.r, c.g, c.b); }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })), sun = new THREE.Mesh(new THREE.SphereGeometry(3, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff1d6").multiplyScalar(14) }));
  sun.position.set(-20, 38, 16);
  room.add(sky, sun);
  const made = maker.fromScene(room, 0.02);
  free(room); maker.dispose();
  return made;
}

export async function createScene(host: HTMLElement, time: { current: number }, quality: Quality) {
  const Q = QUALITY[quality];
  const assets = await loadPlayer();
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" }); // throws when WebGL is missing
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  host.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#a9d3ec");
  scene.fog = new THREE.Fog("#a9d3ec", 110, 260);
  const sky = new THREE.HemisphereLight("#e6f3ff", "#2c5c3b", 1.5);
  scene.add(sky);
  const sun = new THREE.DirectionalLight("#fff1d6", 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target, buildPitch(quality));
  const mirror = quality !== "leve" ? reflections(renderer) : null;
  if (mirror) { scene.environment = mirror.texture; scene.environmentIntensity = 0.45; }

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 600);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2 - 0.03; // never below the grass
  controls.minDistance = 3;
  controls.maxDistance = 170;

  const pipeline = createPipeline(renderer, scene, camera, quality);
  const probes: LightProbeGridWebGL[] = [];
  /**
   * Global illumination: probes over the pitch look around them and keep the light that arrives after bouncing
   * on the grass and in the sky. Everything that moves takes its indirect light from the probes near it.
   */
  function gather() {
    if (!Q.gi) return;
    world.visible = false;
    probes.push(new LightProbeGridWebGL(96, 9, 134, 6, 3, 8), new LightProbeGridWebGL(720, 30, 720, 3, 2, 3)); // the pitch, and a coarse one so the light does not end at its edge
    probes[0].priority = 1;
    for (const g of probes) { g.position.set(0, g.height / 2 - 0.2, -52.5); scene.add(g); }
    const old = sky.intensity, shiny = scene.environmentIntensity;
    sky.intensity = 0; scene.environmentIntensity = 0; // measured, not guessed
    for (const g of [...probes].reverse()) { g.bake(renderer, scene, { cubemapSize: 16, near: 0.1, far: 320, bounces: Q.bounces }); g.intensity = 0.8; }
    sky.intensity = old * 0.1; scene.environmentIntensity = shiny;
    world.visible = true;
  }

  let mode: FieldMode = "area", actors: Actor[] = [], world = new THREE.Group(), view: Camera = "tv", motion: Choreography = choreograph([], "area"), ball = -1, held = false;
  const focus = new THREE.Vector3(), shift = new THREE.Vector3();
  const shown = new THREE.Vector3(), goal = new THREE.Vector3(), slack = new THREE.Vector3(); // ball on screen, where it should be, and the gap being closed
  let owner = "";
  scene.add(world);

  const course = new THREE.Vector3(), lastBall = new THREE.Vector3(), kick = new THREE.Vector3();
  let chased = -1, shooting = false;

  /** What the TV camera follows: the ball, pulled a little towards the middle of the view. */
  function aim(out: THREE.Vector3) {
    const z = CENTER[mode];
    if (view === "jogador") { // whoever has the ball, or had it last
      const has = motion.holder(time.current);
      if (has) chased = has.piece;
      const i = actors[chased]?.player ? chased : actors.findIndex((a) => a.player);
      if (i >= 0) { const p = motion.pose(i, time.current); return out.set(p.x, 1.1 * FIGURE[mode], -p.y); }
    }
    if (ball < 0) return out.set(0, 0.8, z);
    const p = motion.pose(ball, time.current);
    return out.set(p.x * 0.75, 0.8, -p.y * 0.8 + z * 0.2);
  }
  controls.addEventListener("start", () => { held = true; });
  controls.addEventListener("end", () => { held = false; });

  function look(v: Camera) {
    view = v;
    const z = CENTER[mode], k = REACH[mode] * Math.max(1, 1.35 / camera.aspect);
    controls.target.set(0, 0.8, z);
    if (v === "tv") {
      aim(focus);
      controls.target.copy(focus);
      camera.position.set(focus.x + 15 * k, 11 * k, focus.z); // high enough to read the spaces
      controls.update();
      return;
    }
    if (v === "jogador") {
      const s = FIGURE[mode], away = aim(focus).z > -52.5 && mode === "campo" && motion.team(chased) === "a" ? 1 : -1;
      controls.target.copy(focus);
      camera.position.set(focus.x + 2.5 * s, 3.2 * s, focus.z + away * 6.5 * s);
      controls.update();
      return;
    }
    if (v === "ataque") camera.position.set(0, 7.5 * k, z - 19 * k);
    else if (v === "lateral") camera.position.set(25 * k, 8 * k, z);
    else if (v === "gol") camera.position.set(0, 6.5 * k, 9 + 6 * k);
    else camera.position.set(0, 36 * k, z + 0.05);
    controls.update();
  }

  function setPieces(pieces: Piece[], next: FieldMode, smart: Smart = "", plans: Plans | null = null) {
    const moved = next !== mode;
    mode = next;
    motion = choreograph(pieces, mode, FIGURE[mode], smart, plans);
    ball = pieces.findIndex((q) => q.k === "b");
    if (moved || !actors.length) look(view);
    scene.remove(world);
    actors.forEach((a) => a.player?.dispose());
    free(world);
    world = new THREE.Group();
    const f = FIGURE[mode];
    actors = pieces.map((piece, index) => {
      let made: Omit<Actor, "index">;
      if (isPerson(piece.k)) {
        const player = createPlayer(assets, piece, index, f, quality);
        player.actions = motion.actions.filter((a) => a.piece === index);
        world.add(player.tag);
        made = { root: player.root, player };
      } else if (piece.k === "c") made = { root: buildCone(f) };
      else if (piece.k === "o") made = { root: buildGoal(2.4 * f, 0.9 * f, 0.8 * f, 0.04 * f) };
      else if (piece.k === "w") made = { root: buildWall(wallSize(piece), f) };
      else made = buildBall(0.13 * f, Q.ball);
      world.add(made.root);
      if (travels(piece) && !motion.roles[index] && !motion.thinks[index]) world.add(buildTrail(piece, 0.07 * f));
      return { index, ...made };
    });
    scene.add(world);
    const reach = mode === "area" ? 26 : mode === "meio" ? 45 : 70, cam = sun.shadow.camera;
    sun.target.position.set(0, 0, CENTER[mode]);
    sun.position.set(-reach * 0.6, reach * 1.3, CENTER[mode] + reach * 0.5);
    cam.left = cam.bottom = -reach; cam.right = cam.top = reach; cam.near = 1; cam.far = reach * 3.5;
    cam.updateProjectionMatrix();
  }

  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    const dense = Math.min(devicePixelRatio, 2);
    renderer.setSize(Math.round(w * dense), Math.round(h * dense), false);
    pipeline.resize(Math.round(w * dense), Math.round(h * dense));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const watcher = new ResizeObserver(resize);
  watcher.observe(host);
  resize();
  look(view);

  gather();
  let before = performance.now(), last = time.current;
  const draw = () => {
    if (shooting) return;
    const now = performance.now(), took = now - before, dt = Math.min(0.1, took / 1000), v = time.current;
    before = now;
    const seconds = v, delta = v - last;
    const playing = delta > 0 && delta < 0.4; // a jump (restart, step picked) is not movement
    last = v;
    const f = FIGURE[mode], has = playing ? motion.holder(v) : null, path = ball >= 0 ? motion.pose(ball, v) : null;
    const seen = path ? shown : null;
    // One marker at a time: the closest opponent of whoever has the ball.
    let marker = -1, closest = 6;
    if (has && path && !has.hands) for (const a of actors) {
      if (!a.player || a.player.keeper || motion.team(a.index) === "coach" || motion.team(a.index) === motion.team(has.piece)) continue;
      const p = motion.pose(a.index, v), d = Math.hypot(path.x - p.x, path.y - p.y);
      if (d < closest) { closest = d; marker = a.index; }
    }
    const near = (i: number) => { // told to mark, and already on his man
      const man = motion.marking(i, v);
      if (man < 0) return false;
      const p = motion.pose(i, v), o = motion.pose(man, v);
      return Math.hypot(o.x - p.x, o.y - p.y) < 5;
    };
    for (const a of actors) {
      if (a.index === ball) continue;
      const p = motion.pose(a.index, v), x = p.x, z = -p.y;
      if (a.player) {
        a.player.update({
          x, z, heading: (p.a * Math.PI) / 180, seconds, dt, playing, ball: seen,
          guard: marker === a.index || near(a.index), holding: !!has?.hands && has.piece === a.index,
        });
      } else {
        a.root.position.set(x, 0, z);
        a.root.rotation.y = (-p.a * Math.PI) / 180;
      }
    }
    const ballActor = actors[ball];
    if (path && ballActor) {
      goal.set(path.x, path.h + path.body * f, -path.y);
      const keeper = has && actors[has.piece].player;
      if (keeper && has.hands) { keeper.root.updateMatrixWorld(true); keeper.hands(goal); goal.y -= 0.13 * f; }
      else if (keeper) { // dribbling: on the player's touches, except when the ball arrives or is about to leave
        keeper.dribble(shift);
        shift.y = goal.y;
        goal.lerp(shift, THREE.MathUtils.smoothstep(has.t, 0, 0.25) * (1 - THREE.MathUtils.smoothstep(has.t, 0.75, 1)));
      }
      const now = has ? `${has.piece}${has.hands}` : "";
      if (!playing) slack.set(0, 0, 0);
      else if (now !== owner) slack.subVectors(shown, goal).clampLength(0, 2.5); // glide into the new hold instead of jumping
      owner = now;
      slack.multiplyScalar(Math.exp(-dt * 11));
      goal.add(slack);
      ballActor.spin?.(goal.x - shown.x, goal.z - shown.z);
      shown.copy(goal);
      ballActor.root.position.copy(shown);
    }

    if (path && ballActor) { // the ball flattens against the boot and is drawn out a little by speed
      course.subVectors(shown, lastBall);
      let touch = 0;
      if (playing) for (const a of motion.actions) if (["shot", "drive", "cross", "header"].includes(a.type) && Math.abs(v - a.time) < 0.05) { touch = 1 - Math.abs(v - a.time) / 0.05; kick.set(a.dx, 0, -a.dy).normalize(); }
      if (touch) ballActor.stretch?.(kick, -0.25 * touch);
      else ballActor.stretch?.(course, playing ? Math.min(0.12, Math.max(0, course.length() / delta - 12) * 0.01) : 0);
      lastBall.copy(shown);
    }
    if ((view === "tv" || view === "jogador") && !held) { // glide after the ball, keeping whatever angle and zoom the user chose
      shift.subVectors(aim(focus), controls.target).multiplyScalar(1 - Math.exp(-dt * 2.6));
      controls.target.add(shift);
      camera.position.add(shift);
    }
    controls.update();
    pipeline.render();
    if (took < 200) pipeline.adapt(took);
  };
  renderer.setAnimationLoop(draw);

  /** A high quality still of this moment, as a PNG. */
  async function photo(progress: (p: number) => void) {
    const w = host.clientWidth, h = host.clientHeight, k = Math.min(3840 / w, quality === "leve" ? 2 : 3), from = sun.position.clone(), spread = from.distanceTo(sun.target.position) * 0.018;
    shooting = true;
    renderer.setSize(Math.round(w * k), Math.round(h * k), false);
    try {
      return await pipeline.photo(Math.round(w * k), Math.round(h * k), quality === "leve" ? 32 : 96, (i) => {
        const a = i * 2.3999632, r = Math.sqrt((i % 48) / 48) * spread; // a disc of light instead of a point
        sun.position.set(from.x + Math.cos(a) * r, from.y, from.z + Math.sin(a) * r);
      }, progress);
    } finally {
      sun.position.copy(from);
      shooting = false;
      resize();
    }
  }

  return {
    setPieces,
    look,
    photo,
    get info() { return { ...pipeline.info, probes: probes.length }; },
    dispose() {
      renderer.setAnimationLoop(null);
      watcher.disconnect();
      controls.dispose();
      actors.forEach((a) => a.player?.dispose());
      probes.forEach((g) => g.dispose()); mirror?.dispose(); pipeline.dispose();
      free(scene);
      sun.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // browsers only allow a few of these at a time
      renderer.domElement.remove();
    },
  };
}
