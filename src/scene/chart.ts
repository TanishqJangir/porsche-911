import type { Car } from "./drive";
import { CITY, HOUSES, PINES, PLAZAS, ROADS, shore, SPOTS } from "./map";

const { sin, cos, max, PI } = Math;

// The island from above, drawn from the same numbers as the island itself. In metres.
let paths: { land: Path2D; town: Path2D; houses: Path2D; woods: Path2D; roads: { path: Path2D; wide: number; colour: string }[] } | undefined;
function draw() {
  const land = new Path2D(),
    town = new Path2D(),
    houses = new Path2D(),
    woods = new Path2D();
  for (const { x, z } of PINES) woods.rect(x - 7, z - 7, 14, 14);
  for (let i = 0; i < 240; i++) {
    const a = (i / 240) * 2 * PI;
    land.lineTo(sin(a) * shore(a), cos(a) * shore(a));
  }
  land.closePath();
  town.rect(CITY.x - CITY.w - 14, CITY.z - CITY.d - 14, 2 * CITY.w + 28, 2 * CITY.d + 28);
  for (const [x, z, r] of PLAZAS) {
    town.moveTo(x + r, z);
    town.arc(x, z, r, 0, 2 * PI);
  }
  for (const { x, z, w, d } of HOUSES) houses.rect(x - w, z - d, 2 * w, 2 * d);
  const roads = ROADS.map(({ points, half, kind }) => {
    const path = new Path2D();
    for (const [x, z] of points) path.lineTo(x, z);
    return { path, wide: half * 2, colour: kind === 2 ? "#e4141c" : kind === 3 ? "#7b8494" : kind ? "#8d97a8" : "#f2c14e" };
  });
  return { land, town, houses, woods, roads };
}

// Around the middle of c: `scale` pixels to a metre. With `turned`, the car's nose is up; without, north is.
export function chart(c: CanvasRenderingContext2D, { x, z, heading }: Car, scale: number, turned: boolean, at = { x, z }) {
  paths ??= draw();
  const a = turned ? heading : 0;
  c.save();
  // West is left, and that is +x.
  c.transform(-cos(a) * scale, -sin(a) * scale, sin(a) * scale, -cos(a) * scale, 0, 0);
  c.translate(-at.x, -at.z);
  c.lineJoin = c.lineCap = "round";
  c.fillStyle = "#24332f";
  c.fill(paths.land);
  c.strokeStyle = "#c9a877";
  c.lineWidth = max(14, 1.5 / scale);
  c.stroke(paths.land);
  c.fillStyle = "#1d4a35";
  c.fill(paths.woods);
  c.fillStyle = "#2e3440";
  c.fill(paths.town);
  c.fillStyle = "#4a5364";
  c.fill(paths.houses);
  for (const { path, wide, colour } of paths.roads) {
    c.strokeStyle = colour;
    c.lineWidth = max(wide, 2.2 / scale);
    c.stroke(path);
  }
  c.restore();
}
// The car on it: an arrow of this many pixels.
export function arrow(c: CanvasRenderingContext2D, size: number, angle = 0) {
  c.save();
  c.rotate(-angle);
  c.beginPath();
  c.moveTo(0, -size);
  c.lineTo(size * 0.72, size * 0.85);
  c.lineTo(0, size * 0.45);
  c.lineTo(-size * 0.72, size * 0.85);
  c.closePath();
  c.fillStyle = "#fff";
  c.strokeStyle = "#0b0e13";
  c.lineWidth = size * 0.3;
  c.stroke();
  c.fill();
  c.restore();
}
const NAMES: [string, number, number][] = [...SPOTS.map(({ name, x, z }): [string, number, number] => [name, x, z]), ["Airfield", -850, -750], ["Forest", 100, 1050], ["Village", -760, 480]];
// The small map on the page, or the whole island when the canvas is large.
export function sketch(canvas: HTMLCanvasElement, car: Car) {
  const ratio = window.devicePixelRatio || 1,
    W = canvas.clientWidth,
    H = canvas.clientHeight;
  if (!W || !H) return;
  if (canvas.width !== Math.round(W * ratio) || canvas.height !== Math.round(H * ratio)) {
    canvas.width = Math.round(W * ratio);
    canvas.height = Math.round(H * ratio);
  }
  const c = canvas.getContext("2d")!;
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.fillStyle = "#12273a";
  c.fillRect(0, 0, W, H);
  c.translate(W / 2, H / 2);
  const whole = W > 260;
  if (!whole) {
    chart(c, car, W / 520, true);
    arrow(c, 9);
    return;
  }
  const scale = Math.min(W, H) / 3700;
  chart(c, car, scale, false, { x: 0, z: 0 });
  c.font = "600 12px system-ui, sans-serif";
  c.textAlign = "center";
  c.lineWidth = 3;
  c.strokeStyle = "#0b0e13";
  c.fillStyle = "#fff";
  for (const [name, x, z] of NAMES) {
    c.strokeText(name, -x * scale, -z * scale - 10);
    c.fillText(name, -x * scale, -z * scale - 10);
  }
  c.translate(-car.x * scale, -car.z * scale);
  arrow(c, 10, car.heading);
}
