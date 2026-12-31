// Pieces of the 3D look: textures made by code, materials, smoother bodies and loose cloth.
import * as THREE from "three";

/** Turns a height function (0 to 1, tiling) into a normal map. */
function normalFrom(w: number, h: number, height: (x: number, y: number) => number, depth: number) {
  const map = new Float32Array(w * h), data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) map[y * w + x] = height(x, y);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = (a: number, b: number) => map[((b + h) % h) * w + ((a + w) % w)], dx = (at(x - 1, y) - at(x + 1, y)) * depth, dy = (at(x, y - 1) - at(x, y + 1)) * depth, l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    data[i] = (dx / l) * 127 + 128; data[i + 1] = (dy / l) * 127 + 128; data[i + 2] = (1 / l) * 127 + 128; data[i + 3] = 255;
  }
  return texture(data, w, h);
}
function texture(data: Uint8Array, w: number, h: number, color = false) {
  const t = new THREE.DataTexture(data, w, h);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
/** Knitted cloth: small loops in rows. */
export function weave() {
  const t = normalFrom(64, 64, (x, y) => Math.abs(Math.sin((x / 8) * Math.PI)) * 0.6 + Math.abs(Math.sin((y / 8) * Math.PI + (Math.floor(x / 8) % 2) * 1.57)) * 0.4, 1.1);
  t.repeat.set(26, 26);
  return t;
}
/** Grass seen from above: blades leaning at random. Normal and roughness. */
export function turf(size: number) {
  const height = new Float32Array(size * size).fill(0.15);
  for (let i = 0; i < size * size * 0.16; i++) {
    const a = Math.random() * Math.PI * 2, tall = 0.4 + Math.random() * 0.6; let x = Math.random() * size, y = Math.random() * size;
    for (let s = 0; s < 7; s++) { const k = (Math.floor(y + size) % size) * size + (Math.floor(x + size) % size); height[k] = Math.max(height[k], tall * (s / 6)); x += Math.cos(a); y += Math.sin(a); }
  }
  const rough = new Uint8Array(size * size * 4);
  height.forEach((h, i) => { rough[i * 4 + 1] = 255 - h * 95; rough[i * 4 + 3] = 255; });
  return { normal: normalFrom(size, size, (x, y) => height[y * size + x], 1.6), rough: texture(rough, size, size) };
}
/** A classic ball: 12 pentagons and 20 hexagons, with colour, seams that sink in (displacement) and their normals. */
export function ballMaps(w: number) {
  const g = (1 + Math.sqrt(5)) / 2, corner: THREE.Vector3[] = [], face: THREE.Vector3[] = [], h = w / 2;
  for (const a of [-1, 1]) for (const b of [-g, g]) corner.push(new THREE.Vector3(0, a, b).normalize(), new THREE.Vector3(a, b, 0).normalize(), new THREE.Vector3(b, 0, a).normalize());
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) {
    if (corner[i].dot(corner[j]) > 0.4 && corner[j].dot(corner[k]) > 0.4 && corner[i].dot(corner[k]) > 0.4) face.push(corner[i].clone().add(corner[j]).add(corner[k]).normalize());
  }
  const color = new Uint8Array(w * h * 4), seam = new Uint8Array(w * h * 4), p = new THREE.Vector3();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = ((x + 0.5) / w) * Math.PI * 2, v = (1 - (y + 0.5) / h) * Math.PI, i = (y * w + x) * 4;
    p.set(-Math.cos(u) * Math.sin(v), Math.cos(v), Math.sin(u) * Math.sin(v)); // the mapping of SphereGeometry
    let first = -9, second = -9, dark = false;
    const near = (d: number, five: boolean) => { if (d > first) { second = first; first = d; dark = five; } else if (d > second) second = d; };
    for (const c of corner) near(-Math.acos(Math.min(1, c.dot(p))) / 0.35, true); // pentagons are the smaller panels
    for (const c of face) near(-Math.acos(Math.min(1, c.dot(p))) / 0.41, false);
    const edge = Math.min(1, (first - second) / 0.13), deep = edge * edge * (3 - 2 * edge), shade = dark ? 26 : 243;
    color.set([shade * (0.55 + 0.45 * deep), shade * (0.55 + 0.45 * deep), shade * (0.56 + 0.44 * deep), 255], i);
    seam.set([deep * 255, deep * 255, deep * 255, 255], i);
  }
  return { color: texture(color, w, h, true), seam: texture(seam, w, h), normal: normalFrom(w, h, (x, y) => seam[(y * w + x) * 4] / 255, 1.8) };
}

