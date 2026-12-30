import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SIG } from "../art";
import { Dust, Melody, NOISE, World, back, by, cam, clamp, dome, ease, glow, out, pulse, ramp, rng, wave } from "./kit";

/* ================= void: signature, melody, ending ================= */
export const makeVoid = (): World => {
  const scene = new THREE.Scene();
  const camera = cam(50);
  const T = { value: 0 };
  scene.add(dome(`uniform float t;void main(){float n=fbm(d.xy*2.6+vec2(t*.03,0.));float m=fbm(d.xy*5.+n*2.-t*.04);
    vec3 c=mix(vec3(.004,.005,.014),vec3(.03,.018,.075),n)+vec3(.09,.035,.012)*pow(m,3.)*1.6+vec3(.01,.03,.08)*pow(n,3.)*2.;gl_FragColor=vec4(c,1.);}`, { t: T }));
  const r = rng(3);
  const seed = Array.from({ length: 900 }, () => [r(), r(), r(), r()]);
  const dust = new Dust(900, 0.09, "#ffd9a0", (i, t, o) => {
    const [a, b, c, d] = seed[i];
    o.set((a - 0.5) * 16 + Math.sin(t * 0.3 + d * 9) * 0.5, ((b + t * 0.012 * (0.4 + d)) % 1 - 0.5) * 20, (c - 0.5) * 14 - 1);
  }, true, 0.8);
  scene.add(dust.points);
  // signature
  const pts = SIG.map(([x, y], i) => new THREE.Vector3((x - 545) / 250, (900 - y) / 250, Math.sin(i * 0.05) * 0.35));
  const curve = new THREE.CatmullRomCurve3(pts);
  const SEG = 900;
  const tube = new THREE.TubeGeometry(curve, SEG, 0.036, 8);
  const sig = new THREE.Mesh(tube, new THREE.MeshStandardMaterial({ color: "#ffcf70", emissive: "#ff9d2e", emissiveIntensity: 0.9, metalness: 0.7, roughness: 0.3 }));
  const tip = glow("#ffdf9e", 1.0, 1.3);
  const sparkSeed = Array.from({ length: 260 }, () => [r(), r(), r(), r()]);
  const pen = (t: number) => ease(ramp(t, 4.6, 7.7));
  const sparks = new Dust(260, 0.12, "#ffb347", (i, t, o) => {
    const [a, b, c, d] = sparkSeed[i];
    const life = 0.5 + d * 0.9;
    const born = Math.floor((t - a * life) / life) * life + a * life;
    const age = t - born;
    if (born < 4.6 || born > 7.7) { o.set(0, 99, 0); return; }
    curve.getPointAt(clamp(pen(born)), o);
    o.x += (b - 0.5) * 1.6 * age;
    o.y += (c - 0.3) * 1.4 * age - 1.6 * age * age;
    o.z += (d - 0.5) * 1.6 * age;
  }, true, 3);
  scene.add(sig, tip, sparks.points, new THREE.AmbientLight("#fff", 0.6));
  const pl = new THREE.PointLight("#ffd9a0", 30);
  pl.position.set(2, 3, 5);
  scene.add(pl);
  // staff of five living lines
  const staff = Array.from({ length: 5 }, (_, k) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(181 * 2 * 3), 3));
    const idx: number[] = [];
    for (let i = 0; i < 180; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(k === 2 ? "#ffd48a" : "#8fa8ff").multiplyScalar(k === 2 ? 1.8 : 0.8), side: THREE.DoubleSide, transparent: true }));
    m.frustumCulled = false;
    scene.add(m);
    return m;
  });
  const mel = new Melody(by("plain").map((e) => e.t), "#ffd48a", 0.17);
  scene.add(mel.group);
  return {
    scene, camera,
    update: (t) => {
      T.value = t;
      dust.update(t);
      sparks.update(t);
      const isSig = t > 4 && t < 10;
      const p = pen(t);
      const gone = ease(ramp(t, 9.1, 9.9));
      sig.visible = isSig;
      tube.setDrawRange(0, Math.floor(p * SEG) * 8 * 6);
      sig.scale.set(1 + gone * 1.6, 1 - gone * 0.98, 1);
      (sig.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.8 + gone * 2 + 0.5 * Math.exp(-Math.abs(t - 7.8) * 4) * 3;
      tip.visible = isSig && t < 7.9;
      if (tip.visible) curve.getPointAt(clamp(p), tip.position);
      const tune = t >= 10 && t < 15.2;
      mel.group.visible = tune;
      if (tune) mel.update(t, 2.9, 1.7, 0.05);
      const w = wave[clamp(Math.floor(t * 30), 0, wave.length - 1)];
      const vis = t < 4 ? 1 : t < 10 ? ramp(t, 9.2, 9.9) : 1;
      staff.forEach((m, k) => {
        m.visible = vis > 0.01;
        (m.material as THREE.MeshBasicMaterial).opacity = vis * (k === 2 ? 1 : 0.6);
        const a = m.geometry.attributes.position.array as Float32Array;
        const live = tune ? 0.35 : 1;
        for (let i = 0; i <= 180; i++) {
          const u = i / 180;
          const s = w[Math.min(89, Math.floor(u * 90))] * 0.6 + w[Math.min(89, Math.floor(u * 90) + 1)] * 0.4;
          const e = Math.pow(Math.sin(u * Math.PI), 1.2);
          const x = (u - 0.5) * 11;
          const y = (k - 2) * (tune ? 0.48 : 0.2) + Math.sin(x * 0.7 + t * 0.9 + k * 0.12) * 0.13 + s * 0.028 * e * live * (1 - Math.abs(k - 2) * 0.25);
          const z = Math.cos(x * 0.5 + t * 0.6) * 0.5 - 0.2;
          const th = k === 2 ? 0.022 : 0.011;
          a.set([x, y + th, z, x, y - th, z], i * 6);
        }
        m.geometry.attributes.position.needsUpdate = true;
      });
      const zoom = (t < 15.4 ? Math.pow(ramp(t, 14.2, 15), 3) : 0);
      const a = Math.sin((t - 7) * 0.32) * 0.3 * (isSig ? 1 : 0.25);
      const d = isSig ? 7.6 - ramp(t, 4, 9) * 0.8 : 7.2 - (tune ? ramp(t, 10, 14) * 0.7 : 0);
      camera.position.set(Math.sin(a) * d, 0.2 + Math.sin(t * 0.4) * 0.2, Math.cos(a) * d);
      camera.lookAt(0, 0, 0);
      camera.position.lerp(new THREE.Vector3(1.45, 0.45, 0.5), zoom);
    },
  };
};

