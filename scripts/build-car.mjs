/* eslint-disable @typescript-eslint/no-unused-vars, @typescript-eslint/no-unused-expressions */
// Makes public/car.glb: npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
// then: node scripts/build-car.mjs rough/source/Porsche_GT3RS_MOD.glb public/car.glb
import * as THREE from "three";
import { NodeIO } from "@gltf-transform/core"; import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, weld, simplifyPrimitive, textureCompress, meshopt, flatten, join } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer"; import sharp from "sharp";
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(process.argv[2]); const root = doc.getRoot();
for (const m of root.listMaterials()) {
  if (["CarPaint_flake", "Carbonblack_coat"].includes(m.getName())) m.setNormalTexture(null);
}
// A second pane behind each window is one too many, and the knob showed the pattern of the six-speed manual.
const drop = /^(INT_WINDOW|INT_GLASS|EXT_DEFROST|INT_DECAL_SHIFTER)/;
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
  if (drop.test(p.getMaterial()?.getName() ?? "")) p.dispose();
  else for (const s of p.listSemantics()) if (/TEXCOORD_[1-9]/.test(s)) p.setAttribute(s, null);
}
// The doors: every separate piece of the car that lies within them is cut out of its mesh and gets a hinge.
const HINGE = [0.785, 0.5, 0.665];
const doors = { DOOR_LEFT: [], DOOR_RIGHT: [] };
// Cut out the same way: the gear lever with its boot, the two paddles behind the steering wheel, the bonnet, and the engine lid with the wing on it.
const cuts = { ...doors, SHIFTER: [], PADDLE_LEFT: [], PADDLE_RIGHT: [], LID_FRONT: [], LID_BACK: [] };
function lidOf(name, [x0, y0, z0, x1, y1, z1]) {
  if (!/^(EXT_|ext_)/.test(name)) return;
  if (y0 > 0.72 && z1 < -1.55) return "LID_BACK";
  if (/^(ext_Body_hood|EXT_BADGE_PORSCHE_0|EXT_PLASTIC_GLOSS_2)$/.test(name)) return "LID_FRONT";
  if (name === "EXT_CARBON_0" && x0 < -0.7 && x1 > 0.7 && y0 > 0.5 && y1 < 0.9 && z0 > 0.7) return "LID_FRONT";
  if (name === "EXT_PLASTIC_GLOSS_5" && Math.max(-x0, x1) < 0.42 && y0 > 0.6 && z0 > 1.4 && z1 < 1.95) return "LID_FRONT"; // the edges of its air outlets
}
const isLever = ([x0, y0, z0, x1, y1, z1]) => x0 > -0.043 && x1 < 0.043 && y0 > 0.51 && y1 > 0.57 && y1 < 0.66 && z0 > 0.2 && z1 < 0.32;
function isDoor(name, b, tris) {
  const [x0, y0, z0, x1, y1, z1] = b; // with x counted away from the middle
  if (x0 < 0) return false;
  if (name === "EXT_WINDOW") return z0 > -0.6 && z1 < 0.45 && x0 > 0.55;
  if (name === "ext_Body_doors") return true;
  if (name === "EXT_DECAL_SIDE") return z0 > -0.5;
  if (name === "INT_PLASTIC_4") return y0 > 0.6;
  if (z0 > 0.24 && z1 < 0.5 && x0 > 0.7 && y0 > 0.74) return true; // the mirror
  if (/^(EXT_|ext_)/.test(name)) return x0 > 0.68 && y0 > 0.3 && z0 > -0.6 && z1 < 0.62;
  return /^(INT_|int_)/.test(name) && x0 > 0.615 && y0 > 0.28 && z0 > -0.52 && z1 < 0.62 && !(z0 > 0.4 && x0 < 0.64);
}
for (const node of root.listNodes()) {
  const mesh = node.getMesh(); const paddles = /^INT_PLASTIC_(0|COLOR)$/.test(node.getName()); // the second: their + and −
  if (!mesh || !paddles && /STEER|SUSP|WHEEL|DISC/.test(node.getParentNode()?.getName() ?? "")) continue;
  const m = new THREE.Matrix4().fromArray(node.getWorldMatrix()), v = new THREE.Vector3();
  for (const p of mesh.listPrimitives()) {
    const pos = p.getAttribute("POSITION"), idx = p.getIndices(), n = pos.getCount(), P = new Float32Array(n * 3), key = new Map(), par = new Int32Array(n);
    for (let i = 0; i < n; i++) { v.fromArray(pos.getElement(i, [])).applyMatrix4(m).toArray(P, i * 3); const k = [v.x, v.y, v.z].map((a) => Math.round(a * 2e4)).join(); if (!key.has(k)) key.set(k, i); par[i] = key.get(k); }
    const f = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
    const count = idx ? idx.getCount() : n, I = (i) => (idx ? idx.getScalar(i) : i);
    for (let i = 0; i < count; i += 3) { const a = f(I(i)); par[f(I(i + 1))] = a; par[f(I(i + 2))] = f(a); }
    const boxes = new Map();
    for (let i = 0; i < count; i++) { const r = f(I(i)); let b = boxes.get(r); if (!b) boxes.set(r, (b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9])); for (let j = 0; j < 3; j++) { b[j] = Math.min(b[j], P[I(i) * 3 + j]); b[j + 3] = Math.max(b[j + 3], P[I(i) * 3 + j]); } }
    const where = new Map();
    for (const [r, b] of boxes) { if (paddles) { where.set(r, b[0] > 0.34 ? "PADDLE_LEFT" : "PADDLE_RIGHT"); continue; } if (isLever(b)) { where.set(r, "SHIFTER"); continue; } const lid = lidOf(node.getName(), b); if (lid) { where.set(r, lid); continue; } const left = b[0] > 0; const c = left ? b : [-b[3], b[1], b[2], -b[0], b[4], b[5]]; if (isDoor(node.getName(), c)) where.set(r, left ? "DOOR_LEFT" : "DOOR_RIGHT"); }
    if (!where.size) continue;
    const keep = [], out = Object.fromEntries(Object.keys(cuts).map((name) => [name, []]));
    for (let i = 0; i < count; i += 3) (out[where.get(f(I(i)))] ?? keep).push(I(i), I(i + 1), I(i + 2));
    const indices = (list) => doc.createAccessor().setType("SCALAR").setArray(new Uint32Array(list)).setBuffer(root.listBuffers()[0]);
    for (const side in out) if (out[side].length) {
      const part = doc.createPrimitive().setMaterial(p.getMaterial()).setIndices(indices(out[side]));
      for (const s of p.listSemantics()) part.setAttribute(s, p.getAttribute(s));
      const twin = doc.createNode(node.getName() + side).setMesh(doc.createMesh(side).addPrimitive(part)).setMatrix(node.getWorldMatrix());
      root.listScenes()[0].addChild(twin); cuts[side].push(twin);
      console.log(side, node.getName(), out[side].length / 3);
    }
    // The door skin is one sheet: a wall along its edge makes the door solid.
    if (node.getName() === "ext_Body_doors") for (const side in doors) {
      const edges = new Map(), skin = f(out[side].reduce((a, i) => (P[i * 3 + 1] < P[a * 3 + 1] ? i : a)));
      const spot = (i) => [0, 1, 2].map((j) => Math.round(P[i * 3 + j] * 2e4)).join();
      for (let i = 0; i < out[side].length; i += 3) { const t = out[side].slice(i, i + 3); if (f(t[0]) !== skin) continue;
        for (let j = 0; j < 3; j++) { const a = t[j], b = t[(j + 1) % 3], k = [spot(a), spot(b)].sort().join("|"); edges.has(k) ? edges.set(k, null) : edges.set(k, [a, b]); } }
      const at = [], normals = [], inner = side === "DOOR_LEFT" ? 0.725 : -0.725;
      for (const e of edges.values()) if (e) { const [a, b] = e.map((i) => new THREE.Vector3().fromArray(P, i * 3)), c = b.clone().setX(inner), d = a.clone().setX(inner);
        const flat = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
        for (const [q, sign] of [[[a, b, c, a, c, d], 1], [[a, c, b, a, d, c], -1]]) for (const o of q) { at.push(...o.toArray()); normals.push(...flat.toArray().map((n) => n * sign)); } 
        const mid = new THREE.Vector3(inner, 0.5, 0.09), face = -Math.sign(inner); // and a sheet that closes it to the inside
        for (const q of [[mid, c, d], [mid, d, c]]) for (const o of q) { at.push(...o.toArray()); normals.push(face, 0, 0); } }
      const acc = (l) => doc.createAccessor().setType("VEC3").setArray(new Float32Array(l)).setBuffer(root.listBuffers()[0]);
      const wall = doc.createPrimitive().setMaterial(root.listMaterials().find((o) => o.getName() === "EXT_BLACK_MISC")).setAttribute("POSITION", acc(at)).setAttribute("NORMAL", acc(normals));
      const twin = doc.createNode(side + "wall").setMesh(doc.createMesh(side + "wall").addPrimitive(wall));
      root.listScenes()[0].addChild(twin); doors[side].push(twin); console.log(side, "wall", at.length / 18);
    }
    if (keep.length) p.setIndices(indices(keep)); else p.dispose();
  }
}
// The turn signals blink on their own, each side by itself.
for (const node of root.listNodes()) if (/^EXT_[HT]L_TURN/.test(node.getName())) for (const p of node.getMesh().listPrimitives()) {
  const name = /_L[FR]$/.test(node.getName()) ? "BLINKER_LEFT" : "BLINKER_RIGHT";
  let lamp = root.listMaterials().find((o) => o.getName() === name);
  if (!lamp) lamp = p.getMaterial().clone().setName(name).setEmissiveFactor([1, name === "BLINKER_LEFT" ? 0.3 : 0.31, 0]); // two alike would be merged
  p.setMaterial(lamp);
}
// The steering wheel, the wheels and the front brake calipers keep pivots of their own, so that they can turn.
const PIVOTS = { STEER: ["STEER_HR"], TURN_LEFT: ["SUSP_LF"], TURN_RIGHT: ["SUSP_RF"], ROLL_LEFT: ["WHEEL_LF", "DISC_LF"], ROLL_RIGHT: ["WHEEL_RF", "DISC_RF"], ROLL_BACK_LEFT: ["WHEEL_LR", "DISC_LR"], ROLL_BACK_RIGHT: ["WHEEL_RR", "DISC_RR"] };
const scene = root.getDefaultScene() ?? root.listScenes()[0];
const plans = Object.entries(PIVOTS).map(([name, from]) => {
  const tops = from.map((n) => root.listNodes().find((o) => o.getName() === n));
  const parts = []; for (const t of tops) t.traverse((o) => o.getMesh() && parts.push(o));
  return { name, parts, at: tops[0].getWorldTranslation(), turn: name === "STEER" ? tops[0].getWorldRotation() : [0, 0, 0, 1] };
});
for (const side in doors) plans.push({ name: side, parts: doors[side], at: side === "DOOR_LEFT" ? HINGE : [-HINGE[0], HINGE[1], HINGE[2]], turn: [0, 0, 0, 1] });
// The lever leans from the foot of its boot. The paddles move with the steering wheel; the page hangs them on it.
for (const [name, at] of [["SHIFTER", [0, 0.525, 0.25]], ["PADDLE_LEFT", [0.427, 0.74, 0.316]], ["PADDLE_RIGHT", [0.253, 0.74, 0.316]], ["LID_FRONT", [0, 0.84, 0.88]], ["LID_BACK", [0, 0.94, -1.6]]]) plans.push({ name, parts: cuts[name], at, turn: [0, 0, 0, 1] });
await doc.transform(dedup(), flatten());
for (const { name, parts, at, turn } of plans) {
  const pivot = doc.createNode(name).setTranslation(at).setRotation(turn); scene.addChild(pivot);
  const back = new THREE.Matrix4().fromArray(pivot.getWorldMatrix()).invert();
  for (const part of parts) { const m = back.clone().multiply(new THREE.Matrix4().fromArray(part.getWorldMatrix())); pivot.addChild(part); part.setMatrix(m.toArray()); }
  console.log(name, parts.length, at, turn);
}
await doc.transform(prune(), join({ keepNamed: false }), weld());
// The outside keeps its shape; what sits behind tinted glass may be rougher.
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
  const name = p.getMaterial()?.getName() ?? "";
  if (/Paint_flake|ext_Body|GLASS|WINDOW|Tail|Decal|DECAL|Logo|Tyre/.test(name)) continue;
  const inside = /^(INT_|int_|Seat|Carpet|Smooth|RIM_chrome\.001)/.test(name);
  simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: inside ? 1 : 0.4, error: inside ? 0 : 0.00025, lockBorder: !inside });
}
await doc.transform(prune(),
  textureCompress({ encoder: sharp, targetFormat: "webp", resize: [768, 768], quality: 82 }),
  meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 16, quantizeNormal: 12 }));
await io.write(process.argv[3], doc);
