import assert from "node:assert/strict";
import { test } from "node:test";
import { LAP, LOCK, bend, change, look, makeCar, select, shown, step, tip, width, type Input } from "./drive.ts";

const run = (car: ReturnType<typeof makeCar>, input: Input, seconds: number, on = true) => {
  for (let t = 0; t < seconds; t += 1 / 60) step(car, input, on, 1 / 60);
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
    step(car, { gas: 1, brake: 0, steer: null }, true, 1 / 60);
    t += 1 / 60;
  }
  assert.ok(t > 2.5 && t < 4, `0 to 100 in ${t.toFixed(1)} s`);
  run(car, { gas: 1, brake: 0, steer: null }, 60);
  assert.equal(Math.round(car.v * 3.6), 349);
  assert.equal(car.gear, 7);
});

test("hands off, it stays on the road all the way round", () => {
  const car = inGear();
  for (let t = 0; t < 180; t += 1 / 60) {
    step(car, { gas: 1, brake: 0, steer: null }, true, 1 / 60);
    assert.ok(Math.abs(car.n) < width(car.s));
    assert.ok(car.s >= 0 && car.s < LAP);
  }
});

test("full lock never leaves the road, turns the car round or gives NaN", () => {
  for (const steer of [-1, 1]) {
    const car = inGear();
    for (let t = 0; t < 60; t += 1 / 60) {
      step(car, { gas: 1, brake: 0, steer }, true, 1 / 60);
      assert.ok(Math.abs(car.n) < width(car.s) + 1, `n ${car.n} at ${car.s}`);
      assert.ok(Math.abs(car.psi) < 1.6 && Math.abs(car.steer) <= LOCK);
      assert.ok(Object.values(car).every((x) => typeof x !== "number" || Number.isFinite(x)));
    }
  }
});

test("steering right moves it to the right, which is -n", () => {
  const car = inGear();
  run(car, { gas: 0.5, brake: 0, steer: 0.4 }, 2);
  assert.ok(car.n < -0.5);
});

test("the brakes stop it, and both pedals rev it on the spot", () => {
  const car = inGear();
  run(car, { gas: 1, brake: 0, steer: null }, 8);
  run(car, { gas: 0, brake: 1, steer: null }, 6);
  assert.equal(car.v, 0);
  run(car, { gas: 1, brake: 1, steer: null }, 1);
  assert.ok(car.v < 0.3 && car.rpm > 6000);
});

test("the road ahead starts under the car and joins up at the line", () => {
  const car = makeCar();
  const road = look(car, -80, 4, 60, new Float32Array(180));
  assert.deepEqual([...road.slice(60, 63)].map((x) => x + 0), [0, 0, 0]);
  assert.ok(Math.abs(road[61 + 3] - 4) < 1e-4 || Math.abs(road[64] - 4) < 1e-4);
  assert.ok(Math.abs(bend(LAP - 0.01) - bend(0.01)) < 1e-6);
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
    step(car, back, true, 1 / 60);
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

test("backing up a whole lap stays on the road", () => {
  for (const steer of [null, -1, 1]) {
    const car = inGear();
    for (let t = 0; t < 180; t += 1 / 60) {
      step(car, { ...back, steer }, true, 1 / 60);
      assert.ok(Math.abs(car.n) < width(car.s) + 1 && Math.abs(car.psi) < 1.6, `n ${car.n}, psi ${car.psi}`);
    }
  }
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
