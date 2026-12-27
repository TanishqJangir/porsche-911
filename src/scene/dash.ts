import * as THREE from "three";
import { shown, type Car } from "./drive";
import type { Playing } from "./music";

const { sin, cos, abs, max, floor, round, PI } = Math;

// The start button: left of the steering wheel, beside the ignition switch, just clear of the rim.
export const START: THREE.Vector3Tuple = [0.594, 0.655, 0.392];

const FONT = "600 %px system-ui, sans-serif";
export function drawing(width: number, height: number, paint: (c: CanvasRenderingContext2D, text: (words: string, x: number, y: number, size: number, color?: string) => void) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const redraw = () => {
    c.save();
    c.textBaseline = "middle";
    paint(c, (words, x, y, size, color = "#fff") => {
      c.font = FONT.replace("%", String(size));
      c.fillStyle = color;
      c.fillText(words, x, y);
    });
    c.restore();
    texture.needsUpdate = true;
  };
  redraw();
  return Object.assign(new THREE.MeshBasicMaterial({ map: texture }), { redraw });
}

export const MODES = [
  { name: "NORMAL", glow: 0xff1a14 },
  { name: "SPORT", glow: 0xff7a12 },
  { name: "TRACK", glow: 0x4a80ff },
];
// What the switches have done so far.
// doors: left, right, the boot in the front and the engine lid. turn: the signal that is on, 1 is left and -1 right.
export type State = { on: boolean; hazard: boolean; light: boolean; lamps: boolean; turn: -1 | 0 | 1; mode: number; page: number; near: boolean; doors: boolean[] };
// What the trip computer counts, in metres, seconds and metres a second.
export type Trip = { far: number; time: number; top: number };

export const PAGES = ["Map", "Music", "Car", "Trip"];
export const CLOSED = ["Left door", "Right door", "Front boot", "Engine lid"];
// Where things on the screen in the middle can be touched, in its own pixels.
const WIDE = 2048,
  HIGH = 636;
export const TOUCH = {
  tab: (i: number) => [165, 80 + i * 159] as const,
  close: [1958, 84] as const,
  music: { back: [930, 500], play: [1120, 500], next: [1310, 500], add: [1660, 500] } as const,
  tile: (i: number) => [560 + (i % 4) * 380, i < 4 ? 215 : 475] as const,
};
const clock = (seconds: number) => `${floor(seconds / 60)}:${String(floor(seconds % 60)).padStart(2, "0")}`;

// The rev counter runs from 0 to 10, clockwise from the lower left.
const dial = (thousands: number) => PI * 0.75 + (thousands / 10) * PI * 1.5;

// The plate on top of the gear lever. y is up from the foot of the lever.
export function makeKnob() {
  const dome = new THREE.RingGeometry(0, 0.0125, 48, 6),
    at = dome.attributes.position;
  for (let i = 0; i < at.count; i++) at.setZ(i, 0.0017 - (at.getX(i) ** 2 + at.getY(i) ** 2) / 0.04); // as round as the knob
  const plate = new THREE.Mesh(
    dome,
    drawing(256, 256, (c, text) => {
      c.fillStyle = "#07080a";
      c.fillRect(0, 0, 256, 256);
      c.textAlign = "center";
      ["P", "R", "D"].forEach((name, i) => text(name, 158, 58 + i * 74, 56));
      text("M", 88, 206, 50);
      text("−", 88, 160, 40, "#ff4a44");
      text("+", 88, 246, 40, "#ff4a44");
      c.fillStyle = "#fff";
      c.fillRect(114, 203, 20, 6);
    }),
  );
  plate.material.color.setScalar(0.55);
  plate.position.set(0, 0.1205, -0.0075);
  plate.lookAt(0, 1.1205, -0.4875);
  return plate;
}

