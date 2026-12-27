// The car's stereo. Three songs, written out as notes and played by the browser's own synthesizer, and any songs from
// your own device. Those are only played: they never leave it.
const RATE = 32000;

type Tune = {
  title: string;
  artist: string;
  bpm: number;
  chords: number[][]; // one a bar, as MIDI notes; the first is the root
  melody: (number | null)[]; // eighths, over four bars
  arp: number[]; // which note of the chord, sixteenth by sixteenth
  drums: "four" | "half";
  lead: OscillatorType;
  bright: number; // how far the filters open, in Hz
};
const _ = null;
const TUNES: Tune[] = [
  {
    title: "Night Drive",
    artist: "Flat Six",
    bpm: 104,
    chords: [[45, 57, 60, 64], [41, 57, 60, 65], [48, 55, 60, 64], [43, 55, 59, 62]],
    melody: [76, _, 76, 79, _, 76, 74, 72, 77, _, 76, 74, _, 72, 69, _, 72, _, 74, 76, _, 79, 76, _, 74, _, 71, 74, _, 71, 67, _],
    arp: [0, 1, 2, 3, 2, 1, 2, 3],
    drums: "four",
    lead: "sawtooth",
    bright: 2400,
  },
  {
    title: "Nine Thousand",
    artist: "Redline",
    bpm: 126,
    chords: [[40, 55, 59, 64], [40, 55, 59, 64], [48, 55, 60, 64], [38, 57, 62, 66]],
    melody: [71, _, _, 71, _, 74, _, 71, 76, _, _, 74, _, 71, _, 67, 72, _, _, 72, _, 76, _, 72, 74, _, _, 78, _, 76, 74, _],
    arp: [3, 1, 2, 3, 1, 2, 3, 2],
    drums: "four",
    lead: "square",
    bright: 3400,
  },
  {
    title: "Rain on the Glass",
    artist: "Zuffenhausen",
    bpm: 78,
    chords: [[41, 60, 64, 69], [40, 59, 62, 67], [38, 57, 60, 65], [43, 59, 65, 69]],
    melody: [72, _, _, 76, _, _, 74, _, 71, _, _, 67, _, _, _, _, 69, _, _, 72, _, _, 77, _, 74, _, _, 71, _, _, _, _],
    arp: [1, 2, 3, 2, 1, 3, 2, 3],
    drums: "half",
    lead: "triangle",
    bright: 1300,
  },
];

const BARS = 32,
  TAIL = 3; // seconds in which the last echo of a bar dies away
// Bar by bar, all at the same time, laid over each other: a synthesizer that is given the whole song at once takes half a minute.
async function perform(tune: Tune) {
  const long = (60 / tune.bpm) * 4;
  const song = [0, 1].map(() => new Float32Array(Math.ceil(RATE * (long * BARS + TAIL))));
  const done = new Map<string, Promise<AudioBuffer>>();
  const bars = Array.from({ length: BARS }, (_, i) => {
    // It builds up, lets go before the last eight bars, and comes back.
    const rest = i >= 20 && i < 24;
    const parts = { bass: i >= 4 && !rest, drums: i >= 8 && !rest, melody: (i >= 12 && i < 20) || i >= 24 };
    const key = JSON.stringify([i % 4, parts]);
    const bar = done.get(key) ?? performBar(tune, i % 4, parts);
    done.set(key, bar);
    return bar;
  });
  (await Promise.all(bars)).forEach((bar, i) => {
    const from = Math.round(i * long * RATE);
    song.forEach((side, k) => {
      const more = bar.getChannelData(k);
      for (let j = 0; j < more.length && from + j < side.length; j++) side[from + j] += more[j];
    });
  });
  return wav(song);
}

