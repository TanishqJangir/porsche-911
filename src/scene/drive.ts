// How the car drives. No three.js in here, so it can be tested on its own (npm test).
// Metres, seconds and radians. The road is a closed lap: `s` runs along it, `n` is how far left of its middle we are.
const { sin, cos, tan, atan, exp, min, max, abs, sign, PI } = Math;

export const LAP = 3000;
const SQUARE = LAP / 2; // the loop starts at 0; the wide square where the car waits is halfway round
export const LOCK = PI * 2.5; // the steering wheel turns one and a quarter times to each side
export const TYRES = 0.5; // and the front wheels this far with it
const WHEELBASE = 2.457;
export const IDLE = 1050;
export const REDLINE = 9000;
const LUG = 1500; // below this the gearbox changes down by itself, also in M
// Top speed of each gear, in metres a second.
const GEARS = [21, 32, 44, 57, 71, 85, 99];
export const TOP = 349 / 3.6; // the real one stops at 296 km/h

const PULL = 258; // the engine's best push in m/s², in a gear that tops out at 1 m/s
const DRAG = 1.9e-4; // little enough for the last gear to reach TOP
// How much of its best the engine gives at this speed: most at 6300 a minute.
const torque = (rpm: number) => 1 - ((rpm - 6300) / 7500) ** 2;
// How fast the engine turns in this gear. Reverse is as short as first.
const turning = (v: number, gear: number) => (gear ? (abs(v) / GEARS[max(gear, 1) - 1]) * REDLINE : 0);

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

// back: brakes, and once the car stands it drives backwards. brake: only ever brakes.
export type Input = { gas: number; brake: number; back?: number; steer: number | null; hand?: boolean }; // steer from -1 (left) to 1, null: hands off; hand: held with the mouse
export type Lever = "P" | "D";
export type Car = ReturnType<typeof makeCar>;
export function makeCar() {
  return {
    s: SQUARE,
    n: 0,
    psi: 0, // where the nose points, from the road's own direction, to the left
    heading: 0, // the same from the start of the lap: for the sky
    v: 0, // backwards below 0
    pull: 0, // how hard it speeds up (+) or slows down (-), in m/s²
    steer: 0, // the steering wheel, to the right
    lever: "P" as Lever,
    manual: false, // the lever is tipped over to M
    hold: 0, // seconds left of shifting by hand in D, after a paddle was pulled
    gear: 0, // 0 is neutral, -1 reverse
    rpm: 0,
    roll: 0, // how far the wheels have turned
    shift: 0, // seconds left of a gear change
    cut: 0, // seconds left without fuel: the rev limiter
    rest: 0, // seconds it has stood with the foot still on the brake: then it goes into reverse
    gas: 0, // what the engine and the brakes get: in reverse the pedals swap
    brake: 0,
  };
}

const standing = (car: Car) => abs(car.v) < 0.3;
// What the instruments say: P, R, D3 or M3.
export const shown = (car: Car) => (car.lever === "P" ? "P" : car.gear < 0 ? "R" : `${car.manual || car.hold > 0 ? "M" : "D"}${car.gear}`);

export const park = (car: Car) => void Object.assign(car, { lever: "P", manual: false, gear: 0, hold: 0, v: 0 });
// The lever and the paddles. Each gives back why the gearbox refuses, or "" when it did what was asked.
export function select(car: Car, to: Lever, on: boolean) {
  if (to === car.lever) {
    car.manual = false;
    car.hold = 0;
    return "";
  }
  if (to === "P") {
    if (!standing(car)) return "Stop the car before P";
    park(car);
    return "";
  }
  if (!on) return "Start the engine first";
  car.lever = "D";
  car.gear = 1;
  car.rest = 0;
  return "";
}
export function tip(car: Car, manual: boolean, on: boolean) {
  const no = select(car, "D", on);
  if (!no) car.manual = manual;
  return no;
}
export function change(car: Car, by: 1 | -1) {
  if (car.lever === "P") return "Put it in D first";
  if (car.gear < 0) return "Stop reversing first";
  const to = car.gear + by;
  if (to < 1) return "Already in first";
  if (to > GEARS.length) return "Already in seventh";
  if (by < 0 && turning(car.v, to) > REDLINE) return `Too fast for gear ${to}`;
  if (by > 0 && turning(car.v, to) < LUG) return `Too slow for gear ${to}`;
  car.gear = to;
  car.shift = by > 0 ? 0.09 : 0.06;
  if (!car.manual) car.hold = 6;
  return "";
}

