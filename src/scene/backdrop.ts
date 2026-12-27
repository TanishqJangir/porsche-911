import * as THREE from "three";
import { PLACE, SKY } from "./shaders";

const { PI } = Math;

// 911, drawn in tall narrow strokes.
export function numberTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 1024;
  const c = canvas.getContext("2d")!;
  const stroke = 150,
    top = stroke / 2 + 8,
    foot = 1024 - top;
  c.lineWidth = stroke;
  c.beginPath();
  // 9: a closed ring on top, its right side runs down and hooks back.
  const left = 190,
    wide = 440,
    waist = 610;
  c.roundRect(left, top, wide, waist - top, 200);
  c.moveTo(left + wide, 300);
  c.lineTo(left + wide, foot - 200);
  c.arcTo(left + wide, foot, left + wide - 200, foot, 200);
  c.arcTo(left, foot, left, foot - 200, 200);
  c.lineTo(left, foot - 215);
  // 1 and 1.
  for (const x of [1165, 1730]) {
    c.moveTo(x, 8);
    c.lineTo(x, 1016);
    c.moveTo(x, top);
    c.lineTo(x - 230, top);
  }
  c.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

// What the bodywork mirrors: the evening, and long soft lamps over the road.
export function makeEnvironment(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, place = [0, 0, 0], look = false) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(place[0], place[1], place[2]);
    if (look) mesh.lookAt(0, 0.5, 0);
    scene.add(mesh);
  };
  add(new THREE.SphereGeometry(40, 48, 32), new THREE.ShaderMaterial({ vertexShader: PLACE, fragmentShader: SKY, uniforms: { uHeading: { value: 0 } }, side: THREE.BackSide }));
  add(new THREE.CircleGeometry(39, 48).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ color: 0x050608 }), [0, -1.2, 0]);
  const lamp = (w: number, h: number, power: number, place: number[], tint = 0xdce8ff) =>
    add(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(power), side: THREE.DoubleSide }), place, true);
  lamp(1.6, 15, 5, [0.01, 7, 0]);
  lamp(16, 0.7, 4.2, [-9, 4.6, 0]);
  lamp(16, 0.7, 4.2, [9, 4.6, 0]);
  lamp(5, 1.2, 4, [-5, 3.5, 10]);
  lamp(5, 1.2, 3, [-5, 3.5, -10]);
  lamp(3, 5, 1.6, [-11, 2, -7], 0xff3a22);
  const maker = new THREE.PMREMGenerator(renderer);
  const made = maker.fromScene(scene, 0.004, 0.1, 100);
  maker.dispose();
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      o.material.dispose();
    }
  });
  return made;
}

