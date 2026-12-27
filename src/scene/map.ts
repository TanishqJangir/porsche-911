// The island: where its roads, houses and trees are. No three.js in here, so it can be tested on its own.
// Metres. +z is north and +x is west, so that a car that points north has west on its left, as on any map.
const { sin, cos, atan2, hypot, min, max, abs, floor, ceil, round, sign, PI } = Math;

type Point = [number, number]; // x, z
// 0: main road with lamps, 1: country road, 2: race track, 3: runway, 4: a crossing, 5: street in the city
export type Road = { name: string; half: number; kind: 0 | 1 | 2 | 3 | 5; loop?: boolean; points: Point[] };
// w and d are half the width (on x) and half the depth (on z).
export type House = { x: number; z: number; w: number; d: number; h: number; kind: "tower" | "home" | "hall" };
export type Spot = { name: string; x: number; z: number; heading: number };

export const chance = (i: number, k: number) => {
  const x = sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - floor(x);
};

// How far the coast is from the middle of the island, by direction. The ground's shader has the same line.
export const shore = (a: number) => 1600 + 140 * sin(2 * a + 0.5) + 90 * sin(3 * a + 2) + 35 * sin(5 * a + 1);
const polar = (a: number, r: number): Point => [sin(a) * r, cos(a) * r];
const coast = (a: number, inland: number) => polar(a, shore(a) - inland);

export const CITY = { x: 800, z: 0, w: 400, d: 300, block: 100 };
export const HOME = PI / 2 - 0.12; // where on the coast the sea front is
const CAPE = -PI / 2 - 0.12;
export const SUN = { a: HOME + 0.13, up: 0.085 }; // it sets over the sea in front of the sea front

// A smooth line through all the points.
function through(points: Point[], loop = false) {
  const out: Point[] = [];
  const n = points.length,
    at = (i: number) => (loop ? points[(i + n) % n] : points[max(0, min(n - 1, i))]);
  for (let i = 0; i < (loop ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const steps = ceil(hypot(c[0] - b[0], c[1] - b[1]) / 8);
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const mix = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
      out.push([mix(0), mix(1)]);
    }
  }
  out.push(at(loop ? 0 : n - 1));
  return out;
}
const line = (...points: Point[]) =>
  points.slice(1).reduce<Point[]>(
    (out, b) => {
      const a = out[out.length - 1],
        steps = ceil(hypot(b[0] - a[0], b[1] - a[1]) / 20);
      for (let k = 1; k <= steps; k++) out.push([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps]);
      return out;
    },
    [points[0]],
  );
const INLAND = 90; // how far the coast road is from the water
// Where a straight road along x or z meets the coast road.
function toCoast(x: number, z: number, dx: number, dz: number): Point {
  while (hypot(x, z) < shore(atan2(x, z)) - INLAND) {
    x += dx;
    z += dz;
  }
  return [x, z];
}

const track = through([[100, -420], [-250, -405], [-480, -520], [-430, -700], [-200, -680], [-60, -800], [-180, -980], [50, -1080], [300, -960], [280, -780], [420, -640], [480, -470], [330, -405]], true);
const strip: [Point, Point] = [[-620, -300], [-1080, -1200]];
const inCity = Array.from({ length: 2 * (CITY.w / CITY.block) + 1 }, (_, i) => CITY.x - CITY.w + i * CITY.block),
  alongCity = Array.from({ length: 2 * (CITY.d / CITY.block) + 1 }, (_, i) => CITY.z - CITY.d + i * CITY.block);
