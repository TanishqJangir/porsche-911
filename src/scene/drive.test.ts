import assert from "node:assert/strict";
import { test } from "node:test";
import { LAP, LOCK, TOP, bend, look, makeCar, step, width, type Input } from "./drive.ts";

const run = (car: ReturnType<typeof makeCar>, input: Input, seconds: number, on = true) => {
  for (let t = 0; t < seconds; t += 1 / 60) step(car, input, on, 1 / 60);
};

test("it stands still with the engine off", () => {
  const car = makeCar();
  run(car, { gas: 1, brake: 0, steer: null }, 2, false);
  assert.equal(car.v, 0);
  assert.ok(car.rpm < 1);
});

test("it is as quick as the real one, give or take", () => {
  const car = makeCar();
  let t = 0;
  while (car.v < 100 / 3.6 && t < 10) {
    step(car, { gas: 1, brake: 0, steer: null }, true, 1 / 60);
    t += 1 / 60;
  }
  assert.ok(t > 2.5 && t < 4, `0 to 100 in ${t.toFixed(1)} s`);
  run(car, { gas: 1, brake: 0, steer: null }, 60);
  assert.ok(car.v > TOP * 0.9 && car.v <= TOP);
  assert.equal(car.gear, 7);
});

test("hands off, it stays on the road all the way round", () => {
  const car = makeCar();
  for (let t = 0; t < 180; t += 1 / 60) {
    step(car, { gas: 1, brake: 0, steer: null }, true, 1 / 60);
    assert.ok(Math.abs(car.n) < width(car.s));
    assert.ok(car.s >= 0 && car.s < LAP);
  }
});

test("full lock never leaves the road, turns the car round or gives NaN", () => {
  for (const steer of [-1, 1]) {
    const car = makeCar();
    for (let t = 0; t < 60; t += 1 / 60) {
      step(car, { gas: 1, brake: 0, steer }, true, 1 / 60);
      assert.ok(Math.abs(car.n) < width(car.s) + 1, `n ${car.n} at ${car.s}`);
      assert.ok(Math.abs(car.psi) < 1.6 && Math.abs(car.steer) <= LOCK);
      assert.ok(Object.values(car).every(Number.isFinite));
    }
  }
});

test("steering right moves it to the right, which is -n", () => {
  const car = makeCar();
  run(car, { gas: 0.5, brake: 0, steer: 0.4 }, 2);
  assert.ok(car.n < -0.5);
});

test("the brakes stop it, and both pedals rev it on the spot", () => {
  const car = makeCar();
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
