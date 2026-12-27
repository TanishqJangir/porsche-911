import * as THREE from "three";
import { CITY, LAMP_EVERY, PLAZAS, SUN } from "./map";

// Shared by every shader: one object, so a change reaches them all.
export const makeUniforms = () => ({
  uTime: { value: 0 },
  uRing: { value: 0 }, // where the ring of light is, on z
  uRingPower: { value: 0 },
  uLamps: { value: 0 }, // the car's own lights
  uRes: { value: new THREE.Vector2(1, 1) },
  uMirror: { value: null as THREE.Texture | null },
  uMirrorView: { value: new THREE.Matrix4() },
  uHeading: { value: 0 }, // which way the car points on the island
  uDrive: { value: 0 }, // from standing (0) to driving (1)
  uBrake: { value: 0 },
});
export type Uniforms = ReturnType<typeof makeUniforms>;

const n = (x: number) => x.toFixed(4); // a number as GLSL wants it
const NOISE = `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f *= f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
`;

// The sunset around the car, by direction. haze is the plain sky, which things far away fade into; dusk has the clouds,
// the hills across the water and the sun as well.
const DUSK = `${NOISE}
uniform float uHeading, uDrive;
const vec3 SUN = vec3(${n(Math.sin(SUN.a) * Math.cos(SUN.up))}, ${n(Math.sin(SUN.up))}, ${n(Math.cos(SUN.a) * Math.cos(SUN.up))});
// From the car to the island, and back.
vec3 abroad(vec3 d) { float c = cos(uHeading), s = sin(uHeading); return vec3(d.x * c + d.z * s, d.y, d.z * c - d.x * s); }
vec3 aboard(vec3 d) { float c = cos(uHeading), s = sin(uHeading); return vec3(d.x * c - d.z * s, d.y, d.z * c + d.x * s); }
float sunward(vec3 w) { return .5 + .5 * dot(normalize(w.xz + 1e-5), normalize(SUN.xz)); }
vec3 air(vec3 w) {
  float up = max(w.y, 0.), a = sunward(w), hot = a * a * a;
  vec3 c = mix(mix(vec3(.24, .19, .33), vec3(1.05, .42, .16), hot), mix(vec3(.13, .16, .34), vec3(.5, .25, .32), hot), smoothstep(0., .26, up));
  c = mix(c, vec3(.035, .065, .18), smoothstep(.12, .85, up));
  return c * .62 + vec3(.9, .36, .1) * exp(-distance(w, SUN) * 5.) * .42;
}
vec3 haze(vec3 d) { return air(abroad(d)); }
vec3 dusk(vec3 d) {
  vec3 w = abroad(d), c = air(w);
  float a = sunward(w), up = w.y;
  float disc = distance(w, SUN);
  c += vec3(5., 2.3, .8) * smoothstep(.04, .034, disc);
  // Long clouds, lit from below.
  vec2 q = w.xz / (max(up, 0.) + .1);
  float cloud = noise(q * vec2(.5, 1.3) + 4.) * .55 + noise(q * vec2(1.3, 3.4)) * .3 + noise(q * vec2(3.1, 8.)) * .15;
  float thick = smoothstep(.5, .78, cloud) * smoothstep(.015, .12, up);
  c = mix(c, mix(vec3(.2, .15, .27), vec3(.95, .31, .17), a * a) * (.95 - .5 * smoothstep(.6, .85, cloud)), thick * .75);
  // Hills across the water, except where the sun goes down.
  float round = atan(w.x, w.z);
  vec2 ring = vec2(cos(round), sin(round));
  float open = 1. - smoothstep(.93, .985, a);
  float far = (noise(ring * 6. + 3.) * .075 + noise(ring * 17.) * .02 + noise(ring * 60.) * .004) * open - .004;
  float near = (noise(ring * 4. + 9.) * .05 + noise(ring * 23.) * .012) * open - .012;
  c = mix(c, air(vec3(w.x, .02, w.z)) * .72 + vec3(.0, .004, .03), smoothstep(.0015, -.0015, up - far));
  c = mix(c, air(vec3(w.x, .02, w.z)) * .45 + vec3(.0, .004, .03), smoothstep(.0015, -.0015, up - near));
  return c;
}
`;

export const PLACE = `
varying vec3 vPlace;
void main() {
  vPlace = (modelMatrix * vec4(position, 1.)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.);
}`;

export const SKY = `${DUSK}
varying vec3 vPlace;
void main() { gl_FragColor = vec4(dusk(normalize(vPlace - cameraPosition)), 1.); }`;

