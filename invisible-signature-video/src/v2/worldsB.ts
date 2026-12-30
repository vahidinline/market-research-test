import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Dust, Melody, NOISE, World, by, cam, clamp, dome, ease, glow, mix, out, pulse, ramp, rng } from "./kit";

/* ================= Beethoven: storm at sea ================= */
const WAVES = [[0.09, 0.05, 1.1, 1.0], [-0.06, 0.13, 1.4, 0.7], [0.19, 0.11, 2.0, 0.36], [0.13, -0.24, 2.4, 0.26], [0.42, 0.3, 3.3, 0.11]];
const sea = (x: number, z: number, t: number, a: number) => WAVES.reduce((s, [kx, kz, w, h]) => s + (1 - Math.abs(Math.sin((x * kx + z * kz + t * w * 0.6)))) * h * 2 - h, 0) * a;
export const makeBeethoven = (): World => {
  const scene = new THREE.Scene();
  const camera = cam(55);
  const T0 = 37;
  const u = { t: { value: 0 }, amp: { value: 0 }, flash: { value: 0 }, storm: { value: 0 }, bx: { value: 0 } };
  const sky = `uniform float t,flash,storm,bx;void main(){vec2 q=d.xz/(abs(d.y)+.22);float n=fbm(q*1.3+vec2(t*.10,t*.03));float m=fbm(q*2.6+n*1.8-vec2(t*.16,0.));
    float c=n*.6+m*.6;vec3 calm=mix(vec3(.50,.24,.16),vec3(.05,.07,.16),smoothstep(0.,.45,d.y))*(.6+.7*c);
    vec3 k=mix(vec3(.007,.010,.028),vec3(.085,.10,.17),smoothstep(.42,.95,c));k+=vec3(.55,.05,.02)*exp(-max(d.y,0.)*7.)*(.35+.9*m);
    float L=exp(-3.*length(vec2(d.x-bx,d.y-.45)));k+=vec3(.75,.80,1.2)*flash*(L*2.2+.25)*(.3+1.3*c);
    gl_FragColor=vec4(mix(calm,k,storm),1.);}`;
  scene.add(dome(sky, u));
  const seaGeo = new THREE.PlaneGeometry(170, 150, 300, 280).rotateX(-Math.PI / 2).translate(0, 0, -58);
  const water = new THREE.Mesh(seaGeo, new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: `uniform float t,amp;varying vec3 p,n;varying float dist,hh;
      float W(vec2 q){float s=0.;${WAVES.map(([a, b, w, h]) => `s+=(1.-abs(sin(q.x*${a.toFixed(3)}+q.y*${b.toFixed(3)}+t*${(w * 0.6).toFixed(3)})))*${(h * 2).toFixed(3)}-${h.toFixed(3)};`).join("")}return s*amp;}
      void main(){vec3 q=position;q.y=W(q.xz);float e=.12;n=normalize(vec3(q.y-W(q.xz+vec2(e,0.)),e,q.y-W(q.xz+vec2(0.,e))));hh=q.y;p=q;vec4 m=modelViewMatrix*vec4(q,1.);dist=-m.z;gl_Position=projectionMatrix*m;}`,
    fragmentShader: `uniform float t,amp,flash,storm,bx;varying vec3 p,n;varying float dist,hh;${NOISE}void main(){
      vec2 r=p.xz*1.5;vec3 N=normalize(n+vec3(fbm(r+t*.7)-.5,0.,fbm(r.yx-t*.6)-.5)*.75);vec3 V=normalize(cameraPosition-p);float F=pow(1.-max(dot(N,V),0.),4.);
      vec3 deep=mix(vec3(.010,.035,.07),vec3(.003,.012,.030),storm);vec3 ref=mix(vec3(.42,.24,.20),vec3(.09,.05,.07),storm)+vec3(.65,.72,1.1)*flash*.9;
      vec3 c=mix(deep,ref,F*.85+.05);c+=vec3(.02,.13,.15)*smoothstep(.0,2.6,hh)*(.5+flash);
      vec3 S=normalize(vec3(bx*1.6,.45,-1.));c+=mix(vec3(1.,.55,.25)*.5,vec3(.9,.95,1.3)*flash*2.5,storm)*pow(max(dot(reflect(-V,N),S),0.),40.);
      float foam=smoothstep(.85,1.9,hh/max(amp,.3)+fbm(p.xz*1.8+t*.5)*1.1-.35)*smoothstep(.35,.9,amp);foam*=.35+.9*fbm(p.xz*5.-t);c=mix(c,vec3(.50,.56,.66)*(.32+flash*1.5),clamp(foam,0.,1.));
      float f=smoothstep(22.,95.,dist);c=mix(c,mix(vec3(.38,.19,.14),vec3(.11,.028,.03),storm)+vec3(.3,.33,.5)*flash,f);gl_FragColor=vec4(c,1.);}`,
  }));
  water.frustumCulled = false;
  scene.add(water);
  // ship
  const ship = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: "#3a2114", roughness: 0.9 });
  const hs = new THREE.Shape();
  hs.moveTo(-2.1, 0.75); hs.quadraticCurveTo(-1.9, -0.35, -1.2, -0.5); hs.lineTo(1.2, -0.5); hs.quadraticCurveTo(2.1, -0.2, 2.6, 0.75); hs.lineTo(1.6, 0.42); hs.lineTo(-1.1, 0.42); hs.lineTo(-1.25, 0.85);
  const hull = new THREE.ExtrudeGeometry(hs, { depth: 0.75, bevelEnabled: true, bevelSize: 0.14, bevelThickness: 0.24, bevelSegments: 3 }).translate(0, 0, -0.37);
  ship.add(new THREE.Mesh(hull, wood));
  const sail = new THREE.MeshStandardMaterial({ color: "#e8d9c0", side: THREE.DoubleSide, roughness: 1, emissive: "#6a2a18", emissiveIntensity: 0.4 });
  [[-0.95, 2.5, 0.8], [0.2, 3.3, 1], [1.3, 2.6, 0.8]].forEach(([x, h, s]) => {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, h, 6), wood);
    mast.position.set(x, 0.4 + h / 2, 0);
    ship.add(mast);
    [[0.36, 0.95], [0.70, 0.68]].forEach(([k, w]) => {
      const g = new THREE.PlaneGeometry(1.5 * w * s, h * 0.31, 8, 6);
      const a = g.attributes.position;
      for (let i = 0; i < a.count; i++) a.setZ(i, 0.3 * (1 - Math.pow(a.getX(i) / (0.75 * w * s), 2)) * (0.6 + a.getY(i) * -0.3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, sail);
      m.position.set(x, 0.4 + h * k, 0.02);
      m.rotation.y = 0.75;
      ship.add(m);
    });
  });
  const lantern = glow("#ff9a3c", 1.5, 2);
  lantern.position.set(-1.3, 1.15, 0.2);
  ship.add(lantern);
  const lp = new THREE.PointLight("#ff8a3c", 8, 7);
  lp.position.copy(lantern.position);
  ship.add(lp);
  scene.add(ship);
  const hemi = new THREE.HemisphereLight("#8a93c0", "#301510", 1);
  const key = new THREE.DirectionalLight("#cfd8ff", 0.6);
  key.position.set(3, 8, -4);
  scene.add(hemi, key);
  // rain
  const r = rng(5);
  const RN = 1600;
  const rs = Array.from({ length: RN }, () => [r(), r(), r(), r()]);
  const rg = new THREE.BufferGeometry();
  rg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(RN * 6), 3));
  const rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: "#a9b8e8", transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }));
  rain.frustumCulled = false;
  scene.add(rain);
  // lightning
  const sf = by("sf").filter((e) => e.t > 37 && e.t < 48).map((e) => e.t);
  const bolts = sf.map((_, k) => {
    const R = rng(k * 71 + 9);
    const geos: THREE.BufferGeometry[] = [];
    const grow = (p: THREE.Vector3, len: number, w: number, dep: number) => {
      const pts = [p.clone()];
      const n = 16;
      for (let i = 1; i <= n; i++) {
        const q = pts[i - 1].clone();
        q.y -= len / n;
        q.x += (R() - 0.5) * (len / n) * 1.9;
        q.z += (R() - 0.5) * 0.8;
        pts.push(q);
        if (dep && R() < 0.35) grow(q, len * (0.2 + R() * 0.25), w * 0.45, 0);
      }
      for (let i = 0; i < n; i++) geos.push(new THREE.TubeGeometry(new THREE.LineCurve3(pts[i], pts[i + 1]), 1, w * (1 - (0.6 * i) / n), 5));
    };
    const x = (R() - 0.5) * 17;
    grow(new THREE.Vector3(x, 27, -34), 28, 0.15, 1);
    const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshBasicMaterial({ color: new THREE.Color("#d5deff"), transparent: true, blending: THREE.AdditiveBlending, fog: false }));
    scene.add(m);
    return { m, x };
  });
  const motif = by("v").filter((e) => e.t > 43 && e.t < 47.2).map((e) => e.t);
  const mel = new Melody([37.45, 37.82, 38.19, 38.56, 39.1, 39.55, 40.0], "#ff8a70", 0.19);
  scene.add(mel.group);
  const all = [...sf, ...motif];
  return {
    scene, camera,
    update: (t) => {
      const l = t - T0;
      const storm = ramp(t, sf[0], sf[0] + 0.12);
      const lull = ease(ramp(t, 40.7, 41.5)) * (1 - ramp(t, 43.05, 43.2));
      const p = pulse(sf, t, 3.2);
      const k = pulse(motif, t, 6);
      u.t.value = t * 1.6;
      u.storm.value = storm;
      const amp = mix(0.22, mix(1.15, 0.6, lull) + 0.1 * p, storm);
      u.amp.value = amp;
      let flash = 0;
      bolts.forEach(({ m, x }, i) => {
        const a = t - sf[i];
        m.visible = a >= 0 && a < 0.42;
        if (m.visible) {
          const f = 0.8 * Math.exp(-a * 5.5);
          (m.material as THREE.MeshBasicMaterial).color.set("#d5deff").multiplyScalar(6 * f + 0.4);
          u.bx.value = x / 34;
          flash = Math.max(flash, f * 0.55);
        }
      });
      flash = Math.max(flash, k * 0.2);
      u.flash.value = flash;
      const sx = 0.5 - l * 0.1;
      const sz = -9.5;
      const T = t * 1.6;
      const h = (dx: number, dz: number) => sea(sx + dx, sz + dz, T, amp);
      ship.position.set(sx, (h(0, 0) + h(1.4, 0) + h(-1.4, 0)) / 3 + 0.25, sz);
      ship.rotation.set(0.10 * Math.sin(t * 1.9) * (0.3 + storm), 0.35, clamp(Math.atan2(h(1.8, 0) - h(-1.8, 0), 3.6), -0.5, 0.5));
      hemi.intensity = 1 + 5 * flash;
      key.intensity = 0.6 + 9 * flash;
      rain.visible = storm > 0;
      const a = rg.attributes.position.array as Float32Array;
      rs.forEach(([x, y, z, w], i) => {
        const yy = ((y - t * (1.5 + w * 0.5) + 400) % 1) * 15 - 2;
        const xx = (x - 0.5) * 18 - yy * 0.28;
        const zz = 5 - z * 19;
        a.set([xx, yy, zz, xx - 0.14, yy + 0.55 + w * 0.3, zz], i * 6);
      });
      rg.attributes.position.needsUpdate = true;
      const shake = (p * 0.22 + k * 0.05) * storm;
      const R = rng(Math.floor(t * 30));
      camera.position.set(Math.sin(l * 0.35) * 1.6 + (R() - 0.5) * shake, 2.9 + storm * 0.6 + Math.sin(t * 0.9) * 0.3 * (0.4 + storm) + (R() - 0.5) * shake, 4.5 - l * 0.33);
      camera.lookAt(sx * 0.6, 2.4, sz);
      camera.rotateZ(Math.sin(t * 0.8) * 0.045 * (0.3 + storm) + (R() - 0.5) * shake * 0.08);
      mel.group.position.set(0, 4.7, -8);
      mel.update(t, 4.9, 1.4, 0.1 + 0.1 * storm);
      void all;
    },
  };
};

