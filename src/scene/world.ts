import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Car } from "./drive";
import { chance, CROSSINGS, HOUSES, LAMPS, LEAVES, LIGHT, PALMS, PINES, ROADS, WHEEL, type House, type Tree } from "./map";
import { GROUND_PLACE, HOUSE, HOUSE_PLACE, ISLAND, PROP, PROP_PLACE, ROAD, SMOKE, SMOKE_LIFE, SMOKE_PLACE, TREE, TREE_PLACE, type Uniforms } from "./shaders";

// The island as one can see it. It is laid out once; the car stays at the middle of the scene and the island moves.
const { sin, cos, abs, max, min, hypot, atan2, round, PI } = Math;

function painted(geometry: THREE.BufferGeometry, tint: THREE.Vector3Tuple) {
  const { count } = geometry.attributes.position;
  geometry.setAttribute("tint", new THREE.BufferAttribute(new Float32Array(Array.from({ length: count }, () => tint).flat()), 3));
  geometry.deleteAttribute("uv");
  return geometry;
}
const box = (w: number, h: number, d: number, at: THREE.Vector3Tuple, tint: THREE.Vector3Tuple) => painted(new THREE.BoxGeometry(w, h, d).translate(...at), tint);

// Trees, drawn: a pine with boughs that hang down, a round crown of leaves, or a palm.
function treeTexture(kind: "pine" | "leaf" | "palm") {
  const canvas = document.createElement("canvas");
  canvas.width = kind === "pine" ? 256 : 512;
  canvas.height = 512;
  const c = canvas.getContext("2d")!,
    mid = canvas.width / 2;
  c.lineCap = "round";
  c.strokeStyle = kind === "palm" ? "rgb(104,92,82)" : "rgb(80,68,58)";
  c.lineWidth = kind === "palm" ? 13 : kind === "leaf" ? 24 : 9;
  c.beginPath();
  c.moveTo(mid, 512);
  if (kind === "palm") c.quadraticCurveTo(mid - 26, 320, mid, 150);
  else c.lineTo(mid, kind === "leaf" ? 250 : 30);
  c.stroke();
  const stroke = (r: number, g: number, b: number, wide: number, ...[x0, y0, x1, y1, x2, y2]: number[]) => {
    c.strokeStyle = `rgb(${r},${g},${b})`;
    c.lineWidth = wide;
    c.beginPath();
    c.moveTo(x0, y0);
    c.quadraticCurveTo(x1, y1, x2, y2);
    c.stroke();
  };
  if (kind === "pine")
    for (let i = 0; i < 900; i++) {
      const down = chance(i, 1) ** 0.75,
        reach = (10 + down * 108) * (0.75 + 0.25 * sin(down * 46)) * (chance(i, 2) * 2 - 1);
      const y = 14 + down * 440,
        shade = 50 + 110 * chance(i, 3) * (1 - 0.4 * down);
      stroke(shade * 0.62, shade, shade * 0.6, 2 + 5 * chance(i, 4), mid + reach * 0.3, y, mid + reach * 0.7, y + 6, mid + reach, y + 14 + 22 * chance(i, 5));
    }
  if (kind === "leaf")
    for (let i = 0; i < 1500; i++) {
      const a = chance(i, 1) * 2 * PI,
        far = chance(i, 2) ** 0.55 * (0.82 + 0.18 * sin(a * 5) * cos(a * 3));
      const x = mid + cos(a) * far * 235,
        y = 195 + sin(a) * far * 180;
      const shade = 52 + 80 * chance(i, 3) - ((y - 195) / 180) * 38;
      stroke(shade * 0.8, shade, shade * 0.52, 9 + 10 * chance(i, 4), x, y, x + 5, y + 3, x + 12 * (chance(i, 5) - 0.5), y + 10);
    }
  if (kind === "palm")
    for (let leaf = 0; leaf < 19; leaf++) {
      // Each frond is a rib that bends down, with narrow leaves hanging from it.
      const a = -0.5 + (leaf / 18) * (PI + 1),
        long = 170 + 60 * chance(leaf, 1),
        fall = 70 + 90 * chance(leaf, 2);
      const rib = (t: number) => [mid + cos(a) * long * t * 1.05, 150 - sin(a) * long * t * 0.62 + fall * t * t];
      for (let i = 1; i < 30; i++) {
        const t = i / 30,
          [x, y] = rib(t),
          [px, py] = rib(t - 1 / 30),
          shade = 58 + 62 * chance(leaf * 50 + i, 3);
        stroke(shade * 0.9, shade, shade * 0.55, 2.4, px, py, px, py, x, y);
        for (const hand of [-1, 1]) {
          const reach = 40 * sin(PI * min(1, t * 0.9 + 0.12));
          stroke(shade * 0.72, shade, shade * 0.5, 2.1, x, y, x + hand * 9 + cos(a) * 8, y + reach * 0.35, x + hand * 13 + cos(a) * 16, y + reach);
        }
      }
    }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

// All roads and crossings, one after the other: what comes later lies on top.
function roads() {
  const place: number[] = [],
    track: number[] = [],
    index: number[] = [];
  for (const { points, half, kind, loop } of ROADS) {
    let s = 0;
    points.forEach(([x, z], i) => {
      const last = points.length - 1;
      const a = points[i ? i - 1 : loop ? last - 1 : 0],
        b = points[i < last ? i + 1 : loop ? 1 : last];
      const long = hypot(b[0] - a[0], b[1] - a[1]),
        left = [(b[1] - a[1]) / long, (a[0] - b[0]) / long];
      if (i) s += hypot(x - points[i - 1][0], z - points[i - 1][1]);
      const n = place.length / 3;
      for (const side of [half, -half]) {
        place.push(x + left[0] * side, 0, z + left[1] * side);
        track.push(side, s, half, kind);
      }
      if (i) index.push(n - 2, n, n - 1, n - 1, n, n + 1);
    });
  }
  for (const [x, z, w, d] of CROSSINGS) {
    const n = place.length / 3;
    for (const [a, b] of [[1, -1], [-1, -1], [1, 1], [-1, 1]]) {
      place.push(x + a * w, 0, z + b * d);
      track.push(a * w, b * d, w, 4);
    }
    index.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
  }
  const geometry = new THREE.BufferGeometry().setIndex(index);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(place, 3));
  geometry.setAttribute("track", new THREE.Float32BufferAttribute(track, 4));
  return geometry;
}

