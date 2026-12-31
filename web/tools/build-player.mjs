// Builds src/assets/player.glb from free sources (see src/assets/CREDITS.md):
//   node tools/build-player.mjs <Universal Base Characters/Male.glb> <AnimationLibrary_Godot_Standard.gltf>
//        <UAL2_Standard.glb> <folder with CMU mocap .bvh files>
// 1. Dresses the body: shirt, shorts, socks, boots... are cut from its own surface, smoothed and
//    pushed outwards, so they inherit the skin weights and bend with it.
// 2. Retargets the clips we need to its skeleton: running, slide and throw from Quaternius,
//    real soccer kicks and defensive footwork from the CMU motion capture database.
import fs from "node:fs";
import * as THREE from "three";
import { BVHLoader } from "three/addons/loaders/BVHLoader.js";
import { load, save } from "./gltf-io.mjs";

const [bodyFile, clipFile, clipFile2, mocap] = process.argv.slice(2);
const model = await load(bodyFile), library = await load(clipFile), library2 = await load(clipFile2);
model.scene.updateMatrixWorld(true);
library.scene.updateMatrixWorld(true);
library2.scene.updateMatrixWorld(true);

let body;
const parts = [];
model.scene.traverse((o) => { if (o.isSkinnedMesh) { parts.push(o); if (o.name.includes("Body")) body = o; } });

// ---------- clothes
const G = body.geometry, A = G.attributes;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const vertex = (i) => {
  const w = new Map();
  for (let k = 0; k < 4; k++) { const b = A.skinWeight.getComponent(i, k); if (b > 0) w.set(A.skinIndex.getComponent(i, k), b); }
  return { p: new THREE.Vector3().fromBufferAttribute(A.position, i), n: new THREE.Vector3().fromBufferAttribute(A.normal, i), uv: [A.uv.getX(i), A.uv.getY(i)], w };
};
const mix = (a, b, t) => {
  const w = new Map();
  for (const [j, v] of a.w) w.set(j, v * (1 - t));
  for (const [j, v] of b.w) w.set(j, (w.get(j) ?? 0) + v * t);
  return { p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t).normalize(), uv: [lerp(a.uv[0], b.uv[0], t), lerp(a.uv[1], b.uv[1], t)], w };
};
const all = Array.from({ length: A.position.count }, (_, i) => vertex(i));
const triangles = [];
for (let i = 0; i < G.index.count; i += 3) triangles.push([0, 1, 2].map((k) => all[G.index.getX(i + k)]));

/** Keeps the part of each polygon where f(p) >= 0. */
function clip(polys, f) {
  const out = [];
  for (const poly of polys) {
    const next = [];
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length], fa = f(a.p), fb = f(b.p);
      if (fa >= 0) next.push(a);
      if (fa >= 0 !== fb >= 0) next.push(mix(a, b, fa / (fa - fb)));
    });
    if (next.length > 2) out.push(next);
  }
  return out;
}
const fan = (polys) => polys.flatMap((p) => p.slice(2).map((_, i) => [p[0], p[i + 1], p[i + 2]]));
const key = (p) => `${Math.round(p.x * 5e3)},${Math.round(p.y * 5e3)},${Math.round(p.z * 5e3)}`;