// The light of the car's own lamps on whatever is ahead of or behind it. p is in metres from the car.
const LAMPS = `
uniform float uLamps, uBrake;
vec3 carLight(vec3 p) {
  float behind = -2.55 - p.z, ahead = p.z - 1.9;
  vec3 light = vec3(4.2, .1, .06) * (uLamps + uBrake * 1.6) * exp(-p.x * p.x * .5) * exp(-max(behind, 0.) * 1.1) * smoothstep(-.35, .35, behind);
  float beam = exp(-pow((abs(p.x) - .62 - ahead * .05) / (.4 + max(ahead, 0.) * .24), 2.));
  light += vec3(2.6, 2.8, 3.1) * uLamps * beam * smoothstep(.1, 1.7, ahead) * exp(-max(ahead, 0.) * .24);
  // Far down the road the two beams are one.
  light += vec3(1.5, 1.6, 1.75) * uLamps * uDrive * exp(-pow(p.x / (2.6 + max(ahead, 0.) * .13), 2.)) * smoothstep(2., 9., ahead) * exp(-max(ahead, 0.) * .032);
  return light;
}
vec3 mist(vec3 c, vec3 p) {
  vec3 r = p - cameraPosition;
  float far = length(r);
  return mix(haze(vec3(r.x, .03 * far, r.z) / far), c, exp(-max(0., far - 40.) * .00065));
}
// The last sun and the light of the sky on a face that looks along n.
vec3 daylight(vec3 n) {
  return vec3(.15, .165, .27) * (.65 + .35 * n.y) + vec3(1.3, .54, .21) * max(0., dot(n, aboard(SUN)) + .06);
}
`;

// Everything flat: the island itself, and on top of it the roads, each a ribbon with its own measures in vTrack:
// metres left of its middle, metres along, half its width and its kind (see map.ts).
export const GROUND_PLACE = `
attribute vec4 track;
varying vec3 vPlace;
varying vec2 vMap;
varying vec4 vTrack;
void main() {
  vec4 at = modelMatrix * vec4(position, 1.);
  vPlace = at.xyz;
  vMap = position.xz;
  vTrack = track;
  gl_Position = projectionMatrix * viewMatrix * at;
}`;

const FLAT = `${DUSK}
varying vec3 vPlace;
varying vec2 vMap;
varying vec4 vTrack;
uniform float uRing, uRingPower, uTime;
uniform sampler2D uMirror;
uniform mat4 uMirrorView;
${LAMPS}
// One where |x| < wide, with an edge as soft as a pixel.
float line(float x, float wide) {
  float soft = fwidth(x) + .008;
  return smoothstep(wide + soft, wide - soft, abs(x)) * min(1., wide * 2.4 / soft);
}
vec3 mirrored(vec2 bump, float blur) {
  vec4 at = uMirrorView * vec4(vPlace.x, 0., vPlace.z, 1.);
  return textureLod(uMirror, at.xy / at.w * .5 + .5 + bump, blur).rgb;
}
// The car keeps the sky off the ground below it.
float shade() {
  vec2 q = vec2(vPlace.x, vPlace.z + .3);
  float gap = length(max(abs(q) - vec2(.78, 2.05), 0.));
  return 1. - .97 * exp(-gap * gap * 9.) * (1. - .25 * smoothstep(0., .8, gap));
}
vec3 lit(float open) {
  vec3 light = vec3(.95, .8, .95) * open + carLight(vPlace) * open;
  return light + vec3(1.1, 1.15, 1.25) * uRingPower * exp(-pow((vPlace.z - uRing) * 1.25, 2.)) * exp(-max(0., abs(vPlace.x) - 1.) * .9) * open * (1. - uDrive);
}
`;

