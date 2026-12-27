// The scene. Metres; y is up and the car's nose points along +z. The car stays where it is and the world moves past it.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { makeEnvironment } from "./backdrop";
import { makeBays } from "./bays";
import { sketch } from "./chart";
import { CLOSED, makeDash, makeKnob, MODES, PAGES, START, TOUCH, type State } from "./dash";
import { change, grip as hold, LOCK, makeCar, park, select, shown, step as advance, tip, TOP, TYRES, type Lever } from "./drive";
import { LAMP_EVERY, nameOf, SPOTS } from "./map";
import { dress } from "./materials";
import { makeMusic } from "./music";
import { PAINTS } from "./paints";
import { COVER, FINISH, makeUniforms, PLACE, SKY } from "./shaders";
import { makeEngine } from "./sound";
import { makeWorld, room } from "./world";

// "Porsche 911 Gt3 Rs" by musiss (sketchfab.com), CC Attribution. Made smaller for the web. Keep this credit.
const MODEL = "/car.glb";
const SIZE = 5096156; // its bytes, for the loading bar

const { sin, cos, tan, atan, exp, min, max, sqrt, abs, hypot, atan2, round, PI } = Math;
const MIDDLE = -0.3; // halfway between the bumpers, on z
const SEAT = [0.31, 0.91, -0.38]; // the driver's eyes
const TAIL = [0, 0.86, -2.62]; // the reversing camera: from the seat, the roll cage hides the road behind
// The screen in the middle, seen from the driver's eyes: which way, and how wide the view is when leaning in to it.
const SCREEN = { yaw: -0.36, pitch: -0.05, wide: 0.6 };
const WIDE = 1.1; // how far a door opens, in radians

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (from: number, to: number, x: number) => {
  const t = max(0, min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

export type Pedal = "gas" | "back" | "brake" | "left" | "right";
// What the page around the scene wants to know.
export type News = { on: boolean; seat: boolean; driving: boolean; speed: number; rpm: number; gear: string; lever: Lever; manual: boolean; say: string; lamps: boolean; turn: number; hazard: boolean; playing: boolean; song: string; near: boolean; place: string };
type Hooks = { loading: (part: number) => void; news: (news: News) => void };
export type Scene = ReturnType<typeof mountCar>;

// switches is where the buttons go that lie over the doors and the controls of the car; map is the small map on the page.
export function mountCar(main: HTMLDivElement, switches: HTMLDivElement, map: HTMLCanvasElement, hooks: Hooks) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  const canvas = renderer.domElement;
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
  main.appendChild(canvas);
  renderer.autoClear = true;

  const uniforms = makeUniforms();
  const scene = new THREE.Scene();
  let environment = makeEnvironment(renderer);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.62;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 7000);
  const mirrorCamera = new THREE.PerspectiveCamera();

  const sky = new THREE.Mesh(new THREE.SphereGeometry(90, 48, 32), new THREE.ShaderMaterial({ vertexShader: PLACE, fragmentShader: SKY, uniforms, side: THREE.BackSide, depthWrite: false }));
  sky.renderOrder = -2;
  const world = makeWorld(uniforms);
  scene.add(sky, world.group);

  const target = (samples: number) =>
    new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const picture = target(4),
    mirror = target(0);
  uniforms.uMirror.value = mirror.texture;
  const show = { value: 0 },
    rush = { value: 0 };
  const finish = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({ vertexShader: COVER, fragmentShader: FINISH, depthTest: false, uniforms: { uPicture: { value: picture.texture }, uRes: uniforms.uRes, uTime: uniforms.uTime, uShow: show, uRush: rush } }),
  );
  finish.frustumCulled = false;
  const flat = new THREE.Scene();
  flat.add(finish);

  const engine = makeEngine();
  const state: State = { on: false, hazard: false, light: false, lamps: true, turn: 0, mode: 0, page: 0, near: false, doors: [false, false, false, false] };
  let drive = makeCar(),
    parked = 0; // which of the places it was put on last
  let trip = { far: 0, time: 0, top: 0 };
  const music = makeMusic(() => {
    if (gone) return;
    dash.screen();
    tell();
    if (calm.matches) draw();
  });
  const dash = makeDash(state, music.read, () => trip, () => drive);
  const bays = makeBays();
  let awake = 0.35, // how bright the instruments are
    beam = 1, // the car's own lights, from off to on
    drawn = 0, // when the screen was last drawn
    gaze = 0, // from looking over the road (0) to leaning in to the screen (1)
    blink = false,
    seat = false,
    sized = false, // for which of the two the picture has its size
    body: THREE.Object3D | undefined,
    tyres: THREE.Object3D[] = [],
    rolls: THREE.Object3D[] = [],
    column: THREE.Object3D | undefined,
    lever: THREE.Object3D | undefined;
  const paddles: { plate: THREE.Object3D; rest: THREE.Vector3; pulled: number }[] = []; // left, right
  const tilt = { x: 0, z: 0, push: 0 }; // how the gear lever leans, and a push that springs back
  let stick: { x: number; y: number; spent: boolean } | null = null; // the hand on the lever
  let say = "", // a word from the gearbox
    sayFor: ReturnType<typeof setTimeout> | undefined;
  let chase = 0, // from circling the standing car (0) to following it (1)
    reversing = false, // the last way it went was backwards
    around = 0, // the view: over the nose (0) or over the tail (1)
    lean = 0, // the camera swings out in a bend
    told = 0, // when the page last heard news
    lastGas = 0;
  const pedals = new Set<Pedal>();
  let paused = false,
    sense = 1; // how sensitive the steering is
  let steerGoal = 0, // where the hand has turned the steering wheel to
    grip: number | null = null; // where on the rim it is held, or null
  const straight = new THREE.Quaternion(); // the steering wheel at rest
  const upright = new THREE.Matrix4(); // from the world to the resting steering wheel
  const lamps: THREE.MeshPhysicalMaterial[] = [];
  const blinkers: Record<string, THREE.MeshPhysicalMaterial> = {};
  let dome: THREE.MeshPhysicalMaterial | undefined;
  const coats: { color: THREE.Color; coat: "body" | "accent" }[] = [];
  const coat = { body: new THREE.Color(PAINTS[0].body), accent: new THREE.Color(PAINTS[0].accent) };
  // The two lids are doors too, with a side of 0: they swing up, and a little away from the car.
  const doors: { hinge: THREE.Object3D; side: number; angle: number; rest: THREE.Vector3; up: THREE.Vector3 }[] = [];
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let gone = false,
    ready = false,
    since = 0, // seconds since the car is there
    time = 0,
    last = 0,
    raf = 0,
    visible = false,
    near = 0,
    turn = 0;
  let cursor: { x: number; y: number } | null = null; // from -1 to 1, y up
  let held: { id: number; x: number; y: number; fromX: number; fromY: number } | null = null; // the pointer that turns the view
  let yaw = 0, // how far the view was turned by hand, in radians
    spin = 0, // how fast it still turns after letting go
    lift = 0; // how much higher it was pulled, in metres
  let way = 0, // from the road (0) to the driver's seat (1)
    wayGoal = 0,
    pause = 0, // seconds until a stopped scroll is taken to its end
    orbit = 0, // seconds the camera has circled for
    doorAngle = PI / 2, // the side of the car we get in from
    lookYaw = 0, // where the driver looks, from straight ahead
    lookPitch = 0;
  let windows: THREE.MeshPhysicalMaterial | null = null;
  const fingers = new Map<number, { x: number; y: number }>();

  new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync(MODEL, ({ loaded }) => hooks.loading(min(0.99, loaded / SIZE)))
    .then(async ({ scene: car }) => {
      const known = new Set<THREE.Material>();
      car.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const material = o.material as THREE.MeshPhysicalMaterial;
        if (known.has(material)) return;
        known.add(material);
        dress(material, uniforms);
        if (material.userData.coat) coats.push({ color: material.color, coat: material.userData.coat });
        if (material.userData.lamp) lamps.push(material);
        if (material.name.startsWith("BLINKER")) blinkers[material.name] = material;
        if (material.name === "INT_DOMELIGHT") dome = material;
        if (material.name === "EXT_WINDOW") windows = material;
        if (material.map) material.map.anisotropy = 8;
      });
      body = car;
      column = car.getObjectByName("STEER");
      tyres = ["TURN_LEFT", "TURN_RIGHT"].flatMap((name) => car.getObjectByName(name) ?? []);
      rolls = ["ROLL_LEFT", "ROLL_RIGHT", "ROLL_BACK_LEFT", "ROLL_BACK_RIGHT"].flatMap((name) => car.getObjectByName(name) ?? []);
      lever = car.getObjectByName("SHIFTER");
      if (lever) {
        lever.matrixAutoUpdate = false;
        lever.add(makeKnob());
      }
      for (const roll of rolls) roll.rotation.order = "YXZ";
      if (column) {
        column.updateWorldMatrix(true, false);
        straight.copy(column.quaternion);
        upright.copy(column.matrixWorld).invert();
        for (const name of ["PADDLE_LEFT", "PADDLE_RIGHT"]) {
          const plate = car.getObjectByName(name);
          if (!plate) continue;
          column.attach(plate); // they turn with the steering wheel
          paddles.push({ plate, rest: plate.position.clone(), pulled: 0 });
        }
      }
      for (const [name, side, up] of [["DOOR_LEFT", 1, [0, 0, 0]], ["DOOR_RIGHT", -1, [0, 0, 0]], ["LID_FRONT", 0, [-0.85, 0.07, 0.1]], ["LID_BACK", 0, [0.72, 0.03, 0]]] as const) {
        const hinge = car.getObjectByName(name);
        if (hinge) doors.push({ hinge, side, angle: 0, rest: hinge.position.clone(), up: new THREE.Vector3(...up) });
      }
      scene.add(car, dash.group, bays.front, bays.back);
      addSwitches();
      await renderer.compileAsync(scene, camera); // so the first frame does not stall
      if (gone) return;
      ready = true;
      hooks.loading(1);
      draw();
    })
    .catch((error) => {
      console.warn("The car could not be loaded:", error);
      if (!gone) hooks.loading(-1);
    });

  // Everything that can be pressed: where it is on the car, how big, when it can be reached and what it does.
  type Switch = { button: HTMLButtonElement; spot: THREE.Object3D; radius: number; name: () => string; near: () => boolean };
  const all: Switch[] = [];
  let start: HTMLButtonElement | undefined, gearLever: HTMLButtonElement | undefined;
  let travel = 0; // how far the pointer went since it was pressed: a drag is no click
  function addSwitch(at: THREE.Vector3Tuple, radius: number, name: Switch["name"], use: () => void, near = () => seat, on: THREE.Object3D = scene) {
    const spot = new THREE.Object3D();
    spot.position.set(...at);
    scene.add(spot);
    on.attach(spot);
    const button = document.createElement("button");
    button.type = "button";
    button.className =
      "pointer-events-auto absolute top-0 left-0 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-white" + (radius < 0.2 ? " transition-shadow hover:ring-2 hover:ring-white/50" : "");
    button.addEventListener(
      "click",
      (event) => {
        if (event.detail && travel > 6) return;
        use();
        dash.redraw();
        for (const each of all) label(each);
        if (calm.matches) draw();
      },
      { signal },
    );
    switches.append(button);
    all.push({ button, spot, radius, name, near });
    label(all[all.length - 1]);
    return button;
  }
  function label({ button, name }: Switch) {
    button.title = name();
    button.setAttribute("aria-label", name());
  }
  function addSwitches() {
    const swing = (i: number) => () => {
      state.doors[i] = !state.doors[i];
      if (state.doors[i]) {
        engine.latch();
        park(drive); // nobody drives with an open door
      }
      if (calm.matches) doors[i].angle = state.doors[i] ? WIDE : 0;
      dash.redraw();
      for (const each of all) label(each);
    };
    const [left, right, ...lids] = doors;
    // Clicked on the car itself: the bonnet from the front, the lid with the wing from the back.
    lids.forEach(({ hinge }, i) =>
      addSwitch(i ? [0, 0.84, -1.9] : [0, 0.76, 1.4], i ? 0.32 : 0.36, () => `${state.doors[i + 2] ? "Close" : "Open"} the ${CLOSED[i + 2].toLowerCase()}`, swing(i + 2), () => way < 0.1 && abs(drive.v) < 1 && (camera.position.z - MIDDLE) * (i ? -1 : 1) > 0.6, hinge),
    );
    [left, right].forEach(({ hinge, side }, i) => {
      const name = () => `${state.doors[i] ? "Close" : "Open"} the ${i ? "right" : "left"} door`;
      addSwitch([side * 0.88, 0.52, 0.08], 0.44, name, swing(i), () => way < 0.1 && abs(drive.v) < 1 && camera.position.x * side > 0.9, hinge);
    });
    start = addSwitch(START, 0.024, () => `${state.on ? "Stop" : "Start"} the engine`, () => turnKey(!state.on));
    [left, right].forEach(({ hinge, side }, i) => {
      addSwitch([side * 0.655, 0.762, 0.195], 0.035, () => `${state.doors[i] ? "Close" : "Open"} the ${i ? "right" : "left"} door`, swing(i), () => seat && abs(drive.v) < 1, hinge);
      // The handle of an open door is out of sight: its front corner will do.
      addSwitch([side * 0.69, 0.62, 0.42], 0.1, () => `Close the ${i ? "right" : "left"} door`, swing(i), () => seat && state.doors[i], hinge);
    });
    addSwitch([0.341, 0.727, 0.231], 0.05, () => "Sound the horn", engine.horn);
    // Held rather than clicked.
    const pedal = addSwitch([0.225, 0.358, 0.78], 0.045, () => "Hold the accelerator", () => {}, () => seat);
    pedal.addEventListener("pointerdown", () => press("gas", true), { signal });
    window.addEventListener("pointerup", () => press("gas", keys.has("gas")), { signal });
    window.addEventListener("pointercancel", () => press("gas", keys.has("gas")), { signal });
    if (lever) gearLever = addSwitch([0, 0.615, 0.25], 0.045, () => `Gear lever, in ${shown(drive)}. Drag it back or forward, and to the left for M`, () => nudge(1), () => seat, lever);
    // A hand that takes hold of it, instead of the ring around the other switches.
    if (gearLever) gearLever.className = gearLever.className.replace("cursor-pointer", "cursor-grab active:cursor-grabbing").replace(" transition-shadow hover:ring-2 hover:ring-white/50", "");
    paddles.forEach(({ plate }, i) => addSwitch([i ? 0.236 : 0.444, 0.772, 0.31], 0.02, () => (i ? "Right paddle: gear up" : "Left paddle: gear down"), () => pull(i ? 1 : -1), () => seat, plate));
    const toggle = (turn: () => void) => () => {
      turn();
      engine.press();
    };
    const mode = () => `Drive mode: ${MODES[state.mode].name.toLowerCase()}`;
    addSwitch([0.252, 0.678, 0.236], 0.022, mode, toggle(() => (state.mode = (state.mode + 1) % MODES.length)), () => seat, column);
    addSwitch([-0.02, 0.669, 0.4], 0.017, () => `Turn the hazard lights ${state.hazard ? "off" : "on"}`, () => flip("hazard"));
    // The screen: one click leans in to it, and then it is a touch screen.
    addSwitch([-0.0225, 0.746, 0.4545], 0.05, () => "Use the screen", () => look(true), () => seat && !state.near && around < 0.5);
    const touch = (at: readonly [number, number], size: number, name: () => string, use: () => void, near = () => true) => addSwitch(dash.spot(at), size * 1.32e-4, name, use, () => seat && gaze > 0.6 && near());
    PAGES.forEach((name, i) => touch(TOUCH.tab(i), 75, () => name, toggle(() => (state.page = i))));
    touch(TOUCH.close, 60, () => "Look at the road again", () => look(false));
    const onMusic = () => state.page === 1,
      onCar = () => state.page === 2;
    touch(TOUCH.music.back, 75, () => "Previous song", () => music.skip(-1), onMusic);
    touch(TOUCH.music.play, 80, () => (music.read().playing ? "Pause" : "Play"), music.toggle, onMusic);
    touch(TOUCH.music.next, 75, () => "Next song", () => music.skip(1), onMusic);
    touch(TOUCH.music.add, 170, () => "Add your own songs", music.add, onMusic);
    (["lamps", "left", "right", "hazard"] as const).forEach((what, i) => touch(TOUCH.tile(i), 112, () => LIGHTS[what](), () => flip(what), onCar));
    CLOSED.forEach((name, i) => touch(TOUCH.tile(i + 4), 112, () => `${state.doors[i] ? "Close" : "Open"} the ${name.toLowerCase()}`, swing(i), () => onCar() && abs(drive.v) < 1));
    addSwitch([0, 1.135, 0.185], 0.06, () => `Turn the cabin light ${state.light ? "off" : "on"}`, toggle(() => (state.light = !state.light)));
  }
  const LIGHTS = {
    lamps: () => `Turn the headlights ${state.lamps ? "off" : "on"}`,
    left: () => `Left turn signal ${state.turn === 1 ? "off" : "on"}`,
    right: () => `Right turn signal ${state.turn === -1 ? "off" : "on"}`,
    hazard: () => `Turn the hazard lights ${state.hazard ? "off" : "on"}`,
  };
  function flip(what: keyof typeof LIGHTS) {
    if (!ready) return;
    if (what === "left") state.turn = state.turn === 1 ? 0 : 1;
    else if (what === "right") state.turn = state.turn === -1 ? 0 : -1;
    else state[what] = !state[what];
    engine.press();
    changed();
  }
  function look(near: boolean) {
    if (!ready || state.near === near) return;
    state.near = near;
    changed();
  }
  function changed() {
    dash.redraw();
    for (const each of all) label(each);
    tell();
    if (calm.matches && !raf) draw();
  }
  function under(event: { clientX: number; clientY: number }) {
    return all.find(({ button }) => {
      const box = button.getBoundingClientRect();
      return button.style.pointerEvents === "auto" && hypot(event.clientX - box.x - box.width / 2, event.clientY - box.y - box.height / 2) < box.width / 2;
    })?.button;
  }
  function turnKey(on: boolean) {
    if (on === state.on) return;
    state.on = on;
    if (!on) waiting = null;
    engine.turnKey(on);
    dash.redraw();
    for (const each of all) label(each);
    if (!calm.matches) return;
    awake = on ? 1 : 0.35;
    setTimeout(draw, 5000); // the needle has settled by then
  }
  // One key for a gear up and one for down.
  const gear = (by: 1 | -1) => (drive.manual ? nudge(by) : pull(by));
  // The foot on a pedal. The first touch of the accelerator also starts the engine and shuts the doors.
  function press(pedal: Pedal, down: boolean) {
    if (!ready || pedals.has(pedal) === down) return;
    if (!down) return void pedals.delete(pedal);
    pedals.add(pedal);
    if (pedal === "gas") {
      turnKey(true);
      shut();
      if (drive.lever === "P") speak("In P. Press D to drive");
    }
    if (calm.matches && !raf) play();
  }
  function shut() {
    if (!state.doors.some(Boolean)) return;
    state.doors.fill(false);
    if (calm.matches) for (const door of doors) door.angle = 0;
    dash.redraw();
    for (const each of all) label(each);
  }
  function tell() {
    const pace = abs(drive.v),
      { playing, title } = music.read(),
      { lamps, turn, hazard, near } = state;
    hooks.news({ lamps, turn, hazard, near, playing, song: title, on: state.on, seat, driving: pace > 1, place: nameOf(drive.x, drive.z), speed: round(pace * 3.6), rpm: round(drive.rpm / 100) * 100, gear: shown(drive), lever: drive.lever, manual: drive.manual, say });
  }
  function speak(words: string) {
    say = words;
    clearTimeout(sayFor);
    sayFor = setTimeout(() => {
      say = "";
      tell();
    }, 3500);
    tell();
  }
  // What the gearbox answered: a click, or a tone and the reason.
  function heard(no: string) {
    if (no) {
      engine.refuse();
      speak(no);
    } else {
      engine.press();
      say = "";
      if (drive.lever !== "P") shut();
    }
    dash.read(drive);
    for (const each of all) label(each);
    tell();
    if (calm.matches && !raf) play();
    return !no;
  }
  // D and M start the engine if need be, and go in as soon as it runs.
  let waiting: (() => void) | null = null;
  function running(then: () => void) {
    if (engine.caught()) return true;
    turnKey(true);
    waiting = then;
    if (calm.matches && !raf) play();
    return false;
  }
  function choose(to: Lever): boolean {
    waiting = null;
    return ready && (to === "P" || running(() => choose(to))) && heard(select(drive, to, engine.caught()));
  }
  function hand(manual: boolean): boolean {
    waiting = null;
    return ready && running(() => hand(manual)) && heard(tip(drive, manual, engine.caught()));
  }
  // The lever by one notch: 1 is back, towards the driver. In M it springs back, and back is a gear up, as in the real one.
  function nudge(by: 1 | -1) {
    if (!ready) return false;
    if (drive.manual) {
      tilt.push = by;
      return heard(change(drive, by));
    }
    return choose(by > 0 ? "D" : "P");
  }
  // A paddle: 1 is the right one, a gear up.
  function pull(by: 1 | -1) {
    if (!ready) return;
    const paddle = paddles[by > 0 ? 1 : 0];
    if (paddle) paddle.pulled = 1;
    heard(change(drive, by));
  }
  function placeSwitches() {
    const W = main.clientWidth,
      H = main.clientHeight;
    for (const { button, spot, radius, near } of all) {
      spot.getWorldPosition(eye);
      const metre = H / 2 / tan((camera.fov * PI) / 360) / eye.distanceTo(camera.position);
      eye.project(camera);
      const here = near() && eye.z < 1 && abs(eye.x) < 1 && abs(eye.y) < 1;
      // The start button can always be reached with the keyboard: that is the way into the car.
      button.style.visibility = here || button === start ? "visible" : "hidden";
      button.style.pointerEvents = here ? "auto" : "none";
      if (!here) continue;
      const size = max(32, 2 * radius * metre);
      button.style.width = button.style.height = `${size}px`;
      button.style.translate = `${((eye.x + 1) / 2) * W - size / 2}px ${((1 - eye.y) / 2) * H - size / 2}px`;
    }
  }

  const twist = new THREE.Quaternion(),
    UP = new THREE.Vector3(0, 1, 0);
  // Where around the steering wheel this point of the screen is, in radians, and how far from its middle.
  const eye = new THREE.Vector3(),
    aim = new THREE.Vector3();
  function rim(event: { clientX: number; clientY: number }) {
    const box = main.getBoundingClientRect();
    aim.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2, 0.5).unproject(camera).applyMatrix4(upright);
    eye.copy(camera.position).applyMatrix4(upright);
    aim.sub(eye);
    const k = -eye.y / aim.y; // its axis is y
    if (!(k > 0)) return null;
    const x = eye.x + aim.x * k,
      z = eye.z + aim.z * k;
    return { angle: atan2(x, z), out: hypot(x, z) };
  }

  // P is furthest forward and D furthest back, with R between them; M lies to the left of D.
  const leans = () => ({ x: drive.manual && drive.gear > 0 ? 0.2 : 0, z: drive.lever === "P" ? 0.24 : drive.gear < 0 ? 0 : -0.24 });
  function place() {
    const wide = camera.aspect,
      pace = abs(drive.v);
    const near_ = ease(0, 0.6, way),
      inside = ease(0.5, 1, way);
    // From the nose, past the side, to the tail and back.
    const free = mix(PI / 2 - 0.98 * cos(orbit * 0.075), PI * (1 - around), chase) + turn + yaw + lean + drive.slip * chase; // in a drift it looks the way the car goes, and sees it from the side
    if (way < 0.02) doorAngle = round((free - PI / 2) / PI) * PI + PI / 2;
    // First round to the side window, then through it into the seat.
    const angle = mix(free, doorAngle, near_);
    // A narrow screen steps back until the whole car fits.
    const out = 8.4 * max(1, 1.45 / wide) ** 0.86;
    const wish = mix(mix(out, 6.4 * max(1, 1.2 / wide) ** 0.7 - max(-15, drive.pull) * 0.05, chase), 1.9, near_);
    const far = near_ < 1 ? max(1.9, room(drive, -sin(angle), cos(angle), wish)) : wish;
    const height = mix(max(0.35, mix(0.8 + 0.25 * sin(orbit * 0.11), 1.75, chase) + lift), 0.93, near_);
    // Headings: 0 looks over the car's nose.
    const ahead = round((PI - doorAngle) / (2 * PI)) * 2 * PI;
    const tail = around > 0.5,
      seatAt = tail ? TAIL : SEAT;
    if (calm.matches) gaze = state.near ? 1 : 0;
    const close = tail ? 0 : ease(0, 1, gaze) * inside;
    const heading = mix(PI - angle, ahead + mix(lookYaw, SCREEN.yaw, close) + (tail ? PI : 0), inside);
    const pitch = mix(atan2(mix(1.02, 0.93, near_) - height, far), mix(lookPitch, SCREEN.pitch, close) - (tail ? 0.24 : 0.14), inside);
    camera.position.set(mix(-sin(angle) * far, seatAt[0], inside), mix(height, seatAt[1], inside), mix(MIDDLE + cos(angle) * far, seatAt[2], inside));
    // The engine is felt in the seat.
    const shake = calm.matches ? 0 : inside * min(1, drive.rpm / 3500) * 0.0011 + (pace / TOP) * 0.0012;
    camera.position.x += shake * sin(time * 97);
    camera.position.y += shake * sin(time * 121 + 1);
    const { x, y, z } = camera.position;
    const dx = sin(heading) * cos(pitch),
      dy = sin(pitch),
      dz = cos(heading) * cos(pitch);
    camera.lookAt(x + dx, y + dy, z + dz);
    camera.fov = mix(mix(30, 46 + (pace / TOP) * 16, chase), mix(wide < 1 ? 82 : 60, (min(1.1, 2 * atan(tan(SCREEN.wide / 2) / wide * (wide < 1 ? 0.65 : 1))) * 180) / PI, close), inside);
    camera.near = mix(0.1, 0.03, near_);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    scene.environmentIntensity = mix(0.62, 1.15, inside); // the cabin has a light of its own
    if (windows) {
      windows.opacity = mix(0.72, 0.1, inside);
      windows.envMapIntensity = 1 - 0.85 * inside;
    }
    // In a drift the front wheels point where the car goes: against the bend.
    const shown = grip !== null ? drive.steer : max(-LOCK, min(LOCK, mix(drive.steer, 0, min(1, abs(drive.slip) * 2)) + (drive.slip / TYRES) * LOCK));
    if (column) column.quaternion.copy(straight).multiply(twist.setFromAxisAngle(UP, shown));
    for (const { plate, rest, pulled } of paddles) plate.position.copy(rest).addScaledVector(UP, -0.009 * pulled); // the column's own y points away from the driver
    if (lever) {
      if (calm.matches) Object.assign(tilt, leans(), { push: 0 });
      // Slanted rather than turned: the foot of the boot stays in its frame.
      lever.matrix.makeShear(0, 0, tilt.x, tilt.z - tilt.push * 0.13, 0, 0).setPosition(lever.position);
      lever.matrixWorldNeedsUpdate = true;
    }
    for (const tyre of tyres) tyre.rotation.y = (-shown / LOCK) * TYRES;
    rolls.forEach((roll, i) => roll.rotation.set(drive.roll, i < 2 ? (-shown / LOCK) * TYRES : 0, 0));
    const turns = engine.rpm(drive.rpm);
    engine.drive(turns, drive.gas, pace, inside, state.mode, min(1, abs(drive.slip) * 2) * min(1, pace / 10));
    music.volume(mix(0.5, 1, inside)); // outside, it is heard through the doors
    doors.forEach(({ hinge, side, angle, rest, up }, i) => {
      if (side) hinge.rotation.y = -side * angle;
      else {
        const open = angle / WIDE;
        hinge.rotation.x = up.x * open;
        hinge.position.set(rest.x, rest.y + up.y * open, rest.z + up.z * open);
        (i === 2 ? bays.front : bays.back).visible = open > 0;
      }
    });
    if (calm.matches) blink = state.hazard || !!state.turn;
    const flash = { left: blink && (state.hazard || state.turn === 1), right: blink && (state.hazard || state.turn === -1) };
    if (blinkers.BLINKER_LEFT) blinkers.BLINKER_LEFT.emissiveIntensity = flash.left ? 7 : 0;
    if (blinkers.BLINKER_RIGHT) blinkers.BLINKER_RIGHT.emissiveIntensity = flash.right ? 7 : 0;
    if (dome) dome.emissiveIntensity = state.light ? 2.5 : 0;
    dash.set(turns, awake, inside, flash, !!start?.matches(":active"), calm.matches ? 0 : time);
    seat = inside > 0.9;
    placeSwitches();
    uniforms.uDrive.value = chase;
    rush.value = calm.matches ? 0 : (pace / TOP) ** 1.5 * (1 - 0.7 * inside);
    world.lay(drive, calm.matches ? 0 : time);
    scene.environmentRotation.y = -drive.heading; // the bodywork mirrors the sunset where it is

    mirrorCamera.copy(camera);
    mirrorCamera.position.y *= -1;
    mirrorCamera.up.set(0, -1, 0);
    mirrorCamera.lookAt(x + dx, -y - dy, z + dz);
    mirrorCamera.updateMatrixWorld();
    uniforms.uMirrorView.value.multiplyMatrices(mirrorCamera.projectionMatrix, mirrorCamera.matrixWorldInverse);
  }

  // Where the ring has to be for its reflection to show up on the car's side under the cursor.
  const ray = new THREE.Vector3();
  function ringFor(x: number, y: number) {
    ray.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
    const side = Math.sign(camera.position.x) || 1;
    const k = (side * 0.95 - camera.position.x) / (ray.x || 1e-3);
    const z = camera.position.z + ray.z * (k > 0 ? min(k, 14) : 14);
    return max(-7, min(7, max(-2.6, min(2, z)) + (ray.z / max(0.25, hypot(ray.x, ray.y))) * 1.6));
  }

  function live(step: number) {
    if (ready) since += step;
    const settle = (rate: number) => 1 - exp(-step * rate);
    // Left alone, the ring runs along the car now and then.
    const goal = chase > 0.5 ? LAMP_EVERY / 2 - (trip.far % LAMP_EVERY) : cursor ? ringFor(cursor.x, cursor.y) : 6.5 * sin(time * 0.42 - 1.2);
    // On the road every street lamp runs along the bodywork as it goes by.
    uniforms.uRing.value = chase > 0.5 ? goal : uniforms.uRing.value + (goal - uniforms.uRing.value) * settle(6);
    // The ring belongs to the paint: it goes out on the way in.
    uniforms.uRingPower.value += ((cursor ? 1 : 0.55) * min(1, since) * (1 - ease(0.3, 0.7, way)) - uniforms.uRingPower.value) * settle(3);
    const over = !!cursor && abs(cursor.x) < 0.65 && cursor.y < 0.15 && cursor.y > -0.6;
    near += ((over ? 1 : 0) - near) * settle(over ? 7 : 2);
    const moving = abs(drive.v) > 1.5,
      standing = abs(drive.v) < 0.3;
    const side = (pedals.has("right") ? 1 : 0) - (pedals.has("left") ? 1 : 0);
    const gear = drive.gear;
    const wheel = grip !== null ? max(-max(1, sense), min(max(1, sense), steerGoal / hold(drive.v))) : side || null;
    advance(drive, { gas: pedals.has("gas") ? 1 : 0, back: pedals.has("back") ? 1 : 0, brake: pedals.has("brake") ? 1 : 0, steer: wheel, hand: grip !== null, sense }, engine.caught(), step);
    if (drive.bump > 1.5) engine.thud(min(1, drive.bump / 15));
    const { gas } = drive;
    const pace = abs(drive.v);
    if (pace > 0.1) {
      trip.far += pace * step;
      trip.time += step;
      trip.top = max(trip.top, pace);
    }
    gaze += ((state.near ? 1 : 0) - gaze) * settle(6);
    beam += ((state.lamps ? 1 : 0) - beam) * settle(14);
    if (waiting && engine.caught()) waiting();
    if ((lastGas && !gas && drive.rpm > 4800) || (gear && drive.gear > gear && drive.rpm > 6500)) engine.crackle(lastGas && !gas ? 5 : 2, ease(0.5, 1, way));
    lastGas = gas;
    // It stays behind the car for as long as it is in gear, also when it stops to turn round.
    const follow = moving || drive.lever === "D";
    chase += ((follow ? 1 : 0) - chase) * settle(follow ? 1.6 : 1.2);
    // The view turns round for reverse, stays while the car stands, and comes back once it goes forward or into P.
    if (drive.gear < 0) reversing = true;
    else if (drive.v > 0.3 || !drive.gear) reversing = false;
    around += ((reversing ? 1 : 0) - around) * (calm.matches ? 1 : settle(5));
    const at = leans();
    tilt.x += (at.x - tilt.x) * settle(16);
    tilt.z += (at.z - tilt.z) * settle(16);
    tilt.push -= tilt.push * settle(9);
    for (const paddle of paddles) paddle.pulled -= paddle.pulled * settle(9);
    if (chase < 0.001) chase = 0;
    // Not in a drift: it would hide how far the car is turned.
    lean += ((drive.drift ? 0 : max(-0.5, min(0.5, drive.yaw * -0.4 * Math.sign(drive.v)))) - lean) * settle(drive.drift ? 5 : 2.5);
    uniforms.uBrake.value += (drive.brake - uniforms.uBrake.value) * settle(18);
    // Let go of the view and it swings back behind the car.
    if (chase > 0.3 && !held) {
      yaw += (round(yaw / (2 * PI)) * 2 * PI - yaw) * settle(1.1) * chase;
      lift -= lift * settle(1.1) * chase;
    }
    for (const { color, coat: which } of coats) color.lerp(coat[which], settle(5));
    awake += ((state.on ? 1 : 0.35) - awake) * settle(5);
    doors.forEach((door, i) => {
      const was = door.angle;
      if (state.doors[i]) door.angle += (WIDE - was) * settle(3.2);
      else door.angle = max(0, was - step * (0.5 + 2.6 * min(1, was * 1.6))); // it falls shut
      if (was && !door.angle) engine.slam();
    });
    const lit = (state.hazard || !!state.turn) && (time * 1.45) % 1 < 0.5;
    if (lit !== blink && way > 0.5) engine.tick(lit);
    blink = lit;
    // Nobody is left standing halfway: once the scrolling stops, we get in or stay out.
    pause = max(0, pause - step);
    if (!pause) wayGoal = round(wayGoal);
    way += (wayGoal - way) * settle(4.5);
    if (way < 0.4) {
      lookYaw -= lookYaw * settle(4);
      lookPitch -= lookPitch * settle(4);
    }
    // The camera waits while it is held, and while we are at the car.
    if (ready && !held && wayGoal < 0.02 && standing && !calm.matches) orbit += step;
    if (held) spin *= exp(-step * 12); // holding still before letting go leaves no swing
    else {
      if (way > 0.5) lookYaw = max(-2.5, min(2.5, lookYaw + spin * step));
      else yaw += spin * step;
      spin *= exp(-step * 2.6);
    }
    turn += ((cursor ? cursor.x * 0.16 : 0) - turn) * settle(2);
    show.value = min(1, since / 1.2);
    uniforms.uLamps.value = min(1, max(0, since - 0.3) / 0.6) * (0.6 + 0.6 * near) * beam;
  }

  function draw() {
    if (gone || !canvas.width || !ready) return;
    if (calm.matches) {
      // A still picture: everything is on.
      show.value = 1;
      uniforms.uLamps.value = state.lamps ? 1 : 0;
      if (chase < 0.5) uniforms.uRing.value = 1.5;
      uniforms.uRingPower.value = 0.7;
    }
    uniforms.uTime.value = time;
    for (const lamp of lamps) lamp.emissiveIntensity = lamp.userData.lamp * (uniforms.uLamps.value + (lamp.userData.lamp === 9 ? uniforms.uBrake.value * 1.3 : 0));
    place();
    world.flat.visible = false;
    // From the driver's seat, nobody sees the car itself in the wet road.
    if (body) body.visible = dash.group.visible = !seat;
    renderer.setRenderTarget(mirror);
    renderer.render(scene, mirrorCamera);
    world.flat.visible = true;
    if (body) body.visible = dash.group.visible = true;
    renderer.setRenderTarget(picture);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(flat, camera);
  }
  const busy = () => drive.v !== 0 || !!waiting || pedals.size > 0 || grip !== null || chase > 0.01;
  function loop(now: number) {
    raf = requestAnimationFrame(loop);
    const step = last ? min(0.1, (now - last) / 1000) : 0;
    last = now;
    if (ready) time += step;
    live(step);
    draw();
    if (now - told > 90) {
      told = now;
      dash.read(drive);
      // The pages with something that moves, four times a second. The one with the car changes only on a click.
      if (seat && state.page !== 2 && now - drawn > 250 && (drive.v || music.read().playing)) {
        drawn = now;
        dash.screen();
      }
      tell();
      sketch(map, drive);
    }
    // With reduced motion the picture moves only while someone drives.
    if (calm.matches && !busy()) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    // The cabin fills the screen and costs more than the car from outside: fewer pixels keep it smooth.
    if (seat !== sized) {
      sized = seat;
      size();
    }
  }
  function play() {
    cancelAnimationFrame(raf);
    raf = last = 0;
    if (visible && !paused && (!calm.matches || busy())) raf = requestAnimationFrame(loop);
    else draw();
  }
  function size() {
    const W = main.clientWidth,
      H = main.clientHeight;
    if (!W || !H) return;
    renderer.setPixelRatio(min(devicePixelRatio || 1, 2, sqrt((sized ? 1350000 : 1900000) / (W * H))));
    renderer.setSize(W, H, false);
    const { width, height } = canvas;
    uniforms.uRes.value.set(width, height);
    picture.setSize(width, height);
    mirror.setSize(max(1, width >> 1), max(1, height >> 1));
    camera.aspect = W / H;
    draw();
  }

  // Listens on the window, so the light also follows under links and text.
  function move(event: PointerEvent) {
    const box = main.getBoundingClientRect();
    const finger = fingers.get(event.pointerId);
    if (finger) {
      const spread = () => {
        const [a, b] = [...fingers.values()];
        return b ? hypot(a.x - b.x, a.y - b.y) : 0;
      };
      const before = spread();
      finger.x = event.clientX;
      finger.y = event.clientY;
      if (before) return approach(((spread() - before) / box.width) * 1.6);
    }
    if (held?.id === event.pointerId) travel = max(travel, hypot(event.clientX - held.fromX, event.clientY - held.fromY));
    if (held?.id === event.pointerId && stick) {
      const x = event.clientX - stick.x,
        y = event.clientY - stick.y;
      if (!stick.spent && max(abs(x), abs(y)) > 28) {
        const done = abs(y) > abs(x) ? nudge(y > 0 ? 1 : -1) : x < 0 === drive.manual || hand(x < 0);
        // In M the lever springs back: one gear for each pull.
        stick = { x: event.clientX, y: event.clientY, spent: !done || (drive.manual && abs(y) > abs(x)) };
      }
    } else if (held?.id === event.pointerId && grip !== null) {
      const at = rim(event);
      if (at) {
        const by = at.angle - grip;
        // Close to the middle the angle jumps about.
        if (at.out > 0.03) steerGoal = max(-LOCK, min(LOCK, steerGoal + atan2(sin(by), cos(by)) * sense));
        grip = at.angle;
      }
      if (calm.matches) {
        if (!raf) play();
      }
    } else if (held?.id === event.pointerId) {
      const by = ((event.clientX - held.x) / max(480, box.width)) * 5;
      const down = (event.clientY - held.y) / box.height;
      if (travel > 6) look(false);
      if (way > 0.5) {
        lookYaw = max(-2.5, min(2.5, lookYaw + by * 0.6));
        lookPitch = max(-0.8, min(0.6, lookPitch + down * 1.4));
      } else {
        yaw += by;
        lift = max(-0.6, min(1.9, lift + down * 2.4));
      }
      spin = max(-3, min(3, spin * 0.7 + by * 60 * 0.3));
      held.x = event.clientX;
      held.y = event.clientY;
      if (calm.matches) draw();
    }
    const x = ((event.clientX - box.left) / box.width) * 2 - 1,
      y = 1 - ((event.clientY - box.top) / box.height) * 2;
    cursor = abs(x) <= 1 && abs(y) <= 1 ? { x, y } : null;
    const over = cursor && !held && under(event);
    main.parentElement!.style.cursor = stick ? "grabbing" : over ? (over === gearLever ? "grab" : "pointer") : "";
  }
  function approach(by: number) {
    if (by < 0) look(false);
    wayGoal = max(0, min(1, wayGoal + by));
    pause = 0.35;
    if (!calm.matches) return;
    way = wayGoal = by > 0 ? 1 : 0;
    draw();
  }
  // Scrolling gets into the car first and moves the page after that. Only when the scene is in place on the screen.
  function wheel(event: WheelEvent) {
    if (event.ctrlKey || !ready || !event.deltaY) return;
    const box = main.getBoundingClientRect();
    if (abs(box.top) > 3 && (box.top < 0 || box.bottom > innerHeight + 3)) return;
    if (event.deltaY > 0 ? wayGoal >= 1 : wayGoal <= 0) return;
    event.preventDefault();
    approach(max(-0.2, min(0.2, event.deltaY * (event.deltaMode ? 0.04 : 0.0012))));
  }
  // Hold and drag anywhere but on something that has a use of its own.
  function grab(event: PointerEvent) {
    if (event.pointerType === "touch") fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const target = event.target as Element;
    if (!event.isPrimary || event.button || (!switches.contains(target) && target.closest("a, button, input, textarea, select, label"))) return;
    held = { id: event.pointerId, x: event.clientX, y: event.clientY, fromX: event.clientX, fromY: event.clientY };
    travel = 0;
    spin = 0;
    stick = target === gearLever ? { x: event.clientX, y: event.clientY, spent: false } : null;
    const at = seat && column && !stick ? rim(event) : null;
    grip = at && at.out < 0.2 ? at.angle : null;
    steerGoal = drive.steer;
  }
  function leave(event: PointerEvent) {
    fingers.delete(event.pointerId);
    if (held?.id === event.pointerId) {
      held = null;
      grip = null;
      stick = null;
      if (calm.matches) spin = 0;
    }
    if (event.type !== "pointerup" || event.pointerType !== "mouse") cursor = null;
  }

  const events = new AbortController();
  const { signal } = events;
  const options = { passive: true, signal };
  window.addEventListener("pointermove", move, options);
  window.addEventListener("pointerdown", move, options);
  window.addEventListener("pointerup", leave, options);
  window.addEventListener("pointercancel", leave, options);
  main.parentElement!.addEventListener("pointerdown", grab, options);
  // A button that is clicked does not keep the focus: the space bar has to stay the brake. The Tab key still reaches it.
  main.parentElement!.addEventListener("mousedown", (event) => (event.target as Element).closest("button") && event.preventDefault(), { signal });
  main.parentElement!.addEventListener("wheel", wheel, { passive: false, signal });
  // A finger on the steering wheel turns it and does not scroll the page.
  main.parentElement!.addEventListener("touchstart", (event) => grip !== null && event.preventDefault(), { passive: false, signal });
  // With the keyboard, reaching the start button gets us into the car, and leaving the switches gets us out.
  let byKey = false;
  switches.addEventListener(
    "focusin",
    ({ target }) => {
      if (target !== start || !start!.matches(":focus-visible")) return;
      byKey = true;
      approach(1);
    },
    { signal },
  );
  switches.addEventListener(
    "focusout",
    ({ relatedTarget }) => {
      if (!byKey || switches.contains(relatedTarget as Node | null)) return;
      byKey = false;
      approach(-1);
    },
    { signal },
  );
  // Your own content lies above the switches. A click on an empty part of it goes through to the car.
  main.parentElement!.addEventListener(
    "click",
    (event) => {
      if ((event.target as Element).closest("a, button, input, textarea, select, label") || travel > 6) return;
      const hit = under(event);
      if (hit) hit.click();
      else look(false);
    },
    { signal },
  );
  // The keyboard. Nothing happens while someone types, or uses a key together with Ctrl and the like.
  const keys = new Set<Pedal>();
  const KEYS: Record<string, Pedal> = { KeyW: "gas", ArrowUp: "gas", KeyS: "back", ArrowDown: "back", Space: "brake", KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right" };
  const typing = (event: KeyboardEvent) => event.ctrlKey || event.metaKey || event.altKey || !!(event.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]");
  window.addEventListener(
    "keydown",
    (event) => {
      const pedal = KEYS[event.code];
      if (paused || typing(event) || (event.code === "Space" && (event.target as Element).closest?.("button, a"))) return;
      if (pedal) {
        event.preventDefault();
        // In P there is nothing to steer: there, D is the gear.
        if (event.code === "KeyD" && !event.repeat && drive.lever === "P") return void choose("D");
        if (event.repeat && !keys.has(pedal)) return;
        keys.add(pedal);
        press(pedal, true);
      } else if (event.repeat || !ready) return;
      else if (event.code === "KeyH") engine.horn();
      else if (event.code === "KeyE") turnKey(!state.on);
      else if (event.code === "KeyV") approach(wayGoal > 0.5 ? -1 : 1);
      else if (event.code === "KeyF") gear(1);
      else if (event.code === "KeyC") gear(-1);
      else if (event.code === "KeyM") hand(!drive.manual);
      else if (event.code === "KeyP") choose("P");
      else if (event.code === "KeyL") flip("lamps");
      else if (event.code === "KeyZ") flip("left");
      else if (event.code === "KeyX") flip("right");
      else if (event.code === "KeyB") music.toggle();
      else if (event.code === "KeyN") music.skip(1);
      else if (event.code === "Escape") look(false);
      else if (event.code === "Comma") pull(-1);
      else if (event.code === "Period") pull(1);
    },
    { signal },
  );
  const letGo = () => {
    keys.clear();
    pedals.clear();
  };
  window.addEventListener(
    "keyup",
    ({ code }) => {
      const pedal = KEYS[code];
      if (!pedal) return;
      keys.delete(pedal);
      press(pedal, false);
    },
    { signal },
  );
  window.addEventListener("blur", letGo, { signal });
  // Dragging must not mark the text on top.
  document.addEventListener("selectstart", (event) => held && event.preventDefault(), { signal });
  document.documentElement.addEventListener("pointerleave", leave, options);
  calm.addEventListener("change", play, options);
  const hush = () => engine.hush(paused || !visible || document.hidden);
  document.addEventListener("visibilitychange", hush, options);
  // three restores the rest by itself after the browser took the context away.
  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      environment = makeEnvironment(renderer);
      scene.environment = environment.texture;
      draw();
    },
    { signal },
  );
  const seen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    hush();
    play();
  });
  seen.observe(main);
  const resized = new ResizeObserver(size);
  resized.observe(main);

  return {
    press,
    choose,
    hand,
    pull,
    // Into the driver's seat, or out again.
    sit: (inside: boolean) => approach(inside ? 1 : -1),
    mute(quiet: boolean) {
      engine.mute(quiet);
      music.mute(quiet);
    },
    // Everything stands still, the sound too.
    pause(on: boolean) {
      paused = on;
      letGo();
      hush();
      music.hold(on);
      play();
    },
    steering(to: number) {
      sense = to;
    },
    flip,
    music: { toggle: music.toggle, skip: music.skip },
    paint(i: number) {
      coat.body.set(PAINTS[i].body);
      coat.accent.set(PAINTS[i].accent);
      if (!calm.matches) return;
      for (const { color, coat: which } of coats) color.copy(coat[which]);
      draw();
    },
    // Put away: each time on the next of the places in map.ts.
    home() {
      letGo();
      drive = makeCar(SPOTS[(parked = (parked + 1) % SPOTS.length)]);
      say = "";
      trip = { far: 0, time: 0, top: 0 };
      look(false);
      turnKey(false);
      chase = around = lean = yaw = lift = 0;
      reversing = false;
      orbit = 0;
      since = 0; // the picture comes up from black again
      draw();
    },
    leave() {
      gone = true;
      clearTimeout(sayFor);
      engine.close();
      music.close();
      cancelAnimationFrame(raf);
      events.abort();
      seen.disconnect();
      resized.disconnect();
      switches.replaceChildren();
      main.parentElement!.style.cursor = "";
      // Browsers allow only a few contexts at once: hand this one back, with all that is in it.
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