function performBar(tune: Tune, i: number, { bass, drums, melody }: { bass: boolean; drums: boolean; melody: boolean }) {
  const beat = 60 / tune.bpm,
    bar = beat * 4;
  const context = new OfflineAudioContext(2, Math.ceil(RATE * (bar + TAIL)), RATE);
  const out = context.createGain();
  out.gain.value = 0.95;
  out.connect(context.destination);
  // An echo from left to right, for all that is not a drum or the bass.
  const echo = context.createGain();
  [-0.7, 0.7].forEach((side, i) => {
    const delay = context.createDelay(2),
      back = context.createGain(),
      pan = context.createStereoPanner();
    delay.delayTime.value = beat * (i ? 0.5 : 0.75);
    back.gain.value = 0.34;
    pan.pan.value = side;
    echo.connect(delay).connect(back).connect(delay);
    back.connect(pan).connect(out);
  });
  const noise = context.createBuffer(1, RATE, RATE);
  noise.getChannelData(0).forEach((_, i, all) => (all[i] = Math.random() * 2 - 1));

  const fade = (at: number, long: number, loud: number, attack: number) => {
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(loud, at + attack);
    gain.gain.setValueAtTime(loud, at + Math.max(attack, long * 0.5));
    gain.gain.linearRampToValueAtTime(0, at + long);
    return gain;
  };
  const tone = (type: OscillatorType, note: number, at: number, long: number, loud: number, bright: number, wet = false, attack = 0.008) => {
    const soft = context.createBiquadFilter(),
      gain = fade(at, long, loud, attack);
    soft.frequency.setValueAtTime(bright, at);
    soft.frequency.exponentialRampToValueAtTime(bright * 0.45, at + long);
    // Two, a little out of tune: wider than one.
    for (const detune of [-6, 6]) {
      const source = context.createOscillator();
      source.type = type;
      source.frequency.value = 440 * 2 ** ((note - 69) / 12);
      source.detune.value = detune;
      source.connect(soft);
      source.start(at);
      source.stop(at + long);
    }
    soft.connect(gain).connect(out);
    if (wet) gain.connect(echo);
  };
  const hit = (pitch: number, at: number, long: number, loud: number) => {
    const source = context.createBufferSource(),
      band = context.createBiquadFilter(),
      gain = context.createGain();
    source.buffer = noise;
    band.type = "bandpass";
    band.frequency.value = pitch;
    gain.gain.setValueAtTime(loud, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + long);
    source.connect(band).connect(gain).connect(out);
    source.start(at, 0, long);
  };
  const kick = (at: number) => {
    const source = context.createOscillator(),
      gain = context.createGain();
    source.frequency.setValueAtTime(150, at);
    source.frequency.exponentialRampToValueAtTime(45, at + 0.11);
    gain.gain.setValueAtTime(0.95, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.32);
    source.connect(gain).connect(out);
    source.start(at);
    source.stop(at + 0.33);
  };

  const [root, ...chord] = tune.chords[i];
  for (const note of chord) tone("sawtooth", note, 0, bar * 1.02, 0.045, tune.bright * 0.5, true, 0.25);
  for (let k = 0; k < 16; k++) {
    const pick = tune.arp[k % 8];
    if (tune.drums === "four" || k % 2 === 0) tone("triangle", [root + 24, ...chord.map((n) => n + 12)][pick], (k * beat) / 4, beat * 0.3, 0.1, tune.bright * 1.4, true);
  }
  if (bass)
    for (let k = 0; k < 8; k++) {
      if (tune.drums === "half" && k % 4 !== 0 && k !== 3) continue;
      tone(tune.drums === "half" ? "triangle" : "sawtooth", root - (root > 43 ? 12 : 0) + (k % 8 === 7 ? 12 : 0), (k * beat) / 2, beat * (tune.drums === "half" ? 0.9 : 0.42), 0.26, 420);
    }
  if (drums)
    for (let k = 0; k < 8; k++) {
      const now = (k * beat) / 2;
      if (tune.drums === "four" ? k % 2 === 0 : k === 0 || k === 5) kick(now);
      if (tune.drums === "four" ? k % 4 === 2 : k === 4) hit(1900, now, 0.17, 0.75);
      hit(8200, now, k % 2 ? 0.07 : 0.035, 0.3);
    }
  if (melody)
    for (let k = 0; k < 8; k++) {
      const note = tune.melody[i * 8 + k];
      if (note) tone(tune.lead, note, (k * beat) / 2, beat * 0.95, tune.lead === "triangle" ? 0.2 : 0.085, tune.bright, true, 0.02);
    }
  return context.startRendering();
}