export const ROAD = `${FLAT}
void main() {
  vec2 g = vTrack.xy, m = vMap;
  float kind = vTrack.w, wide = vTrack.z, side = abs(g.x) - wide;
  bool city = kind > 4.5, bare = kind > 3.5 && !city, strip = kind > 2.5 && !bare && !city, race = kind > 1.5 && kind < 2.5, country = kind > .5 && kind < 1.5;
  float t = distance(vPlace, cameraPosition), sharp = smoothstep(26., 5., t);
  if (country && side > -.3 + .5 * noise(m * 2.)) discard;
  float grain = mix(.5, noise(m * 95.) * .55 + noise(m.yx * 41.) * .45, sharp * (1. - .7 * uDrive));
  float worn = .6 + .4 * smoothstep(.3, .6, noise(m * 3.));
  // It has rained: the hollows are still wet.
  float hollow = noise(m * .55 + 7.) * .6 + noise(m * 1.7) * .28 + noise(m * 6.) * .12;
  float wet = mix(.35, smoothstep(.5, .68, hollow), smoothstep(60., 15., t));
  vec3 stone = vec3(.046, .047, .053) * (.55 + .9 * grain) * mix(1., .5, wet) * (.85 + .3 * noise(m * .08));
  // Paint.
  float paint = 0.;
  float zebra = abs(mod(g.y + 50., 100.) - 50.); // from the middle of the nearest crossing
  if (strip) {
    paint = line(g.x, .45) * line(mod(g.y, 50.) - 15., 15.);
    paint = max(paint, line(side + 1.2, .45));
    paint = max(paint, line(mod(abs(g.x), 3.) - 1.5, .9) * step(abs(g.x), 17.) * (line(g.y - 26., 14.) + line(g.y - 984., 14.)));
  } else if (race) {
    paint = line(side + 1.15, .06);
    float along = g.y - 160., cell = mod(floor(g.x / .8) + floor(along / .8), 2.);
    paint = max(paint, line(along - .8, .8) * step(side, -1.2) * cell);
  } else if (city) {
    paint = line(g.x, .07) * line(mod(g.y, 8.) - 4., 1.6) * step(18., zebra);
    paint = max(paint, line(zebra - 13.6, 1.4) * line(mod(g.x + .55, 1.1) - .55, .28) * step(side, -.5));
  } else if (!bare) {
    paint = line(abs(g.x) - (country ? 0. : .16), .06) * (country ? line(mod(g.y, 12.) - 6., 2.) : 1.);
    if (!country) paint = max(paint, line(abs(g.x) - wide * .5, .06) * line(mod(g.y, 12.) - 6., 2.));
    paint = max(paint, line(side + .5, .07));
  }
  vec3 colour = mix(stone, vec3(.42, .42, .43) * worn, paint * .85);
  // Red and white along the race track.
  if (race && side > -.95) colour = mix(vec3(.4), vec3(.42, .012, .014), step(.5, fract(g.y / 3.2))) * worn;
  if ((city || kind < .5) && side > -.22) colour = vec3(.15, .145, .15); // the kerb
  float open = shade();
  vec3 light = lit(open);
  if (kind < .5 || city) {
    float post = floor(g.y / ${n(LAMP_EVERY)} + .5), hand = mod(post, 2.) * 2. - 1.;
    vec2 pool = vec2(g.x - hand * (wide - 1.2), g.y - post * ${n(LAMP_EVERY)});
    light += vec3(3.2, 1.9, .95) * exp(-dot(pool, pool) * .018) * open;
  }
  vec3 r = normalize(vPlace - cameraPosition);
  vec2 bump = (vec2(noise(m * 34.), noise(m.yx * 34. + 9.)) - .5) * mix(.05, .004, wet) * sharp + (vec2(noise(m * 5.), noise(m.yx * 5. + 4.)) - .5) * .008;
  vec3 seen = mix(mirrored(bump * vec2(.5, 1.2), 4.4), mirrored(bump * vec2(.5, 1.2), .9), wet * .85);
  float shine = (.03 + .97 * pow(1. - max(0., -r.y), 5.)) * mix(.45, 1., wet) * (1. - .5 * paint);
  gl_FragColor = vec4(mist(colour * light + min(seen, vec3(1.6)) * shine * mix(open, 1., .5), vPlace), 1.);
}`;