// Drawn in this order: a later one lies on top.
export const ROADS: Road[] = [
  { name: "Coast Road", half: 8, kind: 0, loop: true, points: Array.from({ length: 1001 }, (_, i) => coast((i / 1000) * 2 * PI, INLAND)) },
  { name: "Forest Road", half: 5.5, kind: 1, points: through([[800, 650], [560, 720], [380, 560], [150, 640], [60, 860], [-180, 900], [-380, 720], [-620, 780], [-860, 600], [-820, 330], [-900, 0]]) },
  { name: "Circuit Lane", half: 6, kind: 1, points: line([200, 0], [200, -404]) },
  { name: "Airfield Road", half: 7, kind: 1, points: line([-620, 0], strip[0]) },
  { name: "Airfield Road", half: 7, kind: 1, points: line(strip[1], coast(atan2(...strip[1]), INLAND)) },
  { name: "Airfield", half: 22, kind: 3, points: line(...strip) },
  { name: "Race Circuit", half: 7, kind: 2, loop: true, points: track },
  ...inCity.filter((x) => x !== CITY.x).map((x): Road => ({ name: "Downtown", half: 6.5, kind: 5, points: line([x, CITY.z - CITY.d], [x, CITY.z + CITY.d]) })),
  ...alongCity.filter((z) => z !== CITY.z).map((z): Road => ({ name: "Downtown", half: 6.5, kind: 5, points: line([CITY.x - CITY.w, z], [CITY.x + CITY.w, z]) })),
  { name: "North Avenue", half: 10, kind: 0, points: line(toCoast(CITY.x, 0, 0, -1), toCoast(CITY.x, 0, 0, 1)) },
  { name: "Grand Avenue", half: 10, kind: 0, points: line(toCoast(0, CITY.z, -1, 0), toCoast(0, CITY.z, 1, 0)) },
];
// Bare tarmac over the paint where roads meet: x, z, and half its size on both.
const avenue = (at: number, big: number) => (at === big ? 10 : 6.5);
export const CROSSINGS: [number, number, number, number][] = [
  ...inCity.flatMap((x) => alongCity.map((z): [number, number, number, number] => [x, z, avenue(x, CITY.x), avenue(z, CITY.z)])),
  ...ROADS.filter(({ name }) => name === "Grand Avenue").flatMap(({ points }) => [points[0], points[points.length - 1]].map(([x, z]): [number, number, number, number] => [x, z, 9, 10])),
  ...ROADS.filter(({ name }) => name === "North Avenue").flatMap(({ points }) => [points[0], points[points.length - 1]].map(([x, z]): [number, number, number, number] => [x, z, 10, 9])),
  [800, 650, 10, 6],
  [-900, 0, 6, 10],
  [200, 0, 6, 10],
  [-620, 0, 7, 10],
];

// Paved circles to stop on: x, z and radius.
const front = coast(HOME, 48),
  cape = coast(CAPE, 48);
export const PLAZAS: [number, number, number][] = [
  [...front, 34],
  [...cape, 34],
];
const facing = (a: number) => a - PI / 2; // along the coast, with the sea on the left
const grid = track.findIndex(([x]) => x < -60);
// Where the car waits: one after the other, each time it is parked.
export const SPOTS: Spot[] = [
  { name: "Sea Front", x: front[0], z: front[1], heading: facing(HOME) },
  { name: "City Square", x: 850, z: 50, heading: 0.35 },
  { name: "Race Circuit", x: track[grid][0], z: track[grid][1], heading: atan2(track[grid + 1][0] - track[grid - 1][0], track[grid + 1][1] - track[grid - 1][1]) },
  { name: "Lighthouse", x: cape[0], z: cape[1], heading: facing(CAPE) },
];
// Out in the water: nobody gets there.
export const WHEEL = { a: HOME - 0.024, r: shore(HOME - 0.024) + 52 };
export const LIGHT = { a: CAPE - 0.022, r: shore(CAPE - 0.022) + 24 };

// Everything is filed by the square of 50 metres it is in, so a question only looks at what is close.
const CELL = 50;
const key = (x: number, z: number) => floor(x / CELL) * 4096 + floor(z / CELL);
function file<T>(into: Map<number, T[]>, x0: number, z0: number, x1: number, z1: number, what: T) {
  for (let x = floor(x0 / CELL); x <= floor(x1 / CELL); x++)
    for (let z = floor(z0 / CELL); z <= floor(z1 / CELL); z++) {
      const k = x * 4096 + z;
      if (!into.has(k)) into.set(k, []);
      into.get(k)!.push(what);
    }
}
type Piece = { road: Road; a: Point; b: Point };
const pieces = new Map<number, Piece[]>();
for (const road of ROADS)
  for (let i = 1; i < road.points.length; i++) {
    const a = road.points[i - 1],
      b = road.points[i],
      wide = road.half + 25;
    file(pieces, min(a[0], b[0]) - wide, min(a[1], b[1]) - wide, max(a[0], b[0]) + wide, max(a[1], b[1]) + wide, { road, a, b });
  }