// The rev counter and the screen in the middle, laid over the model's own.
export function makeDash(state: State, song: () => Playing, trip: () => Trip) {
  const group = new THREE.Group();
  const put = (object: THREE.Object3D, at: THREE.Vector3Tuple, tilt: number) => {
    object.position.set(...at);
    object.lookAt(at[0], at[1] + tilt, at[2] - 1);
    group.add(object);
  };
  const face = drawing(1024, 1024, (c, text) => {
    c.fillStyle = "#050607";
    c.fillRect(0, 0, 1024, 1024);
    c.translate(512, 512);
    c.textAlign = "center";
    c.lineWidth = 26;
    for (const [from, to, color] of [[0, 9, "#e9edf2"], [9, 10, "#ff1d18"]] as const) {
      c.strokeStyle = color;
      c.beginPath();
      c.arc(0, 0, 478, dial(from), dial(to));
      c.stroke();
    }
    for (let i = 0; i <= 50; i++) {
      const a = dial(i / 5),
        main = i % 5 === 0;
      c.strokeStyle = i >= 45 ? "#ff1d18" : "#e9edf2";
      c.lineWidth = main ? 13 : 5;
      c.beginPath();
      c.moveTo(cos(a) * 466, sin(a) * 466);
      c.lineTo(cos(a) * (main ? 408 : 436), sin(a) * (main ? 408 : 436));
      c.stroke();
      if (main) text(String(i / 5), cos(a) * 345, sin(a) * 345, 84, i >= 45 ? "#ff1d18" : "#fff");
    }
    text("GT3 RS", 0, -190, 58);
    text(MODES[state.mode].name, 0, -115, 50, `#${MODES[state.mode].glow.toString(16)}`);
    text("1/min x 1000", 0, 175, 38, "#9aa3ad");
  });
  // Gear and speed change all the time, so they have a small drawing of their own.
  let gear = "P",
    speed = 0;
  const readout = drawing(256, 160, (c, text) => {
    c.fillStyle = "#050607";
    c.fillRect(0, 0, 256, 160);
    c.textAlign = "center";
    text(gear, 128, 46, 84, "#ffd400");
    text(`${speed} km/h`, 128, 126, 46);
  });
  const gauge = new THREE.Group();
  gauge.add(new THREE.Mesh(new THREE.CircleGeometry(0.0495, 64), face));
  const needle = new THREE.Group();
  needle.position.z = 0.0012;
  const red = new THREE.MeshBasicMaterial({ color: 0xff2018 });
  needle.add(new THREE.Mesh(new THREE.PlaneGeometry(0.052, 0.0016).translate(0.018, 0, 0), red));
  const cap = new THREE.Mesh(new THREE.CircleGeometry(0.0075, 32), new THREE.MeshBasicMaterial({ color: 0x0b0c0e }));
  cap.position.z = 0.002;
  const reading = new THREE.Mesh(new THREE.PlaneGeometry(0.0255, 0.016), readout);
  reading.position.set(0, -0.0295, 0.0006);
  gauge.add(needle, cap, reading);
  // The arrows of the turn signals.
  const arrows = [0, PI].map((side) => {
    const arrow = new THREE.Mesh(new THREE.CircleGeometry(0.0055, 3), new THREE.MeshBasicMaterial());
    arrow.rotation.z = side;
    arrow.position.set(side ? -0.0195 : 0.0195, -0.0265, 0.0012);
    gauge.add(arrow);
    return arrow.material; // right, left
  });
  put(gauge, [0.339, 0.7905, 0.4815], 0.1);

  const GREY = "#9aa3ad",
    RED = "#ff4a44";
  const pages: ((c: CanvasRenderingContext2D, text: (words: string, x: number, y: number, size: number, color?: string) => void) => void)[] = [
    // The map is a picture: this road is nowhere. Only the metres to the turn are counted down.
    (c, text) => {
      c.save();
      c.beginPath();
      c.rect(1000, 0, 1048, 636);
      c.clip();
      c.fillStyle = "#121822";
      c.fillRect(1000, 0, 1048, 636);
      c.fillStyle = "#10261d";
      c.beginPath();
      c.ellipse(1800, 150, 230, 130, 0.3, 0, 7);
      c.fill();
      c.strokeStyle = "#2a3443";
      c.lineWidth = 12;
      for (let i = -4; i < 14; i++) {
        c.beginPath();
        c.moveTo(1000 + i * 105, 0);
        c.lineTo(920 + i * 120, 636);
        c.moveTo(1000, i * 92 + 30);
        c.lineTo(2048, i * 92 - 80);
        c.stroke();
      }
      c.lineCap = c.lineJoin = "round";
      for (const [color, width] of [["#0b0e13", 44], ["#e4141c", 26]] as const) {
        c.strokeStyle = color;
        c.lineWidth = width;
        c.beginPath();
        c.moveTo(1410, 700);
        c.bezierCurveTo(1420, 520, 1430, 470, 1436, 390);
        c.bezierCurveTo(1450, 250, 1600, 330, 1650, 220);
        c.bezierCurveTo(1690, 130, 1810, 150, 1940, 60);
        c.stroke();
      }
      c.fillStyle = "#fff";
      c.beginPath();
      c.moveTo(1424, 440);
      c.lineTo(1460, 530);
      c.lineTo(1420, 508);
      c.lineTo(1380, 526);
      c.fill();
      text("Porscheplatz", 1500, 470, 40, "#c3cad3");
      text("Schwieberdinger Str.", 1090, 300, 40, "#c3cad3");
      c.restore();
      c.strokeStyle = "#fff";
      c.lineWidth = 22;
      c.beginPath();
      c.moveTo(400, 200);
      c.lineTo(400, 130);
      c.arcTo(400, 96, 434, 96, 34);
      c.lineTo(500, 96);
      c.moveTo(466, 54);
      c.lineTo(508, 96);
      c.lineTo(466, 138);
      c.stroke();
      const left = 1200 - (trip().far % 1200);
      text(`${max(10, round(left / 10) * 10)} m`, 560, 125, 100);
      text("Turn right", 390, 262, 56, "#c3cad3");
      text("Porsche Museum", 390, 395, 64);
      text("Stuttgart-Zuffenhausen", 390, 468, 48, GREY);
      text("8 min", 390, 560, 64, RED);
    },
    (c, text) => {
      const { title, artist, number, of, playing, at, long } = song();
      // The sleeve: a record, in a colour of its own for every song.
      const hue = (number * 77) % 360;
      c.fillStyle = `hsl(${hue} 65% 26%)`;
      c.fillRect(400, 70, 350, 350);
      for (let i = 0; i < 5; i++) {
        c.strokeStyle = `hsl(${hue + 30} 80% ${40 + i * 7}%)`;
        c.lineWidth = 9;
        c.beginPath();
        c.arc(575, 245, 145 - i * 28, 0, 7);
        c.stroke();
      }
      // A long name is cut, not squeezed.
      const short = (words: string, most: number) => (words.length > most ? `${words.slice(0, most - 1)}…` : words);
      text(short(title, 22), 810, 115, 92);
      text(short(artist, 34), 810, 205, 54, GREY);
      c.fillStyle = "#2a3443";
      c.fillRect(810, 300, 1080, 12);
      c.fillStyle = "#ff4a44";
      c.fillRect(810, 300, long ? (1080 * at) / long : 0, 12);
      text(clock(at), 810, 356, 44, GREY);
      c.textAlign = "right";
      text(long ? clock(long) : playing ? "Loading" : "", 1890, 356, 44, GREY);
      text(`${number} of ${of}`, 1890, 205, 44, GREY);
      c.textAlign = "center";
      const { back, play, next, add } = TOUCH.music;
      c.fillStyle = "#fff";
      c.beginPath();
      c.arc(play[0], play[1], 78, 0, 7);
      c.fill();
      c.fillStyle = "#0b0e13";
      if (playing) for (const x of [-26, 8]) c.fillRect(play[0] + x, play[1] - 32, 18, 64);
      else {
        c.beginPath();
        c.moveTo(play[0] - 22, play[1] - 36);
        c.lineTo(play[0] + 38, play[1]);
        c.lineTo(play[0] - 22, play[1] + 36);
        c.fill();
      }
      c.fillStyle = "#fff";
      for (const [[x, y], way] of [[back, -1], [next, 1]] as const) {
        c.beginPath();
        c.moveTo(x - way * 28, y - 32);
        c.lineTo(x + way * 20, y);
        c.lineTo(x - way * 28, y + 32);
        c.fill();
        c.fillRect(x + way * 26 - 5, y - 32, 10, 64);
      }
      c.fillStyle = "#1b222d";
      c.beginPath();
      c.roundRect(add[0] - 220, add[1] - 58, 440, 116, 58);
      c.fill();
      text("Add your songs", add[0], add[1] + 2, 50);
    },
    (c, text) => {
      const { lamps, hazard, turn, doors } = state;
      const tiles: [string, string, boolean][] = [
        ["Headlights", lamps ? "On" : "Off", lamps],
        ["Left signal", turn === 1 ? "On" : "Off", turn === 1],
        ["Right signal", turn === -1 ? "On" : "Off", turn === -1],
        ["Hazards", hazard ? "On" : "Off", hazard],
        ...CLOSED.map((name, i): [string, string, boolean] => [name, doors[i] ? "Open" : "Closed", doors[i]]),
      ];
      text("My 911", 390, 48, 50, GREY);
      tiles.forEach(([name, value, lit], i) => {
        const [x, y] = TOUCH.tile(i);
        c.fillStyle = lit ? "#a30409" : "#1b222d";
        c.beginPath();
        c.roundRect(x - 178, y - 118, 356, 236, 28);
        c.fill();
        text(name, x - 148, y - 48, 50, lit ? "#fff" : "#c3cad3");
        text(value, x - 148, y + 48, 66);
      });
    },
    (c, text) => {
      const { far, time, top } = trip();
      const rows = [
        ["Distance", `${(far / 1000).toFixed(1)} km`],
        ["Driving time", clock(time)],
        ["Average", `${time > 1 ? round((far / time) * 3.6) : 0} km/h`],
        ["Top speed", `${round(top * 3.6)} km/h`],
      ];
      text("Since start", 390, 60, 50, GREY);
      rows.forEach(([name, value], i) => {
        const x = i % 2 ? 1220 : 390,
          y = i < 2 ? 190 : 420;
        text(name, x, y, 54, GREY);
        text(value, x, y + 92, 104);
      });
    },
  ];
  const screen = drawing(WIDE, HIGH, (c, text) => {
    c.fillStyle = "#0b0e13";
    c.fillRect(0, 0, WIDE, HIGH);
    c.save();
    pages[state.page](c, text);
    c.restore();
    PAGES.forEach((name, i) => {
      const [x, y] = TOUCH.tab(i);
      c.fillStyle = i === state.page ? "#a30409" : "#141a23";
      c.fillRect(0, y - 79.5, 330, 157);
      c.textAlign = "center";
      text(name, x, y, 60, i === state.page ? "#fff" : "#c3cad3");
    });
    // Only of use while the screen is looked at from close by.
    if (!state.near) return;
    const [x, y] = TOUCH.close;
    c.fillStyle = "#1b222d";
    c.beginPath();
    c.arc(x, y, 58, 0, 7);
    c.fill();
    c.strokeStyle = "#fff";
    c.lineWidth = 12;
    c.beginPath();
    for (const way of [-1, 1]) {
      c.moveTo(x - 20, y - 20 * way);
      c.lineTo(x + 20, y + 20 * way);
    }
    c.stroke();
  });
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.271, 0.0842), screen);
  put(panel, [-0.0225, 0.746, 0.4545], 0.08);
  panel.updateMatrixWorld();

  const start = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x9aa2ac, metalness: 1, roughness: 0.32 });
  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.0205, 0.0225, 0.016, 64).rotateX(PI / 2).translate(0, 0, -0.008), metal);
  const halo = new THREE.Mesh(new THREE.RingGeometry(0.0172, 0.0192, 64).translate(0, 0, 0.0004), new THREE.MeshBasicMaterial());
  const push = new THREE.Mesh(
    new THREE.CircleGeometry(0.0172, 64),
    drawing(512, 512, (c, text) => {
      const shade = c.createLinearGradient(0, 0, 0, 512);
      shade.addColorStop(0, "#34383f");
      shade.addColorStop(1, "#0b0c0e");
      c.fillStyle = shade;
      c.fillRect(0, 0, 512, 512);
      c.textAlign = "center";
      text("ENGINE", 256, 140, 66, "#c3cad3");
      text("START", 256, 250, 118);
      text("STOP", 256, 366, 118);
    }),
  );
  start.add(bezel, halo, push);
  put(start, START, 0.12);

  // Light from the roof, and a red glow in the footwells and behind the seats.
  const lights = (
    [
      [0xffe9d2, 0.42, 0, 0.98, -0.12],
      [0xff1a14, 0.1, 0.36, 0.3, 0.42],
      [0xff1a14, 0.1, -0.36, 0.3, 0.42],
    ] as const
  ).map(([color, power, x, y, z]) => {
    const light = new THREE.PointLight(color, 0, 2.2);
    light.position.set(x, y, z);
    group.add(light);
    return { light, power };
  });

  return {
    group,
    // Where a point of the screen is in the car.
    spot: ([x, y]: readonly [number, number]) => panel.localToWorld(new THREE.Vector3((x / WIDE - 0.5) * 0.271, (0.5 - y / HIGH) * 0.0842, 0)).toArray(),
    screen: screen.redraw,
    redraw() {
      face.redraw();
      screen.redraw();
      for (const { light } of lights.slice(1)) light.color.set(MODES[state.mode].glow);
    },
    // Called some ten times a second while driving; draws only what changed.
    read(car: Car) {
      const nowGear = shown(car),
        nowSpeed = round(abs(car.v) * 3.6);
      if (nowGear === gear && nowSpeed === speed) return;
      gear = nowGear;
      speed = nowSpeed;
      readout.redraw();
    },
    set(rpm: number, awake: number, inside: number, blink: { left: boolean; right: boolean }, pressed: boolean, time: number) {
      const { on } = state;
      [blink.right, blink.left].forEach((lit, i) => arrows[i].color.setRGB(0.02, lit ? 0.75 : 0.03, lit ? 0.12 : 0.02));
      // Before the start it breathes, so that it is found; then it stays red.
      halo.material.color.setRGB(on ? 1 : 0.55 + 0.35 * sin(time * 2.6), on ? 0.03 : 0.02, 0.015);
      push.material.color.setScalar(on ? 1 : 0.8);
      push.position.z = pressed ? -0.0015 : 0.0006;
      needle.rotation.z = -dial(rpm / 1000);
      face.color.setScalar(0.12 + 0.6 * awake);
      red.color.setRGB(0.25 + 0.75 * awake, 0.02, 0.015);
      readout.color.copy(face.color);
      screen.color.setScalar(0.1 + 0.5 * awake);
      for (const { light, power } of lights) light.intensity = power * inside * (0.8 + 0.2 * awake);
      if (state.light) lights[0].light.intensity = 1.5 * max(inside, 0.5);
    },
  };
}