export const ISLAND = `${FLAT}
float shore(float a) { return 1600. + 140. * sin(2. * a + .5) + 90. * sin(3. * a + 2.) + 35. * sin(5. * a + 1.); }
void main() {
  vec2 m = vMap;
  float t = distance(vPlace, cameraPosition), sharp = smoothstep(30., 6., t), mid = smoothstep(220., 40., t);
  float land = shore(atan(m.x, m.y)) - length(m);
  vec3 r = normalize(vPlace - cameraPosition);
  float open = shade();
  vec3 c;
  float edge = land + (noise(m * .12) - .5) * 5. + sin(uTime * .5 + noise(m * .02) * 6.) * 1.2;
  if (edge < 0.) {
    // The sea: small waves near by, and only their glitter far away.
    vec2 wave = vec2(noise(m * .9 + uTime * vec2(.5, .3)), noise(m.yx * .9 - uTime * vec2(.4, .55))) - .5;
    wave += .5 * (vec2(noise(m * 3.1 + uTime), noise(m.yx * 3.1 - uTime)) - .5) * mid;
    wave += .7 * (vec2(noise(m * .11 + uTime * .12), noise(m.yx * .11)) - .5);
    vec3 up = normalize(vec3(wave.x * .13, 1., wave.y * .13)), back = reflect(r, up);
    back.y = abs(back.y);
    float shine = .04 + .96 * pow(1. - max(0., dot(-r, up)), 5.);
    vec3 sun = aboard(SUN);
    c = mix(vec3(.012, .045, .065), mix(haze(back), mirrored(wave * vec2(.01, .05), 1.5), .6), shine);
    c += vec3(5., 2.2, .8) * pow(max(0., dot(back, sun)), 260.) * shine * 1.6;
    float foam = smoothstep(-3.4, -.2, edge) * smoothstep(.42, .62, noise(m * 1.4 + uTime * .3) + .25 * smoothstep(-1.5, 0., edge));
    c = mix(c, vec3(.55, .45, .48), foam * .8 * smoothstep(500., 60., t));
  } else {
    float fine = mix(.5, noise(m * 31.) * noise(m * 7.) * 2., sharp), patchy = noise(m * .045) * .6 + noise(m * .21) * .4;
    // Fields, meadows and the floor of the forest.
    vec3 grass = mix(vec3(.036, .05, .02), vec3(.09, .082, .034), smoothstep(.3, .7, patchy));
    vec2 field = floor((m + 30. * noise(m * .01)) / 140.);
    grass = mix(grass, mix(vec3(.13, .105, .035), vec3(.042, .064, .022), hash(field + 2.)), step(.62, hash(field)) * .7);
    float wood = step(400., m.y) * smoothstep(720., 700., m.x) * smoothstep(-500., -470., m.x);
    grass = mix(grass, vec3(.03, .034, .016), wood * .8);
    c = grass * (.6 + .8 * fine);
    float wetSand = smoothstep(5., 0., edge);
    vec3 sand = vec3(.27, .2, .13) * (.8 + .3 * mix(.5, noise(m * 19.), sharp) + .15 * noise(m * 1.3)) * (1. - .55 * wetSand);
    c = mix(sand, c, smoothstep(38., 46., land + 6. * noise(m * .2)));
    // Paving: large slabs downtown and on the plazas.
    vec2 town = abs(m - vec2(${n(CITY.x)}, ${n(CITY.z)})) - vec2(${n(CITY.w + 14)}, ${n(CITY.d + 14)});
    float stones = step(max(town.x, town.y), 0.);
    ${PLAZAS.map(([x, z, r]) => `stones = max(stones, step(distance(m, vec2(${n(x)}, ${n(z)})), ${n(r)}));`).join("\n    ")}
    if (stones > .5) {
      vec2 slab = m / 1.6;
      float gap = max(line(fract(slab.x) - .5, .485) * line(fract(slab.y) - .5, .485), smoothstep(12., 40., t));
      c = vec3(.13, .125, .13) * (.8 + .4 * hash(floor(slab))) * mix(.55, 1., gap) * (.8 + .4 * mix(.5, noise(m * 60.), sharp));
    }
    c *= lit(open);
    float wet = stones * smoothstep(.45, .66, noise(m * .5) * .65 + noise(m * 1.9) * .35) * smoothstep(90., 20., t);
    float shine = (.03 + .97 * pow(1. - max(0., -r.y), 5.)) * mix(.25 * stones, .9, wet);
    vec2 bump = (vec2(noise(m * 20.), noise(m.yx * 20.)) - .5) * .008;
    c += min(mirrored(bump, mix(4., 1., wet)), vec3(1.6)) * shine * mix(open, 1., .5);
  }
  gl_FragColor = vec4(mist(c, vPlace), 1.);
}`;

