import assert from "node:assert/strict";
import { test } from "node:test";
import { LOCK, change, makeCar, select, shown, step, tip, type Input } from "./drive.ts";
import { HOUSES, SPOTS, nearest, paved, push, shore } from "./map.ts";

// On a road without an end: the island is too small for a minute at top speed.
const tread = (car: ReturnType<typeof makeCar>, input: Input, on = true) => {
  const { x, z } = car;
  step(car, input, on, 1 / 60);
  Object.assign(car, { x, z });
};
const run = (car: ReturnType<typeof makeCar>, input: Input, seconds: number, on = true) => {
  for (let t = 0; t < seconds; t += 1 / 60) tread(car, input, on);
};
const roam = (car: ReturnType<typeof makeCar>, input: Input, seconds: number, each = () => {}) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    step(car, input, true, 1 / 60);
    each();
  }
};

const inGear = () => {
  const car = makeCar();
  assert.equal(select(car, "D", true), "");
  return car;
};

test("it stands still with the engine off", () => {
  const car = makeCar();
  run(car, { gas: 1, brake: 0, steer: null }, 2, false);
  assert.equal(car.v, 0);
  assert.ok(car.rpm < 1);
});

test("it is as quick as the real one, give or take", () => {
  const car = inGear();
  let t = 0;
  while (car.v < 100 / 3.6 && t < 10) {
    tread(car, { gas: 1, brake: 0, steer: null });
    t += 1 / 60;
  }
  assert.ok(t > 2.5 && t < 4, `0 to 100 in ${t.toFixed(1)} s`);
  run(car, { gas: 1, brake: 0, steer: null }, 60);
  assert.equal(Math.round(car.v * 3.6), 349);
  assert.equal(car.gear, 7);
});

test("hands off, it goes straight on, forwards and backwards", () => {
  const car = inGear();
  const { x, z, heading } = car;
  roam(car, { gas: 0.3, brake: 0, steer: null }, 1);
  const far = Math.hypot(car.x - x, car.z - z);
  assert.ok(far > 1);
  assert.ok(Math.abs(car.x - x - Math.sin(heading) * far) < 1e-6 && Math.abs(car.z - z - Math.cos(heading) * far) < 1e-6);
  assert.equal(car.heading, heading);
});

test("it turns right round on a road, and in reverse too", () => {
  for (const input of [{ gas: 0.25, brake: 0, steer: 1 }, { gas: 0, brake: 0, back: 0.25, steer: 1 }]) {
    const car = makeCar({ name: "", x: 850, z: 50, heading: 0 }); // the square in the city
    select(car, "D", true);
    let least = 0,
      most = 0;
    for (let t = 0; t < 20 && Math.abs(car.heading) < Math.PI; t += 1 / 60) {
      if (Math.abs(car.v) > 4) car.v = Math.sign(car.v) * 4;
      step(car, input, true, 1 / 60);
      least = Math.min(least, car.x - 850);
      most = Math.max(most, car.x - 850);
    }
    assert.ok(Math.abs(car.heading) >= Math.PI, "it has turned round");
    assert.ok(input.gas ? car.heading < 0 : car.heading > 0, "to the right, or backwards the other way");
    assert.ok(most - least < 14, `in ${(most - least).toFixed(1)} m`);
  }
});

test("wherever it is driven, it stays on the island and out of the houses", () => {
  for (let i = 0; i < 40; i++) {
    const car = makeCar({ ...SPOTS[i % SPOTS.length], heading: i });
    select(car, "D", true);
    roam(car, { gas: i % 5 ? 1 : 0, brake: 0, back: i % 5 ? 0 : 1, steer: i % 3 ? Math.sin(i * 7) * 0.3 : null }, 40, () => {
      assert.ok(Math.hypot(car.x, car.z) < shore(Math.atan2(car.x, car.z)) - 5);
      assert.ok(!HOUSES.some((h) => Math.abs(car.x - h.x) < h.w && Math.abs(car.z - h.z) < h.d));
      assert.ok(Math.abs(car.steer) <= LOCK && Object.values(car).every((x) => typeof x !== "number" || Number.isFinite(x)));
    });
  }
});

