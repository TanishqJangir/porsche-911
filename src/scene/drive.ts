// How the car drives. No three.js in here, so it can be tested on its own (npm test).
// Metres, seconds and radians. The car goes wherever it is steered on the island in map.ts.
import { paved, push, SPOTS } from "./map.ts";

const { sin, cos, tan, atan, exp, min, max, abs, ceil, sign, PI } = Math;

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

// back: brakes, and once the car stands it drives backwards. brake: only ever brakes.
export type Input = { gas: number; brake: number; back?: number; steer: number | null; hand?: boolean; sense?: number }; // steer from -1 (left) to 1, null: hands off; hand: held with the mouse; sense: steering sensitivity, 1 is normal
export type Lever = "P" | "D";
export type Car = ReturnType<typeof makeCar>;
export function makeCar({ x, z, heading } = SPOTS[0]) {
  return {
    x,
    z,
    heading, // where the nose points: 0 is along z, and more is further to the left
    yaw: 0, // how fast it turns to the left, in radians a second
    drift: 0, // the way it slides round a bend: 1 to the left, -1 to the right, 0 when the tyres hold
    slip: 0, // how far the nose is turned to the left of the way it really goes
    bump: 0, // how hard it has just run into something, in m/s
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

const REACH = 1.3, // from the middle of the car to those of its nose and its tail
  ROUND = 0.98; // each of the three as a circle: that is what bumps into things
// Moves it a little the way it goes (along its nose, unless it slides), and out of whatever it has run into.
function move(car: Car, by: number) {
  const wx = sin(car.heading - car.slip),
    wz = cos(car.heading - car.slip);
  car.x += wx * by;
  car.z += wz * by;
  for (const at of [REACH, 0, -REACH]) {
    const dx = sin(car.heading),
      dz = cos(car.heading);
    const hit = push(car.x + dx * at, car.z + dz * at, ROUND);
    if (!hit) continue;
    const { deep, nx, nz } = hit,
      into = wx * nx + wz * nz;
    car.x += nx * deep;
    car.z += nz * deep;
    // A knock on the nose or the tail also turns the car along the wall.
    car.heading += (deep * at * (dz * nx - dx * nz)) / (at * at + 1.5);
    if (car.v * into >= 0) continue;
    car.drift = 0;
    car.bump = max(car.bump, abs(car.v * into));
    car.v *= 1 - into * into;
  }
}

export function step(car: Car, input: Input, on: boolean, dt: number) {
  car.bump = 0;
  if (!dt) return; // the first frame takes no time
  const firm = paved(car.x, car.z);
  // Switched off, it goes into P as soon as it stands.
  if (!on && standing(car)) park(car);
  const { back = 0 } = input;
  if (car.lever === "D" && standing(car)) {
    // A short wait, so that braking to a stop does not end in rolling back.
    car.rest = back && !input.gas && !input.brake ? car.rest + dt : 0;
    if (car.rest > 0.3) car.gear = -1;
    else if (!back) car.gear = 1;
  }
  // Space while steering makes the tail step out. It stays out for as long as the wheel is held over, with Space or the gas.
  const into = input.steer && abs(input.steer) > 0.3 ? -sign(input.steer) : 0;
  if (car.v < 5 || car.gear < 1 || !into) car.drift = 0;
  else if (input.brake && car.v > 8) car.drift = into;
  else if (into !== car.drift || !(input.gas || input.brake)) car.drift = 0;
  const reverse = car.gear < 0 && on;
  const gas = on ? (reverse ? back : input.gas) : 0,
    brake = max(car.drift ? 0 : input.brake, reverse ? input.gas : back);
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
  // Sideways, the tyres scrub off some speed.
  const slow = abs(sin(car.slip)) * 4 + (car.drift ? input.brake * 2 : 0) + brake * (22 + 0.0016 * pace * pace) + 0.25 + DRAG * pace * pace + (firm ? 0 : min(12, 0.4 + 0.004 * pace * pace)) + (car.gear && !gas ? ((35 / GEARS[max(car.gear, 1) - 1]) * turns) / REDLINE : 0);
  car.v += (car.gear < 0 ? -1 : 1) * thrust * dt;
  car.v -= sign(car.v) * min(abs(car.v), slow * dt);
  car.v = car.lever === "P" ? 0 : min(TOP, car.v);

  // The steering wheel: by hand, or on its own back to the middle once the car rolls.
  const { sense = 1 } = input;
  // It sets how far the keys turn the wheel, and how fast. Slowly they always reach full lock, or there would be no U-turn.
  const reach = input.hand ? 1 : 1 + (sense - 1) * min(1, pace / 6);
  const goal = input.steer === null ? (pace > 1 ? 0 : car.steer) : input.steer * grip(car.v) * reach;
  car.steer += (goal - car.steer) * (1 - exp(-dt * (input.hand && input.steer !== null ? 16 : (input.steer === null ? 4 : 5) * sense)));
  car.steer = max(-LOCK, min(LOCK, car.steer));

  // Tyres hold about this much, and less on grass. Sharper steering gets better tyres too, or it would not be felt at speed.
  const most = ((firm ? 11 : 6.5) * max(1, sense)) / max(car.v * car.v, 1);
  // The slide takes the nose further round than the car goes. When the tyres hold again, it goes where the nose points.
  const slid = car.slip;
  car.slip += (car.drift * 0.7 * min(1, 45 / max(pace, 1)) - car.slip) * (1 - exp(-dt * (car.drift ? 4 : 3)));
  const way = car.v * dt,
    turn = max(-most, min(most, -tan((car.steer / LOCK) * TYRES) / WHEELBASE)) * way * (car.drift ? 1.25 : 1);
  car.yaw = turn / dt;
  car.heading += turn + (car.drift ? car.slip - slid : 0);
  // In short steps: at top speed a wall is thinner than a frame.
  const steps = ceil(abs(way) / 0.8);
  for (let i = 0; i < steps && car.v; i++) move(car, (sign(car.v) * abs(way)) / steps);
  car.roll = (car.roll + way / 0.338) % (2 * PI);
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
  const wanted = !on ? 0 : !car.gear || revving ? IDLE + gas * (7200 - IDLE) : max(IDLE + gas * 1800 * max(0, 1 - speed / 6), turning(speed, car.gear) + abs(car.slip) * gas * 2200 - (car.cut > 0 ? 600 : 0));
  car.rpm += (min(REDLINE, wanted) - car.rpm) * (1 - exp(-dt * (wanted > car.rpm ? 9 : 14)));
}
