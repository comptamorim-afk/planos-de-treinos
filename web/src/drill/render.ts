// Turns the 3D scene into the final picture: HDR render, ambient occlusion with denoising and bloom, then
// upscaling with sharpening and tone mapping. Frames are never mixed while things move, so there is no motion blur.
import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { QUALITY, type Quality } from "./look";

const vertexShader = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }";
const DEPTH = /* glsl */ `
  uniform sampler2D tDepth; uniform float near, far; uniform mat4 unproject;
  float viewZ(vec2 uv) { float d = texture2D(tDepth, uv).x; return near * far / (far - d * (far - near)); }
  vec3 viewPos(vec2 uv) { vec4 p = unproject * vec4(vec3(uv, texture2D(tDepth, uv).x) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }`;
type Uniforms = Record<string, THREE.IUniform>;
const shader = (uniforms: Uniforms, fragmentShader: string, defines: Record<string, unknown> = {}) =>
  new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, defines, depthTest: false, depthWrite: false, toneMapped: false });

/** Occlusion around each pixel, found on a spiral that turns from pixel to pixel. */
const AO = /* glsl */ `
  varying vec2 vUv; uniform vec2 size; uniform float turnBy, reach, focal; ${DEPTH}
  float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  void main() {
    float d = texture2D(tDepth, vUv).x;
    if (d >= 0.99999) { gl_FragColor = vec4(1.0); return; }
    vec3 p = viewPos(vUv); vec2 px = 1.0 / size;
    // The normal comes from the depth, using the flatter side of each axis so edges stay clean.
    vec3 r = viewPos(vUv + vec2(px.x, 0.0)) - p, l = p - viewPos(vUv - vec2(px.x, 0.0)), u = viewPos(vUv + vec2(0.0, px.y)) - p, b = p - viewPos(vUv - vec2(0.0, px.y));
    vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
    float turn = noise(gl_FragCoord.xy + 5.588238 * turnBy) * 6.2831853, radius = clamp(reach * focal / -p.z, 2.0, size.y * 0.12), sum = 0.0, count = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      float f = (float(i) + 0.5) / float(SAMPLES), a = turn + float(i) * 2.3999632;
      vec3 v = viewPos(vUv + vec2(cos(a), sin(a)) * radius * sqrt(f) * px) - p;
      float len = length(v);
      sum += max(0.0, dot(n, v) / (len + 0.001) - 0.12) * smoothstep(reach * 1.5, reach * 0.3, len);
      count += 1.0;
      if (i == 4 && sum < 0.02) break; // adaptive: open grass needs no more samples
    }
    gl_FragColor = vec4(vec3(clamp(1.0 - 2.1 * sum / count, 0.0, 1.0)), 1.0);
  }`;
/** Denoising that averages neighbours of the same surface only. */
const DENOISE = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tMap; uniform vec2 dir; ${DEPTH}
  void main() {
    float z = viewZ(vUv), sum = 0.0, w = 0.0;
    for (int i = -3; i <= 3; i++) {
      vec2 at = vUv + dir * float(i);
      float k = exp(-float(i * i) * 0.12) * exp(-abs(viewZ(at) - z) * 6.0 / (1.0 + z * 0.05));
      sum += texture2D(tMap, at).x * k; w += k;
    }
    gl_FragColor = vec4(vec3(sum / w), 1.0);
  }`;
/** Occlusion on the HDR picture. */
const SHADE = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tMap, tAO;
  void main() { vec4 c = texture2D(tMap, vUv); gl_FragColor = vec4(c.rgb * mix(vec3(0.04, 0.07, 0.06), vec3(1.0), texture2D(tAO, vUv).x), c.a); }`;