/** Cuts a garment, irons out the anatomy under it, then lifts it off the skin. */
function garment(planes, { smooth = 0, lift, fix }) {
  const tris = fan(planes.reduce(clip, triangles));
  const ids = new Map(), points = [], faces = [];
  for (const t of tris) {
    const f = t.map((v) => {
      const k = key(v.p);
      if (!ids.has(k)) { ids.set(k, points.length); points.push({ ...v, p: v.p.clone() }); }
      return ids.get(k);
    });
    if (new Set(f).size === 3) faces.push(f);
  }
  const edges = new Map(), near = points.map(() => new Set()), rim = points.map(() => new Set());
  for (const f of faces) for (let i = 0; i < 3; i++) {
    const a = f[i], b = f[(i + 1) % 3], e = Math.min(a, b) + "_" + Math.max(a, b);
    edges.set(e, (edges.get(e) ?? 0) + 1); near[a].add(b); near[b].add(a);
  }
  for (const [e, n] of edges) if (n === 1) { const [a, b] = e.split("_").map(Number); rim[a].add(b); rim[b].add(a); }
  for (let s = 0; s < smooth; s++) {
    const next = points.map((v, i) => {
      const around = [...(rim[i].size ? rim[i] : near[i])]; // hems only slide along themselves
      const c = around.reduce((m, j) => m.add(points[j].p), new THREE.Vector3()).divideScalar(around.length);
      return v.p.clone().lerp(c, 0.5);
    });
    points.forEach((v, i) => v.p.copy(next[i]));
  }
  const normals = () => {
    points.forEach((v) => v.n.set(0, 0, 0));
    const u = new THREE.Vector3(), w = new THREE.Vector3();
    for (const [a, b, c] of faces) {
      u.subVectors(points[b].p, points[a].p).cross(w.subVectors(points[c].p, points[a].p));
      for (const i of [a, b, c]) points[i].n.add(u);
    }
    points.forEach((v) => v.n.normalize());
  };
  normals();
  points.forEach((v) => { const from = v.p.clone(); v.p.addScaledVector(v.n, lift(v.p)); fix?.(v.p, from); });
  normals();
  return faces.map((f) => f.map((i) => points[i]));
}

function geometry(tris, uv) {
  const seen = new Map(), idx = [], pos = [], nor = [], uvs = [], ji = [], jw = [];
  for (const t of tris) {
    const back = t[0].n.z + t[1].n.z + t[2].n.z < 0;
    for (const v of t) {
      const [s, q] = uv ? uv(v.p, back) : v.uv, k = `${key(v.p)}|${s.toFixed(4)},${q.toFixed(4)}`;
      if (!seen.has(k)) {
        seen.set(k, pos.length / 3);
        pos.push(...v.p.toArray()); nor.push(...v.n.toArray()); uvs.push(s, q);
        const w = [...v.w].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = w.reduce((m, x) => m + x[1], 0);
        for (let i = 0; i < 4; i++) { ji.push(w[i]?.[0] ?? 0); jw.push((w[i]?.[1] ?? 0) / sum); }
      }
      idx.push(seen.get(k));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(ji, 4));
  g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(jw, 4));
  return g;
}

// Kit atlas: left half = front, right half = back (mirrored so numbers read correctly).
// Rows: shirt v .5-1, shorts v .2-.48, socks v 0-.19. src/drill/player.ts paints it: keep in sync.
const atlas = (row) => (p, back) => [(back ? 0.5 : 0) + ((back ? -p.x : p.x) / 1.04 + 0.5) * 0.5, row(p.y)];
const shirtRow = (y) => 0.5 + clamp01((y - 0.85) / 0.75) * 0.5;
const shortsRow = (y) => 0.2 + clamp01((y - 0.45) / 0.6) * 0.28;
const sockRow = (y) => clamp01(y / 0.5) * 0.19;

const collar = (p) => 1.485 - (p.y + 0.35 * p.z - 0.5 * Math.min(Math.abs(p.x), 0.3));
const arm = (x) => (p) => Math.abs(p.x) - x, notArm = (x) => (p) => x - Math.abs(p.x);
const above = (y) => (p) => p.y - y, below = (y) => (p) => y - p.y;
const apart = (p, from) => { if (from.y < 0.86 && Math.abs(from.x) > 0.004) p.x = Math.sign(from.x) * Math.max(0.006, p.x * Math.sign(from.x)); };

