import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { drawing } from "./dash";

const { sin, cos, PI } = Math;

// What lies under the two lids: a boot in the nose and the engine in the tail, as in every 911. The model has nothing there.
export function makeBays() {
  // It is dark under a lid: a small lamp comes on there, so all of it glows a little.
  const stuff = (color: number, metalness: number, roughness: number) => new THREE.MeshStandardMaterial({ color, metalness, roughness, envMapIntensity: 3, emissive: color, emissiveIntensity: 0.35, side: THREE.DoubleSide });
  const black = stuff(0x101114, 0, 0.7),
    carpet = stuff(0x17181c, 0, 1),
    silver = stuff(0xa9b0b8, 0.9, 0.35),
    dark = stuff(0x1c1e23, 0.3, 0.35),
    red = stuff(0xa30409, 0.1, 0.5),
    tan = stuff(0x7a4a26, 0, 0.7),
    yellow = stuff(0xd9a300, 0, 0.5);
  const front = new THREE.Group(),
    back = new THREE.Group();
  const add = (to: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material, at: THREE.Vector3Tuple, turn: THREE.Vector3Tuple = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...at);
    mesh.rotation.set(...turn);
    to.add(mesh);
    return mesh;
  };
  const block = (w: number, h: number, d: number, soft = 0.01) => new RoundedBoxGeometry(w, h, d, 3, soft);
  const rod = (r: number, long: number, sides = 24) => new THREE.CylinderGeometry(r, r, long, sides);
  // A tub, open at the top.
  const tub = (to: THREE.Group, material: THREE.Material, [x, z]: [number, number], [w, d]: [number, number], floor: number, rimFront: number, rimBack: number) => {
    add(to, new THREE.PlaneGeometry(w, d), material, [x, floor, z], [-PI / 2, 0, 0]);
    add(to, new THREE.PlaneGeometry(w, rimFront - floor), material, [x, (rimFront + floor) / 2, z + d / 2]);
    add(to, new THREE.PlaneGeometry(w, rimBack - floor), material, [x, (rimBack + floor) / 2, z - d / 2]);
    for (const side of [-1, 1]) {
      const wall = new THREE.Shape([new THREE.Vector2(-d / 2, floor), new THREE.Vector2(d / 2, floor), new THREE.Vector2(d / 2, rimBack), new THREE.Vector2(-d / 2, rimFront)]);
      add(to, new THREE.ShapeGeometry(wall), material, [x + (side * w) / 2, 0, z], [0, PI / 2, 0]);
    }
  };

  // The front: a cover that slopes with the bonnet, and a carpeted tub in it. The radiator lies further forward.
  const cover = new THREE.Shape([new THREE.Vector2(-0.64, 0), new THREE.Vector2(0.64, 0), new THREE.Vector2(0.53, 0.54), new THREE.Vector2(-0.53, 0.54)]);
  cover.holes.push(new THREE.Path([new THREE.Vector2(-0.4, 0.07), new THREE.Vector2(-0.4, 0.46), new THREE.Vector2(0.4, 0.46), new THREE.Vector2(0.4, 0.07)]));
  add(front, new THREE.ShapeGeometry(cover), black, [0, 0.755, 0.99], [PI / 2 + 0.16, 0, 0]);
  tub(front, carpet, [0, 1.253], [0.8, 0.386], 0.47, 0.682, 0.744);
  for (const side of [-1, 1]) add(front, block(0.012, 0.012, 0.39, 0.004), red, [side * 0.402, 0.718, 1.253], [0.16, 0, 0]);
  // Packed for the weekend.
  add(front, block(0.42, 0.19, 0.24, 0.06), tan, [0.13, 0.568, 1.25], [0, 0.12, 0]);
  for (const x of [0.03, 0.23]) add(front, block(0.028, 0.198, 0.248, 0.05), black, [x, 0.568, 1.25 - (x - 0.13) * 0.12], [0, 0.12, 0]);
  add(front, new THREE.TorusGeometry(0.06, 0.008, 8, 24, PI), black, [0.13, 0.662, 1.25], [0, 0.12, 0]);
  add(front, block(0.2, 0.11, 0.26, 0.015), red, [-0.25, 0.526, 1.25], [0, -0.06, 0]);
  add(front, block(0.1, 0.004, 0.028, 0.001), silver, [-0.25, 0.583, 1.25], [0, -0.06, 0]);
  add(front, block(0.028, 0.004, 0.1, 0.001), silver, [-0.25, 0.584, 1.25], [0, -0.06, 0]);

  // The back: the flat six, as much of it as one gets to see. Air box in the middle, a pipe to each cylinder, two fans.
  tub(back, black, [0, -1.83], [1.04, 0.5], 0.46, 0.79, 0.7);
  add(back, block(0.4, 0.09, 0.2, 0.035), dark, [0, 0.7, -1.76]);
  add(back, block(0.34, 0.012, 0.14, 0.005), red, [0, 0.747, -1.76]);
  add(
    back,
    new THREE.PlaneGeometry(0.24, 0.06),
    drawing(512, 128, (c, text) => {
      c.fillStyle = "#a30409";
      c.fillRect(0, 0, 512, 128);
      c.textAlign = "center";
      text("GT3 RS 4.0", 256, 68, 88);
    }),
    [0, 0.7545, -1.76],
    [-PI / 2, 0, PI],
  );
  for (const side of [-1, 1]) {
    for (const z of [-1.69, -1.76, -1.83]) {
      add(back, rod(0.024, 0.17), silver, [side * 0.265, 0.665, z], [0, 0, side * 1.15]);
      add(back, rod(0.028, 0.02), black, [side * 0.21, 0.69, z], [0, 0, side * 1.15]);
    }
    add(back, block(0.2, 0.12, 0.27, 0.02), silver, [side * 0.4, 0.57, -1.76]);
    for (let i = 0; i < 6; i++) add(back, block(0.205, 0.008, 0.275, 0.003), dark, [side * 0.4, 0.525 + i * 0.018, -1.76]);
    // A fan in its ring.
    const at: THREE.Vector3Tuple = [side * 0.24, 0.65, -1.98];
    add(back, new THREE.TorusGeometry(0.085, 0.01, 10, 40), dark, at, [PI / 2, 0, 0]);
    add(back, rod(0.026, 0.03), dark, at);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * 2 * PI;
      add(back, block(0.058, 0.004, 0.026, 0.0015), dark, [at[0] + cos(a) * 0.053, at[1], at[2] + sin(a) * 0.053], [0.5, -a, 0]);
    }
  }
  add(back, rod(0.028, 0.035), yellow, [0.43, 0.67, -1.66]);
  add(back, rod(0.032, 0.03), stuff(0x1f5fae, 0, 0.5), [-0.43, 0.67, -1.66]);
  add(back, rod(0.012, 0.8), silver, [0, 0.62, -1.88], [0, 0, PI / 2]);

  return { front, back };
}
