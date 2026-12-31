// Minimal glTF reading/writing for Node: textures are dropped, only geometry, bones and clips matter here.
import fs from "node:fs";
import path from "node:path";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";

globalThis.self ??= globalThis;
globalThis.ProgressEvent ??= class extends Event {};
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
  readAsDataURL(blob) { blob.arrayBuffer().then((r) => { this.result = `data:${blob.type};base64,` + Buffer.from(r).toString("base64"); this.onloadend?.(); }); }
};

export async function load(file) {
  const raw = fs.readFileSync(file);
  let json, bin;
  if (raw.toString("latin1", 0, 4) === "glTF") {
    const n = raw.readUInt32LE(12);
    json = JSON.parse(raw.toString("utf8", 20, 20 + n));
    bin = raw.subarray(28 + n);
  } else {
    json = JSON.parse(raw.toString("utf8"));
    bin = fs.readFileSync(path.join(path.dirname(file), json.buffers[0].uri));
  }
  json.buffers[0] = { byteLength: json.buffers[0].byteLength, uri: "data:application/octet-stream;base64," + bin.toString("base64") };
  json.materials = json.materials?.map((m) => ({ name: m.name }));
  delete json.images; delete json.textures; delete json.samplers;
  return new GLTFLoader().parseAsync(JSON.stringify(json), "");
}

export async function save(file, root, animations) {
  const glb = await new GLTFExporter().parseAsync(root, { binary: true, animations, onlyVisible: false });
  fs.writeFileSync(file, Buffer.from(glb));
  return glb.byteLength;
}
