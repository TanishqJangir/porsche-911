// The engine: a flat six, worked out in code one ignition after the other. No recordings.
import { IDLE, TOP } from "./drive";

const { sin, exp, max, min, tanh, floor, round, PI } = Math;

const CATCH = 0.78; // seconds the starter motor turns the engine before it runs by itself
const SETTLED = 4; // from here on it idles, in a loop
const LOOP = 5;
const STOP = 1.3;
// While driving, five steady engine speeds are blended into every one in between.
const STEADY = [IDLE, 2300, 4200, 6600, 8800];
const PART = 1.5; // seconds of each

// Engine speed, in turns a minute, this many seconds after the button.
function rpmStarting(t: number) {
  if (t < CATCH) return 225 * min(1, t / 0.12) * (1 + 0.14 * sin(t * 2 * PI * 11));
  const s = t - CATCH;
  const flare = 3500 * (1 - exp(-s * 9)) * (s < 0.42 ? 1 : exp(-(s - 0.42) * 2.6));
  return max(225, flare + (IDLE - 40 * exp(-((s - 2) ** 2) * 3)) * (1 - exp(-s * 5)));
}
const rpmStopping = (t: number, from: number) => (t < 0.75 ? from * (1 - t / 0.75) ** 0.7 : 0);

function render(rate: number, seconds: number, rpmAt: (t: number) => number, kind: "start" | "steady" | "stop") {
  const out = new Float32Array(round(rate * seconds));
  const starting = kind === "start";
  let seed = 911;
  const noise = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  };
  // No two cylinders are quite alike: that is the throb of an idling engine.
  const strength = [1, 0.8, 1.1, 0.88, 1.16, 0.76];
  // Each bank of three has its own pipe. Sound runs up and down in it and comes back upside down from the open end.
  const banks = [0.0087, 0.0099].map((delay) => ({ line: new Float32Array(round(rate * delay)), at: 0, damp: 0, pressure: 0, rush: 0 }));
  const box = { line: new Float32Array(round(rate * 0.0031)), at: 0 };
  let before = 0,
    turn = 0,
    fired = -1,
    low = 0,
    deep = 0,
    air = 0,
    airSlow = 0,
    whine = 0,
    pop = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate,
      rpm = rpmAt(t);
    const burning = starting ? t > CATCH - 0.06 : kind === "steady" || t < 0.07;
    const falling = rpm < before && rpm > 1700;
    before = rpm;
    turn += rpm / 60 / rate;
    // Six ignitions in two turns, left and right in turns.
    const count = floor(turn * 3);
    const load = min(1, rpm / 4200);
    if (count !== fired) {
      fired = count;
      const bank = banks[count % 2];
      const push = strength[count % 6] * (1 + 0.16 * noise()) * (burning ? 0.6 + 0.75 * load : 0.1);
      bank.pressure += push;
      bank.rush += push;
      // Unburnt fuel crackles in the exhaust when the revs fall.
      if (burning && falling && noise() > 0.72) pop = 1.5;
    }
    const wear = exp(-(170 + rpm * 0.16) / rate),
      wearRush = exp(-(90 + rpm * 0.1) / rate);
    let sound = 0;
    for (const bank of banks) {
      const push = bank.pressure + bank.rush * noise() * (0.16 + 0.3 * load);
      bank.pressure *= wear;
      bank.rush *= wearRush;
      const back = bank.line[bank.at];
      bank.damp += (back - bank.damp) * 0.42;
      const wave = push - bank.damp * 0.7;
      bank.line[bank.at] = wave;
      bank.at = (bank.at + 1) % bank.line.length;
      sound += wave;
    }
    sound += pop * noise();
    pop *= exp(-110 / rate);
    // The silencer: a second, shorter echo.
    const echo = box.line[box.at];
    box.line[box.at] = sound - echo * 0.38;
    box.at = (box.at + 1) % box.line.length;
    sound = sound * 0.7 + echo * 0.5;
    // Steady pressure makes no sound, only its changes do.
    deep += (sound - deep) * (1 - exp((-2 * PI * 38) / rate));
    sound -= deep;
    low += (sound - low) * (1 - exp((-2 * PI * (900 + 3200 * load)) / rate));
    // Air drawn in, and the valves.
    const hiss = noise();
    air += (hiss - air) * 0.12;
    airSlow += (air - airSlow) * 0.03;
    const valves = max(0, sin(turn * 2 * PI * 6)) ** 12;
    let all = tanh(low * (0.85 + 0.9 * load)) + (burning ? (air - airSlow) * (0.03 + 0.3 * load) * (0.6 + 0.4 * sin(turn * 6 * PI)) + hiss * valves * 0.016 : 0);
    if (starting && t < CATCH + 0.16) {
      // The starter motor: a whine that strains against each compression.
      const on = min(1, t / 0.03) * min(1, max(0, (CATCH + 0.16 - t) / 0.16));
      const strain = 0.62 + 0.38 * sin(turn * 6 * PI);
      whine += (rpm * 2.55) / rate;
      const gear = sin(whine * 2 * PI) + 0.55 * sin(whine * 4 * PI + 1) + 0.4 * sin(whine * 6.02 * PI) + 0.25 * sin(whine * 10 * PI);
      all += on * strain * (gear * 0.085 + (air - airSlow) * 0.5) + (t < 0.03 ? hiss * 0.35 * exp(-t * 190) : 0);
    }
    if (kind === "stop") all *= min(1, max(0, (0.95 - t) / 0.3));
    out[i] = all;
  }
  return out;
}

