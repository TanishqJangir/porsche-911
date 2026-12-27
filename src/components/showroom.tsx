"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { News, Pedal, Scene } from "@/scene/scene";
import { REDLINE } from "@/scene/drive";
import { PAINTS } from "@/scene/paints";

const PEDALS: { pedal: Pedal; name: string; sign: string }[] = [
  { pedal: "left", name: "Steer left", sign: "Left" },
  { pedal: "right", name: "Steer right", sign: "Right" },
  { pedal: "back", name: "Brake, then reverse", sign: "Brake / R" },
  { pedal: "gas", name: "Accelerate", sign: "Go" },
];

const ring = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

function Button({ children, main, ...rest }: { children: ReactNode; main?: boolean } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={`pointer-events-auto cursor-pointer rounded-full text-sm font-medium transition-[background-color,scale] active:scale-[0.97] disabled:cursor-default disabled:opacity-50 ${ring} ${main ? "bg-white px-7 py-3 text-black [text-shadow:none] hover:bg-white/85" : "bg-black/45 px-5 py-3 text-white hover:bg-black/70"}`}
      {...rest}
    >
      {children}
    </button>
  );
}

function Gear({ wide, ...props }: { wide?: boolean } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={`pointer-events-auto h-11 ${wide ? "px-4" : "w-11"} cursor-pointer rounded-xl bg-black/45 text-sm font-semibold transition-[background-color,scale] hover:bg-black/70 active:scale-95 aria-pressed:bg-white aria-pressed:text-black aria-pressed:[text-shadow:none] ${ring}`}
      {...props}
    />
  );
}

// The steering sensitivity stays for the next visit. Some browsers block the storage: then it does not.
const SAVED = "steering";
function recall() {
  try {
    return localStorage.getItem(SAVED);
  } catch {
    return null;
  }
}
function remember(percent: number) {
  try {
    localStorage.setItem(SAVED, String(percent));
  } catch {}
}

