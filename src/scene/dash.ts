import * as THREE from "three";
import { shown, type Car } from "./drive";

const { sin, cos, abs, max, floor, round, PI } = Math;

// The start button: left of the steering wheel, beside the ignition switch, just clear of the rim.
export const START: THREE.Vector3Tuple = [0.594, 0.655, 0.392];

const FONT = "600 %px system-ui, sans-serif";
function drawing(width: number, height: number, paint: (c: CanvasRenderingContext2D, text: (words: string, x: number, y: number, size: number, color?: string) => void) => void) {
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
export type State = { on: boolean; hazard: boolean; light: boolean; mode: number; page: number; doors: [boolean, boolean] };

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
      ["P", "R", "N", "D"].forEach((name, i) => text(name, 158, 50 + i * 52, 50));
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
export function makeDash(state: State) {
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
  const arrows = new THREE.MeshBasicMaterial({ color: 0x23e05a });
  for (const side of [0, PI]) {
    const arrow = new THREE.Mesh(new THREE.CircleGeometry(0.0055, 3), arrows);
    arrow.rotation.z = side;
    arrow.position.set(side ? -0.0195 : 0.0195, -0.0265, 0.0012);
    gauge.add(arrow);
  }
  put(gauge, [0.339, 0.7905, 0.4815], 0.1);

  const screen = drawing(2048, 636, (c, text) => {
    c.fillStyle = "#0b0e13";
    c.fillRect(0, 0, 2048, 636);
    if (state.page) {
      const row = (name: string, value: string, i: number, lit: boolean) => {
        const x = i % 2 ? 1110 : 110,
          y = 230 + floor(i / 2) * 150;
        text(name, x, y, 58, "#9aa3ad");
        text(value, x + 420, y, 72, lit ? "#ff4a44" : "#fff");
      };
      text("My 911", 110, 95, 84);
      row("Engine", state.on ? "Running" : "Off", 0, state.on);
      row("Mode", MODES[state.mode].name[0] + MODES[state.mode].name.slice(1).toLowerCase(), 1, false);
      row("Left door", state.doors[0] ? "Open" : "Closed", 2, state.doors[0]);
      row("Right door", state.doors[1] ? "Open" : "Closed", 3, state.doors[1]);
      row("Hazards", state.hazard ? "On" : "Off", 4, state.hazard);
      row("Cabin light", state.light ? "On" : "Off", 5, false);
      return;
    }
    // A map: side streets, the main road, the way to go.
    c.save();
    c.beginPath();
    c.rect(620, 0, 860, 636);
    c.clip();
    c.fillStyle = "#121822";
    c.fillRect(620, 0, 860, 636);
    c.fillStyle = "#10261d";
    c.beginPath();
    c.ellipse(1330, 130, 210, 130, 0.3, 0, 7);
    c.fill();
    c.strokeStyle = "#2a3443";
    c.lineWidth = 12;
    for (let i = -4; i < 12; i++) {
      c.beginPath();
      c.moveTo(620 + i * 105, 0);
      c.lineTo(540 + i * 120, 636);
      c.moveTo(620, i * 92 + 30);
      c.lineTo(1480, i * 92 - 60);
      c.stroke();
    }
    c.lineCap = c.lineJoin = "round";
    for (const [color, width] of [["#0b0e13", 44], ["#e4141c", 26]] as const) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(990, 700);
      c.bezierCurveTo(1000, 520, 1010, 470, 1016, 390);
      c.bezierCurveTo(1030, 250, 1180, 330, 1230, 220);
      c.bezierCurveTo(1270, 130, 1390, 150, 1520, 60);
      c.stroke();
    }
    c.fillStyle = "#fff";
    c.beginPath();
    c.moveTo(1004, 440);
    c.lineTo(1040, 530);
    c.lineTo(1000, 508);
    c.lineTo(960, 526);
    c.fill();
    c.restore();
    c.strokeStyle = "#fff";
    c.lineWidth = 26;
    c.beginPath();
    c.moveTo(110, 250);
    c.lineTo(110, 170);
    c.arcTo(110, 130, 150, 130, 40);
    c.lineTo(225, 130);
    c.moveTo(185, 80);
    c.lineTo(235, 130);
    c.lineTo(185, 180);
    c.stroke();
    text("300 m", 290, 165, 104);
    text("Turn right", 90, 330, 60, "#c3cad3");
    text("Track entrance", 90, 412, 60, "#c3cad3");
    text("8 min", 90, 540, 72, "#ff4a44");
    text("Oil", 1550, 110, 50, "#9aa3ad");
    text("90 °C", 1550, 180, 84);
    text("Tyres", 1550, 310, 50, "#9aa3ad");
    text("2.1 bar", 1550, 380, 84);
    text("Outside", 1550, 500, 50, "#9aa3ad");
    text("11 °C", 1550, 566, 70);
  });
  put(new THREE.Mesh(new THREE.PlaneGeometry(0.271, 0.0842), screen), [-0.0225, 0.746, 0.4545], 0.08);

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
    set(rpm: number, awake: number, inside: number, blink: boolean, pressed: boolean, time: number) {
      const { on } = state;
      arrows.color.setRGB(0.02, blink ? 0.75 : 0.03, blink ? 0.12 : 0.02);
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