/* ================= Vivaldi: four seasons ================= */
const hill = (x: number, z: number) => Math.sin(x * 0.11) * 0.9 + Math.sin(z * 0.09 + 1) * 0.9 + Math.sin(x * 0.05 + z * 0.06) * 1.4 + Math.max(0, Math.abs(x) - 9) * 0.1;
export const makeVivaldi = (): World => {
  const scene = new THREE.Scene();
  const camera = cam(56);
  const u = { t: { value: 0 }, season: { value: 0 }, gust: { value: 0 } };
  const PAL = /* glsl */ `vec3 pal(vec3 a,vec3 b,vec3 c,vec3 e,float s){return s<1.?mix(a,b,smoothstep(.55,1.,s)):s<2.?mix(b,c,smoothstep(.55,1.,s-1.)):mix(c,e,smoothstep(.55,1.,s-2.));}`;
  scene.add(dome(`uniform float season;uniform float t;${PAL}void main(){float y=max(d.y,0.);
    vec3 top=pal(vec3(.09,.32,.72),vec3(.03,.25,.72),vec3(.20,.16,.36),vec3(.10,.17,.34),season);
    vec3 bot=pal(vec3(1.,.70,.68),vec3(1.,.78,.36),vec3(1.,.38,.10),vec3(.52,.62,.80),season);
    vec3 c=mix(bot,top,pow(clamp(y*1.7,0.,1.),.6));
    vec2 q=d.xz/(d.y+.18);float n=fbm(q*1.1+t*.05);float n2=fbm(q*1.1+vec2(.12,.1)+t*.05);
    float cl=smoothstep(.45,.75,n)*smoothstep(.02,.16,d.y);c=mix(c,mix(bot*1.15,vec3(1.1),.45)*(1.-.5*smoothstep(0.,.25,n2-n+.1)),cl*.85);
    vec3 s=normalize(vec3(.18,.23,-1.));float k=max(dot(d,s),0.);c+=vec3(1.4,1.,.6)*(pow(k,900.)*2.5+pow(k,24.)*.22)*(season>2.5?.45:1.);
    gl_FragColor=vec4(c,1.);}`, { t: u.t, season: u.season }));
  // ground
  const gg = new THREE.PlaneGeometry(150, 170, 110, 120).rotateX(-Math.PI / 2).translate(0, 0, -60);
  const gp = gg.attributes.position;
  for (let i = 0; i < gp.count; i++) gp.setY(i, hill(gp.getX(i), gp.getZ(i)));
  const FOG = /* glsl */ `float f=smoothstep(14.,75.,dist);c=mix(c,pal(vec3(1.,.72,.70),vec3(1.,.80,.42),vec3(1.,.45,.17),vec3(.55,.64,.80),season),f*.9);`;
  scene.add(new THREE.Mesh(gg, new THREE.ShaderMaterial({
    uniforms: { season: u.season },
    vertexShader: "varying vec3 p;varying float dist;void main(){p=position;vec4 m=modelViewMatrix*vec4(position,1.);dist=-m.z;gl_Position=projectionMatrix*m;}",
    fragmentShader: `uniform float season;varying vec3 p;varying float dist;${NOISE}${PAL}void main(){float n=fbm(p.xz*.35);
      vec3 c=pal(vec3(.10,.30,.05),vec3(.36,.34,.05),vec3(.34,.13,.03),vec3(.55,.63,.80),season)*(.55+.8*n);${FOG}gl_FragColor=vec4(c,1.);}`,
  })));
  // grass
  const r = rng(11);
  const N = 26000;
  const blade = new THREE.InstancedBufferGeometry();
  blade.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -0.75, 0.4, 0, 0.75, 0.4, 0, -0.45, 0.75, 0, 0.45, 0.75, 0, 0, 1, 0]), 3));
  blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6]);
  const off = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const z = 6 - Math.pow(r(), 1.35) * 52;
    const x = (r() - 0.5) * (12 + (6 - z) * 0.95);
    off.set([x, hill(x, z), z, r()], i * 4);
  }
  blade.setAttribute("off", new THREE.InstancedBufferAttribute(off, 4));
  blade.instanceCount = N;
  const grass = new THREE.Mesh(blade, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: u,
    vertexShader: `attribute vec4 off;uniform float t,gust,season;varying float h,rn,dist;varying float w;void main(){h=position.y;rn=off.w;float a=rn*6.28;
      float H=(.42+.5*rn)*(season>2.4?.62:1.);vec3 p=vec3(position.x*.022*cos(a)*(1.+rn),position.y*H,position.x*.022*sin(a));
      w=sin(off.x*.35+off.z*.28+t*3.2)*.5+.5;float b=(w*.45+gust*.5+.12*sin(t*7.+rn*20.))*h*h*H;p.x+=b;p.y-=b*b*.5;
      vec4 m=modelViewMatrix*vec4(p+off.xyz,1.);dist=-m.z;gl_Position=projectionMatrix*m;}`,
    fragmentShader: `uniform float season;varying float h,rn,dist,w;${PAL}void main(){
      vec3 lo=pal(vec3(.02,.12,.02),vec3(.10,.14,.01),vec3(.14,.04,.01),vec3(.16,.22,.36),season);
      vec3 hi=pal(vec3(.42,.80,.14),vec3(1.05,.85,.18),vec3(1.05,.38,.06),vec3(.74,.82,.98),season);
      vec3 c=mix(lo,hi*(.65+.6*rn),h)*(.8+.45*w);${FOG}gl_FragColor=vec4(c,1.);}`,
  }));
  grass.frustumCulled = false;
  scene.add(grass);
  // flowers
  const petals: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) petals.push(new THREE.CircleGeometry(0.5, 7).scale(0.55, 1, 1).translate(0, 0.55, 0).rotateX(0.35).rotateZ((i / 6) * Math.PI * 2));
  const FN = 1100;
  const fl = new THREE.InstancedMesh(mergeGeometries(petals), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), FN);
  const cores = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshBasicMaterial({ color: "#ffd23c" }), FN);
  const cols = ["#ff5d8f", "#ff8fc0", "#fff1f4", "#ff4040", "#a472ff", "#ffb02e"];
  const fs = Array.from({ length: FN }, (_, i) => {
    const z = 4 - Math.pow(r(), 1.2) * 38;
    const x = (r() - 0.5) * (9 + (4 - z) * 0.85);
    fl.setColorAt(i, new THREE.Color(cols[Math.floor(r() * 6)]));
    return { x, z, y: hill(x, z) + 0.42 + r() * 0.4, s: 0.09 + r() * 0.1, at: r(), ro: (r() - 0.5) * 1.2 };
  });
  fl.frustumCulled = cores.frustumCulled = false;
  scene.add(fl, cores);
  // trees
  const treeMat = new THREE.MeshLambertMaterial({ color: "#fff", flatShading: true });
  const trunkMat = new THREE.MeshLambertMaterial({ color: "#4a2c1c" });
  const blobs: { p: THREE.Vector3; s: number; r: number }[] = [];
  for (const [x, z, s] of [[-6.5, -13, 1.25], [7.2, -19, 1.45], [-10, -31, 1.5], [12, -38, 1.6], [-4.8, -44, 1.3], [5, -52, 1.5]]) {
    const y = hill(x, z);
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * s, 0.4 * s, 4 * s, 7), trunkMat);
    tr.position.set(x, y + 1.9 * s, z);
    scene.add(tr);
    for (let k = 0; k < 75; k++) {
      const a = r() * 6.28;
      const e = Math.acos(2 * r() - 1);
      const R = Math.cbrt(r()) * 2.3 * s;
      blobs.push({ p: new THREE.Vector3(x + Math.sin(e) * Math.cos(a) * R * 1.15, y + 5 * s + Math.cos(e) * R * 0.85, z + Math.sin(e) * Math.sin(a) * R), s: (0.4 + r() * 0.5) * s, r: r() });
    }
  }
  const leaves = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), treeMat, blobs.length);
  leaves.frustumCulled = false;
  scene.add(leaves);
  scene.add(new THREE.HemisphereLight("#fff4e6", "#6a5a70", 2));
  const sun = new THREE.DirectionalLight("#ffe2b0", 2.6);
  sun.position.set(6, 9, -8);
  scene.add(sun);
  // petals, leaves, snow
  const ps = Array.from({ length: 1000 }, () => [r(), r(), r(), r()]);
  const air = new Dust(1000, 0.17, "#ffb3cf", (i, t, o) => {
    const [a, b, c, d] = ps[i];
    o.set((((a + t * (0.05 + 0.04 * d)) % 1) - 0.5) * 22 + Math.sin(t * 2 + d * 20) * 0.4, ((b - t * 0.09 * (0.5 + d) + 20) % 1) * 9 - 0.5 + hill(0, camera.position.z), camera.position.z - 1.2 - c * 24 + Math.cos(t * 1.6 + a * 20) * 0.3);
  }, false);
  scene.add(air.points);
  // birds
  const wing = (s: number) => new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.16), new THREE.Vector3(0, 0, -0.2), new THREE.Vector3(s * 0.85, 0.06, 0.08)]), new THREE.MeshBasicMaterial({ color: "#1b1626", side: THREE.DoubleSide }));
  const birds = Array.from({ length: 22 }, () => {
    const g = new THREE.Group();
    const l = wing(-1);
    const R = wing(1);
    g.add(l, R);
    scene.add(g);
    return { g, l, R, a: r(), b: r(), c: r() };
  });
  const T0 = 15;
  const mel = new Melody(by("viv").slice(0, 7).map((e) => e.t), "#fff0a8", 0.13);
  scene.add(mel.group);
  const beats = by("viv").map((e) => e.t);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const ZERO = new THREE.Vector3(1e-4, 1e-4, 1e-4);
  const LEAF = [["#ffa9cc", "#ffd9e8"], ["#4f9a2c", "#a5c93c"], ["#ff6a1f", "#ffb428"], ["#e8f0ff", "#ffffff"]].map((p) => p.map((c) => new THREE.Color(c)));
  const AIR = ["#ffb0d0", "#ffe680", "#ff7a22", "#ffffff"].map((c) => new THREE.Color(c));
  return {
    scene, camera,
    update: (t) => {
      const l = t - T0;
      const season = clamp(l / 2.75, 0, 3);
      u.t.value = t;
      u.season.value = season;
      const b = pulse(beats, t, 5);
      u.gust.value = 0.25 + b * 0.55;
      const z = 7 - l * 1.75;
      camera.position.set(Math.sin(l * 0.5) * 0.9, hill(0, z) + 1.55 + 0.25 * Math.sin(l * 0.8), z);
      camera.lookAt(Math.sin(l * 0.5 + 0.5) * 1.2, hill(0, z - 12) + 2.7, z - 12);
      const si = Math.min(2, Math.floor(season));
      const sk = ramp(season - si, 0.55, 1);
      air.mat.color.copy(AIR[si]).lerp(AIR[si + 1], sk);
      air.mat.size = 0.13 + 0.05 * (season > 2.5 ? 1 : 0.6);
      air.update(t);
      fs.forEach((f, i) => {
        const g = out(ramp(l, f.at * 2.2 - 0.5, f.at * 2.2 + 0.3)) * (1 - ramp(season, 1.6 + f.at * 0.5, 2 + f.at * 0.5));
        const sw = Math.sin(t * 3.2 + f.x * 0.35 + f.z * 0.28) * 0.1 + u.gust.value * 0.12;
        q.setFromEuler(new THREE.Euler(-0.55, f.ro, sw));
        const s = f.s * g * (1 + b * 0.18) + 1e-4;
        m4.compose(new THREE.Vector3(f.x + sw, f.y, f.z), q, new THREE.Vector3(s, s, s));
        fl.setMatrixAt(i, m4);
        m4.compose(new THREE.Vector3(f.x + sw, f.y + 0.01, f.z + 0.02), q, new THREE.Vector3(s, s, s));
        cores.setMatrixAt(i, m4);
      });
      fl.instanceMatrix.needsUpdate = cores.instanceMatrix.needsUpdate = true;
      const c = new THREE.Color();
      blobs.forEach((o, i) => {
        const bare = o.r < 0.55 ? 1 - ramp(season, 2.1 + o.r * 0.5, 2.5 + o.r * 0.5) : 1 - 0.45 * ramp(season, 2.5, 3);
        const s = o.s * bare * (1 + 0.05 * Math.sin(t * 3 + o.r * 30) + b * 0.05);
        m4.compose(o.p, q.setFromEuler(new THREE.Euler(o.r * 6, o.r * 11, 0)), s > 0.01 ? new THREE.Vector3(s, s, s) : ZERO);
        leaves.setMatrixAt(i, m4);
        const pick = (k: number) => LEAF[k][o.r > 0.5 ? 1 : 0];
        leaves.setColorAt(i, c.copy(pick(si)).lerp(pick(si + 1), sk));
      });
      leaves.instanceMatrix.needsUpdate = true;
      if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
      birds.forEach((o, i) => {
        const x = ((o.a + t * (0.07 + 0.02 * o.b)) % 1) * 44 - 22;
        o.g.position.set(x, hill(0, z) + 6 + o.b * 5 + Math.sin(t * 1.4 + i) * 0.5, z - 18 - o.c * 14);
        o.g.rotation.set(0.25, -1.2, 0.15 * Math.sin(t + i));
        const f = Math.sin(t * 17 + i * 1.9) * 0.75;
        o.l.rotation.z = -f;
        o.R.rotation.z = f;
      });
      mel.group.position.set(camera.position.x * 0.6, camera.position.y + 0.72, z - 6.2);
      mel.update(t, 2.9, 0.9, 0.07);
    },
  };
};