const PLASTER: THREE.Vector3Tuple[] = [[0.42, 0.36, 0.31], [0.3, 0.3, 0.33], [0.5, 0.45, 0.4], [0.2, 0.22, 0.27], [0.36, 0.25, 0.2], [0.26, 0.28, 0.3]];
function houses() {
  const place: number[] = [],
    normal: number[] = [],
    tint: number[] = [],
    wall: number[] = [],
    index: number[] = [];
  const face = (corners: THREE.Vector3Tuple[], n: THREE.Vector3Tuple, colour: THREE.Vector3Tuple, on: (i: number) => THREE.Vector3Tuple) => {
    const from = place.length / 3;
    corners.forEach((corner, i) => {
      place.push(...corner);
      normal.push(...n);
      tint.push(...colour);
      wall.push(...on(i));
    });
    index.push(from, from + 1, from + 2);
    if (corners.length > 3) index.push(from, from + 2, from + 3);
  };
  // Below 0 there are no windows.
  const block = (x: number, z: number, w: number, d: number, from: number, h: number, colour: THREE.Vector3Tuple, seed: number) => {
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const half = nx ? d : w,
        out = nx ? w : d;
      const at = (side: number, y: number): THREE.Vector3Tuple => [x + nx * out + nz * side * half, y, z + nz * out - nx * side * half];
      const corners = [at(-1, from), at(1, from), at(1, h), at(-1, h)];
      face(corners, [nx, 0, nz], colour, (i) => [i === 1 || i === 2 ? half * 2 : 0, corners[i][1], seed]);
    }
    face([[x - w, h, z - d], [x - w, h, z + d], [x + w, h, z + d], [x + w, h, z - d]], [0, 1, 0], [0.13, 0.13, 0.14], () => [-1, -1, seed]);
  };
  const home = ({ x, z, w, d, h }: House, colour: THREE.Vector3Tuple, seed: number) => {
    block(x, z, w, d, 0, h, colour, seed);
    const red: THREE.Vector3Tuple = [0.3, 0.1, 0.07],
      top = h + w * 0.75,
      a = w + 0.5,
      b = d + 0.5;
    const roof = (corners: THREE.Vector3Tuple[], n: THREE.Vector3Tuple, c: THREE.Vector3Tuple) => face(corners, n, c, () => [-1, -1, -1]);
    roof([[x + a, h, z + b], [x + a, h, z - b], [x, top, z - b], [x, top, z + b]], [0.6, 0.8, 0], red);
    roof([[x - a, h, z - b], [x - a, h, z + b], [x, top, z + b], [x, top, z - b]], [-0.6, 0.8, 0], red);
    roof([[x - w, h, z + d], [x + w, h, z + d], [x, top, z + d]], [0, 0, 1], colour);
    roof([[x + w, h, z - d], [x - w, h, z - d], [x, top, z - d]], [0, 0, -1], colour);
  };
  HOUSES.forEach((house, i) => {
    const { x, z, w, d, h, kind } = house,
      colour = PLASTER[round(chance(i, 1) * (PLASTER.length - 1))];
    if (kind === "home") return home(house, [0.55, 0.48, 0.4], 0.1 + 0.3 * chance(i, 2));
    if (kind === "hall") return block(x, z, w, d, 0, h, [0.34, 0.35, 0.38], -1);
    const seed = 0.05 + 0.9 * chance(i, 2);
    // The tall ones get narrower on the way up.
    const step = h > 55 ? h * (0.55 + 0.2 * chance(i, 3)) : h;
    block(x, z, w, d, 0, step, colour, seed);
    if (h > step) block(x, z, w * 0.72, d * 0.72, step, h, colour, seed);
    const k = h > step ? 0.72 : 1;
    block(x + w * 0.2 * k, z - d * 0.15 * k, w * 0.35 * k, d * 0.3 * k, h, h + 3, [0.2, 0.2, 0.22], -1);
  });
  const geometry = new THREE.BufferGeometry().setIndex(index);
  for (const [name, list] of [["position", place], ["normal", normal], ["tint", tint], ["wall", wall]] as const) geometry.setAttribute(name, new THREE.Float32BufferAttribute(list, 3));
  return geometry;
}

