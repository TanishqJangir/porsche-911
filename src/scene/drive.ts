// How the car drives. No three.js in here, so it can be tested on its own (npm test).
// Metres, seconds and radians. The road is a closed lap: `s` runs along it, `n` is how far left of its middle we are.
const { sin, cos, tan, atan, exp, min, max, abs, sign, PI } = Math;

export const LAP = 3000;
const SQUARE = LAP / 2; // the loop starts at 0; the wide square where the car waits is halfway round
export const LOCK = PI * 2.5; // the steering wheel turns one and a quarter times to each side
export const TYRES = 0.5; // and the front wheels this far with it
const WHEELBASE = 2.457;
export const IDLE = 1050;
const REDLINE = 9000;
// Top speed of each gear, in metres a second.
const GEARS = [21, 32, 44, 56, 67, 77, 84];
export const TOP = 82.2; // 296 km/h

const smooth = (from: number, to: number, x: number) => {
  const t = max(0, min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
export const lap = (s: number) => ((s % LAP) + LAP) % LAP;

// How much the road bends to the left at s, as one over the radius. Straight at the line and on the square.
export function bend(s: number) {
  const at = lap(s),
    a = (at / LAP) * 2 * PI;
  const calm = smooth(60, 260, at) * smooth(LAP - 60, LAP - 260, at) * smooth(90, 260, abs(at - SQUARE));
  return calm * (0.0034 * sin(a * 7 + 0.6) + 0.0026 * sin(a * 11 + 2) + 0.0016 * sin(a * 17));
}
// Half the width of the tarmac at s.
export const width = (s: number) => 7 + 45 * smooth(100, 38, abs(lap(s) - SQUARE));

export type Input = { gas: number; brake: number; steer: number | null; hand?: boolean }; // steer from -1 (left) to 1, null: hands off; hand: held with the mouse
export type Car = ReturnType<typeof makeCar>;
export function makeCar() {
  return {
    s: SQUARE,
    n: 0,
    psi: 0, // where the nose points, from the road's own direction, to the left
    heading: 0, // the same from the start of the lap: for the sky
    v: 0,
    pull: 0, // how hard it speeds up (+) or slows down (-), in m/s²
    steer: 0, // the steering wheel, to the right
    gear: 0, // 0 is neutral
    rpm: 0,
    roll: 0, // how far the wheels have turned
    shift: 0, // seconds left of a gear change
  };
}

// The steering wheel's angle at which the tyres just hold.
export const grip = (v: number) => min(LOCK, (atan((WHEELBASE * 9.5) / max(v * v, 1)) / TYRES) * LOCK);

export function step(car: Car, input: Input, on: boolean, dt: number) {
  if (!dt) return; // the first frame takes no time
  const gas = on ? input.gas : 0;
  const standing = car.v < 0.3;
  // Both pedals at once: the car stays put and the engine screams.
  const revving = standing && input.brake > 0 && gas > 0;

  if (car.shift > 0) car.shift -= dt;
  const thrust = revving || car.shift > 0 ? 0 : gas * 11 * (1 - (car.v / TOP) ** 2) * (car.v < 8 ? 0.7 + car.v * 0.0375 : 1);
  const slow = input.brake * 15 + (car.v > 0.05 ? 0.25 + car.v * (gas ? 0 : 0.035) : 0);
  const before = car.v;
  car.v = max(0, car.v + (thrust - slow) * dt);
  if (car.v < 0.08 && !gas) car.v = 0;

  // The steering wheel: by hand, or on its own back to the middle once the car rolls.
  const goal = input.steer === null ? (car.v > 1 ? 0 : car.steer) : input.steer * grip(car.v);
  car.steer += (goal - car.steer) * (1 - exp(-dt * (input.steer === null ? 4 : input.hand ? 16 : 5)));
  car.steer = max(-LOCK, min(LOCK, car.steer));

  // The car follows the road by itself; the driver chooses the line.
  const road = bend(car.s);
  const move = car.v * dt;
  const most = 11 / max(car.v * car.v, 1); // tyres hold about this much
  let turn = max(-most, min(most, -tan((car.steer / LOCK) * TYRES) / WHEELBASE)) * move;
  if (input.steer === null) turn -= car.psi * (1 - exp(-move * 0.06));
  const along = (car.v * cos(car.psi) * dt) / (1 - car.n * road);
  car.psi += turn;
  car.heading += turn + road * along;
  car.n += sin(car.psi) * move;
  // The edge of the road pushes back, softly, and costs speed.
  const room = width(car.s) - 1.3,
    out = abs(car.n) - room;
  if (out > 0) {
    // Never more than a step beyond it, also where the square narrows into the road.
    car.n = sign(car.n) * (room + min(0.8, out * exp(-dt * 12)));
    if (car.psi * car.n > 0) {
      const back = car.psi * (1 - exp(-dt * 6));
      car.psi -= back;
      car.heading -= back;
    }
    if (car.v > 12) car.v -= min(car.v - 12, 14 * dt);
  }
  // No driving the lap backwards: beyond a right angle to the road the nose is led back.
  if (abs(car.psi) > 1.2) {
    const back = (car.psi - sign(car.psi) * 1.2) * (1 - exp(-dt * 6));
    car.psi -= back;
    car.heading -= back;
  }

  car.s = lap(car.s + along);
  car.roll = (car.roll + move / 0.338) % (2 * PI);
  car.pull += ((car.v - before) / dt - car.pull) * (1 - exp(-dt * 6));

  // The gearbox changes by itself: late with the foot down, early without.
  const speed = car.v;
  if (speed < 0.3) car.gear = !gas || revving ? 0 : 1;
  else if (!car.gear) car.gear = 1;
  else if (car.shift <= 0) {
    const turns = (speed / GEARS[car.gear - 1]) * REDLINE;
    // Braking brings the gears down early, with the engine singing.
    const up = input.brake ? 8700 : 4200 + 4500 * gas,
      down = input.brake ? 5600 : up * 0.72;
    if (turns > up && car.gear < GEARS.length) {
      car.gear++;
      car.shift = 0.09;
    } else if (car.gear > 1 && (speed / GEARS[car.gear - 2]) * REDLINE < down) {
      car.gear--;
      car.shift = 0.06;
    }
  }
  const wanted = !on ? 0 : revving ? 7200 : car.gear ? max(IDLE + gas * 1800 * max(0, 1 - speed / 6), (speed / GEARS[car.gear - 1]) * REDLINE) : IDLE;
  car.rpm += (min(REDLINE, wanted) - car.rpm) * (1 - exp(-dt * (wanted > car.rpm ? 9 : 14)));
}

// Where the road runs, seen from the car: x to the left and z ahead, for each of `count` steps from `from` metres on.
export function look(car: Car, from: number, size: number, count: number, out: Float32Array) {
  const c = cos(car.psi),
    d = sin(car.psi);
  // The middle of the road at s, straight ahead, before the car's own place and direction are taken off.
  const put = (i: number, x: number, z: number, turn: number) => {
    x -= car.n;
    out[i * 3] = x * c - z * d;
    out[i * 3 + 1] = x * d + z * c;
    out[i * 3 + 2] = turn - car.psi;
  };
  const zero = Math.round(-from / size);
  for (const way of [1, -1]) {
    let x = 0,
      z = 0,
      turn = 0;
    if (way > 0) put(zero, 0, 0, 0);
    for (let i = zero + way; i >= 0 && i < count; i += way) {
      const half = (bend(car.s + (i - zero - way / 2) * size) * size * way) / 2;
      turn += half;
      x += sin(turn) * size * way;
      z += cos(turn) * size * way;
      turn += half;
      put(i, x, z, turn);
    }
  }
  return out;
}