const shirt = garment([above(0.9), notArm(0.385), collar], {
  smooth: 5,
  lift: (p) => (Math.abs(p.x) > 0.2 ? 0.013 + 0.026 * clamp01((Math.abs(p.x) - 0.2) / 0.18) : 0.013 + 0.026 * clamp01((1.32 - p.y) / 0.3)),
});
const shorts = garment([above(0.56), below(1.0), notArm(0.3)], { smooth: 6, lift: (p) => 0.013 + 0.036 * clamp01((0.92 - p.y) / 0.34), fix: apart });
const socks = garment([above(0.07), below(0.455)], { smooth: 1, lift: () => 0.006 });
const boots = garment([below(0.12)], { smooth: 5, lift: () => 0.014, fix: (p) => { p.y = Math.max(-0.004, p.y); } });
const sleeves = garment([arm(0.36), notArm(0.725)], { smooth: 3, lift: () => 0.014 });
const gloves = garment([arm(0.7)], { smooth: 1, lift: () => 0.009 });
const pants = garment([above(0.06), below(0.62), notArm(0.3)], { smooth: 4, lift: () => 0.024, fix: apart });
const buzz = garment([(p) => p.y - 0.9 * p.z - 1.665], { smooth: 0, lift: () => 0.004 });
const skin = [
  ...fan([(p) => 0.03 - collar(p) - 0.0, notArm(0.2)].reduce(clip, triangles).filter((t) => t[0].p.y > 1.35)),
  ...fan(clip(triangles, arm(0.29))),
  ...fan([above(0.42), below(0.7), notArm(0.3)].reduce(clip, triangles)),
];

const player = new THREE.Group();
player.name = "player";
const rig = model.scene.getObjectByName("root");
rig.parent.updateMatrixWorld(true);
rig.applyMatrix4(rig.parent.matrixWorld);
player.add(rig);
const add = (name, g) => {
  const m = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({ name }));
  m.name = name;
  player.add(m);
  m.bind(body.skeleton, new THREE.Matrix4());
  console.log(name.padEnd(8), g.index.count / 3, "triangles");
};
add("Skin", geometry(skin));
add("Shirt", geometry(shirt, atlas(shirtRow)));
add("Shorts", geometry(shorts, atlas(shortsRow)));
add("Socks", geometry(socks, atlas(sockRow)));
add("Boots", geometry(boots)); add("Sleeves", geometry(sleeves)); add("Gloves", geometry(gloves));
add("Pants", geometry(pants)); add("Buzz", geometry(buzz));
for (const [from, to] of [["Eyes", "Eyes"], ["Eyebrows", "Brows"], ["Hair", "Hair"]]) {
  const g = parts.find((p) => p.name.includes(from)).geometry;
  for (const n of Object.keys(g.attributes)) if (n.startsWith("color")) g.deleteAttribute(n);
  add(to, g);
}

// ---------- animations
const FPS = 30;
const names = { hips: "pelvis", spine001: "spine_01", spine002: "spine_02", spine003: "spine_03", neck: "neck_01", head: "Head" };
for (const [s, t] of [["L", "l"], ["R", "r"]]) {
  Object.assign(names, { [`shoulder${s}`]: `clavicle_${t}`, [`upper_arm${s}`]: `upperarm_${t}`, [`forearm${s}`]: `lowerarm_${t}`, [`hand${s}`]: `hand_${t}`, [`thigh${s}`]: `thigh_${t}`, [`shin${s}`]: `calf_${t}`, [`foot${s}`]: `foot_${t}`, [`toe${s}`]: `ball_${t}` });
  for (const f of ["index", "middle", "ring", "pinky"]) for (const n of [1, 2, 3]) names[`f_${f}0${n}${s}`] = `${f}_0${n}_${t}`;
  for (const n of [1, 2, 3]) names[`thumb0${n}${s}`] = `thumb_0${n}_${t}`;
}
player.updateMatrixWorld(true);
const quat = (o) => o.getWorldQuaternion(new THREE.Quaternion()), place = (o) => o.getWorldPosition(new THREE.Vector3());
const links = Object.entries(names).map(([s, t]) => {
  const src = library.scene.getObjectByName("DEF-" + s), dst = player.getObjectByName(t);
  if (!src || !dst) throw new Error(`Missing bone ${s} -> ${t}`);
  return { src, dst, restSrc: quat(src).invert(), restDst: quat(dst) };
});
const bone = (n) => links.find((l) => l.dst.name === n);
const hips = bone("pelvis"), footS = bone("foot_l").src, footD = bone("foot_l").dst;
const srcHip = place(hips.src), dstHip = place(hips.dst), srcFoot = place(footS).y, dstFoot = place(footD).y;
const ratio = (dstHip.y - dstFoot) / (srcHip.y - srcFoot);
const mixer = new THREE.AnimationMixer(library.scene);