// Houses. vWall is metres along the wall and up it, or -1 on a roof; vSeed is another number for every house.
export const HOUSE_PLACE = `
attribute vec3 tint, wall;
varying vec3 vPlace, vFace, vTint, vWall;
void main() {
  vec4 at = modelMatrix * vec4(position, 1.);
  vPlace = at.xyz;
  vFace = mat3(modelMatrix) * normal;
  vTint = tint;
  vWall = wall;
  gl_Position = projectionMatrix * viewMatrix * at;
}`;
export const HOUSE = `${DUSK}
varying vec3 vPlace, vFace, vTint, vWall;
${LAMPS}
void main() {
  vec3 n = normalize(vFace), r = normalize(vPlace - cameraPosition);
  float seed = abs(vWall.z), t = distance(vPlace, cameraPosition);
  vec3 c = vTint * (daylight(n) + carLight(vPlace) * .8 * smoothstep(5., .5, vPlace.y));
  if (vWall.x >= 0. && vWall.z > 0.) {
    // Glass between bands of wall. Some offices are still at work.
    vec2 pane = vWall.xy / vec2(2.7, 3.5), at = fract(pane), cell = floor(pane);
    vec2 soft = fwidth(pane) + .01;
    float bars = seed > .5 ? .06 : .2;
    float glass = smoothstep(bars - soft.x, bars + soft.x, at.x) * smoothstep(1. - bars + soft.x, 1. - bars - soft.x, at.x)
      * smoothstep(.16 - soft.y, .16 + soft.y, at.y) * smoothstep(.9 + soft.y, .9 - soft.y, at.y);
    float small = smoothstep(.35, .9, max(soft.x, soft.y)); // too far away to tell the windows apart
    glass = mix(glass, seed > .5 ? .65 : .42, small);
    float busy = hash(cell + seed * 91.), on = mix(step(.68, busy) * (.5 + .9 * hash(cell * 3.1 + seed)), .3, small);
    vec3 warm = mix(vec3(1.15, .5, .15), vec3(.62, .7, .95), step(.86, hash(cell + 7.)));
    // Brightest under the ceiling, with something standing at the window here and there.
    warm *= mix((.45 + .75 * at.y) * (.7 + .3 * step(.35, noise(vWall.xy * vec2(1.1, .8) + seed * 50.))), 1., small);
    float edge = pow(1. - max(0., dot(-r, n)), 4.);
    vec3 back = reflect(r, n);
    vec3 inside = haze(vec3(back.x, abs(back.y) + .02, back.z)) * (.3 + .7 * edge) + vec3(.008, .012, .02);
    c = mix(c, inside + warm * on * .85, glass);
    // Shops on the ground floor.
    if (vWall.y < 4.2) {
      float shop = floor(vWall.x / 9.), sign_ = line_(vWall.y - 3.7, .28) * step(.12, fract(vWall.x / 9.)) * step(.35, hash(vec2(shop, seed)));
      vec3 hue = .5 + .5 * cos(6.283 * (hash(vec2(shop, seed + 3.)) + vec3(0., .33, .67)));
      float window = step(.06, fract(vWall.x / 4.5)) * step(.4, vWall.y) * step(vWall.y, 3.2);
      float deep = noise(vWall.xy * vec2(.9, .35) + shop * 7.) * .6 + noise(vWall.xy * vec2(3.1, 1.7)) * .4;
      c = mix(c, mix(vec3(1.1, .5, .17), vec3(.55, .62, .8), step(.7, hash(vec2(shop, 5.)))) * (.12 + .75 * deep) * (.5 + .22 * vWall.y), window * .85);
      c = mix(c, hue * hue * 1.5, sign_);
    }
  }
  gl_FragColor = vec4(mist(c, vPlace), 1.);
}`.replace("void main", `float line_(float x, float wide) { return smoothstep(wide + .03, wide - .03, abs(x)); }
void main`);

// Everything else that stands about: a tint brighter than white is a lamp.
export const PROP_PLACE = `
varying vec3 vPlace, vFace, vTint;
attribute vec3 tint;
void main() {
  #ifdef USE_INSTANCING
    mat4 stand = modelMatrix * instanceMatrix;
  #else
    mat4 stand = modelMatrix;
  #endif
  vec4 at = stand * vec4(position, 1.);
  vPlace = at.xyz;
  vFace = normalize(mat3(stand) * normal);
  vTint = tint;
  gl_Position = projectionMatrix * viewMatrix * at;
}`;
export const PROP = `${DUSK}
varying vec3 vPlace, vFace, vTint;
${LAMPS}
void main() {
  vec3 c = vTint;
  float shines = step(1., max(c.r, max(c.g, c.b)));
  vec3 lit = min(c, vec3(1.)) * (daylight(normalize(vFace)) + carLight(vPlace) * smoothstep(4.2, .4, vPlace.y));
  gl_FragColor = vec4(mist(mix(lit, c, shines), vPlace), 1.);
}`;