/* ================= Chopin: nocturne ================= */
const grandPiano = () => {
  const g = new THREE.Group();
  const s = new THREE.Shape();
  s.moveTo(-1.1, 0); s.lineTo(1.1, 0); s.lineTo(1.1, 0.9); s.bezierCurveTo(1.1, 1.6, 0.35, 1.5, 0.25, 2.3); s.bezierCurveTo(0.15, 3.05, -1.1, 3.1, -1.1, 2.3);
  const black = new THREE.MeshPhysicalMaterial({ color: "#0b0c14", roughness: 0.22, metalness: 0.1, clearcoat: 1 });
  const ex = (d: number) => new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, curveSegments: 24 }).rotateX(-Math.PI / 2);
  const body = new THREE.Mesh(ex(0.36), black);
  body.position.y = 1;
  const inner = new THREE.Mesh(new THREE.ShapeGeometry(s, 24).rotateX(-Math.PI / 2).scale(0.9, 1, 0.92), new THREE.MeshStandardMaterial({ color: "#e0a24a", emissive: "#ff9a30", emissiveIntensity: 0.85, metalness: 0.6, roughness: 0.4 }));
  inner.position.set(0, 1.42, -0.12);
  const lid = new THREE.Group();
  const lm = new THREE.Mesh(ex(0.04), black);
  lm.position.x = 1.1;
  lid.add(lm);
  lid.position.set(-1.1, 1.44, 0);
  lid.rotation.z = 0.85;
  const kb = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.07, 0.36), new THREE.MeshStandardMaterial({ color: "#fff8ea", emissive: "#8a7a60", emissiveIntensity: 0.4 }));
  kb.position.set(0, 1.14, 0.2);
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.12, 0.5), black);
  shelf.position.set(0, 1.04, 0.22);
  g.add(body, inner, lid, shelf, kb);
  const bk: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 35; i++) if (![2, 6].includes(i % 7)) bk.push(new THREE.BoxGeometry(0.03, 0.06, 0.2).translate(-0.97 + i * 0.0571, 1.2, 0.12));
  g.add(new THREE.Mesh(mergeGeometries(bk), black));
  for (const [x, z] of [[-0.9, -0.2], [0.9, -0.2], [-0.45, -2.3]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.055, 1, 10), black);
    leg.position.set(x, 0.5, z);
    g.add(leg);
  }
  const prop = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.45, 5), black);
  prop.position.set(0.55, 2.05, -0.9);
  prop.rotation.z = 0.35;
  const bench = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 0.4), black);
  bench.position.set(0, 0.62, 1.15);
  g.add(prop, bench);
  for (const x of [-0.4, 0.4]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.6, 0.3), black); b.position.set(x, 0.3, 1.15); g.add(b); }
  return g;
};
export const makeChopin = (): World => {
  const scene = new THREE.Scene();
  const camera = cam(52);
  const T0 = 48;
  const u = { t: { value: 0 } };
  const MOON = "normalize(vec3(.20,.36,-1.))";
  scene.add(dome(`uniform float t;void main(){vec3 e=vec3(d.x,abs(d.y),d.z);vec3 c=mix(vec3(.10,.15,.34),vec3(.006,.010,.045),pow(clamp(e.y*1.6,0.,1.),.55));
    vec3 M=${MOON};float a=dot(e,M);float disc=smoothstep(.9940,.9944,a);vec2 q=(e.xy-M.xy)*22.;float cr=fbm(q*1.1+4.)*.6+fbm(q*3.)*.3;
    c+=disc*vec3(.95,.90,.76)*(.12+1.05*cr);c+=vec3(.35,.45,.85)*(pow(max(a,0.),90.)*.30+pow(max(a,0.),9.)*.10);
    vec2 s=vec2(atan(e.x,-e.z),e.y)*46.;vec2 i=floor(s);float h=h21(i);vec2 o=fract(s)-.5-(vec2(h21(i+3.),h21(i+8.))-.5)*.7;
    c+=(1.-disc)*vec3(.9,.95,1.2)*step(.80,h)*smoothstep(.10,.0,length(o))*(.6+.5*sin(t*2.5+h*90.))*1.6;
    float cl=fbm(vec2(s.x*.07+t*.02,s.y*.22));c=mix(c,vec3(.10,.13,.26)+vec3(.4,.42,.5)*pow(max(a,0.),14.),smoothstep(.52,.85,cl)*.6*(1.-disc*.55));gl_FragColor=vec4(c,1.);}`, u));
  const real = new THREE.Group();
  const layer = (z: number, h: number, seed: number, color: string) => {
    const s = new THREE.Shape();
    s.moveTo(-90, -1);
    for (let i = 0; i <= 160; i++) {
      const x = -90 + (i / 160) * 180;
      const n = Math.abs(Math.sin(x * 0.05 + seed)) * 0.6 + Math.abs(Math.sin(x * 0.13 + seed * 2)) * 0.28 + Math.abs(Math.sin(x * 0.41 + seed * 3)) * 0.09;
      s.lineTo(x, 0.4 + h * n * (0.55 + 0.45 * Math.min(1, Math.abs(x - 6) / 26)));
    }
    s.lineTo(90, -1);
    const m = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshBasicMaterial({ color, fog: false }));
    m.position.z = z;
    real.add(m);
  };
  layer(-95, 24, 1.3, "#22305e"); layer(-72, 14, 4.1, "#141d42"); layer(-52, 7, 2.2, "#0a1029");
  const piano = grandPiano();
  piano.rotation.y = 0.6;
  piano.scale.setScalar(1.12);
  real.add(piano);
  scene.add(real);
  const mir = real.clone(true);
  mir.scale.y = -1;
  scene.add(mir);
  const rh = by("cho", "orn").filter((e) => e.t > 48 && e.t < 59.5);
  const ripples = Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, -99, 0));
  const water = new THREE.Mesh(new THREE.PlaneGeometry(260, 260).rotateX(-Math.PI / 2).translate(0, 0, -60), new THREE.ShaderMaterial({
    transparent: true, uniforms: { ...u, rp: { value: ripples } },
    vertexShader: "varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `uniform float t;uniform vec4 rp[12];varying vec3 p;${NOISE}void main(){vec3 V=normalize(cameraPosition-p);float ds=length(cameraPosition-p);
      vec2 g=vec2(fbm(p.xz*vec2(1.1,2.6)+t*.35)-.48,fbm(p.xz*vec2(1.3,3.)-t*.3)-.48)*.24;float ring=0.;
      for(int i=0;i<12;i++){float a=t-rp[i].z;if(a<0.||a>4.)continue;float r=length(p.xz-rp[i].xy);float w=r-a*2.1;float k=exp(-w*w*9.)*exp(-a*.9);ring+=k;g+=normalize(p.xz-rp[i].xy+.001)*sin(w*9.)*k*.35;}
      vec3 N=normalize(vec3(g.x,1.,g.y));vec3 R=reflect(-V,N);vec3 M=${MOON};float m=pow(max(dot(R,M),0.),260.)*2.2+pow(max(dot(R,M),0.),30.)*.14;
      vec3 c=vec3(.004,.008,.026)+vec3(.95,.98,1.1)*m+vec3(1.,.66,.28)*ring*.75;float F=pow(1.-max(dot(N,V),0.),3.);
      gl_FragColor=vec4(c,clamp(.80-.38*F+m*.4+ring*.3,0.,1.));}`,
  }));
  scene.add(water);
  scene.add(new THREE.HemisphereLight("#6f88d8", "#0a0d20", 1.1));
  const moon = new THREE.DirectionalLight("#cfdcff", 3.2);
  moon.position.set(5, 7, -10);
  const warm = new THREE.PointLight("#ffa64a", 14, 9);
  warm.position.set(0.2, 2.6, -0.6);
  scene.add(moon, warm);
  // each right-hand note leaves the piano as a lantern
  const r = rng(21);
  const lan = rh.map((e, i) => {
    const big = e.s === "cho";
    const c = big ? "#ffe2a0" : ["#ffc46a", "#9fc0ff", "#ffd9b0"][i % 3];
    const g = new THREE.Group();
    g.add(glow(c, big ? 1.0 : 0.5, 0.9), new THREE.Mesh(new THREE.SphereGeometry(big ? 0.1 : 0.05, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.6) })));
    const m = g.clone();
    scene.add(g, m);
    return { e, g, m, a: r() * 6.28, b: r(), big };
  });
  const flySeed = Array.from({ length: 160 }, () => [r(), r(), r(), r()]);
  const flies = new Dust(160, 0.13, "#ffd88a", (i, t, o) => {
    const [a, b, c, d] = flySeed[i];
    o.set((a - 0.5) * 16 + Math.sin(t * 0.5 + d * 30), 0.2 + b * 2.4 + Math.sin(t * 0.8 + a * 30) * 0.25, 4 - c * 18 + Math.cos(t * 0.4 + b * 30));
  }, true, 1.1);
  scene.add(flies.points);
  // foreground reeds
  const reed: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 110; i++) {
    const sd = i % 2 ? 1 : -1;
    const x = sd * (1.7 + r() * 2.6);
    const h = 0.9 + r() * 1.7;
    const lean = (r() - 0.5) * 0.7 - sd * 0.15;
    const z = 4.2 + r() * 1.8;
    const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x, -0.1, z), new THREE.Vector3(x, h * 0.6, z), new THREE.Vector3(x + lean, h, z));
    reed.push(new THREE.TubeGeometry(c, 8, 0.012, 4));
    if (r() > 0.6) reed.push(new THREE.CapsuleGeometry(0.035, 0.2, 3, 6).rotateZ(-lean * 0.5).translate(x + lean, h + 0.05, z));
  }
  const reeds = new THREE.Mesh(mergeGeometries(reed.map((g) => g.toNonIndexed())), new THREE.MeshBasicMaterial({ color: "#03050f" }));
  scene.add(reeds);
  const mel = new Melody(by("cho").filter((e) => e.t < 59).slice(0, 7).map((e) => e.t), "#cfdcff", 0.13);
  scene.add(mel.group);
  return {
    scene, camera,
    update: (t) => {
      const l = t - T0;
      u.t.value = t;
      const recent = rh.filter((e) => e.t <= t).slice(-12);
      ripples.forEach((v, i) => {
        const e = recent[i];
        if (e) { const h = Math.sin(e.t * 91.7) * 43.7; const f = h - Math.floor(h); v.set((f - 0.5) * 5, 1.2 - ((f * 7) % 1) * 4, e.t, 0); } else v.z = -99;
      });
      lan.forEach(({ e, g, m, a, b, big }) => {
        const k = t - e.t;
        g.visible = m.visible = k >= 0;
        if (k < 0) return;
        const rad = 0.3 + k * (0.32 + b * 0.25);
        g.position.set(Math.cos(a + k * 0.35) * rad, 1.7 + k * (0.62 + b * 0.3), -0.8 + Math.sin(a + k * 0.35) * rad);
        g.scale.setScalar((big ? 1 : 0.8) * (1 + 1.6 * Math.exp(-k * 5)));
        m.position.set(g.position.x, -g.position.y, g.position.z);
        m.scale.copy(g.scale).multiplyScalar(0.8);
      });
      warm.intensity = 11 + 22 * pulse(rh.map((e) => e.t), t, 4);
      flies.update(t);
      const a = -0.42 + l * 0.055;
      const d = 9.4 - l * 0.22;
      camera.position.set(Math.sin(a) * d, 1.9 + l * 0.05, Math.cos(a) * d);
      camera.lookAt(0, 2.7 + l * 0.05, -0.4);
      reeds.rotation.set(0, a, Math.sin(t * 0.7) * 0.012);
      reeds.position.z = -l * 0.12;
      mel.group.position.set(0, 4.85, -0.8);
      mel.group.rotation.y = a;
      mel.update(t, 3.3, 0.95, 0.07);
    },
  };
};

/* ================= Morricone: desert duel ================= */
export const makeMorricone = (): World => {
  const scene = new THREE.Scene();
  const camera = cam(50);
  const T0 = 59.5;
  const u = { t: { value: 0 }, hit: { value: 0 } };
  scene.fog = new THREE.Fog("#e2571c", 25, 150);
  scene.add(dome(`uniform float t,hit;void main(){float y=max(d.y,0.);vec3 c=mix(vec3(1.5,.52,.10),vec3(.62,.07,.10),smoothstep(0.,.36,y));c=mix(c,vec3(.13,.02,.11),smoothstep(.28,.95,y));
    vec3 S=normalize(vec3(0.,.20,-1.));float wob=.004*sin(d.y*170.+t*5.)*smoothstep(.22,.0,y);vec3 e=normalize(d+vec3(wob,0.,0.));float a=acos(clamp(dot(e,S),-1.,1.));
    float disc=smoothstep(.232,.228,a);float band=smoothstep(.0,.18,d.y-.02);float line=smoothstep(.35,.5,abs(fract(d.y*34.-t*.12)-.5)+band*.5);
    vec3 sc=mix(vec3(1.7,.36,.06),vec3(1.7,1.05,.34),smoothstep(.02,.42,d.y));c=mix(c,sc,disc*mix(.25,1.,line));c+=vec3(1.2,.42,.10)*exp(-max(a-.22,0.)*5.5)*(.26+.35*hit);
    float n=fbm(vec2(atan(d.x,-d.z)*3.+t*.015,d.y*17.));c=mix(c,vec3(1.35,.42,.16),smoothstep(.55,.8,n)*.55*smoothstep(.12,.3,d.y)*(1.-disc));gl_FragColor=vec4(c,1.);}`, u));
  const dune = (x: number, z: number) => Math.sin(x * 0.07 + z * 0.03) * 0.5 + Math.sin(z * 0.11 + x * 0.02) * 0.35 + Math.max(0, Math.abs(x) - 7) * 0.09;
  const gg = new THREE.PlaneGeometry(260, 220, 130, 130).rotateX(-Math.PI / 2).translate(0, 0, -88);
  const gp = gg.attributes.position;
  for (let i = 0; i < gp.count; i++) gp.setY(i, dune(gp.getX(i), gp.getZ(i)) * clamp((-gp.getZ(i) + 8) / 14 + Math.abs(gp.getX(i)) / 12));
  scene.add(new THREE.Mesh(gg, new THREE.ShaderMaterial({
    uniforms: u, vertexShader: "varying vec3 p;varying float ds;void main(){p=position;vec4 m=modelViewMatrix*vec4(position,1.);ds=-m.z;gl_Position=projectionMatrix*m;}",
    fragmentShader: `uniform float t,hit;varying vec3 p;varying float ds;${NOISE}void main(){float n=fbm(p.xz*.5);float rp=sin(p.z*7.+fbm(p.xz*.7)*9.+p.x*1.2)*.5+.5;
      vec3 c=mix(vec3(.17,.035,.018),vec3(.62,.19,.05),n*.7+rp*.35*smoothstep(26.,3.,ds));float g=exp(-abs(p.x)*.13)*smoothstep(0.,-45.,p.z);c+=vec3(1.1,.40,.08)*g*(.55+.4*rp);
      float w=.26+.022*(5.-p.z);float sh=smoothstep(w,w*.55,abs(p.x))*smoothstep(-.6,.2,p.z);c*=1.-.86*sh;c=mix(c,vec3(1.35,.42,.10),smoothstep(22.,120.,ds)*.85);gl_FragColor=vec4(c,1.);}`,
  })));
  const r = rng(77);
  const rock = new THREE.MeshLambertMaterial({ color: "#7a2814", flatShading: true });
  const mesa = (x: number, z: number, w: number, h: number) => {
    const g = new THREE.Group();
    let y = -1;
    for (let k = 0; k < 6; k++) {
      const hh = (h / 6) * (0.7 + r() * 0.6);
      const rad = w * (k === 0 ? 1.55 : 1.05 - k * 0.055 + (k % 2) * 0.05);
      const c = new THREE.CylinderGeometry(rad * (k === 0 ? 0.72 : 0.97), rad, hh, 13, 1);
      const a = c.attributes.position;
      for (let i = 0; i < a.count; i++) { const an = Math.atan2(a.getZ(i), a.getX(i)); const j = 1 + 0.14 * Math.sin(an * 3 + x) + 0.08 * Math.sin(an * 7 + z); a.setX(i, a.getX(i) * j); a.setZ(i, a.getZ(i) * j); }
      const m = new THREE.Mesh(c, rock);
      m.position.y = y + hh / 2;
      y += hh;
      g.add(m);
    }
    g.position.set(x, 0, z);
    scene.add(g);
  };
  mesa(-27, -72, 8, 19); mesa(30, -84, 10, 23); mesa(-52, -112, 13, 28); mesa(17, -118, 6, 15); mesa(-14, -128, 5, 11); mesa(58, -120, 14, 26);
  const cactusMat = new THREE.MeshLambertMaterial({ color: "#25120f" });
  const cactus = (x: number, z: number, s: number) => {
    const g = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, px: number, py: number, rz = 0) => { const m = new THREE.Mesh(geo, cactusMat); m.position.set(px, py, 0); m.rotation.z = rz; g.add(m); };
    add(new THREE.CapsuleGeometry(0.2, 2.6, 6, 12), 0, 1.4);
    add(new THREE.CapsuleGeometry(0.13, 0.5, 5, 10), 0.4, 1.35, Math.PI / 2);
    add(new THREE.CapsuleGeometry(0.13, 0.8, 5, 10), 0.68, 1.8);
    add(new THREE.CapsuleGeometry(0.12, 0.4, 5, 10), -0.36, 1.75, Math.PI / 2);
    add(new THREE.CapsuleGeometry(0.12, 0.6, 5, 10), -0.6, 2.1);
    g.position.set(x, dune(x, z) - 0.1, z);
    g.scale.setScalar(s);
    g.rotation.y = r() - 0.5;
    scene.add(g);
  };
  cactus(-4.3, -5, 1.25); cactus(5.4, -11, 1.35); cactus(-8, -20, 1.3); cactus(3.4, -27, 1.1); cactus(12, -30, 1.5); cactus(-16, -38, 1.6);
  // the stranger
  const man = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: "#1a0c0a", roughness: 1, side: THREE.DoubleSide });
  const part = (g: THREE.BufferGeometry, x: number, y: number, z = 0, rz = 0) => { const m = new THREE.Mesh(g, dark); m.position.set(x, y, z); m.rotation.z = rz; man.add(m); return m; };
  part(new THREE.CylinderGeometry(0.095, 0.075, 0.95, 10), -0.17, 0.48, 0, -0.1);
  part(new THREE.CylinderGeometry(0.095, 0.075, 0.95, 10), 0.17, 0.48, 0, 0.1);
  part(new THREE.BoxGeometry(0.13, 0.09, 0.3), -0.22, 0.05, 0.06); part(new THREE.BoxGeometry(0.13, 0.09, 0.3), 0.22, 0.05, 0.06);
  const pg = new THREE.CylinderGeometry(0.15, 0.52, 0.86, 28, 6, true);
  const pa = pg.attributes.position;
  const pBase = Float32Array.from(pa.array);
  const poncho = part(pg, 0, 1.17);
  part(new THREE.SphereGeometry(0.21, 16, 10).scale(1.25, 0.6, 0.8), 0, 1.54);
  part(new THREE.CylinderGeometry(0.07, 0.08, 0.14, 10), 0, 1.65);
  part(new THREE.SphereGeometry(0.135, 16, 12).scale(0.9, 1.12, 1), 0, 1.79);
  const brim = new THREE.CylinderGeometry(0.40, 0.40, 0.022, 30, 1);
  const ba = brim.attributes.position;
  for (let i = 0; i < ba.count; i++) ba.setY(i, ba.getY(i) + Math.pow(Math.abs(ba.getX(i)) / 0.4, 2) * 0.09 - 0.02);
  part(brim, 0, 1.88);
  part(new THREE.CylinderGeometry(0.125, 0.175, 0.2, 18), 0, 1.98);
  part(new THREE.CapsuleGeometry(0.05, 0.42, 4, 8), 0.42, 1.0, 0.02, 0.25);
  const cig = glow("#ff7a2a", 0.14, 4);
  cig.position.set(0.09, 1.74, 0.17);
  man.add(cig);
  scene.add(man);
  // tumbleweed
  const tw = new THREE.Group();
  for (let i = 0; i < 26; i++) { const m = new THREE.Mesh(new THREE.TorusGeometry(0.28 + r() * 0.12, 0.009, 4, 26, 4 + r() * 2), cactusMat); m.rotation.set(r() * 6, r() * 6, r() * 6); tw.add(m); }
  scene.add(tw);
  const vult = Array.from({ length: 5 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.BufferGeometry().setFromPoints([[0, 0, 0.3], [0, 0, -0.3], [1.5, 0.25, -0.1], [0, 0, 0.3], [0, 0, -0.3], [-1.5, 0.25, -0.1]].map((p) => new THREE.Vector3(...(p as [number, number, number])))), new THREE.MeshBasicMaterial({ color: "#1c0810", side: THREE.DoubleSide, fog: false }));
    scene.add(m);
    return { m, a: i * 1.3 };
  });
  scene.add(new THREE.HemisphereLight("#ff9a5a", "#5a1a10", 1.3));
  const back = new THREE.DirectionalLight("#ffb060", 4);
  back.position.set(0, 5, -14);
  scene.add(back);
  const ds = Array.from({ length: 700 }, () => [r(), r(), r(), r()]);
  const dust = new Dust(700, 0.11, "#ffb070", (i, t, o) => { const [a, b, c, d] = ds[i]; o.set((((a + t * (0.10 + 0.10 * d)) % 1) - 0.5) * 24, Math.pow(b, 2.2) * 4.5 + Math.sin(t * 2 + d * 20) * 0.08, 6 - c * 24); }, true, 0.55);
  scene.add(dust.points);
  const gal = by("gal").map((e) => e.t);
  const hits = by("bell", "whip").map((e) => e.t);
  const mel = new Melody(by("mor").filter((e) => e.t < 70).slice(0, 7).map((e) => e.t), "#ffe0a0", 0.12);
  scene.add(mel.group);
  return {
    scene, camera,
    update: (t) => {
      const l = t - T0;
      u.t.value = t;
      u.hit.value = pulse(hits, t, 2.5);
      const g = pulse(gal, t, 12);
      dust.update(t);
      dust.mat.opacity = 0.7 + 0.3 * g;
      for (let i = 0; i < pa.count; i++) {
        const y = pBase[i * 3 + 1];
        const k = clamp((0.43 - y) / 0.86);
        pa.setXYZ(i, pBase[i * 3] + k * k * (0.16 + 0.08 * Math.sin(t * 6 + y * 6)) + Math.sin(t * 9 + i) * 0.012 * k, y + k * 0.05 * Math.sin(t * 7 + pBase[i * 3] * 9), pBase[i * 3 + 2]);
      }
      pa.needsUpdate = true;
      pg.computeVertexNormals();
      void poncho;
      const tx = -7 + ((l * 1.9) % 15);
      tw.position.set(tx, 0.42 + Math.abs(Math.sin(l * 4.2)) * 0.35, 1.0);
      tw.rotation.z = -l * 5;
      vult.forEach(({ m, a }, i) => { const k = t * 0.35 + a; m.position.set(Math.cos(k) * (9 + i) + 2, 21 + i * 1.7, -52 + Math.sin(k) * 9); m.rotation.set(0.35, -k, 0.25); });
      // three shots, cut on the whip cracks
      if (l < 4.67) {
        camera.position.set(-0.5 + l * 0.1, 0.62, 6.6 - l * 0.34);
        camera.lookAt(0, 2.15, 0);
      } else if (l < 10.27) {
        const k = l - 4.67;
        const a = -0.55 + k * 0.17;
        const jolt = g * 0.02;
        camera.position.set(Math.sin(a) * 3.5, 1.42 + jolt, Math.cos(a) * 3.5);
        camera.lookAt(Math.sin(a + 1.57) * 0.05, 2.05, -0.6);
      } else {
        const k = l - 10.27;
        camera.position.set(0, 2.2 + k * 1.3, 11 + k * 2.4);
        camera.lookAt(0, 3.7, -4);
      }
      const near = l >= 4.67 && l < 10.27;
      const f = new THREE.Vector3();
      camera.getWorldDirection(f);
      mel.group.position.copy(camera.position).addScaledVector(f, 6);
      mel.group.position.y += near ? 1.08 : 1.1;
      mel.group.quaternion.copy(camera.quaternion);
      mel.update(t, 2.5, 0.65, 0.04);
    },
  };
};

/* ================= Zimmer: black hole ================= */
export const makeZimmer = (): World => {
  const scene = new THREE.Scene();
  const camera = cam(50);
  const T0 = 71;
  const U = { t: { value: 0 }, g: { value: 0 }, b: { value: 0 }, k: { value: 0 }, cp: { value: new THREE.Vector3() }, cm: { value: new THREE.Matrix3() }, asp: { value: 9 / 16 } };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: U,
    vertexShader: "varying vec2 v;void main(){v=position.xy;gl_Position=vec4(position.xy,1.,1.);}",
    fragmentShader: `uniform float t,g,b,k,asp;uniform vec3 cp;uniform mat3 cm;varying vec2 v;${NOISE}
      vec3 stars(vec3 d){vec3 c=vec3(0.);for(int i=0;i<2;i++){float s=38.+float(i)*44.;vec2 q=vec2(atan(d.x,-d.z)*s*.5,d.y*s*.6);vec2 f=floor(q);float h=h21(f+float(i)*17.);vec2 o=fract(q)-.5-(vec2(h21(f+3.),h21(f+9.))-.5)*.6;
        c+=step(.72,h)*smoothstep(.13,0.,length(o))*mix(vec3(.6,.75,1.3),vec3(1.3,.9,.6),h21(f+5.))*(h-.55)*2.6;}
        float n=fbm(d.xy*2.3+3.);c+=vec3(.02,.06,.16)*pow(n,2.)*1.6+vec3(.13,.04,.02)*pow(fbm(d.yx*3.+8.),3.);return c;}
      void main(){vec3 rd=normalize(cm*vec3(v.x*.466*asp,v.y*.466,-1.));vec3 p=cp;vec3 L=cross(p,rd);float h2=dot(L,L);vec3 col=vec3(0.);float tr=1.;bool hole=false;float minr=99.;
        for(int i=0;i<150;i++){float r=length(p);minr=min(minr,r);if(r<1.){hole=true;break;}if(r>32.&&dot(p,rd)>0.)break;
          float dt=clamp(r*.075,.04,1.6);vec3 q=p+rd*dt;rd+=-1.5*h2*p/pow(r,5.)*dt;
          if(p.y*q.y<0.){vec3 x=mix(p,q,abs(p.y)/(abs(p.y)+abs(q.y)));float R=length(x.xz);if(R>2.3&&R<11.){float an=atan(x.z,x.x);float w=t*3.2/pow(R,1.1);
              vec2 uv=vec2(cos(an+w),sin(an+w))*R;float n=fbm(uv*1.3)*.55+fbm(vec2(R*5.,an*1.5+w*1.5))*.65;float fall=smoothstep(2.3,2.9,R)*pow(smoothstep(11.,2.6,R),1.7);
              float wav=.0;float rr=fract(t*2.)*9.+2.3;wav=exp(-pow((R-rr)*1.3,2.))*k;
              float dop=1.+.62*dot(normalize(vec3(-x.z,0.,x.x)),normalize(rd));vec3 c=mix(vec3(1.5,.34,.05),vec3(1.8,1.25,.75),smoothstep(7.,2.6,R)*n*1.4);
              float a=clamp(fall*(n*1.7-.15),0.,1.);col+=tr*c*a*(.55+.55*g+.7*b+wav*1.2)*dop*dop;tr*=1.-a*.75;}}
          p=q;}
        if(!hole)col+=tr*stars(normalize(rd));col+=vec3(1.4,.75,.3)*exp(-abs(minr-1.5)*8.)*(.05+.16*g+.15*b)*(hole?0.:1.);gl_FragColor=vec4(col,1.);}`,
  }));
  quad.frustumCulled = false;
  quad.renderOrder = -20;
  scene.add(quad);
  // small ship, for scale
  const ship = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: "#c9cdd8", metalness: 0.3, roughness: 0.5 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.035, 8, 40), metal);
  ship.add(ring);
  for (let i = 0; i < 12; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.13), metal); const a = (i / 12) * 6.283; m.position.set(Math.cos(a) * 0.34, Math.sin(a) * 0.34, 0); m.rotation.z = a; ship.add(m); }
  const core = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.34, 4, 10).rotateX(Math.PI / 2), metal);
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.03, 0.05), metal);
  const eng = glow("#8fc4ff", 0.5, 2);
  eng.position.z = 0.3;
  ship.add(core, spoke, eng);
  scene.add(ship, new THREE.AmbientLight("#5570a0", 0.7));
  const pl = new THREE.PointLight("#ffb060", 260, 60, 1.6);
  scene.add(pl);
  const tick = by("tick").map((e) => e.t);
  const boom = by("boom").map((e) => e.t);
  const mel = new Melody(by("zm").slice(0, 7).map((e) => e.t), "#bfe0ff", 0.15);
  scene.add(mel.group);
  const s = Array.from({ length: 260 }, (_, i) => { const r = rng(i * 13 + 2); return [r(), r(), r()]; });
  const debris = new Dust(260, 0.05, "#bcd8ff", (i, t, o) => { const [a, b, c] = s[i]; o.set((a - 0.5) * 9, (b - 0.5) * 14, -((c * 14 - (t - T0) * 0.9 + 60) % 14)).applyMatrix4(camera.matrixWorld); }, true, 1);
  scene.add(debris.points);
  return {
    scene, camera,
    update: (t) => {
      const l = t - T0;
      const g = ramp(l, 1, 11.5);
      const b = pulse(boom, t, 2.2);
      U.t.value = t;
      U.g.value = g * g;
      U.b.value = b;
      U.k.value = ramp(l, 1.5, 6);
      U.asp.value = camera.aspect;
      const a = 0.5 - l * 0.055;
      const d = mix(23, 8.6, ease(ramp(l, 0, 11.5)));
      const R = rng(Math.floor(t * 30));
      const sh = b * 0.05 * g * d * 0.12;
      camera.position.set(Math.sin(a) * d + (R() - 0.5) * sh, d * 0.13 + 0.25 + (R() - 0.5) * sh, Math.cos(a) * d);
      camera.up.set(Math.sin(0.16), Math.cos(0.16), 0);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      U.cp.value.copy(camera.position);
      U.cm.value.setFromMatrix4(camera.matrixWorld);
      ship.position.set(mix(-0.5, 0.35, l / 11.5), mix(-1.5, -0.7, l / 11.5), -mix(4.2, 7, l / 11.5)).applyMatrix4(camera.matrixWorld);
      ship.lookAt(0, 0, 0);
      ship.rotateZ(Math.floor(t * 2) * 0.26 + out(clamp((t * 2) % 1) * 1) * 0.26);
      debris.update(t);
      mel.group.position.set(0, 0.98, -6).applyMatrix4(camera.matrixWorld);
      mel.group.quaternion.copy(camera.quaternion);
      mel.update(t, 2.6, 0.7, 0.06 + 0.04 * pulse(tick, t, 8));
    },
  };
};