// The whole page: the car, and the few words and buttons around it.
export function Showroom() {
  const sceneRef = useRef<HTMLDivElement>(null);
  const switchesRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const settingsRef = useRef<HTMLDialogElement>(null);
  const carRef = useRef<Scene | null>(null);
  const [loaded, setLoaded] = useState(0); // from 0 to 1, or -1 when it failed
  const [news, setNews] = useState<News>({ on: false, seat: false, driving: false, speed: 0, rpm: 0, gear: "P", lever: "P", manual: false, say: "", lamps: true, turn: 0, hazard: false, playing: false, song: "", near: false, place: "" });
  const [wheel, setWheel] = useState(false); // the driving controls are out
  const [big, setBig] = useState(false); // the map shows the whole island
  const [muted, setMuted] = useState(false);
  const [paint, setPaint] = useState(0);
  const [sense, setSense] = useState(100); // steering sensitivity, in percent

  useEffect(() => {
    let gone = false;
    // three.js is only fetched once the page is up.
    import("@/scene/scene")
      .then(({ mountCar }) => {
        if (gone) return;
        carRef.current = mountCar(sceneRef.current!, switchesRef.current!, mapRef.current!, {
          loading: setLoaded,
          news(next) {
            setNews((old) => ((Object.keys(next) as (keyof News)[]).every((key) => old[key] === next[key]) ? old : next));
            if (next.driving || next.say || next.lever !== "P") setWheel(true);
          },
        });
        steer(Number(recall()) || 100);
      })
      .catch((error) => {
        console.warn("The scene could not start:", error);
        if (!gone) setLoaded(-1);
      });
    return () => {
      gone = true;
      carRef.current?.leave();
      carRef.current = null;
    };
  }, []);

  function steer(percent: number) {
    const to = Math.max(40, Math.min(200, percent));
    setSense(to);
    // Above 100% it grows faster than the number: 200% steers four times as sharply, or it would hardly be felt.
    carRef.current?.steering(to > 100 ? (to / 100) ** 2 : to / 100);
  }

  function press(pedal: Pedal, down: boolean) {
    carRef.current?.press(pedal, down);
  }

  const ready = loaded === 1;
  const idle = ready && !wheel;

  return (
    <>
      <main className="relative isolate h-dvh w-full cursor-grab touch-none overflow-hidden bg-[#07090d] text-white select-none active:cursor-grabbing">
        <div ref={sceneRef} aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10" />
        {/* The scene puts a real button over each door and switch of the car, for clicks, keys and screen readers. */}
        <div ref={switchesRef} className="pointer-events-none absolute inset-0 -z-10" />

        <div className="pointer-events-none flex h-full flex-col justify-between p-5 [text-shadow:0_1px_10px_rgb(0_0_0/0.55)] sm:p-8">
          <header className="flex items-center gap-4">
            <span className="text-lg font-semibold tracking-tight">911 GT3 RS</span>
            <Button
              aria-pressed={muted}
              onClick={() => {
                carRef.current?.mute(!muted);
                setMuted(!muted);
              }}
            >
              {muted ? "Sound off" : "Sound on"}
            </Button>
            {ready && (
              <button
                type="button"
                aria-label="Settings"
                title="Settings"
                onClick={() => {
                  carRef.current?.pause(true);
                  settingsRef.current?.showModal();
                }}
                className={`pointer-events-auto -ml-2 grid size-11 cursor-pointer place-items-center rounded-full bg-black/45 transition-[background-color,scale] hover:bg-black/70 active:scale-95 ${ring}`}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor">
                  <circle cx="12" cy="12" r="5.5" strokeWidth="3" />
                  <circle cx="12" cy="12" r="8.8" strokeWidth="3.4" strokeDasharray="3.6 3.31" />
                </svg>
              </button>
            )}
          </header>

          {ready && (
            <div className="absolute top-20 left-5 flex flex-col items-start gap-1 sm:top-8 sm:right-8 sm:left-auto sm:items-end">
              <div role="group" aria-label="Lights" className="flex gap-1">
                <Gear aria-label="Left turn signal" title="Left turn signal (Z)" aria-pressed={news.turn === 1} onClick={() => carRef.current?.flip("left")}>
                  ←
                </Gear>
                <Gear wide title="Headlights (L)" aria-pressed={news.lamps} onClick={() => carRef.current?.flip("lamps")}>
                  Headlights
                </Gear>
                <Gear wide title="Hazard lights" aria-pressed={news.hazard} onClick={() => carRef.current?.flip("hazard")}>
                  Hazard
                </Gear>
                <Gear aria-label="Right turn signal" title="Right turn signal (X)" aria-pressed={news.turn === -1} onClick={() => carRef.current?.flip("right")}>
                  →
                </Gear>
              </div>
              <div role="group" aria-label="Music" className="flex items-center gap-1">
                {news.playing && <span className="mr-2 max-w-40 truncate text-sm text-white/85">{news.song}</span>}
                <Gear wide title="Music (B)" aria-pressed={news.playing} onClick={() => carRef.current?.music.toggle()}>
                  Music
                </Gear>
                <Gear wide title="Next song (N)" onClick={() => carRef.current?.music.skip(1)}>
                  Next
                </Gear>
              </div>
            </div>
          )}

          {/* Always there, so that the scene has something to draw on. */}
          <button
            type="button"
            aria-label={big ? "Close the map" : "Open the map of the island"}
            aria-expanded={big}
            onClick={() => setBig(!big)}
            className={`pointer-events-auto absolute cursor-pointer overflow-hidden rounded-3xl ring-1 ring-white/25 ${ring} ${wheel && ready ? "" : "hidden"} ${big ? "top-1/2 left-1/2 z-10 size-[min(88vw,84dvh)] -translate-1/2" : "top-46 right-5 size-30 sm:top-36 sm:right-8 sm:size-48"}`}
          >
            <canvas ref={mapRef} className="block size-full" />
            <span className="absolute inset-x-0 bottom-0 bg-black/55 py-1 text-xs font-medium">{news.place}</span>
          </button>

          {loaded < 1 && (
            <div role="status" className="flex flex-col items-start gap-3">
              {loaded < 0 ? (
                <>
                  <p className="max-w-xs">The car could not be loaded. Check your connection, or try a browser with WebGL 2.</p>
                  <Button main onClick={() => location.reload()}>
                    Try again
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-sm text-white/85">Bringing the car round</p>
                  <div className="h-1 w-48 overflow-hidden rounded-full bg-white/15">
                    <div className="h-full origin-left bg-white transition-transform duration-300" style={{ transform: `scaleX(${loaded})` }} />
                  </div>
                </>
              )}
            </div>
          )}

          {idle && (
            <div className="flex flex-col items-start gap-5">
              {!news.seat && (
                <>
                  <div>
                    <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Get in and drive</h1>
                    <p className="mt-2 max-w-sm text-sm leading-relaxed text-white/85">Drag to look around, open the doors, the bonnet and the engine lid, and sit down behind the wheel.</p>
                  </div>
                  <fieldset className="flex items-center gap-1">
                    <legend className="sr-only">Paint</legend>
                    {PAINTS.map(({ name, dot }, i) => (
                      <label key={name} title={name} className="pointer-events-auto grid size-10 cursor-pointer place-items-center rounded-full has-focus-visible:outline-2 has-focus-visible:outline-white">
                        <input
                          type="radio"
                          name="paint"
                          aria-label={name}
                          checked={paint === i}
                          onChange={() => {
                            carRef.current?.paint(i);
                            setPaint(i);
                          }}
                          className="peer sr-only"
                        />
                        <span className="size-6 rounded-full ring-1 ring-white/35 transition-shadow peer-checked:ring-2 peer-checked:ring-white peer-checked:ring-offset-3 peer-checked:ring-offset-[#0c0f13]" style={{ backgroundColor: dot }} />
                      </label>
                    ))}
                    <span className="ml-2 text-sm text-white/85">{PAINTS[paint].name}</span>
                  </fieldset>
                </>
              )}
              <div className="flex gap-2">
                <Button
                  main
                  onClick={() => {
                    carRef.current?.choose("D");
                    setWheel(true);
                  }}
                >
                  Drive
                </Button>
                <Button onClick={() => carRef.current?.sit(!news.seat)}>{news.seat ? "Step out" : "Sit inside"}</Button>
              </div>
              {!news.seat && (
                <p className="text-xs text-white/70">
                  Car model by{" "}
                  <a href="https://sketchfab.com/musiss" className={`pointer-events-auto underline underline-offset-2 ${ring}`}>
                    musiss
                  </a>
                  , CC Attribution. A fan project, not made or endorsed by Porsche AG.
                </p>
              )}
            </div>
          )}

          {ready && wheel && (
            <div className="flex flex-col items-start gap-4">
              <p className="flex items-baseline gap-2 tabular-nums">
                <span className="text-6xl leading-none font-semibold tracking-tight">{news.speed}</span>
                <span className="text-sm text-white/85">km/h, gear {news.gear}</span>
              </p>
              <div aria-hidden="true" className="h-1 w-56 overflow-hidden rounded-full bg-white/15">
                <div className={`h-full origin-left transition-transform duration-100 ${news.rpm > 8400 ? "bg-red-500" : "bg-white"}`} style={{ transform: `scaleX(${news.rpm / REDLINE})` }} />
              </div>
              <div role="group" aria-label="Gearbox" className="flex flex-wrap items-center gap-1">
                {(["P", "D"] as const).map((lever) => (
                  <Gear key={lever} aria-label={lever === "P" ? "Park" : "Drive"} aria-pressed={news.lever === lever && !news.manual} onClick={() => carRef.current?.choose(lever)}>
                    {lever}
                  </Gear>
                ))}
                <Gear aria-label="Manual" aria-pressed={news.manual} onClick={() => carRef.current?.hand(!news.manual)}>
                  M
                </Gear>
                <span className="w-2" />
                <Gear aria-label="Gear down" onClick={() => carRef.current?.pull(-1)}>
                  −
                </Gear>
                <Gear aria-label="Gear up" onClick={() => carRef.current?.pull(1)}>
                  +
                </Gear>
              </div>
              <p role="status" className="min-h-5 text-sm font-medium text-amber-300">
                {news.say || (news.on && news.lever === "P" ? "Press D to drive" : "")}
              </p>
              <p className="max-w-md text-sm leading-relaxed text-white/85 pointer-coarse:hidden">
                P is park, D is drive, M is manual, V changes the view. W to go, A and D to steer, F gear up, C gear down. S brakes; keep it held at 0 to reverse. Space while steering drifts: keep steering with W held to stay in it. The island is all yours: turn round, leave the road, go anywhere. L is headlights, Z and X the turn signals, B music.
              </p>
              <div className="hidden w-full justify-between gap-2 pointer-coarse:flex">
                {[PEDALS.slice(0, 2), PEDALS.slice(2)].map((pair) => (
                  <div key={pair[0].pedal} className="flex gap-2">
                    {pair.map(({ pedal, name, sign }) => (
                      <button
                        key={pedal}
                        type="button"
                        aria-label={name}
                        onPointerDown={(event) => {
                          event.currentTarget.setPointerCapture(event.pointerId);
                          press(pedal, true);
                        }}
                        onPointerUp={() => press(pedal, false)}
                        onLostPointerCapture={() => press(pedal, false)}
                        onContextMenu={(event) => event.preventDefault()}
                        className={`pointer-events-auto h-16 w-19 touch-none rounded-2xl text-sm font-medium transition-[background-color,scale] active:scale-95 ${ring} ${pedal === "gas" ? "bg-white text-black" : "bg-black/50"}`}
                      >
                        {sign}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <Button onClick={() => carRef.current?.sit(!news.seat)}>{news.seat ? "View from outside" : "View from the seat"}</Button>
                <Button
                  onClick={() => {
                    carRef.current?.home();
                    setWheel(false);
                    setBig(false);
                  }}
                >
                  Park the car
                </Button>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Outside of main: the scene takes hold of every drag in there. */}
      <dialog
        ref={settingsRef}
        aria-labelledby="settings"
        onClose={() => carRef.current?.pause(false)}
        onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()}
        className="m-auto w-[min(26rem,calc(100vw-2.5rem))] rounded-3xl bg-[#14171d] text-white ring-1 ring-white/15 backdrop:bg-black/60"
      >
        <div className="flex flex-col gap-7 p-7">
          <div>
            <h2 id="settings" className="text-2xl font-semibold tracking-tight">
              Settings
            </h2>
            <p className="mt-1 text-sm text-white/70">The game is paused.</p>
          </div>
          <label className="flex flex-col gap-3 text-sm font-medium">
            <span className="flex justify-between">
              Steering sensitivity <output className="tabular-nums">{sense}%</output>
            </span>
            <input
              type="range"
              min={40}
              max={200}
              step={10}
              value={sense}
              aria-valuetext={`${sense}%`}
              onChange={(event) => {
                const to = event.target.valueAsNumber;
                steer(to);
                remember(to);
              }}
              className={`h-6 w-full cursor-pointer accent-red-600 ${ring}`}
            />
            <span aria-hidden="true" className="flex justify-between text-xs font-normal text-white/70">
              <span>Gentle</span>
              <span>Sharp</span>
            </span>
          </label>
          <form method="dialog" className="flex items-center justify-between">
            <Button
                onClick={() => {
                  steer(100);
                  remember(100);
                }}
              >
                Reset
              </Button>
            <Button main type="submit">
              Continue
            </Button>
          </form>
        </div>
      </dialog>
    </>
  );
}