function retarget(from, to) {
  const source = library.animations.find((c) => c.name === from), n = Math.round(source.duration * FPS);
  mixer.stopAllAction();
  mixer.clipAction(source).play();
  const frames = [];
  for (let f = 0; f < n; f++) {
    mixer.setTime((f / n) * source.duration);
    library.scene.updateMatrixWorld(true);
    const hip = place(hips.src).sub(srcHip).multiplyScalar(ratio);
    hips.dst.position.copy(hips.dst.parent.worldToLocal(new THREE.Vector3(dstHip.x + hip.x, dstFoot + (place(hips.src).y - srcFoot) * ratio, dstHip.z + hip.z)));
    for (const l of links) { // parents come before children in `names`
      const world = quat(l.src).multiply(l.restSrc).multiply(l.restDst);
      l.dst.quaternion.copy(quat(l.dst.parent).invert().multiply(world));
      l.dst.updateMatrixWorld(true);
    }
    frames.push({ q: links.map((l) => l.dst.quaternion.clone()), hip: hips.dst.position.clone(), foot: place(footD) });
  }
  // Every gait starts with the left foot furthest ahead, so they can be blended in step.
  const start = frames.reduce((m, f, i) => (f.foot.z > frames[m].foot.z ? i : m), 0);
  const loop = Array.from({ length: n + 1 }, (_, i) => frames[(start + i) % n]), times = loop.map((_, i) => i / FPS);
  const tracks = links.map((l, i) => {
    const keys = loop.map((f) => f.q[i]);
    keys.forEach((q, k) => { if (k && q.dot(keys[k - 1]) < 0) { keys[k] = q.clone(); keys[k].set(-q.x, -q.y, -q.z, -q.w); } });
    const still = keys.every((q) => Math.abs(q.dot(keys[0])) > 0.99999);
    return new THREE.QuaternionKeyframeTrack(`${l.dst.name}.quaternion`, still ? [0] : times, (still ? [keys[0]] : keys).flatMap((q) => q.toArray()));
  });
  tracks.push(new THREE.VectorKeyframeTrack("pelvis.position", times, loop.flatMap((f) => f.hip.toArray())));
  // Ground speed: how fast the planted foot moves backwards. Playing at this rate means no sliding.
  const low = Math.min(...frames.map((f) => f.foot.y)), planted = [];
  frames.forEach((f, i) => { const g = frames[(i + 1) % n]; if (f.foot.y < low + 0.03 && g.foot.z < f.foot.z) planted.push((f.foot.z - g.foot.z) * FPS); });
  const speed = planted.length ? planted.sort((a, b) => a - b)[Math.floor(planted.length / 2)] : 0;
  console.log(to.padEnd(8), (n / FPS).toFixed(2) + "s", speed.toFixed(2), "m/s", "foot min", low.toFixed(3));
  return { clip: new THREE.AnimationClip(to, n / FPS, tracks), speed };
}
const gaits = [["Idle_Loop", "idle"], ["Walk_Loop", "walk"], ["Jog_Fwd_Loop", "jog"], ["Sprint_Loop", "sprint"]].map(([a, b]) => retarget(a, b));
const speeds = Object.fromEntries(gaits.map((c) => [c.clip.name, +c.speed.toFixed(2)])), clips = gaits.map((c) => c.clip);