/** Average of the samples of a still picture. */
const GATHER = "varying vec2 vUv; uniform sampler2D tMap, tOld; uniform float keep; void main() { gl_FragColor = vec4(mix(texture2D(tMap, vUv).rgb, texture2D(tOld, vUv).rgb, keep), 1.0); }";
/** To the screen: upscaling, sharpening, tone mapping. */
const FINISH = /* glsl */ `
  varying vec2 vUv; uniform sampler2D tMap; uniform vec2 size; uniform float sharpen;
  vec3 at(vec2 uv) { return texture2D(tMap, uv).rgb; }
  vec3 tone(vec3 c) { // after Khronos neutral: keeps shirt colours true, only bends the brightest parts
    float peak = max(c.r, max(c.g, c.b)); if (peak < 0.76) return c;
    float n = 1.0 - 0.0576 / (peak - 0.52); c *= n / peak;
    return mix(vec3(n), c, 1.0 / (0.15 * (peak - n) + 1.0));
  }
  vec3 cubic(vec2 uv) { // Catmull-Rom in five reads
    vec2 p = uv * size, c = floor(p - 0.5) + 0.5, f = p - c, w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
    vec2 w = w1 + w2, m = (c + w2 / w) / size, a = (c - 1.0) / size, b = (c + 2.0) / size;
    vec4 s = vec4(at(vec2(m.x, a.y)), 1.0) * w.x * w0.y + vec4(at(vec2(a.x, m.y)), 1.0) * w0.x * w.y + vec4(at(m), 1.0) * w.x * w.y + vec4(at(vec2(b.x, m.y)), 1.0) * w3.x * w.y + vec4(at(vec2(m.x, b.y)), 1.0) * w.x * w3.y;
    return max(s.rgb / s.a, 0.0);
  }
  void main() {
    vec2 px = 1.0 / size; vec3 c = cubic(vUv);
    vec3 n = at(vUv + vec2(0.0, px.y)), s = at(vUv - vec2(0.0, px.y)), e = at(vUv + vec2(px.x, 0.0)), w = at(vUv - vec2(px.x, 0.0));
    vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w)));
    c = clamp(c + (4.0 * c - n - s - e - w) * sharpen * 0.25, lo, hi); // never beyond the neighbours: no halos
    c = tone(c);
    float g = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(g), c, 0.96);
    c *= 1.0 - 0.15 * smoothstep(0.45, 1.1, length((vUv - 0.5) * vec2(1.2, 1.0)) * 1.25);
    gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(0.41666)) - 0.055, step(0.0031308, c)), 1.0);
  }`;

const halton = (i: number, b: number) => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };

export function createPipeline(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, quality: Quality) {
  const Q = QUALITY[quality], quad = new FullScreenQuad(), depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  const target = (o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
  const hdr = target({ depthBuffer: true, depthTexture: depth, samples: Q.msaa }), work = target(), aoA = target({ type: THREE.UnsignedByteType }), aoB = target({ type: THREE.UnsignedByteType });
  let past = target(), next = target();
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  white.needsUpdate = true;
  const eye: Uniforms = { tDepth: { value: depth }, near: { value: 0.1 }, far: { value: 600 }, unproject: { value: camera.projectionMatrixInverse } }, size = { value: new THREE.Vector2(1, 1) };
  const ao = shader({ ...eye, size, turnBy: { value: 0 }, reach: { value: 0.7 }, focal: { value: 1 } }, AO, { SAMPLES: Math.max(1, Q.ao) });
  const denoise = shader({ ...eye, tMap: { value: null }, dir: { value: new THREE.Vector2() } }, DENOISE);
  const shade = shader({ tMap: { value: hdr.texture }, tAO: { value: Q.ao ? aoA.texture : white } }, SHADE);
  const gather = shader({ tMap: { value: work.texture }, tOld: { value: null }, keep: { value: 0 } }, GATHER);
  const finish = shader({ tMap: { value: null }, size, sharpen: { value: 0.5 } }, FINISH);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.5, 0.95);
  bloom.renderToScreen = false;

  let W = 1, H = 1, scale = Q.scale[1], w = 1, h = 1, slow = 0, fast = 0;
  const pass = (m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => { quad.material = m; renderer.setRenderTarget(to); quad.render(renderer); };

  function fit() {
    w = Math.max(2, Math.round(W * scale)); h = Math.max(2, Math.round(H * scale));
    for (const t of [hdr, work, past, next]) t.setSize(w, h);
    if (Q.ao) for (const t of [aoA, aoB]) t.setSize(w, h);
    bloom.setSize(w, h);
    size.value.set(w, h);
  }

  /** Draws everything up to the HDR picture and returns it. `still`: which sample of a still picture this is, or 0. */
  function trace(still: number) {
    camera.updateMatrixWorld();
    camera.clearViewOffset();
    if (still) camera.setViewOffset(w, h, halton(still, 2) - 0.5, halton(still, 3) - 0.5, w, h);
    eye.near.value = camera.near; eye.far.value = camera.far;
    renderer.setRenderTarget(hdr);
    renderer.clear();
    renderer.render(scene, camera);
    if (Q.ao) {
      ao.uniforms.turnBy.value = still % 64;
      ao.uniforms.focal.value = h / (2 * Math.tan((camera.fov * Math.PI) / 360));
      pass(ao, aoA);
      denoise.uniforms.tMap.value = aoA.texture; denoise.uniforms.dir.value.set(1 / w, 0); pass(denoise, aoB);
      denoise.uniforms.tMap.value = aoB.texture; denoise.uniforms.dir.value.set(0, 1 / h); pass(denoise, aoA);
    }
    pass(shade, work);
    bloom.render(renderer, work, work, 0, false);
    camera.clearViewOffset();
    if (!still) return work.texture;
    gather.uniforms.tOld.value = past.texture;
    gather.uniforms.keep.value = 1 - 1 / still;
    pass(gather, next);
    [past, next] = [next, past];
    return past.texture;
  }
  function show(map: THREE.Texture) { finish.uniforms.tMap.value = map; pass(finish, null); }

  return {
    resize(width: number, height: number) { W = Math.max(2, width); H = Math.max(2, height); fit(); },
    render() { show(trace(0)); },
    /** Upscaling on demand: draws fewer pixels when the computer cannot keep up, and more when it can. */
    adapt(ms: number) {
      slow = ms > 22 ? slow + 1 : 0; fast = ms < 13 ? fast + 1 : 0;
      const [lo, hi] = Q.scale, want = slow > 40 ? Math.max(lo, scale - 0.1) : fast > 240 ? Math.min(hi, scale + 0.1) : scale;
      if (slow > 40) slow = 0;
      if (fast > 240) fast = 0;
      if (Math.abs(want - scale) > 0.001) { scale = want; fit(); }
    },
    /**
     * A still picture made of up to `most` samples per pixel, each with its own place inside the pixel and its own
     * point of the sun (soft shadows). Stops early when new samples no longer change it.
     */
    async photo(width: number, height: number, most: number, sample: (i: number) => void, progress: (p: number) => void) {
      const old = scale, small = target({ type: THREE.UnsignedByteType });
      let last: Uint8Array | null = null, used = 0;
      small.setSize(64, 40);
      W = width; H = height; scale = 1; fit();
      try {
        for (let i = 1; i <= most; i++) {
          sample(i);
          const map = trace(i);
          used = i;
          if (i % 8 === 0) {
            const data = new Uint8Array(64 * 40 * 4);
            finish.uniforms.tMap.value = map;
            pass(finish, small);
            renderer.readRenderTargetPixels(small, 0, 0, 64, 40, data);
            const change = last ? data.reduce((m, v, k) => Math.max(m, Math.abs(v - last![k])), 0) : 255;
            last = data;
            progress(i / most);
            if (i >= 24 && change <= 2) break;
            await new Promise(requestAnimationFrame);
          }
        }
        show(past.texture);
        return { used, blob: await new Promise<Blob | null>((r) => renderer.domElement.toBlob(r, "image/png")) };
      } finally {
        small.dispose();
        scale = old;
      }
    },
    get info() { return { width: w, height: h, scale }; },
    dispose() {
      for (const t of [hdr, work, aoA, aoB, past, next]) t.dispose();
      for (const m of [ao, denoise, shade, gather, finish]) m.dispose();
      depth.dispose(); white.dispose(); bloom.dispose(); quad.dispose();
    },
  };
}
export type Pipeline = ReturnType<typeof createPipeline>;