test("a wall stops it, and it can back away from it", () => {
  const { x, z, d } = HOUSES[0];
  const car = makeCar({ name: "", x, z: z - d - 6, heading: 0 });
  select(car, "D", true);
  let bump = 0;
  roam(car, { gas: 1, brake: 0, steer: null }, 3, () => (bump = Math.max(bump, car.bump)));
  assert.ok(bump > 3 && Math.abs(car.v) < 1, `bump ${bump}, v ${car.v}`);
  roam(car, { gas: 0, brake: 0, back: 1, steer: null }, 1.5);
  assert.ok(car.v < -2);
});

test("grass is slower than the road", () => {
  const car = inGear();
  Object.assign(car, { x: -200, z: 200 });
  assert.ok(!paved(car.x, car.z));
  run(car, { gas: 1, brake: 0, steer: null }, 30);
  assert.ok(car.v > 20 && car.v < 50, `${car.v}`);
});

test("the car waits where there is room, and nothing stands on a road", () => {
  for (const { name, x, z } of SPOTS) assert.ok(paved(x, z) && !push(x, z, 6), name);
  for (const { x, z } of HOUSES) assert.ok(nearest(x, z).away > 2);
  assert.ok(HOUSES.length > 150);
});

test("the brakes stop it, and both pedals rev it on the spot", () => {
  const car = inGear();
  run(car, { gas: 1, brake: 0, steer: null }, 8);
  run(car, { gas: 0, brake: 1, steer: null }, 6);
  assert.equal(car.v, 0);
  run(car, { gas: 1, brake: 1, steer: null }, 1);
  assert.ok(car.v < 0.3 && car.rpm > 6000);
});

test("a frame that takes no time changes nothing", () => {
  const car = makeCar();
  step(car, { gas: 1, brake: 0, steer: null }, true, 0);
  assert.deepEqual(car, makeCar());
});

const go = { gas: 1, brake: 0, steer: null },
  coast = { gas: 0, brake: 0, steer: null };

const back = { gas: 0, brake: 0, back: 1, steer: null };

test("P holds the car, and D needs the engine", () => {
  const car = makeCar();
  assert.match(select(car, "D", false), /engine/);
  run(car, go, 2);
  assert.equal(car.v, 0);
  assert.ok(car.rpm > 6000, "it revs in P");
  run(car, back, 2);
  assert.equal(car.v, 0);
  assert.equal(select(car, "D", true), "");
  assert.equal(shown(car), "D1");
  run(car, coast, 5);
  assert.equal(car.v, 0, "it does not creep");
});

test("S brakes, and reverses only when it is held after the stop", () => {
  const car = inGear();
  run(car, go, 3);
  assert.match(select(car, "P", true), /Stop/);
  while (car.v > 0) {
    tread(car, back);
    assert.ok(car.v >= 0);
  }
  run(car, coast, 3);
  assert.equal(car.v, 0, "let go at 0, it stays");
  run(car, back, 3);
  assert.equal(shown(car), "R");
  assert.ok(car.v < -5 && car.v > -22 && car.brake < 1);
  assert.match(change(car, 1), /revers/);
  run(car, go, 0.2);
  assert.ok(car.v < 0 && car.brake === 1, "W brakes while it rolls back");
  run(car, go, 3);
  assert.ok(car.v > 5 && shown(car)[0] === "D");
  run(car, { ...coast, brake: 1 }, 6);
  assert.equal(car.v, 0, "the space bar never reverses");
  assert.equal(select(car, "P", true), "");
});

test("it stops from top speed in four seconds", () => {
  const car = inGear();
  car.v = 349 / 3.6;
  car.gear = 7;
  run(car, back, 4);
  assert.ok(Math.abs(car.v) < 3, `still at ${car.v}`);
});