/** Turns sampled poses ({ q: per link, hip }) into a clip, dropping bones that never move. */
function bake(name, frames, fps) {
  const times = frames.map((_, i) => i / fps);
  const tracks = links.map((l, i) => {
    const keys = frames.map((f) => f.q[i].clone());
    keys.forEach((q, k) => { if (k && q.dot(keys[k - 1]) < 0) q.set(-q.x, -q.y, -q.z, -q.w); });
    const still = keys.every((q) => Math.abs(q.dot(keys[0])) > 0.99999);
    return new THREE.QuaternionKeyframeTrack(`${l.dst.name}.quaternion`, still ? [0] : times, (still ? [keys[0]] : keys).flatMap((q) => q.toArray()));
  });
  tracks.push(new THREE.VectorKeyframeTrack("pelvis.position", times, frames.flatMap((f) => f.hip.toArray())));
  const clip = new THREE.AnimationClip(name, (frames.length - 1) / fps, tracks);
  clips.push(clip);
  return clip;
}
const apply = (f) => { links.forEach((l, i) => l.dst.quaternion.copy(f.q[i])); hips.dst.position.copy(f.hip); player.updateMatrixWorld(true); };
const limb = (n) => player.getObjectByName(n), round = (v) => +v.toFixed(3);
const moments = {}, courses = {};
/** Records when the action happens (peak of `score`) and where that hand or foot is, in the player's axes. */
function moment(clip, frames, fps, boneName, score) {
  let best = 0, top = -Infinity, last = null;
  frames.forEach((f, i) => {
    apply(f);
    const p = place(limb(boneName)), v = last ? score(p, p.clone().sub(last).multiplyScalar(fps)) : -Infinity;
    if (v > top) { top = v; best = i; }
    last = p;
  });
  if (boneName === "foot_r") best = Math.min(frames.length - 1, best + 1); // the ball leaves just after the peak
  apply(frames[best]);
  const p = place(limb(boneName));
  moments[clip.name] = { at: round(best / fps), x: round(p.x), y: round(p.y), z: round(p.z) };
  console.log(clip.name.padEnd(8), clip.duration.toFixed(2) + "s", "peak", moments[clip.name]);
}

// --- second Quaternius library: same rig, same bone names, clips already in place
const mixer2 = new THREE.AnimationMixer(library2.scene);
const links2 = links.map((l) => { const src = library2.scene.getObjectByName(l.dst.name); return { src, inv: quat(src).invert() }; });
const hip2 = links2[links.indexOf(hips)].src, hip2Rest = place(hip2);
function sample2(name, from = 0, to = Infinity) {
  const c = library2.animations.find((x) => x.name === name), end = Math.min(to, c.duration), frames = [];
  mixer2.stopAllAction();
  mixer2.clipAction(c).play();
  for (let t = from; t < end - 1e-3; t += 1 / FPS) {
    mixer2.setTime(t);
    library2.scene.updateMatrixWorld(true);
    const at = place(hip2);
    hips.dst.position.copy(hips.dst.parent.worldToLocal(new THREE.Vector3(at.x - hip2Rest.x, dstHip.y * (at.y / hip2Rest.y), at.z - hip2Rest.z)));
    links.forEach((l, i) => { l.dst.quaternion.copy(quat(l.dst.parent).invert().multiply(quat(links2[i].src).multiply(links2[i].inv).multiply(l.restDst))); l.dst.updateMatrixWorld(true); });
    frames.push({ q: links.map((l) => l.dst.quaternion.clone()), hip: hips.dst.position.clone() });
  }
  return frames;
}
const slide = [...sample2("Slide_Start"), ...sample2("Slide_Loop", 0, 0.3), ...sample2("Slide_Exit")];
const slideClip = bake("slide", slide, FPS);
const ahead = (n) => { apply(slide[Math.round(0.83 * FPS)]); return place(limb(n)).z; };
moment(slideClip, slide, FPS, ahead("foot_l") > ahead("foot_r") ? "foot_l" : "foot_r", (p) => p.z);
const toss = sample2("OverhandThrow");
moment(bake("throw", toss, FPS), toss, FPS, "hand_r", (p, v) => v.z);
{ // knocked down, then back on his feet; the join is blended
  const fall = sample2("Hit_Knockback"), up = sample2("LayToIdle"), n = 6;
  for (let i = 0; i < n; i++) { const a = fall[fall.length - n + i], b = up[0], w = (i + 1) / (n + 1); a.q.forEach((q, k) => q.slerp(b.q[k], w)); a.hip.lerp(b.hip, w); }
  bake("stumble", [...fall, ...up], FPS);
}