// The steering wheel's angle at which the tyres just hold.
export const grip = (v: number) => min(LOCK, (atan((WHEELBASE * 9.5) / max(v * v, 1)) / TYRES) * LOCK);

export function step(car: Car, input: Input, on: boolean, dt: number) {
  if (!dt) return; // the first frame takes no time
  // Switched off, it goes into P as soon as it stands.
  if (!on && standing(car)) park(car);
  const { back = 0 } = input;
  if (car.lever === "D" && standing(car)) {
    // A short wait, so that braking to a stop does not end in rolling back.
    car.rest = back && !input.gas && !input.brake ? car.rest + dt : 0;
    if (car.rest > 0.3) car.gear = -1;
    else if (!back) car.gear = 1;
  }
  const reverse = car.gear < 0 && on;
  const gas = on ? (reverse ? back : input.gas) : 0,
    brake = max(input.brake, reverse ? input.gas : back);
  car.gas = gas;
  car.brake = brake;
  const before = car.v,
    pace = abs(car.v);
  // Both pedals at once: the car stays put and the engine screams.
  const revving = standing(car) && brake > 0 && gas > 0;

  if (car.shift > 0) car.shift -= dt;
  if (car.cut > 0) car.cut -= dt;
  if (car.hold > 0) car.hold -= dt;
  const turns = turning(car.v, car.gear);
  // At the limit the fuel is cut for a moment. In M nothing else happens: changing up is the driver's job.
  if (gas && turns >= REDLINE) car.cut = 0.06;
  let thrust = 0;
  if (on && car.gear && !revving && car.shift <= 0 && car.cut <= 0) {
    // Pulling away, the clutch slips and lets the engine turn faster than the wheels.
    const engine = (PULL * torque(max(turns, abs(car.gear) === 1 ? 4000 : 0))) / GEARS[max(car.gear, 1) - 1];
    thrust = gas * min(engine, 11 * min(1, 0.7 + pace * 0.0375));
  }
  // The faster it goes, the harder the wing presses the tyres down and the harder it can brake.
  const slow = brake * (22 + 0.0016 * pace * pace) + 0.25 + DRAG * pace * pace + (car.gear && !gas ? ((35 / GEARS[max(car.gear, 1) - 1]) * turns) / REDLINE : 0);
  car.v += (car.gear < 0 ? -1 : 1) * thrust * dt;
  car.v -= sign(car.v) * min(abs(car.v), slow * dt);
  car.v = car.lever === "P" ? 0 : min(TOP, car.v);

  // The steering wheel: by hand, or on its own back to the middle once the car rolls.
  const goal = input.steer === null ? (pace > 1 ? 0 : car.steer) : input.steer * grip(car.v);
  car.steer += (goal - car.steer) * (1 - exp(-dt * (input.steer === null ? 4 : input.hand ? 16 : 5)));
  car.steer = max(-LOCK, min(LOCK, car.steer));

  // The car follows the road by itself; the driver chooses the line.
  const road = bend(car.s);
  const move = car.v * dt;
  const most = 11 / max(car.v * car.v, 1); // tyres hold about this much
  let turn = max(-most, min(most, -tan((car.steer / LOCK) * TYRES) / WHEELBASE)) * move;
  if (input.steer === null) turn -= car.psi * (1 - exp(-abs(move) * 0.06));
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
    if (car.psi * car.n * car.v > 0) {
      const back = car.psi * (1 - exp(-dt * 6));
      car.psi -= back;
      car.heading -= back;
    }
    if (pace > 12) car.v -= sign(car.v) * min(pace - 12, 14 * dt);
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

  const speed = abs(car.v);
  if (car.gear > 0) {
    const now = turning(speed, car.gear);
    if (speed < 0.3) car.gear = 1;
    else if (car.shift <= 0) {
      const byHand = car.manual || car.hold > 0;
      // By itself: late with the foot down, early without. Braking brings the gears down early, with the engine singing.
      const up = byHand ? (car.manual ? Infinity : REDLINE - 50) : brake ? 8700 : 4200 + 4500 * gas,
        down = byHand ? LUG : brake ? 5600 : up * 0.72;
      if (now > up && car.gear < GEARS.length) {
        car.gear++;
        car.shift = 0.09;
      } else if (car.gear > 1 && (byHand ? now : turning(speed, car.gear - 1)) < down) {
        car.gear--;
        car.shift = 0.06;
      }
    }
  }
  const wanted = !on ? 0 : !car.gear || revving ? IDLE + gas * (7200 - IDLE) : max(IDLE + gas * 1800 * max(0, 1 - speed / 6), turning(speed, car.gear) - (car.cut > 0 ? 600 : 0));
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