export function makeWorld(uniforms: Uniforms) {
  const group = new THREE.Group(),
    flat = new THREE.Group(); // what lies on the ground: it is not in its own mirror image
  group.add(flat);
  // Nothing flat writes its depth: it is painted from the bottom up, so nothing flickers through.
  const ground = (geometry: THREE.BufferGeometry, fragmentShader: string, order: number) => {
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ vertexShader: GROUND_PLACE, fragmentShader, uniforms, side: THREE.DoubleSide, depthWrite: false }));
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    flat.add(mesh);
  };
  const plain = new THREE.PlaneGeometry(12000, 12000, 24, 24).rotateX(-PI / 2);
  plain.setAttribute("track", new THREE.BufferAttribute(new Float32Array(plain.attributes.position.count * 4), 4));
  ground(plain, ISLAND, -1.5);
  ground(roads(), ROAD, -1);

  const town = new THREE.Mesh(houses(), new THREE.ShaderMaterial({ vertexShader: HOUSE_PLACE, fragmentShader: HOUSE, uniforms, side: THREE.DoubleSide }));
  town.frustumCulled = false;
  group.add(town);

  const matrix = new THREE.Matrix4(),
    at = new THREE.Vector3(),
    turn = new THREE.Quaternion(),
    size = new THREE.Vector3(1, 1, 1),
    UP = new THREE.Vector3(0, 1, 0);
  const prop = new THREE.ShaderMaterial({ vertexShader: PROP_PLACE, fragmentShader: PROP, uniforms });
  const many = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, set: (i: number) => void) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      set(i);
      mesh.setMatrixAt(i, matrix.compose(at, turn, size));
    }
    group.add(mesh);
  };
  const steel: THREE.Vector3Tuple = [0.16, 0.17, 0.19];
  // Its arm reaches over the road, along -x.
  many(
    mergeGeometries([box(0.13, 6.6, 0.13, [0, 3.3, 0], steel), box(2.5, 0.08, 0.08, [-1.2, 6.6, 0], steel), box(0.85, 0.07, 0.26, [-2.4, 6.54, 0], [5.2, 3.3, 1.7])]),
    prop,
    LAMPS.length,
    (i) => {
      at.set(LAMPS[i].x, 0, LAMPS[i].z);
      turn.setFromAxisAngle(UP, LAMPS[i].turn);
    },
  );
  turn.identity();
  for (const [kind, list, wide] of [["pine", PINES, 1.15], ["leaf", LEAVES, 2], ["palm", PALMS, 2]] as [Parameters<typeof treeTexture>[0], Tree[], number][])
    many(
      new THREE.PlaneGeometry(1, 2).translate(0, 0.98, 0),
      new THREE.ShaderMaterial({ vertexShader: TREE_PLACE, fragmentShader: TREE, uniforms: { ...uniforms, uTree: { value: treeTexture(kind) } }, side: THREE.DoubleSide }),
      list.length,
      (i) => {
        const { x, z, tall } = list[i];
        at.set(x, 0, z);
        size.set(tall * wide, tall, 1);
      },
    );

  // The big wheel at the end of its pier, and the lighthouse. Both face the land.
  const still = (parts: THREE.BufferGeometry[], a: number, r: number) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts), prop);
    mesh.frustumCulled = false;
    mesh.position.set(sin(a) * r, 0, cos(a) * r);
    mesh.rotation.y = a;
    group.add(mesh);
    return mesh;
  };
  const white: THREE.Vector3Tuple = [0.6, 0.58, 0.56],
    hub = 23;
  const beam = (x0: number, y0: number, x1: number, y1: number, z: number, thick: number, tint: THREE.Vector3Tuple) => {
    const long = hypot(x1 - x0, y1 - y0);
    return painted(new THREE.BoxGeometry(thick, long, thick).rotateZ(-atan2(x1 - x0, y1 - y0)).translate((x0 + x1) / 2, (y0 + y1) / 2, z), tint);
  };
  still(
    [
      box(14, 0.6, 74, [0, 1.2, -25], [0.24, 0.2, 0.17]),
      ...Array.from({ length: 8 }, (_, i) => box(0.5, 2.4, 0.5, [i % 2 ? 6 : -6, 0, -56 + i * 9], steel)),
      ...Array.from({ length: 14 }, (_, i) => box(0.3, 0.3, 0.3, [i % 2 ? 6.8 : -6.8, 2.6, -60 + i * 5], [4.6, 2.9, 1.5])),
      ...[-2.4, 2.4].flatMap((z) => [beam(-9, 1, 0, hub, z, 0.55, white), beam(9, 1, 0, hub, z, 0.55, white)]),
    ],
    WHEEL.a,
    WHEEL.r,
  );
  const round_ = still(
    [
      ...[-1.5, 1.5].map((z) => painted(new THREE.TorusGeometry(20, 0.18, 6, 72).translate(0, 0, z), white)),
      ...Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * 2 * PI,
          [x, y] = [sin(a) * 20, cos(a) * 20];
        return [beam(0, 0, x, y, 0, 0.14, white), box(1.7, 1.9, 1.7, [x, y, 0], [[0.5, 0.05, 0.05], [0.5, 0.4, 0.1], [0.08, 0.2, 0.45]][i % 3] as THREE.Vector3Tuple)];
      }).flat(),
      ...Array.from({ length: 64 }, (_, i) => {
        const a = (i / 64) * 2 * PI;
        return box(0.42, 0.42, 0.42, [sin(a) * 20.5, cos(a) * 20.5, -1.6], i % 2 ? [3.4, 0.5, 0.9] : [3.6, 2.3, 1.1]);
      }),
    ],
    WHEEL.a,
    WHEEL.r,
  );
  round_.position.y = hub;
  round_.rotation.order = "YXZ";
  still(
    [
      painted(new THREE.CylinderGeometry(9, 12, 3, 12), [0.2, 0.19, 0.19]),
      ...Array.from({ length: 5 }, (_, i) => painted(new THREE.CylinderGeometry(2.9 - i * 0.24, 3.14 - i * 0.24, 5, 24).translate(0, 4 + i * 5, 0), i % 2 ? [0.62, 0.6, 0.58] : [0.5, 0.05, 0.05])),
      painted(new THREE.CylinderGeometry(2.6, 2.6, 0.4, 24).translate(0, 26.7, 0), steel),
      painted(new THREE.CylinderGeometry(1.2, 1.2, 2, 16).translate(0, 27.9, 0), [6, 4.6, 2.6]),
      painted(new THREE.ConeGeometry(1.9, 1.6, 24).translate(0, 29.7, 0), [0.4, 0.05, 0.05]),
    ],
    LIGHT.a,
    LIGHT.r,
  );

  // The oldest puff makes room for the newest.
  const PUFFS = 256,
    places = new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3),
    births = new THREE.BufferAttribute(new Float32Array(PUFFS * 2).fill(-9), 2);
  const smoke = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", places).setAttribute("puff", births), new THREE.ShaderMaterial({ vertexShader: SMOKE_PLACE, fragmentShader: SMOKE, uniforms, transparent: true, depthWrite: false }));
  smoke.frustumCulled = false;
  smoke.renderOrder = 5;
  flat.add(smoke); // not in the mirror either: that has another size
  let puffs = 0,
    puffed = 0;
  function puff({ x, z, heading, slip, v }: Car, time: number) {
    if (abs(slip) < 0.15 || v < 4 || time - puffed < (SMOKE_LIFE * 2) / PUFFS) return;
    puffed = time;
    for (const side of [-0.78, 0.78]) {
      const i = puffs++ % PUFFS;
      places.setXYZ(i, x + side * cos(heading) - 1.25 * sin(heading), 0.2, z - side * sin(heading) - 1.25 * cos(heading));
      births.setXY(i, time, chance(puffs, 7));
    }
    places.needsUpdate = births.needsUpdate = true;
  }

  return {
    group,
    flat,
    lay(car: Car, time: number) {
      puff(car, time);
      const { x, z, heading } = car;
      const c = cos(heading),
        d = sin(heading);
      group.rotation.y = -heading;
      group.position.set(-(x * c - z * d), 0, -(x * d + z * c));
      group.updateMatrixWorld();
      uniforms.uHeading.value = heading;
      round_.rotation.z = time * 0.05;
    },
  };
}
// How far from the car the camera can be without standing in a house: `far` metres off, by the angle from its nose.
export function room({ x, z, heading }: Car, side: number, along: number, far: number) {
  const c = cos(heading),
    d = sin(heading),
    mx = side * c + along * d,
    mz = along * c - side * d;
  let free = far;
  for (const o of HOUSES) {
    // Where the line of sight goes into the house, with half a metre to spare.
    const near = (from: number, by: number, mid: number, half: number) => {
      if (Math.abs(by) < 1e-6) return Math.abs(from - mid) < half ? [-Infinity, Infinity] : [Infinity, -Infinity];
      const a = (mid - half - from) / by,
        b = (mid + half - from) / by;
      return [min(a, b), max(a, b)];
    };
    if (Math.abs(o.x - x) > o.w + far + 1 || Math.abs(o.z - z) > o.d + far + 1) continue;
    const [a0, a1] = near(x, mx, o.x, o.w + 0.5),
      [b0, b1] = near(z, mz, o.z, o.d + 0.5);
    const into = max(a0, b0);
    if (into < min(a1, b1) && into > 0) free = min(free, into);
  }
  return free;
}