/** A physically based material; without the costly extras (sheen, clear coat...) when not `rich`. */
export function surface(o: THREE.MeshPhysicalMaterialParameters, rich = true): THREE.MeshStandardMaterial {
  if (rich) return new THREE.MeshPhysicalMaterial(o);
  const { color, map, side, roughness, metalness, normalMap, normalScale, roughnessMap } = o;
  return new THREE.MeshStandardMaterial(Object.fromEntries(Object.entries({ color, map, side, roughness, metalness, normalMap, normalScale, roughnessMap }).filter(([, v]) => v !== undefined)));
}

const smoother = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
/** Subdivision surface: every triangle becomes four, and the new points bulge out along the normals around them. */
export function subdivide(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const made = smoother.get(geo);
  if (made) return made;
  const names = Object.keys(geo.attributes), src = names.map((n) => geo.attributes[n]), index = geo.index ? Array.from(geo.index.array) : Array.from({ length: geo.attributes.position.count }, (_, i) => i);
  const data = src.map((a) => { const l: number[] = []; for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) l.push(a.getComponent(i, c)); return l; });
  const P = names.indexOf("position"), N = names.indexOf("normal"), J = names.indexOf("skinIndex"), S = names.indexOf("skinWeight"), seen = new Map<number, number>(), out: number[] = [], total = geo.attributes.position.count;
  let count = total;
  const mid = (a: number, b: number) => {
    const key = Math.min(a, b) * total + Math.max(a, b), old = seen.get(key);
    if (old != null) return old;
    names.forEach((_, k) => {
      if (k === J || k === S) return;
      const z = src[k].itemSize;
      for (let c = 0; c < z; c++) data[k].push((data[k][a * z + c] + data[k][b * z + c]) / 2);
    });
    if (N >= 0) { // Phong tessellation: towards the planes of both ends
      const p = data[P], n = data[N], q = [0, 1, 2].map((c) => (p[a * 3 + c] + p[b * 3 + c]) / 2), l = Math.hypot(n[count * 3], n[count * 3 + 1], n[count * 3 + 2]) || 1;
      const off = (v: number) => [0, 1, 2].reduce((m, c) => m + (q[c] - p[v * 3 + c]) * n[v * 3 + c], 0), da = off(a), db = off(b);
      for (let c = 0; c < 3; c++) { p[count * 3 + c] = q[c] - 0.3 * (da * n[a * 3 + c] + db * n[b * 3 + c]); n[count * 3 + c] /= l; }
    }
    if (J >= 0 && S >= 0) { // the four strongest bones of both ends
      const sum = new Map<number, number>();
      for (const v of [a, b]) for (let c = 0; c < 4; c++) sum.set(data[J][v * 4 + c], (sum.get(data[J][v * 4 + c]) ?? 0) + data[S][v * 4 + c]);
      const top = [...sum].sort((x, y) => y[1] - x[1]).slice(0, 4), all = top.reduce((m, t) => m + t[1], 0) || 1;
      for (let c = 0; c < 4; c++) { data[J].push(top[c]?.[0] ?? 0); data[S].push((top[c]?.[1] ?? 0) / all); }
    }
    seen.set(key, count);
    return count++;
  };
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]], ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  const fine = new THREE.BufferGeometry();
  names.forEach((n, k) => fine.setAttribute(n, k === J ? new THREE.Uint16BufferAttribute(data[k], 4) : new THREE.Float32BufferAttribute(data[k], src[k].itemSize)));
  fine.setIndex(out);
  smoother.set(geo, fine);
  return fine;
}

/** Movement added on the graphics card, after the skeleton: cloth and hair that lag behind. */
export type Loose = { sway: { value: THREE.Vector3 }; clock: { value: number } };
export function loosen(m: THREE.Material, part: "cloth" | "hair", u: Loose) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    const mask = part === "cloth" ? "max(smoothstep(0.72, 0.5, uv.y) * step(0.495, uv.y), smoothstep(0.38, 0.2, uv.y) * step(0.195, uv.y) * step(uv.y, 0.49))" : "0.35"; // hems of shirt and shorts, see paintKit
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform vec3 sway; uniform float clock;")
      .replace("#include <skinning_vertex>", /* glsl */ `#include <skinning_vertex>
      { vec3 at = (modelMatrix * vec4(transformed, 1.0)).xyz, add = ${mask} * (sway + 0.35 * length(sway) * vec3(sin(at.y * 17.0 + clock * 11.0), 0.4 * sin(at.x * 21.0 + clock * 9.0), cos(at.y * 14.0 + clock * 10.0)));
        transformed += inverse(mat3(modelMatrix)) * add; }`);
  };
  m.customProgramCacheKey = () => "loose-" + part;
}
