import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { lap, look, width, type Car } from "./drive";
import { PROP, PROP_PLACE, ROAD, ROAD_PLACE, TREE, TREE_PLACE, type Uniforms } from "./shaders";

// The road and what stands beside it. The car never moves: this is laid out around it anew in every frame.
const { sin, cos, max, min, floor, round, atan2, PI } = Math;

const BEHIND = -100,
  PIECE = 4,
  PIECES = 90;
const ACROSS = [-110, -60, -30, -14, -7, 0, 7, 14, 30, 60, 110];
const LAMP_EVERY = 37.5,
  POST_EVERY = 12.5,
  TREE_EVERY = 5;

const chance = (i: number, k: number) => {
  const x = sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - floor(x);
};

function box(w: number, h: number, d: number, at: THREE.Vector3Tuple, tint: THREE.Vector3Tuple) {
  const geometry = new THREE.BoxGeometry(w, h, d).translate(...at);
  const count = geometry.attributes.position.count;
  geometry.setAttribute("tint", new THREE.BufferAttribute(new Float32Array(Array.from({ length: count }, () => tint).flat()), 3));
  return geometry;
}

// One tree, drawn: a trunk and boughs that hang down on both sides.
function treeTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const c = canvas.getContext("2d")!;
  c.lineCap = "round";
  c.strokeStyle = "rgb(40,60,40)";
  c.lineWidth = 9;
  c.beginPath();
  c.moveTo(128, 512);
  c.lineTo(128, 30);
  c.stroke();
  for (let i = 0; i < 900; i++) {
    const down = chance(i, 1) ** 0.75,
      side = chance(i, 2) * 2 - 1,
      reach = (10 + down * 108) * (0.75 + 0.25 * sin(down * 46)) * side;
    const y = 14 + down * 440,
      shade = round(30 + 150 * chance(i, 3) * (1 - 0.5 * down));
    c.strokeStyle = `rgb(${shade * 0.6},${shade},${shade * 0.6})`;
    c.lineWidth = 2 + 5 * chance(i, 4);
    c.beginPath();
    c.moveTo(128 + reach * 0.3, y);
    c.quadraticCurveTo(128 + reach * 0.7, y + 6, 128 + reach, y + 14 + 22 * chance(i, 5));
    c.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

export function makeWorld(uniforms: Uniforms) {
  const group = new THREE.Group();

  const rows = ACROSS.length;
  const ribbon = new THREE.BufferGeometry();
  const place = new Float32Array(PIECES * rows * 3),
    track = new Float32Array(PIECES * rows * 3);
  const index: number[] = [];
  for (let i = 0; i < PIECES - 1; i++)
    for (let j = 0; j < rows - 1; j++) {
      const a = i * rows + j;
      index.push(a, a + rows, a + 1, a + 1, a + rows, a + rows + 1);
    }
  ribbon.setIndex(index);
  ribbon.setAttribute("position", new THREE.BufferAttribute(place, 3).setUsage(THREE.DynamicDrawUsage));
  ribbon.setAttribute("track", new THREE.BufferAttribute(track, 3).setUsage(THREE.DynamicDrawUsage));
  const road = new THREE.Mesh(ribbon, new THREE.ShaderMaterial({ vertexShader: ROAD_PLACE, fragmentShader: ROAD, uniforms, side: THREE.DoubleSide }));
  road.frustumCulled = false;
  group.add(road);

  const many = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    return mesh;
  };
  const prop = new THREE.ShaderMaterial({ vertexShader: PROP_PLACE, fragmentShader: PROP, uniforms });
  const steel: THREE.Vector3Tuple = [0.1, 0.11, 0.12];
  // Its arm reaches over the road, along -x.
  const lamps = many(
    mergeGeometries([box(0.13, 6.6, 0.13, [0, 3.3, 0], steel), box(2.5, 0.08, 0.08, [-1.2, 6.6, 0], steel), box(0.85, 0.07, 0.26, [-2.4, 6.54, 0], [5.2, 3.3, 1.7])]),
    prop,
    12,
  );
  const posts = many(mergeGeometries([box(0.11, 0.95, 0.05, [0, 0.475, 0], [0.42, 0.43, 0.44]), box(0.07, 0.17, 0.06, [0, 0.74, 0], [0.9, 0.05, 0.03])]), prop, 60);
  const trees = many(
    new THREE.PlaneGeometry(1, 2).translate(0, 0.98, 0),
    new THREE.ShaderMaterial({ vertexShader: TREE_PLACE, fragmentShader: TREE, uniforms: { ...uniforms, uTree: { value: treeTexture() } }, side: THREE.DoubleSide }),
    140,
  );

  const middle = new Float32Array(PIECES * 3);
  // The place `n` metres left of the middle of the road, `ahead` metres from the car.
  const spot = { x: 0, z: 0, turn: 0 };
  let from = BEHIND; // where the laid road begins, in metres from the car
  function find(ahead: number, n: number) {
    const f = max(0, min(PIECES - 1.001, (ahead - from) / PIECE)),
      i = floor(f),
      k = f - i,
      a = i * 3;
    const read = (j: number) => middle[a + j] + (middle[a + 3 + j] - middle[a + j]) * k;
    spot.turn = read(2);
    spot.x = read(0) + cos(spot.turn) * n;
    spot.z = read(1) - sin(spot.turn) * n;
    return spot;
  }
  const matrix = new THREE.Matrix4(),
    turn = new THREE.Quaternion(),
    at = new THREE.Vector3(),
    size = new THREE.Vector3(1, 1, 1),
    UP = new THREE.Vector3(0, 1, 0);
  function fillUp(mesh: THREE.InstancedMesh, every: number, back: number, ahead: number, s: number, set: (i: number, away: number) => void) {
    mesh.count = 0;
    if (from !== BEHIND) [back, ahead] = [ahead, back];
    for (let i = Math.ceil((s - back) / every); i * every < s + ahead && mesh.count < mesh.instanceMatrix.count; i++) set(i, i * every - s);
    mesh.instanceMatrix.needsUpdate = true;
  }
  const add = (mesh: THREE.InstancedMesh, angle: number) => {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    mesh.setMatrixAt(mesh.count++, matrix.compose(at, turn.setFromAxisAngle(UP, angle), size));
  };

  return {
    group,
    road,
    // Where the nearest street lamp is, in metres ahead of the car.
    nearestLamp: (s: number) => round(s / LAMP_EVERY) * LAMP_EVERY - s,
    // Most of the road lies where the camera looks: ahead of the car, or behind it.
    lay(car: Car, camera: THREE.Vector3, backwards: boolean) {
      from = backwards ? -BEHIND - (PIECES - 1) * PIECE : BEHIND;
      look(car, from, PIECE, PIECES, middle);
      for (let i = 0; i < PIECES; i++) {
        const s = car.s + from + i * PIECE,
          half = width(s),
          x = middle[i * 3],
          z = middle[i * 3 + 1],
          c = cos(middle[i * 3 + 2]),
          d = sin(middle[i * 3 + 2]);
        for (let j = 0; j < rows; j++) {
          const a = (i * rows + j) * 3,
            n = ACROSS[j];
          place[a] = x + c * n;
          place[a + 2] = z - d * n;
          track[a] = n;
          track[a + 1] = s;
          track[a + 2] = half;
        }
      }
      ribbon.attributes.position.needsUpdate = ribbon.attributes.track.needsUpdate = true;

      size.setScalar(1);
      fillUp(lamps, LAMP_EVERY, 80, 230, car.s, (i, away) => {
        const hand = (((i % 2) + 2) % 2) * 2 - 1;
        const { x, z, turn } = find(away, hand * (width(i * LAMP_EVERY) + 1.3));
        at.set(x, 0, z);
        add(lamps, turn + (hand > 0 ? 0 : PI));
      });
      fillUp(posts, POST_EVERY, 60, 230, car.s, (i, away) => {
        for (const hand of [-1, 1]) {
          const { x, z, turn } = find(away, hand * (width(i * POST_EVERY) + 0.6));
          at.set(x, 0, z);
          add(posts, turn);
        }
      });
      fillUp(trees, TREE_EVERY, 90, 240, car.s, (i, away) => {
        const id = lap(i * TREE_EVERY) / TREE_EVERY;
        for (const hand of [-1, 1]) {
          const pick = id * 2 + (hand + 1) / 2;
          const { x, z } = find(away + 4 * chance(pick, 1), hand * (width(i * TREE_EVERY) + 5.5 + 15 * chance(pick, 2) ** 1.4));
          const tall = 3.2 + 3 * chance(pick, 3);
          at.set(x, 0, z);
          size.set((chance(pick, 4) > 0.5 ? 1 : -1) * tall * 1.15, tall, 1);
          add(trees, atan2(camera.x - x, camera.z - z));
        }
      });
    },
  };
}
