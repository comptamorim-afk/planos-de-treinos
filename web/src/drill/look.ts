// Quality levels of the 3D view. No three.js here, so the editor can use it without loading the 3D code.
export type Quality = "leve" | "media" | "alta" | "ultra";

/** What each quality level spends. */
export const QUALITY: Record<Quality, {
  name: string;
  /** Lowest and highest internal resolution; the picture is upscaled from there to the screen. */
  scale: [number, number];
  shadow: number; texture: number; anisotropy: number;
  /** edge smoothing samples; within one frame only, so nothing that moves leaves a blur */ msaa: number;
  /** ambient occlusion samples per pixel, at most */ ao: number;
  gi: boolean; bounces: number; /** splits every triangle of the players in four */ smoothBody: boolean; ball: number;
}> = {
  leve: { name: "Leve", scale: [0.7, 0.85], shadow: 1024, texture: 512, anisotropy: 2, msaa: 2, ao: 0, gi: false, bounces: 0, smoothBody: false, ball: 32 },
  media: { name: "Média", scale: [0.75, 1], shadow: 2048, texture: 1024, anisotropy: 4, msaa: 4, ao: 10, gi: true, bounces: 0, smoothBody: false, ball: 64 },
  alta: { name: "Alta", scale: [0.85, 1], shadow: 2048, texture: 1024, anisotropy: 8, msaa: 4, ao: 16, gi: true, bounces: 1, smoothBody: false, ball: 96 },
  ultra: { name: "Ultra", scale: [1, 1], shadow: 4096, texture: 2048, anisotropy: 16, msaa: 8, ao: 24, gi: true, bounces: 2, smoothBody: true, ball: 160 },
};

const KEY = "facility:3d-quality";
export function initialQuality(): Quality {
  try {
    const old = localStorage.getItem(KEY);
    if (old && Object.hasOwn(QUALITY, old)) return old as Quality;
  } catch { /* storage blocked */ }
  return matchMedia("(pointer: coarse)").matches ? "leve" : "alta";
}
export function keepQuality(q: Quality) {
  try { localStorage.setItem(KEY, q); } catch { /* private window */ }
}
