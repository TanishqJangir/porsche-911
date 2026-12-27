import * as THREE from "three";

// Shared by every shader: one object, so a change reaches them all.
export const makeUniforms = () => ({
  uTime: { value: 0 },
  uRing: { value: 0 }, // where the ring of light is, on z
  uRingPower: { value: 0 },
  uLamps: { value: 0 }, // the car's own lights
  uRes: { value: new THREE.Vector2(1, 1) },
  uMirror: { value: null as THREE.Texture | null },
  uMirrorView: { value: new THREE.Matrix4() },
  uHeading: { value: 0 }, // which way the car points in the evening around it
  uDrive: { value: 0 }, // from standing (0) to driving (1)
  uBrake: { value: 0 },
});
export type Uniforms = ReturnType<typeof makeUniforms>;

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

// The evening around the car, by direction: a dull blue sky, dark trees and street lamps, all out of focus.
const DUSK = `${NOISE}
uniform float uHeading, uDrive;
vec3 dusk(vec3 d) {
  float up = d.y, turn = mod(atan(d.x, d.z) + uHeading + 3.14159, 6.28318) - 3.14159;
  vec2 ring = vec2(cos(turn), sin(turn));
  vec3 c = mix(vec3(.075, .1, .125), vec3(.014, .02, .031), smoothstep(0., .75, up));
  // Two rows of trees, the far one paler. Sampled around a circle, so there is no seam.
  float far = noise(ring * 5. + 3.) * .16 + noise(ring * 13.) * .05 + .04;
  c = mix(c, vec3(.04, .052, .064), smoothstep(.05, -.05, up - far));
  float near = noise(ring * 3.2 + 9.) * mix(.45, .12, uDrive) + noise(ring * 9. + up * 4.) * .14 - .12;
  c = mix(c, vec3(.008, .011, .014), smoothstep(.06, -.06, up - near) * .92);
  // Street lamps: discs, as a lens draws them.
  for (int row = 0; row < 2; row++) {
    float count = row == 0 ? 17. : 29., size = row == 0 ? .021 : .011;
    float at = (turn / 6.28318 + .5) * count, cell = floor(at), a = hash(vec2(cell, 3. + float(row)));
    vec2 p = vec2((fract(at) - .3 - .4 * a) / count * 6.28318, up - (row == 0 ? .1 + .13 * hash(vec2(cell, 8.)) : .035 + .05 * a));
    float r = length(p) / size;
    vec3 tint = mix(vec3(1., .55, .2), vec3(1., .82, .6), hash(vec2(cell, 5.)));
    c += tint * step(.35, a) * (smoothstep(1.08, .92, r) * (.5 + .3 * smoothstep(.5, 1., r)) + .08 * exp(-r * .6)) * (row == 0 ? .42 : .34) * (1. - uDrive); // on the road, the real lamps take over
  }
  // Warm haze where the town is.
  c += vec3(.05, .022, .009) * exp(-abs(up) * 14.) * (.35 + .65 * noise(ring * 2. + 1.));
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
  vec3 light = vec3(9., .25, .16) * (uLamps + uBrake * 1.6) * exp(-p.x * p.x * .5) * exp(-max(behind, 0.) * 1.1) * smoothstep(-.35, .35, behind);
  float beam = exp(-pow((abs(p.x) - .62 - ahead * .05) / (.4 + max(ahead, 0.) * .24), 2.));
  light += vec3(2.6, 2.8, 3.1) * uLamps * beam * smoothstep(.1, 1.7, ahead) * exp(-max(ahead, 0.) * .24);
  // Far down the road the two beams are one.
  light += vec3(1.5, 1.6, 1.75) * uLamps * uDrive * exp(-pow(p.x / (2.6 + max(ahead, 0.) * .13), 2.)) * smoothstep(2., 9., ahead) * exp(-max(ahead, 0.) * .032);
  return light;
}
vec3 mist(vec3 c, vec3 p) {
  vec3 r = p - cameraPosition;
  return mix(dusk(normalize(vec3(r.x, .012 * length(r), r.z))), c, exp(-max(0., length(r) - 6.) * mix(.05, .019, uDrive)));
}
`;