// The nearest road, and how far its edge is: below 0 on the road itself, 25 when there is none about.
export function nearest(x: number, z: number) {
  let away = 25,
    road: Road | undefined;
  for (const piece of pieces.get(key(x, z)) ?? []) {
    const [ax, az] = piece.a,
      dx = piece.b[0] - ax,
      dz = piece.b[1] - az;
    const t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const off = hypot(x - ax - dx * t, z - az - dz * t) - piece.road.half;
    if (off < away) {
      away = off;
      road = piece.road;
    }
  }
  return { away, road };
}
const downtown = (x: number, z: number, more = 0) => abs(x - CITY.x) < CITY.w + more && abs(z - CITY.z) < CITY.d + more;
// Tarmac or paving, and not grass or sand.
export const paved = (x: number, z: number) => downtown(x, z, 14) || PLAZAS.some(([a, b, r]) => hypot(x - a, z - b) < r) || nearest(x, z).away < 0.6;
export function nameOf(x: number, z: number) {
  const plaza = PLAZAS.findIndex(([a, b, r]) => hypot(x - a, z - b) < r);
  if (plaza >= 0) return plaza ? "Lighthouse" : "Sea Front";
  const { away, road } = nearest(x, z);
  if (road && away < 3) return road.name;
  if (downtown(x, z, 14)) return "Downtown";
  if (hypot(x, z) > shore(atan2(x, z)) - 45) return "Beach";
  return wooded(x, z) ? "Forest" : "Countryside";
}
const wooded = (x: number, z: number) => x > -480 && x < 720 && z > 400;

// What a car runs into: boxes and round things.
type Solid = { x: number; z: number; w: number; d: number; r?: number };
const solids = new Map<number, Solid[]>();
const solid = (what: Solid) => file(solids, what.x - what.w - 3, what.z - what.d - 3, what.x + what.w + 3, what.z + what.d + 3, what);

export const HOUSES: House[] = [];
// Nothing is built on a road or a plaza.
function build(house: House) {
  const { x, z, w, d } = house;
  for (let i = -w; i <= w; i += min(w, 5))
    for (let k = -d; k <= d; k += min(d, 5)) if (nearest(x + i, z + k).away < 2.5 || PLAZAS.some(([a, b, r]) => hypot(x + i - a, z + k - b) < r + 2)) return;
  HOUSES.push(house);
  solid(house);
}
export type Tree = { x: number; z: number; tall: number };
export const PINES: Tree[] = [],
  LEAVES: Tree[] = [],
  PALMS: Tree[] = [];
function plant(list: Tree[], x: number, z: number, tall: number, room = 2.5) {
  if (nearest(x, z).away < room || hypot(x, z) > shore(atan2(x, z)) - 14 || PLAZAS.some(([a, b, r]) => hypot(x - a, z - b) < r + 1)) return;
  if (solids.get(key(x, z))?.some((o) => abs(o.x - x) < o.w + 2 && abs(o.z - z) < o.d + 2)) return;
  list.push({ x, z, tall });
  solid({ x, z, w: 0.35, d: 0.35, r: 0.35 });
}

// Downtown, block by block.
for (let i = 0; i < inCity.length - 1; i++)
  for (let j = 0; j < alongCity.length - 1; j++) {
    const id = i * 31 + j,
      x = inCity[i] + CITY.block / 2,
      z = alongCity[j] + CITY.block / 2;
    if (abs(x - SPOTS[1].x) < 1 && abs(z - SPOTS[1].z) < 1) {
      for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1], [0, 1], [0, -1]]) plant(PALMS, x + a * 30, z + b * 30, 5);
      continue; // the square
    }
    if (chance(id, 1) < 0.1) {
      for (let k = 0; k < 26; k++) plant(LEAVES, x + (chance(id, k + 40) - 0.5) * 70, z + (chance(id, k + 80) - 0.5) * 70, 3 + 2 * chance(id, k)); // a park
      continue;
    }
    const middle = Math.exp(-((x - CITY.x) ** 2 + (z - CITY.z) ** 2) / 200 ** 2);
    const cutX = chance(id, 2) < 0.8 ? 2 : 1,
      cutZ = chance(id, 3) < 0.8 ? 2 : 1;
    for (let a = 0; a < cutX; a++)
      for (let b = 0; b < cutZ; b++) {
        const lot = id * 4 + a * 2 + b,
          w = 37 / cutX,
          d = 37 / cutZ;
        const h = 12 + 24 * chance(lot, 5) + middle * 120 * chance(lot, 6) ** 0.8;
        const wide = w - 1 - 3 * chance(lot, 7),
          deep = d - 1 - 3 * chance(lot, 8);
        build({ x: x + (a - (cutX - 1) / 2) * 2 * w, z: z + (b - (cutZ - 1) / 2) * 2 * d, w: wide, d: deep, h, kind: "tower" });
      }
  }