/* ================= Bach: cathedral ================= */
export const makeBach = (): World => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#050302");
  scene.fog = new THREE.Fog("#1c0f05", 16, 78);
  const camera = cam(62);
  const T0 = 26;
  const stone = new THREE.MeshStandardMaterial({ color: "#c9a271", roughness: 0.75 });
  const colGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.34, 0.38, 9, 12).translate(0, 4.5, 0),
    ...[0, 1, 2, 3].map((k) => new THREE.CylinderGeometry(0.13, 0.13, 9, 8).translate(Math.cos((k * Math.PI) / 2 + 0.785) * 0.42, 4.5, Math.sin((k * Math.PI) / 2 + 0.785) * 0.42)),
    new THREE.CylinderGeometry(0.72, 0.42, 0.5, 12).translate(0, 9.1, 0), new THREE.CylinderGeometry(0.55, 0.75, 0.6, 8).translate(0, 0.3, 0),
  ]);
  const archCurve = (w: number, h: number) => {
    const p: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) { const a = (i / 16) * (Math.PI / 3); p.push(new THREE.Vector3(w - 2 * w * Math.cos(a), (Math.sin(a) / Math.sin(Math.PI / 3)) * h, 0)); }
    const q = p.slice(0, -1).reverse().map((v) => new THREE.Vector3(-v.x, v.y, 0));
    return [...p, ...q];
  };
  const nave = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archCurve(4.2, 5.6)), 48, 0.17, 7);
  const diag = mergeGeometries([1, -1].map((s) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archCurve(4.2, 5.6).map((v) => new THREE.Vector3(v.x, v.y, (s * v.x * 2.5) / 4.2))), 48, 0.1, 6)));
  const side = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(archCurve(2.5, 2.9)), 32, 0.13, 6).rotateY(Math.PI / 2);
  const BAYS = 16;
  const world = new THREE.Group();
  const cols = new THREE.InstancedMesh(colGeo, stone, BAYS * 2);
  const ribs = new THREE.InstancedMesh(nave, stone, BAYS);
  const dia = new THREE.InstancedMesh(diag, stone, BAYS);
  const sides = new THREE.InstancedMesh(side, stone, BAYS * 2);
  [cols, ribs, dia, sides].forEach((m) => { m.frustumCulled = false; world.add(m); });
  // stained glass
  const GLASS = /* glsl */ `vec3 hue(float h){return .5+.5*cos(6.2831*(h+vec3(0.,.33,.67)));}
    vec4 cell(vec2 p){vec2 i=floor(p),f=fract(p);float a=9.,b=9.;vec2 id=i;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y);vec2 o=vec2(h21(i+g),h21(i+g+7.7));float e=length(g+o-f);if(e<a){b=a;a=e;id=i+g;}else if(e<b)b=e;}return vec4(id,a,b-a);}`;
  const glassU = { lit: { value: 0 }, t: { value: 0 } };
  const winShape = new THREE.Shape(archCurve(1.05, 1.7).map((v) => new THREE.Vector2(v.x, v.y + 3.6)));
  winShape.lineTo(1.05, 0);
  winShape.lineTo(-1.05, 0);
  const winGeo = new THREE.ShapeGeometry(winShape, 24);
  const winMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: glassU,
    vertexShader: "varying vec2 p;varying vec3 w;void main(){p=position.xy;vec4 q=modelMatrix*vec4(position,1.);w=q.xyz;gl_Position=projectionMatrix*viewMatrix*q;}",
    fragmentShader: `uniform float lit,t;varying vec2 p;varying vec3 w;${NOISE}${GLASS}void main(){vec4 c=cell(p*vec2(3.2,2.6)+floor(w.z)*3.);float h=h21(c.xy+3.);
      vec3 k=mix(vec3(.9,.10,.05),vec3(.05,.2,1.),step(.45,h));k=mix(k,vec3(1.,.6,.08),step(.75,h));k=mix(k,vec3(.05,.7,.35),step(.92,h));
      float e=smoothstep(.03,.09,c.w)*smoothstep(.02,.06,abs(p.x));float on=smoothstep(0.,1.,lit*16.+3.+w.z*.2);
      gl_FragColor=vec4(k*e*(.7+.6*h21(c.xy))*on*1.9*exp(w.z*.004),1.);}`,
  });
  for (let i = 0; i < BAYS; i++) for (const s of [-1, 1]) {
    const m = new THREE.Mesh(winGeo, winMat);
    m.position.set(s * 5.4, 2.6, -i * 5 - 2.5);
    m.rotation.y = (-s * Math.PI) / 2;
    world.add(m);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(5, 15), new THREE.MeshStandardMaterial({ color: "#4a3018", roughness: 1 }));
    wall.position.set(s * 5.5, 7, -i * 5 - 2.5);
    wall.rotation.y = (-s * Math.PI) / 2;
    world.add(wall);
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(2, 11), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { ...glassU, c: { value: new THREE.Color(i % 3 ? "#ffb45a" : i % 2 ? "#5a8cff" : "#ff6a4a") } },
      vertexShader: "varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: `uniform float lit,t;uniform vec3 c;varying vec2 v;${NOISE}void main(){float a=sin(v.x*3.14)*pow(max(v.y,0.),1.5)*(1.-pow(clamp(v.y,0.,1.),14.))*(.5+.6*vn(vec2(v.x*5.,v.y*3.-t*.3)));gl_FragColor=vec4(c*a*.20*lit,1.);}`,
    }));
    shaft.position.set(s * 2.2, 3.4, -i * 5 - 2.5);
    shaft.rotation.set(0, 0, -s * 0.85);
    if (s === 1) world.add(shaft);
  }
  const END = -78;
  const rose = new THREE.Mesh(new THREE.CircleGeometry(4.6, 64), new THREE.ShaderMaterial({
    uniforms: glassU, vertexShader: "varying vec2 p;void main(){p=position.xy/4.6;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `uniform float lit,t;varying vec2 p;${NOISE}void main(){float r=length(p),a=atan(p.y,p.x)/6.2831+.5;float ring=floor(r*4.);float n=ring<1.?6.:ring*12.;float s=fract(a*n+ring*.5);
      float h=h21(vec2(floor(a*n+ring*.5),ring));vec3 k=mix(vec3(1.,.55,.08),vec3(.9,.08,.06),step(.4,h));k=mix(k,vec3(.08,.25,1.),step(.68,h));
      float e=smoothstep(.0,.10,min(s,1.-s))*smoothstep(0.,.10,min(fract(r*4.),1.-fract(r*4.)));float o=smoothstep(0.,.25,lit*1.3-r*.9);
      gl_FragColor=vec4(k*e*o*1.5+vec3(1.,.7,.3)*exp(-r*5.)*lit*.5,1.);}`,
  }));
  rose.position.set(0, 9.4, END);
  const halo = glow("#ff9a3c", 20, 0.22);
  halo.position.set(0, 9.4, END + 1);
  world.add(rose, halo);
  scene.add(world);
  // floor reflection
  const mirror = world.clone(true);
  mirror.scale.y = -1;
  const clones = mirror.children;
  mirror.traverse((o) => { if (o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial && o.material.blending === THREE.AdditiveBlending) o.visible = false; });
  world.children.forEach((o, i) => { if (o instanceof THREE.InstancedMesh) (clones[i] as THREE.InstancedMesh).instanceMatrix = o.instanceMatrix; });
  scene.add(mirror);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 100).rotateX(-Math.PI / 2).translate(0, 0, -40), new THREE.ShaderMaterial({
    transparent: true, vertexShader: "varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: "varying vec3 p;void main(){vec2 q=p.xz*.8;q=mat2(.707,-.707,.707,.707)*q;float c=mod(floor(q.x)+floor(q.y),2.);vec2 g=abs(fract(q)-.5);float l=smoothstep(.47,.5,max(g.x,g.y));gl_FragColor=vec4(mix(vec3(.02,.012,.006),vec3(.075,.05,.028),c)+l*.01,.80);}",
  }));
  scene.add(floor);
  scene.add(new THREE.AmbientLight("#ffcf95", 0.35));
  const lamp = new THREE.PointLight("#ffb861", 90, 34, 1.6);
  const far = new THREE.PointLight("#ff8b3a", 260, 60, 1.6);
  far.position.set(0, 9, END + 6);
  scene.add(lamp, far);
  // notes as bars of light
  const V = 4.6;
  const notes = by("b0", "b1", "b2", "b3").sort((a, b) => a.t - b.t);
  const VC: Record<string, [string, number]> = { b0: ["#fff0c0", -0.9], b1: ["#ffb52e", 0.9], b2: ["#ff6a2a", -2.1], b3: ["#e23c50", 2.1] };
  const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ fog: false }), notes.length);
  bars.frustumCulled = false;
  scene.add(bars);
  const heads = ["b0", "b1", "b2", "b3"].map((v) => { const g = glow(VC[v][0], 1.2, 1.4); scene.add(g); return { g, v, list: by(v) }; });
  const y = (m: number) => 1 + (m - 36) * 0.082;
  const mel = new Melody([0, 1, 2, 3, 4, 5, 6].map((b) => T0 + b * 0.55), "#ffd98a", 0.13);
  scene.add(mel.group);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const all = notes.map((n) => n.t);
  const dustSeed = Array.from({ length: 400 }, (_, i) => rng(i + 40)()).map((a, i) => [a, rng(i + 900)(), rng(i + 1700)()]);
  const dust = new Dust(400, 0.06, "#ffcf8a", (i, t, o) => { const [a, b, c] = dustSeed[i]; o.set((a - 0.5) * 9 + Math.sin(t * 0.5 + b * 9) * 0.3, ((b + t * 0.01) % 1) * 9, camera.position.z - c * 26); }, true, 0.7);
  scene.add(dust.points);
  return {
    scene, camera,
    update: (t) => {
      const l = t - T0;
      const zc = 7 - l * V * 0.98;
      const p = pulse(all, t, 9);
      glassU.t.value = t;
      glassU.lit.value = ramp(l, 0.2, 7) * (0.9 + 0.25 * p);
      const place = (m: THREE.InstancedMesh, i: number, x: number, yy: number, z: number, s: number, sy = s) => { m4.compose(new THREE.Vector3(x, yy, z), q.identity(), new THREE.Vector3(s + 1e-4, sy + 1e-4, s + 1e-4)); m.setMatrixAt(i, m4); };
      for (let i = 0; i < BAYS; i++) {
        const at = i * 0.42 - 0.5;
        const g = back(ramp(l, at, at + 0.6));
        place(cols, i * 2, -4.2, 0, -i * 5, 1, g);
        place(cols, i * 2 + 1, 4.2, 0, -i * 5, 1, g);
        const a = out(ramp(l, at + 0.5, at + 1.1));
        place(ribs, i, 0, 9.2, -i * 5, a);
        const d = out(ramp(l, at + 0.8, at + 1.5));
        place(dia, i, 0, 9.2, -i * 5 - 2.5, d);
        place(sides, i * 2, -4.2, 6.2 + 3 * 0, -i * 5 - 2.5, a);
        place(sides, i * 2 + 1, 4.2, 6.2, -i * 5 - 2.5, a);
      }
      [cols, ribs, dia, sides].forEach((m) => { m.instanceMatrix.needsUpdate = true; });
      const nowZ = zc - 8.5;
      notes.forEach((n, i) => {
        const on = ramp(t, n.t, n.t + Math.max(0.05, n.d));
        const len = n.d * V * 0.98 * on;
        const z0 = nowZ + (t - n.t) * V * 0.98;
        m4.compose(new THREE.Vector3(VC[n.s][1], y(n.m), z0 - len / 2), q.identity(), t >= n.t && z0 - len < zc - 2.6 ? new THREE.Vector3(0.13 * clamp((zc - 1.5 - z0) / 4), 0.09 * clamp((zc - 1.5 - z0) / 4), Math.max(0.02, len - 0.05)) : new THREE.Vector3(1e-4, 1e-4, 1e-4));
        bars.setMatrixAt(i, m4);
        bars.setColorAt(i, new THREE.Color(VC[n.s][0]).multiplyScalar(0.8 + 1.4 * Math.exp(-Math.max(0, t - n.t) * 6)));
      });
      bars.instanceMatrix.needsUpdate = true;
      if (bars.instanceColor) bars.instanceColor.needsUpdate = true;
      heads.forEach(({ g, v, list }) => {
        const past = list.filter((n) => n.t <= t);
        const n = past[past.length - 1];
        g.visible = Boolean(n) && t < n.t + n.d + 0.15;
        if (n) { g.position.set(VC[v][1], y(n.m), nowZ); g.scale.setScalar(0.9 + 1.4 * Math.exp(-(t - n.t) * 8)); }
      });
      dust.update(t);
      camera.position.set(Math.sin(l * 0.45) * 0.8, 3.1 + 0.6 * Math.sin(l * 0.3), zc);
      camera.lookAt(0, 4.6 + 1.6 * ease(ramp(l, 6, 10.5)), zc - 13);
      lamp.position.set(0, 5.5, zc - 7);
      mel.group.position.set(0, camera.position.y + 2.2, zc - 6.8);
      mel.update(t, 2.9, 0.8, 0.05);
    },
  };
};