export function makeEngine() {
  let context: AudioContext | undefined;
  let start: AudioBuffer | undefined, stop: AudioBuffer, hiss: AudioBuffer;
  let tone: BiquadFilterNode, volume: GainNode, blend: GainNode, wind: GainNode, squeal: GainNode, out: GainNode;
  let voice: { source: AudioBufferSourceNode; gain: GainNode } | undefined;
  let steady: { source: AudioBufferSourceNode; gain: GainNode }[] = [];
  let since = 0,
    running = false,
    rolling = false, // the blend has taken over from the recording of the start
    muted = false,
    from = 0,
    last = 0;

  // Only on the first press: browsers allow no sound before one. Without any sound, everything else still works.
  function open() {
    try {
      if (!context) {
        context = new AudioContext();
        const limit = context.createDynamicsCompressor();
        out = context.createGain();
        out.gain.value = muted ? 0 : 1;
        out.connect(limit).connect(context.destination);
        tone = context.createBiquadFilter();
        tone.type = "lowpass";
        tone.frequency.value = 2600;
        const body = context.createBiquadFilter();
        body.type = "peaking";
        body.frequency.value = 125;
        body.gain.value = 5;
        volume = context.createGain();
        volume.gain.value = 0.5;
        tone.connect(body).connect(volume).connect(out);
        blend = context.createGain();
        blend.gain.value = 0;
        blend.connect(tone);
        hiss = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
        hiss.getChannelData(0).forEach((_, i, all) => (all[i] = Math.random() * 2 - 1));
        // The air going past, and the tyres.
        const air = context.createBufferSource(),
          low = context.createBiquadFilter();
        air.buffer = hiss;
        air.loop = true;
        low.type = "lowpass";
        low.frequency.value = 620;
        wind = context.createGain();
        wind.gain.value = 0;
        air.connect(low).connect(wind).connect(out);
        // Tyres that slide sing at two pitches.
        squeal = context.createGain();
        squeal.gain.value = 0;
        for (const pitch of [960, 1370]) {
          const band = context.createBiquadFilter();
          band.type = "bandpass";
          band.frequency.value = pitch;
          band.Q.value = 14;
          air.connect(band).connect(squeal);
        }
        squeal.connect(out);
        air.start();
      }
      void context.resume();
      return context;
    } catch (error) {
      console.warn("No sound:", error);
    }
  }
  function fill(samples: Float32Array<ArrayBuffer>) {
    const buffer = context!.createBuffer(1, samples.length, context!.sampleRate);
    buffer.copyToChannel(samples, 0);
    return buffer;
  }
  // The end of a loop melts into what comes before its beginning, so the seam cannot be heard.
  function close(samples: Float32Array<ArrayBuffer>, first: number, fade: number) {
    for (let i = 0; i < fade; i++) {
      const k = i / fade,
        here = samples.length - fade + i;
      samples[here] = samples[here] * Math.sqrt(1 - k) + samples[first - fade + i] * Math.sqrt(k);
    }
    return samples;
  }
  function build(at: AudioContext) {
    const rate = at.sampleRate;
    start = fill(close(render(rate, SETTLED + LOOP, rpmStarting, "start"), round(rate * SETTLED), round(rate * 0.35)));
    stop = fill(render(rate, STOP, (t) => rpmStopping(t, IDLE), "stop"));
    // One at a time, in the gaps between frames, while the starter still turns.
    STEADY.forEach((turns, i) =>
      setTimeout(() => {
        if (context !== at) return;
        const lead = 0.3;
        const source = at.createBufferSource(),
          gain = at.createGain();
        source.buffer = fill(close(render(rate, lead + PART, () => turns, "steady"), round(rate * lead), round(rate * 0.25)));
        source.loop = true;
        source.loopStart = lead;
        source.loopEnd = lead + PART;
        gain.gain.value = 0;
        source.connect(gain).connect(blend);
        source.start(0, lead);
        steady[i] = { source, gain };
      }, 250 + i * 120),
    );
  }
  function play(buffer?: AudioBuffer, loop = false) {
    const now = context!.currentTime;
    if (voice) {
      voice.gain.gain.cancelScheduledValues(0);
      voice.gain.gain.setTargetAtTime(0, now, 0.06);
      voice.source.stop(now + 0.5);
      voice = undefined;
    }
    if (!buffer) return;
    const source = context!.createBufferSource(),
      gain = context!.createGain();
    source.buffer = buffer;
    source.loop = loop;
    source.loopStart = SETTLED;
    source.loopEnd = SETTLED + LOOP;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + 0.03);
    source.connect(gain).connect(tone);
    source.start(now);
    voice = { source, gain };
  }
  // A short burst of noise: a switch, a latch.
  function click(pitch: number, long: number, loud: number, wait = 0) {
    const at = context!.currentTime + wait;
    const source = context!.createBufferSource(),
      band = context!.createBiquadFilter(),
      gain = context!.createGain();
    source.buffer = hiss;
    band.type = "bandpass";
    band.frequency.value = pitch;
    gain.gain.setValueAtTime(loud, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + long);
    source.connect(band).connect(gain).connect(out);
    source.start(at, 0, long);
  }
  function note(type: OscillatorType, pitch: number, to: number, long: number, loud: number) {
    const at = context!.currentTime;
    const source = context!.createOscillator(),
      gain = context!.createGain(),
      soft = context!.createBiquadFilter();
    source.type = type;
    source.frequency.setValueAtTime(pitch, at);
    source.frequency.exponentialRampToValueAtTime(to, at + long);
    soft.frequency.value = 2600;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(loud, at + 0.012);
    gain.gain.setValueAtTime(loud, at + long * 0.6);
    gain.gain.exponentialRampToValueAtTime(0.001, at + long);
    source.connect(soft).connect(gain).connect(out);
    source.start(at);
    source.stop(at + long);
  }

  const age = () => (performance.now() - since) / 1000;
  return {
    // It runs by itself and can take the throttle.
    caught: () => running && age() > CATCH + 0.55,
    // What the rev counter shows, given the speed that the gearbox asks for.
    rpm(asked: number) {
      if (!since) return 0;
      if (!running) return rpmStopping(age(), from);
      return (last = rolling ? asked : max(rpmStarting(age()), age() > CATCH + 0.55 ? asked : 0));
    },
    turnKey(on: boolean) {
      if (on === running) return;
      const at = open();
      if (at && !start) build(at);
      from = last;
      running = on;
      rolling = false;
      since = performance.now();
      if (!at || !start) return;
      blend.gain.setTargetAtTime(0, at.currentTime, 0.05);
      play(on ? start : stop, on);
    },
    // Once a frame. A sportier mode opens the exhaust; from the driver's seat it is duller and much quieter, so that the music can be heard.
    drive(asked: number, gas: number, speed: number, inside: number, mode: number, slide: number) {
      if (!context) return;
      const now = context.currentTime,
        fast = speed / TOP;
      tone.frequency.setTargetAtTime((6500 - 4900 * inside) * (1 + mode * 0.4) * (0.55 + 0.45 * max(gas, 1 - fast * 3)), now, 0.08);
      volume.gain.setTargetAtTime((0.32 - 0.26 * inside) * (1 + mode * 0.18) * (rolling ? 0.62 + 0.38 * gas : 1), now, 0.06);
      wind.gain.setTargetAtTime(fast * fast * (0.5 - 0.42 * inside) + min(1, speed / 8) * (0.03 - 0.022 * inside), now, 0.15);
      squeal.gain.setTargetAtTime(slide * (1.5 - inside), now, 0.07);
      if (!running) return;
      if (!rolling && steady.length === STEADY.length && steady.every(Boolean) && age() > CATCH + 0.55 && asked > IDLE * 1.15) {
        rolling = true;
        play();
        blend.gain.setTargetAtTime(1, now, 0.05);
      }
      if (!rolling) return;
      let below = 0;
      while (below < STEADY.length - 2 && asked > STEADY[below + 1]) below++;
      const k = max(0, min(1, Math.log(asked / STEADY[below]) / Math.log(STEADY[below + 1] / STEADY[below])));
      steady.forEach(({ source, gain }, i) => {
        source.playbackRate.setTargetAtTime(asked / STEADY[i], now, 0.02);
        gain.gain.setTargetAtTime(i === below ? Math.sqrt(1 - k) : i === below + 1 ? Math.sqrt(k) : 0, now, 0.03);
      });
    },
    // Unburnt fuel going off in the exhaust: on a gear change, and when the foot comes up.
    crackle(count: number, inside: number) {
      if (!context) return;
      for (let i = 0; i < count; i++) click(260 + Math.random() * 500, 0.05, (0.9 + Math.random() * 0.8) * (1 - 0.85 * inside), i * 0.055 + Math.random() * 0.04);
    },
    horn() {
      if (!open()) return;
      note("sawtooth", 415, 415, 0.55, 0.16);
      note("sawtooth", 523, 523, 0.55, 0.16);
    },
    press() {
      if (open()) click(2400, 0.03, 0.5);
    },
    // The gearbox will not do that.
    refuse() {
      if (open()) note("sine", 930, 930, 0.16, 0.22);
    },
    // Never the first sound: a hazard light is only ever on after a press.
    tick(up: boolean) {
      if (context) click(up ? 2600 : 1900, 0.018, 0.4);
    },
    latch() {
      if (!open()) return;
      click(1500, 0.05, 0.9);
      click(900, 0.06, 0.7, 0.07);
    },
    slam() {
      if (!context) return;
      note("sine", 115, 42, 0.24, 0.75);
      click(320, 0.12, 1.6);
      click(1700, 0.03, 0.5, 0.02);
    },
    // Into a wall or a tree.
    thud(hard: number) {
      if (!context) return;
      note("sine", 95, 34, 0.3, 0.3 + 0.7 * hard);
      click(240, 0.16, 2.2 * hard);
      click(2100, 0.09, 0.8 * hard, 0.02);
    },
    mute(quiet: boolean) {
      muted = quiet;
      if (context) out.gain.setTargetAtTime(quiet ? 0 : 1, context.currentTime, 0.03);
    },
    hush(quiet: boolean) {
      if (context && context.state !== "closed") (quiet ? context.suspend() : context.resume()).catch(() => {}); // closed in the meantime
    },
    close() {
      if (context) void context.close();
      context = undefined;
      steady = [];
    },
  };
}