// The tarmac and the verge, on a ribbon that is laid out along the road in every frame.
// vTrack is the place on the lap: metres left of the middle, metres along, and half the width of the tarmac there.
export const ROAD_PLACE = `
attribute vec3 track;
varying vec3 vPlace, vTrack;
void main() {
  vPlace = position;
  vTrack = track;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
}`;

export const ROAD = `${DUSK}
varying vec3 vPlace, vTrack;
uniform float uRing, uRingPower;
uniform sampler2D uMirror;
uniform mat4 uMirrorView;
${LAMPS}
// One where |x| < wide, with an edge as soft as a pixel.
float line(float x, float wide) {
  float soft = fwidth(x) + .008;
  return smoothstep(wide + soft, wide - soft, abs(x)) * min(1., wide * 2.4 / soft);
}
void main() {
  vec3 p = vPlace;
  vec2 g = vec2(vTrack.x, mod(vTrack.y, 3000.)); // the seam lies under the start line
  vec3 r = normalize(p - cameraPosition);
  float t = distance(p, cameraPosition), sharp = smoothstep(26., 5., t);
  // At speed the grain runs together along the road.
  float grain = mix(.5, noise(g * 95.) * .55 + noise(g.yx * 41.) * .45, sharp * (1. - .7 * uDrive));
  // Water lies in the hollows of the road.
  float hollow = noise(g * .55 + 7.) * .6 + noise(g * 1.7) * .28 + noise(g * 6.) * .12;
  float wet = mix(.55, smoothstep(.36, .58, hollow), smoothstep(40., 9., t));
  float side = abs(g.x) - vTrack.z;
  float verge = smoothstep(-.12, .12, side + (noise(g * 3.) - .5) * .5);
  wet *= 1. - verge;
  vec2 bump = (vec2(noise(g * 34.), noise(g.yx * 34. + 9.)) - .5) * mix(.06, .004, wet) * sharp;
  bump += (vec2(noise(g * 5.), noise(g.yx * 5. + 4.)) - .5) * .008;
  vec4 at = uMirrorView * vec4(p.x, 0., p.z, 1.);
  vec2 uv = at.xy / at.w * .5 + .5 + bump * vec2(.5, 1.2);
  vec3 seen = mix(textureLod(uMirror, uv, 3.6).rgb * .6 + textureLod(uMirror, uv, 5.2).rgb * .4, textureLod(uMirror, uv, .7).rgb, wet * .85);
  float shine = (.035 + .965 * pow(1. - max(0., -r.y), 4.6)) * (1. - .93 * verge);
  // The car keeps the sky off the road below it.
  vec2 q = vec2(p.x, p.z + .3);
  float gap = length(max(abs(q) - vec2(.78, 2.05), 0.));
  float open = 1. - .97 * exp(-gap * gap * 9.) * (1. - .25 * smoothstep(0., .8, gap));
  vec3 stone = vec3(.021, .024, .029) * (.35 + 1.3 * grain) * mix(1., .42, wet);

  // Paint: dashes between the lanes, a line along each edge, and chequers over the seam where the road closes.
  float worn = .55 + .45 * smoothstep(.3, .6, noise(g * 7.));
  float road = smoothstep(20., 8., vTrack.z);
  float paint = line(abs(g.x) - 2.35, .06) * line(mod(g.y, 12.) - 6., 2.) * road;
  paint = max(paint, line(side + .45, .07) * road);
  float along = mod(g.y + 1500., 3000.) - 1500.;
  float cell = mod(floor(g.x / .9) + floor(along / .9), 2.);
  paint = max(paint, line(along - .9, .9) * step(side, -.3) * mix(cell, .5, smoothstep(30., 70., t)));
  stone = mix(stone, vec3(.3, .31, .32) * worn, paint * .8);
  shine *= 1. - .6 * paint;

  // Grass, or what is left of it at this hour.
  float blades = noise(g * vec2(26., 19.)) * noise(g * 5.);
  stone = mix(stone, mix(vec3(.012, .014, .008), vec3(.03, .04, .018), blades * 1.6) * mix(1., .8 + .4 * noise(g * .8), sharp), verge);

  vec3 light = vec3(.95) * open + carLight(p) * open;
  light += vec3(1.1, 1.15, 1.25) * uRingPower * exp(-pow((p.z - uRing) * 1.25, 2.)) * exp(-max(0., abs(p.x) - 1.) * .9) * open * (1. - uDrive);
  // Under every street lamp a warm pool: they stand 37.5 metres apart, left and right in turns.
  float post = floor(g.y / 37.5 + .5), hand = mod(post, 2.) * 2. - 1.;
  vec2 pool = vec2(g.x - hand * (vTrack.z - 1.2), g.y - post * 37.5);
  light += vec3(4.6, 2.9, 1.5) * exp(-dot(pool, pool) * .022) * road * open;
  vec3 c = stone * light + seen * shine * mix(.6, 1.15, wet) * mix(open, 1., .55);
  gl_FragColor = vec4(mist(c, p), 1.);
}`;