test("M holds the gear at the limiter, and refuses a gear that would over-rev", () => {
  const car = makeCar();
  assert.equal(tip(car, true, true), ""); // straight from P
  run(car, go, 6);
  assert.equal(shown(car), "M1");
  assert.ok(car.v < 21.5 && car.rpm > 8000 && car.rpm <= 9000);
  assert.equal(change(car, 1), "");
  run(car, go, 3);
  assert.equal(shown(car), "M2");
  assert.match(change(car, -1), /Too fast/);
  // Left alone it changes down before it stalls.
  run(car, { ...coast, brake: 1 }, 3);
  assert.equal(shown(car), "M1");
  assert.match(change(car, -1), /first/);
});

test("a paddle in D takes over for a while, then D is back", () => {
  const car = inGear();
  run(car, { ...go, gas: 0.4 }, 5);
  const { gear } = car;
  assert.equal(change(car, -1), "");
  assert.equal(shown(car), `M${gear - 1}`);
  run(car, { ...go, gas: 0.2 }, 7);
  assert.equal(shown(car)[0], "D");
});

test("switched off while rolling, it goes into P once it stands", () => {
  const car = inGear();
  run(car, go, 3);
  run(car, coast, 1, false);
  assert.equal(car.lever, "D");
  run(car, { ...coast, brake: 1 }, 4, false);
  assert.equal(car.lever, "P");
});

test("the steering sensitivity is felt at any speed, and leaves full lock for a U-turn", () => {
  const turned = (sense: number, v: number, seconds: number) => {
    const car = inGear();
    car.v = v;
    const { heading } = car;
    run(car, { gas: v ? 0.3 : 0, brake: 0, steer: 1, sense }, seconds);
    return { steer: car.steer, by: Math.abs(car.heading - heading) };
  };
  for (const v of [12, 30, 60]) {
    const [gentle, normal, sharp] = [0.4, 1, 4].map((sense) => turned(sense, v, 1).by);
    assert.ok(gentle < normal * 0.5 && sharp > normal * 3, `at ${v} m/s: ${gentle} ${normal} ${sharp}`);
  }
  assert.ok(turned(0.4, 0, 4).steer > LOCK * 0.99);
});

test("Space in a bend makes it drift, and it goes on with the gas until the wheel is let go", () => {
  for (const steer of [-1, 1]) {
    const side = -steer;
    const car = inGear();
    car.v = 25;
    const plain = inGear();
    plain.v = 25;
    run(plain, { gas: 1, brake: 0, steer }, 1);
    assert.equal(plain.slip, 0);
    const { heading } = car;
    run(car, { gas: 1, brake: 1, steer }, 1);
    assert.ok(car.slip * side > 0.5, `the nose is ${car.slip} off`);
    assert.ok((car.heading - heading) * side > (plain.heading - heading) * side + 0.5);
    assert.ok(car.v > 15, "Space no longer stops it");
    run(car, { gas: 1, brake: 0, steer }, 1);
    assert.ok(car.slip * side > 0.5);
    // The other way in one go.
    run(car, { gas: 1, brake: 1, steer: -steer }, 1);
    assert.ok(car.slip * side < -0.5);
    run(car, { gas: 1, brake: 0, steer: null }, 2);
    assert.ok(Math.abs(car.slip) < 0.01);
  }
});

test("Space without steering, or at a crawl, is still the brake", () => {
  const car = inGear();
  car.v = 25;
  run(car, { gas: 0, brake: 1, steer: null }, 2);
  assert.equal(car.v, 0);
  car.v = 6;
  run(car, { gas: 0, brake: 1, steer: 1 }, 1);
  assert.equal(car.v, 0);
  assert.equal(car.slip, 0);
});

test("it does not drift through a wall", () => {
  const car = makeCar(SPOTS[1]);
  select(car, "D", true);
  roam(car, { gas: 1, brake: 0, steer: null }, 1.5);
  roam(car, { gas: 1, brake: 1, steer: 1 }, 6, () => assert.ok(!push(car.x, car.z, 0.5)));
});
