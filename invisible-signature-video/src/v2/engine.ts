import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { START, World, back, by, clamp, ease, ramp } from "./kit";
import { makeBach, makeVivaldi, makeVoid } from "./worldsA";
import { makeBeethoven, makeChopin, makeMorricone, makeZimmer } from "./worldsB";

export const W = 1080;
export const H = 1920;
export type Name = "void" | "viv" | "bach" | "beet" | "cho" | "mor" | "zim";
const MAKE: Record<Name, () => World> = { void: makeVoid, viv: makeVivaldi, bach: makeBach, beet: makeBeethoven, cho: makeChopin, mor: makeMorricone, zim: makeZimmer };
export const ORDER: Name[] = ["viv", "bach", "beet", "cho", "mor", "zim"];
// Moments of each world used for the opening flashes, the recap tiles and the cover.
export const MOMENT: Record<string, number> = { viv: 17.2, bach: 33.6, beet: 39.16, cho: 54.4, mor: 61.5, zim: 78.1 };
const HOOK: [number, Name, number][] = [[0.25, "viv", 18], [0.45, "bach", 33], [0.65, "cho", 54], [0.85, "beet", 39.1], [2.1, "mor", 66], [2.7, "zim", 79.8]];
const BLOOM: Record<Name, [number, number]> = { void: [0.32, 0.7], viv: [0.08, 1.1], bach: [0.2, 1.0], beet: [0.24, 1.0], cho: [0.2, 1.0], mor: [0.1, 1.3], zim: [0.16, 1.1] };
export const tileRect = (i: number) => ({ x: 60 + (i % 2) * 490, y: 400 + Math.floor(i / 2) * 390, w: 470, h: 370 });

const FINAL = {
  uniforms: { tDiffuse: { value: null }, seed: { value: 0 }, flash: { value: 0 }, tint: { value: new THREE.Color("#fff") }, zoom: { value: 0 }, ca: { value: 0 }, black: { value: 0 }, expo: { value: 1 } },
  vertexShader: "varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}",
  fragmentShader: `uniform sampler2D tDiffuse;uniform float seed,flash,zoom,ca,black,expo;uniform vec3 tint;varying vec2 v;
    float h(vec2 p){p=fract(p*vec2(123.34,456.21)+seed);p+=dot(p,p+45.32);return fract(p.x*p.y);}
    vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
    void main(){vec2 d=v-.5;vec3 c=vec3(0.);if(zoom>.001){float j=h(v*917.);for(int i=0;i<16;i++){float k=1.-zoom*(float(i)+j)/16.;c+=texture2D(tDiffuse,.5+d*k).rgb;}c/=16.;}
      else{vec2 o=d*dot(d,d)*(.008+ca);c=vec3(texture2D(tDiffuse,v+o).r,texture2D(tDiffuse,v).g,texture2D(tDiffuse,v-o).b);}
      c*=expo;c*=1.-.55*smoothstep(.30,.86,length(d*vec2(.78,1.)));c=mix(c,tint*2.2,flash);c=aces(c);c=pow(c,vec3(1./2.2));
      c+=(h(v*vec2(1080.,1920.)*.731)-.5)*.035;c*=1.-black;gl_FragColor=vec4(c,1.);}`,
};

