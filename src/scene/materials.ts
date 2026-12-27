import * as THREE from "three";
import type { Uniforms } from "./shaders";

const { max } = Math;

// What the cabin is trimmed with, painted by the place on the car. p and n are in metres on the car.
const TRIM = {
  // Black leather with a fine grain; the seats' middles and the lower doors are red.
  leather: `
    float seat = smoothstep(.135, .125, abs(abs(p.x) - .345)) * smoothstep(.2, .15, p.z) * step(p.y, .86);
    float door = smoothstep(.6, .62, abs(p.x)) * smoothstep(.665, .655, p.y) * step(-.5, p.z);
    vec2 hole = fract(p.xz * vec2(1., 1.) * 110. + p.y * 110.) - .5;
    float holes = smoothstep(.2, .3, length(hole));
    vec3 red = vec3(.2, .006, .009);
    diffuseColor.rgb = mix(vec3(.017, .018, .021), red * mix(.45, 1., holes), seat);
    diffuseColor.rgb = mix(diffuseColor.rgb, red, door);
    diffuseColor.rgb *= .82 + .36 * grain(p * 900.);`,
  suede: `diffuseColor.rgb = vec3(.02, .021, .024) * (.7 + .6 * grain(p * 1400.));`,
  carbon: `
    vec3 a = abs(n);
    vec2 q = (a.x > max(a.y, a.z) ? p.zy : a.y > a.z ? p.xz : p.xy) * 420.;
    float twill = step(.5, fract((floor(q.x) + floor(q.y)) * .25));
    float thread = .75 + .25 * sin(6.283 * (twill > .5 ? q.x : q.y));
    float seen = smoothstep(1.1, .4, length(fwidth(q)));
    diffuseColor.rgb = mix(vec3(.03), mix(vec3(.012, .013, .015), vec3(.062, .066, .073), twill) * thread, seen);`,
};

// Adds the ring of light to one of three's own materials. The car stands in a tunnel; where a mirrored ray meets the
// tunnel's wall tells whether it sees the ring.
function addRing(material: THREE.Material, uniforms: Uniforms, trim?: keyof typeof TRIM) {
  material.customProgramCacheKey = () => `porsche-${trim}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRing = uniforms.uRing;
    shader.uniforms.uRingPower = uniforms.uRingPower;
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `uniform float uRing, uRingPower;
        float ring(vec3 p, vec3 r, float blur) {
          vec2 o = p.xy - vec2(0., .5);
          float a = max(dot(r.xy, r.xy), 1e-4), b = dot(o, r.xy), c = dot(o, o) - 6.2;
          vec3 hit = p + r * ((sqrt(max(0., b * b - a * c)) - b) / a);
          float far = abs(hit.z - uRing), wide = .2 + blur * 2.2;
          float band = smoothstep(wide * 1.35, wide * .75, far) * .2 / wide;
          band += .4 * smoothstep(.11 + blur, .05, abs(far - .62)) * (1. - min(1., blur * 3.));
          return band * smoothstep(-.1, .5, hit.y);
        }
        void main() {`)
      .replace("void main() {", `float grain(vec3 p) {
          float blur = length(fwidth(p));
          if (blur > 1.4) return .5; // too fine to be seen from here
          vec3 i = floor(p), f = fract(p);
          f *= f * (3. - 2. * f);
          vec4 h = fract(sin(dot(i, vec3(12.9, 78.2, 37.7)) + vec4(0., 12.9, 78.2, 91.1)) * 43758.5);
          vec4 g = fract(sin(dot(i, vec3(12.9, 78.2, 37.7)) + 37.7 + vec4(0., 12.9, 78.2, 91.1)) * 43758.5);
          h = mix(h, g, f.z);
          return mix(.5, mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y), smoothstep(1.4, .5, blur));
        }
        void main() {`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        ${trim ? `{
          vec3 p = (inverse(viewMatrix) * vec4(-vViewPosition, 1.)).xyz;
          vec3 n = inverseTransformDirection(normal, viewMatrix);
          ${TRIM[trim]}
        }` : ""}`)
      .replace("#include <opaque_fragment>", `
        vec3 ringAt = (inverse(viewMatrix) * vec4(-vViewPosition, 1.)).xyz;
        vec3 ringEye = normalize(ringAt - cameraPosition);
        vec3 ringNormal = inverseTransformDirection(normal, viewMatrix);
        vec3 ringRay = reflect(ringEye, ringNormal);
        float ringEdge = pow(1. - clamp(-dot(ringEye, ringNormal), 0., 1.), 5.);
        #ifdef USE_CLEARCOAT
          outgoingLight += uRingPower * (.06 + .94 * ringEdge) * 2.6 * ring(ringAt, ringRay, .0);
        #endif
        outgoingLight += uRingPower * (material.specularColor + (1. - material.specularColor) * ringEdge * (1. - roughnessFactor)) * .55 * ring(ringAt, ringRay, roughnessFactor * .8);
        outgoingLight += uRingPower * diffuseColor.rgb * .14 * exp(-pow((ringAt.z - uRing) * 1.1, 2.)) * smoothstep(-.2, .7, ringAt.y);
        // Only the lamps may be brighter than white: a glint on a thin edge would flicker.
        outgoingLight = min(outgoingLight, vec3(.55) + totalEmissiveRadiance);
        #include <opaque_fragment>`);
  };
}