// --- CMU motion capture. Its skeleton rests differently, so bones are matched by direction.
const CMU = {
  pelvis: ["Hips"], spine_01: ["LowerBack", "Spine", "spine_02"], spine_02: ["Spine", "Spine1", "spine_03"], spine_03: ["Spine1", "Neck", "neck_01"], neck_01: ["Neck1"], Head: ["Head"],
};
for (const [S, t] of [["Left", "l"], ["Right", "r"]]) Object.assign(CMU, {
  [`clavicle_${t}`]: [`${S}Shoulder`, `${S}Arm`, `upperarm_${t}`], [`upperarm_${t}`]: [`${S}Arm`, `${S}ForeArm`, `lowerarm_${t}`], [`lowerarm_${t}`]: [`${S}ForeArm`, `${S}Hand`, `hand_${t}`], [`hand_${t}`]: [`${S}Hand`],
  [`thigh_${t}`]: [`${S}UpLeg`, `${S}Leg`, `calf_${t}`], [`calf_${t}`]: [`${S}Leg`, `${S}Foot`, `foot_${t}`], [`foot_${t}`]: [`${S}Foot`, `${S}ToeBase`, `ball_${t}`], [`ball_${t}`]: [`${S}ToeBase`],
});
const idleFrame = clips[0].tracks; // relaxed fingers come from the idle clip
function openBvh(file) {
  const { skeleton, clip } = new BVHLoader().parse(fs.readFileSync(`${mocap}/${file}.bvh`, "utf8"));
  const root = skeleton.bones[0], find = Object.fromEntries(skeleton.bones.map((b) => [b.name, b]));
  const m = new THREE.AnimationMixer(root);
  const leg = find.LeftLeg.position.length() + find.LeftFoot.position.length();
  m.clipAction(clip).play();
  for (const l of links) l.dst.quaternion.copy(quat(l.dst.parent).invert().multiply(l.restDst)), l.dst.updateMatrixWorld(true);
  hips.dst.position.copy(hips.dst.parent.worldToLocal(dstHip.clone())); player.updateMatrixWorld(true);
  const map = links.map((l) => {
    const c = CMU[l.dst.name];
    if (!c) return null;
    const fix = new THREE.Quaternion();
    if (c[1]) fix.setFromUnitVectors(place(limb(c[2])).sub(place(l.dst)).normalize(), find[c[1]].position.clone().normalize());
    return { bone: find[c[0]], fix };
  });
  const scale = (place(limb("thigh_l")).y - place(limb("foot_l")).y) / leg;
  return {
    find, scale, duration: clip.duration,
    seek(t) { m.setTime(Math.min(Math.max(t, 0), clip.duration - 1e-4)); root.updateMatrixWorld(true); },
    /** Pose at t, turned by yaw so the action faces +z. Horizontal travel is removed: the drill moves the player. */
    pose(t, yaw) {
      this.seek(t);
      const turnY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      hips.dst.position.copy(hips.dst.parent.worldToLocal(new THREE.Vector3(0, place(root).y * scale, 0)));
      links.forEach((l, i) => {
        if (map[i]) l.dst.quaternion.copy(quat(l.dst.parent).invert().multiply(turnY.clone().multiply(quat(map[i].bone)).multiply(map[i].fix).multiply(l.restDst)));
        else l.dst.quaternion.fromArray(idleFrame.find((x) => x.name === `${l.dst.name}.quaternion`).values);
        l.dst.updateMatrixWorld(true);
      });
      return { q: links.map((l) => l.dst.quaternion.clone()), hip: hips.dst.position.clone() };
    },
  };
}
/** Puts the lowest foot of the clip on the grass. */
function ground(frames) {
  const lows = frames.map((f) => { apply(f); return Math.min(place(limb("ball_l")).y, place(limb("ball_r")).y); }).sort((a, b) => a - b);
  const lift = 0.012 - lows[Math.floor(lows.length * 0.1)];
  frames.forEach((f) => { f.hip.z += lift; }); // the armature is z-up
  return frames;
}
const KICK_FPS = 40;
function kick(name, file, before, after) {
  const b = openBvh(file), toe = b.find.RightToeBase;
  let best = 0, hit = 0, dir = 0, last = null;
  for (let t = 0.1; t < b.duration; t += 1 / 120) {
    b.seek(t);
    const p = place(toe), v = last && p.clone().sub(last);
    if (v && v.length() > best) { best = v.length(); hit = t; dir = Math.atan2(v.x, v.z); }
    last = p;
  }
  const frames = [];
  for (let t = hit - before; t <= hit + after; t += 1 / KICK_FPS) frames.push(b.pose(t, -dir));
  ground(frames);
  moment(bake(name, frames, KICK_FPS), frames, KICK_FPS, "foot_r", (_, v) => v.length());
}
kick("pass", "10_02", 0.55, 0.75);
kick("drive", "10_03", 0.55, 0.75);
kick("shot", "11_01", 0.6, 0.9);