// As a file that an <audio> element can play and wind through.
function wav([left, right]: Float32Array[]) {
  const bytes = new DataView(new ArrayBuffer(44 + left.length * 4));
  const word = (at: number, text: string) => [...text].forEach((letter, i) => bytes.setUint8(at + i, letter.charCodeAt(0)));
  word(0, "RIFF");
  bytes.setUint32(4, 36 + left.length * 4, true);
  word(8, "WAVEfmt ");
  bytes.setUint32(16, 16, true);
  bytes.setUint16(20, 1, true);
  bytes.setUint16(22, 2, true);
  bytes.setUint32(24, RATE, true);
  bytes.setUint32(28, RATE * 4, true);
  bytes.setUint16(32, 4, true);
  bytes.setUint16(34, 16, true);
  word(36, "data");
  bytes.setUint32(40, left.length * 4, true);
  for (let i = 0; i < left.length; i++) {
    bytes.setInt16(44 + i * 4, Math.tanh(left[i]) * 32767, true);
    bytes.setInt16(46 + i * 4, Math.tanh(right[i]) * 32767, true);
  }
  return URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
}

type Song = { title: string; artist: string; url?: string; tune?: Tune };
export function makeMusic(changed: () => void) {
  const player = new Audio();
  const songs: Song[] = TUNES.map((tune) => ({ title: tune.title, artist: tune.artist, tune }));
  let now = 0,
    wanted = false, // it should be playing: a song that is still being written starts as soon as it is there
    trouble = "",
    closed = false;

  async function play() {
    const song = songs[now];
    wanted = true;
    trouble = "";
    changed();
    try {
      if (!song.url) {
        const url = await perform(song.tune!);
        if (closed) return URL.revokeObjectURL(url);
        song.url ??= url;
      }
      if (!wanted || song !== songs[now]) return;
      if (player.src !== song.url) player.src = song.url;
      await player.play();
    } catch (error) {
      // A new song or a pause interrupts the one before it: nothing is wrong then.
      if (closed || song !== songs[now] || (error as Error).name === "AbortError") return;
      console.warn("The song could not be played:", error);
      wanted = false;
      trouble = "This song cannot be played";
    }
    changed();
  }
  function pause() {
    wanted = false;
    player.pause();
    changed();
  }
  function skip(by: number) {
    // Like any player: back goes to the beginning first.
    if (by < 0 && player.currentTime > 3) {
      player.currentTime = 0;
      return changed();
    }
    now = (now + by + songs.length) % songs.length;
    player.pause();
    if (wanted) void play();
    else {
      player.removeAttribute("src");
      changed();
    }
  }
  player.addEventListener("ended", () => skip(1));
  // A song may get ready while the game is paused.
  let held = false;
  player.addEventListener("play", () => held && player.pause());

  return {
    toggle: () => (wanted ? pause() : void play()),
    skip,
    // Songs from this device, picked by the user.
    add() {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "audio/*";
      input.multiple = true;
      input.onchange = () => {
        const files = [...(input.files ?? [])];
        if (closed || !files.length) return;
        player.pause();
        now = songs.length;
        songs.push(...files.map((file) => ({ title: file.name.replace(/\.[^.]+$/, ""), artist: "From this device", url: URL.createObjectURL(file) })));
        void play();
      };
      input.click();
    },
    read: () => ({
      title: songs[now].title,
      artist: trouble || songs[now].artist,
      number: now + 1,
      of: songs.length,
      playing: wanted,
      at: player.src ? player.currentTime : 0,
      long: Number.isFinite(player.duration) ? player.duration : 0,
    }),
    volume(loud: number) {
      player.volume = loud;
    },
    // While the game is paused. The song goes on where it was.
    hold(on: boolean) {
      held = on;
      if (on) player.pause();
      else if (wanted && player.src) player.play().catch(pause);
    },
    mute(quiet: boolean) {
      player.muted = quiet;
    },
    close() {
      closed = true;
      wanted = false;
      player.pause();
      player.removeAttribute("src");
      for (const { url } of songs) if (url) URL.revokeObjectURL(url);
    },
  };
}
export type Playing = ReturnType<ReturnType<typeof makeMusic>["read"]>;