// What the car's materials become. The rest keep what the model says.
export function dress(material: THREE.MeshPhysicalMaterial, uniforms: Uniforms) {
  const set = (color: number, metalness: number, roughness: number, clearcoat = 0) => {
    material.color.set(color);
    Object.assign(material, { metalness, roughness, clearcoat, clearcoatRoughness: 0.07 });
  };
  let trim: keyof typeof TRIM | undefined;
  switch (material.name) {
    case "Seat_leather_2":
      trim = "leather";
      set(0xffffff, 0, 0.62);
      material.normalMap = null; // stretched into streaks on this model
      break;
    case "INT_FABRIC":
    case "Carpet_pattern":
      trim = "suede";
      set(0xffffff, 0, 0.95);
      material.normalMap = null;
      break;
    case "RIM_chrome.001":
      trim = "carbon";
      set(0xffffff, 0, 0.4, 0.8);
      material.normalMap = null;
      break;
    case "INT_PLASTIC":
    case "Smooth_plastic":
      set(0x0c0d0f, 0, 0.6);
      material.normalMap = null;
      break;
    case "int_leather_paint1": // the belts
    case "int_leather_paint6": // the straps that open the doors
      material.map = null;
      set(0xa8060d, 0, 0.75);
      break;
    case "Seat_leather_2.001": // the middle of the doors
      set(0x7a060c, 0, 0.8);
      material.normalMap = null;
      break;
    case "int_leather_paint2": // the edge of the mats
    case "INT_Stitching_2":
    case "INT_STITCH":
      material.color.set(0xd10a12);
      break;
    case "int_leather_paint4": // the cage
      set(0x8597a6, 0.45, 0.42, 0.6);
      material.userData.coat = "body";
      break;
    case "CarPaint_flake":
    case "ext_Body_Paint":
      set(0x8597a6, 0.45, 0.46, 0.7);
      material.userData.coat = "body";
      break;
    case "RIM_chrome":
      set(0xa30409, 0.3, 0.45, 0.5);
      material.userData.coat = "accent";
      break;
    case "ext_Decal_Paint": // the GT3 RS stripe along the door
      material.color.set(0xd0060c);
      material.userData.coat = "accent";
      break;
    case "Wheel_Paint_Red_61": // the number plate, in spite of its name: left blank
      material.map = null;
      set(0x0b0c0e, 0, 0.5);
      break;
    case "MIRROR_PLACEMENT": // plain dark glass: the model's own shading shows a fan of triangles
      set(0x0c1015, 0, 0.55);
      break;
    case "EXT_GRILL":
    case "EXT_CHROME":
      material.color.set(0x15171a);
      break;
    case "BLINKER_LEFT": // the turn signals
    case "BLINKER_RIGHT":
      material.emissive.set(0xff5a00);
      material.emissiveIntensity = 0;
      break;
    case "INT_DOMELIGHT":
      material.emissive.set(0xffe2bd);
      break;
    case "Tailght_EMISSIVE":
    case "EXT_TL_THIRD_BRAKE":
      material.color.set(0x200000);
      material.emissive.set(0xff0a08);
      material.userData.lamp = 9;
      break;
    case "Headlight_led":
    case "EXT_HL_DRL":
      material.emissive.set(0xdfeaff);
      material.userData.lamp = 7;
      break;
    case "EXT_WINDOW":
      set(0x020304, 0, 0.02);
      material.opacity = 0.72;
      break;
  }
  // Satin rather than mirror: polished edges this thin would only glitter.
  material.roughness = max(material.roughness, 0.3);
  if (material.name === "EXT_WINDOW") material.roughness = 0.06;
  if (material.clearcoat) material.clearcoatRoughness = max(material.clearcoatRoughness, 0.07);
  addRing(material, uniforms, trim);
}