/** Finds the most seamless stride of sideways footwork and closes it into a loop. */
function shuffle(name, file, from, to, still) {
  const b = openBvh(file), at = [];
  for (let t = from; t <= to; t += 1 / 60) {
    b.seek(t);
    const hip = place(b.find.Hips), side = place(b.find.LeftUpLeg).sub(place(b.find.RightUpLeg));
    at.push({ t, hip, side, feet: ["LeftToeBase", "RightToeBase", "LeftLeg", "RightLeg"].map((n) => place(b.find[n]).sub(hip)) });
  }
  let best = null;
  for (let i = 0; i < at.length; i++) for (let j = i + (still ? 30 : 24); j < Math.min(at.length, i + (still ? 60 : 66)); j++) {
    const gap = at[i].feet.reduce((m, p, k) => m + p.distanceTo(at[j].feet[k]), 0) * b.scale, go = at[i].hip.distanceTo(at[j].hip) * b.scale / (at[j].t - at[i].t);
    const cost = gap - (still ? 0 : go * 0.45);
    if (!best || cost < best.cost) best = { cost, i, j, gap, go };
  }
  const A = at[best.i], B = at[best.j], side = A.side.clone().add(B.side), yaw = -(Math.atan2(side.x, side.z) - Math.PI / 2);
  const travel = B.hip.clone().sub(A.hip).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiplyScalar(b.scale), len = B.t - A.t, n = Math.round(len * FPS), frames = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * len, f = b.pose(A.t + t, yaw), w = Math.max(0, (i / n - 0.7) / 0.3);
    if (w > 0) { const g = b.pose(Math.max(0, A.t + t - len), yaw); f.q.forEach((q, k) => q.slerp(g.q[k], w)); f.hip.lerp(g.hip, w); }
    frames.push(f);
  }
  frames[n] = { q: frames[0].q.map((q) => q.clone()), hip: frames[0].hip.clone() };
  bake(name, ground(frames), n / len);
  speeds[name] = round(Math.hypot(travel.x, travel.z) / len);
  courses[name] = round(Math.atan2(travel.x, travel.z)); // direction of travel relative to the hips, + is left
  console.log(name.padEnd(8), len.toFixed(2) + "s", "gap", best.gap.toFixed(2), "travel", travel.x.toFixed(2), travel.z.toFixed(2), speeds[name], "m/s", "from", A.t.toFixed(2));
}
shuffle("shuffleL", "78_26", 0.45, 1.75);
shuffle("shuffleR", "78_27", 0.45, 1.75);
shuffle("guard", "78_26", 1.75, 2.7, true);
Object.assign(player.userData, { speeds, moments, courses });

for (const l of links) l.dst.quaternion.copy(quat(l.dst.parent).invert().multiply(l.restDst)), l.dst.updateMatrixWorld(true);
hips.dst.position.copy(hips.dst.parent.worldToLocal(dstHip.clone()));
const size = await save(new URL("../src/assets/player.glb", import.meta.url), player, clips);
console.log("player.glb", Math.round(size / 1024), "KB");
