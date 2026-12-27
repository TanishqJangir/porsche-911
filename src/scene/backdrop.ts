import * as THREE from "three";
import { PLACE, SKY } from "./shaders";

const { PI } = Math;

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
  add(new THREE.CircleGeometry(39, 48).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ color: 0x15131a }), [0, -1.2, 0]);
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