// The stand and the pits, the hangars, and a village on the Forest Road.
build({ x: -90, z: -386, w: 75, d: 7, h: 11, kind: "hall" });
build({ x: -60, z: -450, w: 90, d: 8, h: 6, kind: "hall" });
for (let i = 0; i < 4; i++) build({ x: -560 - i * 60, z: -560 - i * 130, w: 20, d: 17, h: 12, kind: "hall" });
for (const road of ROADS.slice(1, 2))
  for (let i = 4; i < road.points.length - 3; i += 3) {
    const [x, z] = road.points[i];
    if (x > -560 || chance(i, 1) < 0.25) continue;
    const [bx, bz] = road.points[i + 1],
      a = atan2(bx - x, bz - z),
      hand = i % 2 ? 1 : -1,
      out = 19 + 5 * chance(i, 2);
    build({ x: x + cos(a) * out * hand, z: z - sin(a) * out * hand, w: 5 + 2 * chance(i, 3), d: 5 + 2 * chance(i, 4), h: 4 + 2 * chance(i, 5), kind: "home" });
  }
// Palms along the sea, a forest in the north, and trees here and there.
for (let i = 0; i < 420; i++) plant(PALMS, ...coast((i / 420) * 2 * PI, INLAND - 13), 4.2 + 1.6 * chance(i, 1));
for (let i = 0; i < 90; i++) for (const hand of [-1, 1]) for (const [x, z] of [[CITY.x - CITY.w - 20 - i * 16, hand * 14.5]]) plant(PALMS, x, z, 4.4 + chance(i, 2));
for (let i = 0, x = -480; x < 720; x += 13) for (let z = 400; z < 1500; z += 13, i++) if (chance(i, 1) < 0.62) plant(PINES, x + 11 * chance(i, 2), z + 11 * chance(i, 3), 4.5 + 5 * chance(i, 4), 5);
for (let i = 0, x = -1700; x < 1500; x += 38)
  for (let z = -1700; z < 1700; z += 38, i++) if (!wooded(x, z) && !downtown(x, z, 30) && chance(i, 5) < 0.42) plant(chance(i, 6) < 0.25 ? PINES : LEAVES, x + 34 * chance(i, 7), z + 34 * chance(i, 8), 3.4 + 3 * chance(i, 9), 7);

// Street lamps, left and right in turns, 40 metres apart. The road's shader puts the light under them.
export const LAMP_EVERY = 40;
export const LAMPS: { x: number; z: number; turn: number }[] = [];
for (const { points, half, kind } of ROADS) {
  if (kind !== 0 && kind !== 5) continue;
  let s = 0,
    next = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1],
      [bx, bz] = points[i];
    const long = hypot(bx - ax, bz - az),
      a = atan2(bx - ax, bz - az);
    for (; next * LAMP_EVERY < s + long; next++) {
      const k = next * LAMP_EVERY - s,
        hand = next % 2 ? 1 : -1,
        x = ax + sin(a) * k + cos(a) * hand * (half + 1.2),
        z = az + cos(a) * k - sin(a) * hand * (half + 1.2);
      if (nearest(x, z).away < 0.8) continue;
      LAMPS.push({ x, z, turn: a + (hand > 0 ? 0 : PI) });
      solid({ x, z, w: 0.12, d: 0.12, r: 0.12 });
    }
    s += long;
  }
}

// How far a circle of radius r at x, z has to be moved, and which way, to touch nothing.
export function push(x: number, z: number, r: number) {
  let deep = 0,
    nx = 0,
    nz = 0;
  const found = (by: number, ax: number, az: number) => {
    if (by <= deep) return;
    deep = by;
    nx = ax;
    nz = az;
  };
  const a = atan2(x, z);
  found(hypot(x, z) - (shore(a) - 9) + r, -sin(a), -cos(a)); // the water
  for (const o of solids.get(key(x, z)) ?? []) {
    const dx = x - o.x,
      dz = z - o.z;
    if (o.r) {
      const off = hypot(dx, dz) || 1e-6;
      found(o.r + r - off, dx / off, dz / off);
      continue;
    }
    const ox = abs(dx) - o.w,
      oz = abs(dz) - o.d;
    if (ox > 0 && oz > 0) {
      const off = hypot(ox, oz) || 1e-6;
      found(r - off, (sign(dx) * ox) / off, (sign(dz) * oz) / off);
    } else if (ox > oz) found(r - ox, sign(dx) || 1, 0);
    else found(r - oz, 0, sign(dz) || 1);
  }
  return deep ? { deep, nx, nz } : null;
}
// Which way north the nose points, in words. Headings grow to the left.
export const compass = (heading: number) => ["N", "NW", "W", "SW", "S", "SE", "E", "NE"][((round(heading / (PI / 4)) % 8) + 8) % 8];