// Trees: a flat drawing on a card that always faces the camera.
export const TREE_PLACE = `
varying vec2 vUv;
varying vec3 vPlace;
void main() {
  vUv = uv;
  vec4 at = modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
  vec2 to = normalize(cameraPosition.xz - at.xz);
  at.xyz += vec3(to.y, 0., -to.x) * position.x * instanceMatrix[0].x + vec3(0., position.y * instanceMatrix[1].y, 0.);
  vPlace = at.xyz;
  gl_Position = projectionMatrix * viewMatrix * at;
}`;
export const TREE = `${DUSK}
varying vec2 vUv;
varying vec3 vPlace;
uniform sampler2D uTree;
${LAMPS}
void main() {
  vec4 tree = texture2D(uTree, vUv);
  if (tree.a < .4) discard;
  // The leaves let the low sun through: brightest when it is behind them.
  vec3 r = normalize(vPlace - cameraPosition);
  float through = pow(max(0., dot(r, aboard(SUN))), 3.);
  vec3 leaf = tree.rgb * tree.rgb;
  vec3 c = leaf * (vec3(.24, .25, .38) + vec3(.5, .24, .12) * (.35 + .65 * vUv.y) + vec3(1.3, .55, .16) * through + carLight(vPlace) * smoothstep(7., .5, vPlace.y) * .6);
  gl_FragColor = vec4(mist(c, vPlace), 1.);
}`;

// The smoke of sliding tyres. Each puff rises, grows and thins out; puff.x is when it came, puff.y tells them apart.
export const SMOKE_LIFE = 1.6;
export const SMOKE_PLACE = `
attribute vec2 puff;
uniform float uTime;
uniform vec2 uRes;
varying float vAge;
varying float vSeed;
void main() {
  vAge = (uTime - puff.x) / ${n(SMOKE_LIFE)};
  vSeed = puff.y;
  vec4 at = viewMatrix * modelMatrix * vec4(position + vec3(puff.y - .5, .5 + puff.y, .5 - puff.y) * vAge, 1.);
  gl_Position = projectionMatrix * at;
  gl_PointSize = (.7 + 2.6 * sqrt(clamp(vAge, 0., 1.))) * projectionMatrix[1][1] * uRes.y * .5 / max(-at.z, .5);
}`;
export const SMOKE = `${NOISE}
varying float vAge;
varying float vSeed;
void main() {
  vec2 p = gl_PointCoord * 2. - 1.;
  float thick = smoothstep(1., .1, length(p) + .5 * noise(p * 2.2 + vSeed * 60.)) * step(0., vAge) * smoothstep(1., .15, vAge) * .3;
  if (thick < .004) discard;
  gl_FragColor = vec4(mix(vec3(.36, .31, .37), vec3(.62, .46, .42), .5 - .5 * p.y), thick);
}`;

export const FINISH = `${NOISE}
uniform sampler2D uPicture;
uniform vec2 uRes;
uniform float uTime, uShow, uRush;
vec3 soft(vec2 p, float level) {
  vec2 d = exp2(level) * .5 / uRes;
  return .25 * (textureLod(uPicture, p + d, level).rgb + textureLod(uPicture, p - d, level).rgb
    + textureLod(uPicture, p + vec2(d.x, -d.y), level).rgb + textureLod(uPicture, p + vec2(-d.x, d.y), level).rgb);
}
void main() {
  vec2 p = gl_FragCoord.xy / uRes, q = p - .5;
  float size = log2(uRes.y / 800.);
  vec3 c = textureLod(uPicture, p, 0.).rgb;
  // At speed the edges of the picture streak towards you.
  if (uRush > .01) {
    float edge = uRush * smoothstep(.12, .75, length(q)) * .05;
    float shift = hash(gl_FragCoord.xy + fract(uTime) * 17.);
    c = vec3(0.);
    for (float i = 0.; i < 6.; i++) c += textureLod(uPicture, p - q * edge * (i + shift) / 6., 0.).rgb / 6.;
  }
  c += .012 * soft(p, 2. + size) + .014 * soft(p, 3.5 + size) + .018 * soft(p, 5. + size) + .02 * soft(p, 6.5 + size);
  c *= (1. - .75 * dot(q, q)) * uShow * .92;
  c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14);
  c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
  gl_FragColor = vec4(c + (hash(gl_FragCoord.xy + fract(uTime) * 61.) - .5) / 80., 1.);
}`;

export const COVER = `void main() { gl_Position = vec4(position.xy, 0., 1.); }`;