// Everything that stands beside the road. aGlow is how much a part shines by itself.
export const PROP_PLACE = `
varying vec3 vPlace, vFace, vTint;
attribute vec3 tint;
void main() {
  vec4 at = instanceMatrix * vec4(position, 1.);
  vPlace = at.xyz;
  vFace = normalize(mat3(instanceMatrix) * normal);
  vTint = tint;
  gl_Position = projectionMatrix * viewMatrix * at;
}`;
export const PROP = `${DUSK}
varying vec3 vPlace, vFace, vTint;
${LAMPS}
void main() {
  vec3 toCar = normalize(vec3(0., .6, 1.9) - vPlace);
  vec3 c = vTint;
  // Brighter than white means that it is a lamp; a red or white above one half is a reflector.
  float shines = step(1., max(c.r, c.b)), back = step(.5, max(c.r, c.b)) * (1. - shines);
  vec3 lit = min(c, vec3(1.)) * (.05 + .05 * max(0., vFace.y) + (.12 + .5 * max(0., dot(vFace, toCar)) + back * 7.) * carLight(vPlace) * smoothstep(4.2, .4, vPlace.y));
  gl_FragColor = vec4(mist(mix(lit, c, shines), vPlace), 1.);
}`;

// Trees: a flat drawing on a card that always faces the road.
export const TREE_PLACE = `
varying vec2 vUv;
varying vec3 vPlace;
void main() {
  vUv = uv;
  vec4 at = instanceMatrix * vec4(position, 1.);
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
  vec3 c = vec3(.013, .017, .016) * (.4 + tree.g * 1.6) + tree.g * vec3(.05, .06, .035) * carLight(vPlace) * smoothstep(7., .5, vPlace.y) * .6;
  gl_FragColor = vec4(mist(c, vPlace), 1.);
}`;

// The number. Shape comes from a texture, light from here.
export const NUMBER = `${NOISE}
varying vec2 vUv;
uniform sampler2D uShape;
uniform float uGlow, uFade;
void main() {
  float shape = texture2D(uShape, vUv).a;
  // Comes on like a neon sign: from the left, with a flicker.
  float on = smoothstep(0., .25, uGlow * 1.25 - vUv.x);
  on *= 1. - .6 * step(.55, hash(vec2(floor(uGlow * 34.), 2.))) * step(uGlow, .98);
  vec3 c = mix(vec3(.07, .001, .003), vec3(.36, .006, .01), smoothstep(.1, 1., vUv.y));
  shape *= uFade;
  if (shape < .004) discard;
  gl_FragColor = vec4(c * mix(.05, 1., on), shape);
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