export class Film {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private pass: RenderPass;
  private bloom: UnrealBloomPass;
  private final: ShaderPass;
  private worlds: Partial<Record<Name, World>> = {};
  private grid?: { scene: THREE.Scene; camera: THREE.OrthographicCamera; tiles: { rt: THREE.WebGLRenderTarget; mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> }[] };
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(W, H, false);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }));
    this.pass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    this.bloom = new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), 0.5, 0.65, 0.9);
    this.final = new ShaderPass(FINAL);
    this.composer.addPass(this.pass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.final);
  }
  private world(n: Name) {
    return (this.worlds[n] ??= MAKE[n]());
  }
  private show(n: Name, t: number) {
    const w = this.world(n);
    w.camera.aspect = W / H;
    w.camera.updateProjectionMatrix();
    w.update(t);
    this.pass.scene = w.scene;
    this.pass.camera = w.camera;
    [this.bloom.strength, this.bloom.threshold] = BLOOM[n];
  }
  /** Six living tiles; `pop(i)` is 0..1 visibility and `hot(i)` the highlight. */
  tiles(time: (i: number) => number, pop: (i: number) => number, hot: (i: number) => number) {
    if (!this.grid) {
      const scene = new THREE.Scene();
      scene.background = new THREE.Color("#04050b");
      const camera = new THREE.OrthographicCamera(0, W, H, 0, -10, 10);
      this.grid = {
        scene, camera,
        tiles: ORDER.map((_, i) => {
          const r = tileRect(i);
          const rt = new THREE.WebGLRenderTarget(r.w, r.h, { type: THREE.HalfFloatType, samples: 4 });
          const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
            transparent: true, uniforms: { map: { value: rt.texture }, size: { value: new THREE.Vector2(r.w, r.h) }, hot: { value: 0 }, a: { value: 1 } },
            vertexShader: "varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
            fragmentShader: "uniform sampler2D map;uniform vec2 size;uniform float hot,a;varying vec2 v;void main(){vec2 p=(v-.5)*size;vec2 q=abs(p)-size*.5+34.;float d=length(max(q,0.))+min(max(q.x,q.y),0.)-34.;vec3 c=texture2D(map,v).rgb*(.62+.5*hot);c*=mix(.35,1.,smoothstep(0.,.42,v.y));float e=smoothstep(-5.,-3.,d);c=mix(c,vec3(1.,.82,.5)*(.25+2.2*hot),e);gl_FragColor=vec4(c,smoothstep(0.,-1.5,d)*a);}",
          }));
          scene.add(mesh);
          return { rt, mesh };
        }),
      };
    }
    ORDER.forEach((n, i) => {
      const { rt, mesh } = this.grid!.tiles[i];
      const p = pop(i);
      mesh.visible = p > 0.001;
      if (!mesh.visible) return;
      const r = tileRect(i);
      const w = this.world(n);
      w.camera.aspect = r.w / r.h;
      w.camera.updateProjectionMatrix();
      w.update(time(i));
      this.renderer.setRenderTarget(rt);
      this.renderer.render(w.scene, w.camera);
      const k = p * (1 + hot(i) * 0.035);
      mesh.scale.set(r.w * k, r.h * k, 1);
      mesh.position.set(r.x + r.w / 2, H - r.y - r.h / 2, hot(i));
      mesh.material.uniforms.hot.value = hot(i);
      mesh.material.uniforms.a.value = clamp(p * 1.5);
    });
    this.renderer.setRenderTarget(null);
    this.pass.scene = this.grid.scene;
    this.pass.camera = this.grid.camera;
    this.bloom.strength = 0.12;
    this.bloom.threshold = 1;
  }
  draw(t: number, frame: number) {
    const f = this.final.uniforms;
    f.flash.value = f.zoom.value = f.ca.value = f.black.value = 0;
    f.expo.value = 1;
    f.tint.value.set("#fff");
    f.seed.value = (frame % 97) / 97;
    const S = START;
    if (t < 4) {
      const cur = HOOK.filter((h) => h[0] <= t + 1e-4).pop();
      if (cur && t < 3.85) {
        const a = t - cur[0];
        this.show(cur[1], cur[2] + a);
        f.flash.value = 0.05 * Math.exp(-a * 16); // kept low: rapid white flashes are unsafe for photosensitive viewers
        f.zoom.value = 0.12 * Math.exp(-a * 9);
        f.ca.value = 0.05 * Math.exp(-a * 5);
        f.black.value = cur[0] === 0.85 ? ramp(t, 1.75, 2.08) * 0.8 : cur[0] === 2.7 ? ramp(t, 3.5, 3.85) : 0;
      } else {
        this.show("void", t);
        if (t > 3.8) f.black.value = 1 - ramp(t, 3.85, 4);
      }
    } else if (t < S.viv) this.show("void", t);
    else if (t < S.bach) this.show("viv", t);
    else if (t < S.beet) this.show("bach", t);
    else if (t < S.cho) this.show("beet", t);
    else if (t < S.mor) this.show("cho", t);
    else if (t < S.zim) this.show("mor", t);
    else if (t < 82.5) this.show("zim", t);
    else if (t < S.recap) { this.show("void", 0); f.black.value = 1; }
    else if (t < S.end) {
      const start = (i: number) => 83.2 + i * 1.22;
      const leave = ease(ramp(t, 90.0, 90.6));
      this.tiles((i) => MOMENT[ORDER[i]] + (t - start(i)) * 0.35, (i) => back(ramp(t, 83.1 + i * 0.05, 83.45 + i * 0.05)) * (1 - leave), (i) => (t >= start(i) ? (t < start(i) + 1.15 ? 1 : Math.exp(-(t - start(i) - 1.15) * 5) + 0.45 * ramp(t, 90.3, 90.45)) : 0));
    } else this.show("void", t);
    // travel through light between worlds
    if (t > 14) for (const [k, c] of [[S.viv, "#fff3d0"], [S.bach, "#ffd9a0"], [S.beet, "#ffcaa8"], [S.cho, "#c8d6ff"], [S.mor, "#ffb070"], [S.zim, "#bcd8ff"]] as [number, string][]) {
      const d = t - k;
      if (d < -0.4 || d > 0.7) continue;
      const e = d < 0 ? Math.pow(1 + d / 0.4, 2.2) : Math.exp(-d * 6.5);
      f.zoom.value = 0.42 * e;
      f.flash.value = 0.85 * Math.pow(e, 1.5);
      f.tint.value.set(c);
    }
    const hits = by("sf").filter((e) => e.t > 37 && e.t < 48);
    for (const h of hits) if (t >= h.t && t < h.t + 0.5) { f.flash.value = Math.max(f.flash.value, 0.06 * Math.exp(-(t - h.t) * 20)); f.ca.value = 0.06 * Math.exp(-(t - h.t) * 8); }
    if (t > 80.6 && t < 82.5) { const k = Math.pow(ramp(t, 80.6, 82.5), 2.6); f.flash.value = k * 0.95; f.zoom.value = k * 0.25; f.tint.value.set("#ffe7c8"); }
    if (t > S.end) f.black.value = 1 - ramp(t, S.end, S.end + 0.4);
    this.composer.render();
  }
  still(paint: () => void) {
    paint();
    this.final.uniforms.seed.value = 0.3;
    this.composer.render();
  }
}
