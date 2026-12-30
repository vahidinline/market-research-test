import * as THREE from "three";
import score from "./score.json";

export type Ev = { s: string; t: number; d: number; m: number };
export const events = score.events as Ev[];
export const wave = score.wave as number[][];
export const by = (...s: string[]) => events.filter((e) => s.includes(e.s));
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const ramp = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
export const ease = (x: number) => x * x * (3 - 2 * x);
export const out = (x: number) => 1 - Math.pow(1 - x, 3);
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const back = (x: number) => 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2);
export const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
export const pulse = (times: number[], t: number, decay: number) => {
  let v = 0;
  for (const x of times) if (x <= t) v = Math.max(v, Math.exp(-(t - x) * decay));
  return v;
};
export const NOISE = /* glsl */ `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}
`;
export type World = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  update: (t: number) => void;
};
let glowTex: THREE.CanvasTexture | null = null;
export const glowTexture = () => {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.18, "rgba(255,255,255,0.5)");
  r.addColorStop(0.45, "rgba(255,255,255,0.12)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
};
export const glow = (color: THREE.ColorRepresentation, size: number, k = 1) => {
  const m = new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(color).multiplyScalar(k), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(size);
  return s;
};
export const dome = (frag: string, uniforms: Record<string, THREE.IUniform>, r = 400) => {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(r, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms,
      vertexShader: "varying vec3 dv;void main(){dv=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: `varying vec3 dv;${NOISE}\n#define d normalize(dv)\n${frag}`,
    }),
  );
  m.renderOrder = -10;
  m.frustumCulled = false;
  return m;
};
/** Drifting points; `move` returns the position of particle i at time t. */
export class Dust {
  points: THREE.Points;
  mat: THREE.PointsMaterial;
  private pos: Float32Array;
  constructor(private n: number, size: number, color: THREE.ColorRepresentation, private move: (i: number, t: number, o: THREE.Vector3) => void, additive = true, k = 1) {
    this.pos = new Float32Array(n * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.mat = new THREE.PointsMaterial({ size, map: glowTexture(), color: new THREE.Color(color).multiplyScalar(k), transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
  }
  update(t: number) {
    const v = new THREE.Vector3();
    for (let i = 0; i < this.n; i++) {
      this.move(i, t, v);
      v.toArray(this.pos, i * 3);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
const TUNE = [0, 0, 7, 7, 9, 9, 7];
/** The seven melody notes that travel through every world. */
export class Melody {
  group = new THREE.Group();
  private balls: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>[] = [];
  private halos: THREE.Sprite[] = [];
  private ribbon: THREE.Mesh<THREE.TubeGeometry, THREE.MeshBasicMaterial>;
  private col: THREE.Color;
  constructor(public times: number[], color: THREE.ColorRepresentation, private r = 0.2) {
    this.col = new THREE.Color(color);
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 24), new THREE.ShaderMaterial({
        uniforms: { c: { value: new THREE.Color() }, k: { value: 0 } },
        vertexShader: "varying vec3 n,v;void main(){vec4 m=modelViewMatrix*vec4(position,1.);n=normalize(normalMatrix*normal);v=normalize(-m.xyz);gl_Position=projectionMatrix*m;}",
        fragmentShader: "uniform vec3 c;uniform float k;varying vec3 n,v;void main(){vec3 N=normalize(n);float f=max(dot(N,normalize(v)),0.);float s=pow(max(dot(N,normalize(vec3(-.45,.65,.6))),0.),28.);gl_FragColor=vec4(c*(.22+.95*pow(1.-f,1.6)+.75*pow(f,5.)*(.6+k))+vec3(1.)*(s*1.3+k*.9*f),1.);}",
      }));
      const h = glow(color, r * 9);
      this.balls.push(b);
      this.halos.push(h);
      this.group.add(b, h);
    }
    this.ribbon = new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(), new THREE.Vector3(1, 0, 0)), 2, 0.01), new THREE.MeshBasicMaterial({ color: this.col, transparent: true, opacity: 0.8, fog: false }));
    this.group.add(this.ribbon);
  }
  update(t: number, w: number, h: number, wob = 0.08, alpha = 1) {
    const pts = TUNE.map((p, i) => new THREE.Vector3((i / 6 - 0.5) * w, (p / 9 - 0.5) * h + Math.sin(t * 1.7 + i * 0.9) * wob, Math.cos(t * 1.3 + i) * wob));
    let lit = 0;
    pts.forEach((p, i) => {
      const on = t >= this.times[i];
      if (on) lit = i + ramp(t, this.times[i], this.times[Math.min(6, i + 1)] || t);
      const k = on ? Math.exp(-(t - this.times[i]) * 3.5) : 0;
      this.balls[i].position.copy(p);
      this.halos[i].position.copy(p);
      this.balls[i].scale.setScalar((on ? 1 + k * 0.9 : 0.45) * alpha + 0.0001);
      this.balls[i].material.uniforms.c.value.copy(this.col).multiplyScalar(on ? 1.0 + 1.2 * k : 0.3);
      this.balls[i].material.uniforms.k.value = k;
      this.halos[i].scale.setScalar(this.r * (on ? 5 + 6 * k : 3) * alpha + 0.0001);
      this.halos[i].material.opacity = on ? 0.26 + 0.4 * k : 0.12;
    });
    this.ribbon.visible = lit > 0.05 && alpha > 0.5;
    if (this.ribbon.visible) {
      const c = new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.35);
      const u = clamp(lit / 6, 0.01, 1);
      const seg: THREE.Vector3[] = [];
      for (let i = 0; i <= 60; i++) seg.push(c.getPoint((i / 60) * u));
      this.ribbon.geometry.dispose();
      this.ribbon.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seg), 60, this.r * 0.16, 6);
    }
  }
}
export const cam = (fov = 50) => new THREE.PerspectiveCamera(fov, 9 / 16, 0.05, 900);
export const START = { viv: 15, bach: 26, beet: 37, cho: 48, mor: 59.5, zim: 71, recap: 83.1, end: 90.6 };
