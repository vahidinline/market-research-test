import score from "./data/score.json";

export const W = 1080;
export const H = 1920;
const CX = W / 2;
const MID = 900;
type Ev = { s: string; t: number; d: number; m: number };
type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];
const events = score.events as Ev[];
const by = (...s: string[]) => events.filter((e) => s.includes(e.s));
export const GOLD = "#f2c14e";
export const RED = "#ff4d3d";
export const ICE = "#7cc4ff";
export const WARM = "#ff9a3c";
const VOICES = ["#fff0c2", "#f2c14e", "#d98b2b", "#a65f2a"];

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ramp = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const ease = (x: number) => x * x * (3 - 2 * x);
const out = (x: number) => 1 - Math.pow(1 - x, 3);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const rnd = (n: number) => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};
const level = (t: number) => {
  const i = clamp(Math.floor(t * 30), 0, score.level.length - 1);
  return score.level[i];
};
// Energy since the latest event in a list: 1 at the hit, decaying afterwards.
const pulse = (list: Ev[], t: number, decay: number) => {
  let v = 0;
  for (const e of list) if (e.t <= t) v = Math.max(v, Math.exp(-(t - e.t) * decay));
  return v;
};

const stroke = (c: Ctx, pts: Pt[], color: string, w: number, glow = 1, a = 1) => {
  if (pts.length < 2) return;
  c.save();
  c.strokeStyle = color;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.globalCompositeOperation = "lighter";
  const passes: [number, number][] = [[w * 7, 0.05 * glow], [w * 3.2, 0.14 * glow], [w, 1]];
  for (const [lw, al] of passes) {
    c.globalAlpha = al * a;
    c.lineWidth = lw;
    c.beginPath();
    pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.stroke();
  }
  c.restore();
};
const dot = (c: Ctx, x: number, y: number, r: number, color: string, a = 1, glow = 5) => {
  c.save();
  c.globalCompositeOperation = "lighter";
  const g = c.createRadialGradient(x, y, 0, x, y, r * glow);
  g.addColorStop(0, color);
  g.addColorStop(1, "transparent");
  c.globalAlpha = a * 0.45;
  c.fillStyle = g;
  c.fillRect(x - r * glow, y - r * glow, r * glow * 2, r * glow * 2);
  c.globalAlpha = a;
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, 7);
  c.fill();
  c.restore();
};

// The recurring line, displaced by the real audio waveform.
const waveLine = (t: number, amp: number, y = MID): Pt[] => {
  const w = score.wave[clamp(Math.floor(t * 30), 0, score.wave.length - 1)];
  const n = w.length;
  return w.map((v, i) => {
    const s = (w[Math.max(0, i - 1)] + 2 * v + w[Math.min(n - 1, i + 1)]) / 4;
    return [(i / (n - 1)) * W, y + s * amp * Math.pow(Math.sin((i / (n - 1)) * Math.PI), 1.2)];
  });
};

/* ---------- signature ---------- */
export const SIG: Pt[] = (() => {
  const key: Pt[] = [
    [190, 960], [250, 800], [330, 660], [365, 700], [320, 880], [290, 1050], [255, 1120], [215, 1060], [300, 930],
    [400, 880], [440, 920], [400, 970], [380, 920], [450, 870], [490, 950], [520, 880], [550, 950], [585, 870],
    [640, 700], [665, 650], [640, 720], [620, 900], [660, 960], [710, 880], [745, 870], [715, 940], [765, 950],
    [820, 860], [880, 880], [850, 1010], [700, 1080], [450, 1110], [300, 1120], [520, 1075], [900, 1030],
  ];
  const pts: Pt[] = [];
  for (let i = 0; i < key.length - 1; i++) {
    const p = [key[Math.max(0, i - 1)], key[i], key[i + 1], key[Math.min(key.length - 1, i + 2)]];
    for (let j = 0; j < 12; j++) {
      const u = j / 12;
      const q = (k: 0 | 1) =>
        0.5 * (2 * p[1][k] + (p[2][k] - p[0][k]) * u + (2 * p[0][k] - 5 * p[1][k] + 4 * p[2][k] - p[3][k]) * u * u +
          (3 * p[1][k] - p[0][k] - 3 * p[2][k] + p[3][k]) * u * u * u);
      pts.push([q(0), q(1)]);
    }
  }
  return pts;
})();
const drawSignature = (c: Ctx, t: number) => {
  const shrink = ease(ramp(t, 4, 4.9));
  if (t < 5) stroke(c, [[SIG[0][0] * shrink, mix(MID, SIG[0][1], shrink)], [mix(W, SIG[0][0] + 1, shrink), mix(MID, SIG[0][1], shrink)]], "#fff", 5);
  if (t < 4.9) return;
  const n = Math.max(2, Math.floor(ease(ramp(t, 4.9, 7.7)) * SIG.length));
  const flat = ease(ramp(t, 8.9, 9.9));
  const pts = SIG.slice(0, n).map(([x, y], i): Pt => [mix(x, (i / (SIG.length - 1)) * W, flat), mix(y, MID, flat)]);
  stroke(c, pts, "#fff", 6);
  if (t < 7.8) dot(c, ...pts[pts.length - 1], 11, "#fff");
};

/* ---------- seven notes ---------- */
const TUNE = [0, 0, 7, 7, 9, 9, 7];
const drawTune = (c: Ctx, t: number, x0: number, y0: number, w: number, h: number, times: number[], color: string, r = 20) => {
  const pts = TUNE.map((p, i): Pt => [x0 + (w * i) / 6, y0 - (p / 9) * h]);
  const lit = times.filter((x) => x <= t).length;
  stroke(c, pts.slice(0, lit), color, r * 0.16, 1, 0.55);
  pts.forEach(([x, y], i) => {
    const on = t >= times[i];
    const k = on ? Math.exp(-(t - times[i]) * 4) : 0;
    dot(c, x, y, r * (on ? 1 + k * 0.9 : 0.4), color, on ? 1 : 0.28, 4 + k * 3);
  });
};

/* ---------- Bach: cathedral ---------- */
type Seg = Pt[];
const CATH: Seg[] = (() => {
  const s: Seg[] = [];
  const base = 1190;
  const both = (p: Seg) => s.push(p, p.map(([x, y]): Pt => [W - x, y]));
  const arch = (l: number, r: number, spring: number): Seg[] => {
    const w = r - l;
    const a: Seg = [];
    const b: Seg = [];
    for (let i = 0; i <= 14; i++) {
      const th = (i / 14) * (Math.PI / 3);
      a.push([r - w * Math.cos(th), spring - w * Math.sin(th)]);
      b.push([l + w * Math.cos(th), spring - w * Math.sin(th)]);
    }
    return [a, b];
  };
  s.push([[130, base], [950, base]]);
  s.push([[110, base + 22], [970, base + 22]]);
  both([[160, base], [160, 760]]);
  both([[290, base], [290, 700]]);
  arch(430, 650, 1010).forEach((x) => s.push(x));
  both([[430, base], [430, 1010]]);
  arch(465, 615, 1020).forEach((x) => s.push(x));
  both([[465, base], [465, 1020]]);
  s.push([[540, base], [540, 890]]);
  arch(185, 265, 990).forEach((p) => both(p));
  both([[185, base], [185, 990]]);
  both([[265, base], [265, 990]]);
  both([[160, 860], [290, 860]]);
  both([[160, 760], [290, 760]]);
  both([[160, 760], [225, 490]]);
  both([[290, 760], [225, 490]]);
  both([[225, 490], [225, 440]]);
  both([[207, 460], [243, 460]]);
  both([[290, 800], [400, 800], [430, 1010]]);
  both([[290, 700], [540, 480]]);
  both([[320, 720], [540, 525]]);
  const circ = (r: number, a: number, b: number): Seg =>
    Array.from({ length: 19 }, (_, i): Pt => {
      const th = mix(a, b, i / 18) - Math.PI / 2;
      return [CX + r * Math.cos(th), 700 + r * Math.sin(th)];
    });
  s.push(circ(96, 0, Math.PI), circ(96, 0, -Math.PI), circ(34, 0, Math.PI), circ(34, 0, -Math.PI));
  for (let i = 0; i < 12; i++) {
    const th = (i / 12) * Math.PI * 2;
    s.push([[CX + 34 * Math.cos(th), 700 + 34 * Math.sin(th)], [CX + 96 * Math.cos(th), 700 + 96 * Math.sin(th)]]);
  }
  arch(205, 245, 830).forEach((p) => both(p));
  s.push([[CX, 480], [CX, 415]], [[CX - 24, 440], [CX + 24, 440]]);
  return s;
})();
const BACH = by("b0", "b1", "b2", "b3");
const segTime = CATH.map((_, i) => BACH[Math.floor((i / CATH.length) * (BACH.length - 4))].t);
const partial = (s: Seg, k: number): Seg => {
  if (k >= 1) return s;
  const f = k * (s.length - 1);
  const i = Math.floor(f);
  const a = s[i];
  const b = s[i + 1];
  return [...s.slice(0, i + 1), [mix(a[0], b[0], f - i), mix(a[1], b[1], f - i)]];
};
const drawBach = (c: Ctx, t: number) => {
  const intro = ramp(t, 15, 15.6);
  CATH.forEach((s, i) => {
    if (t < segTime[i]) return;
    const k = out(ramp(t, segTime[i], segTime[i] + 0.6));
    const hot = Math.exp(-(t - segTime[i]) * 2.5);
    stroke(c, partial(s, k), hot > 0.3 ? "#fff0c2" : GOLD, 3 + hot * 3, 1 + hot, 0.75 + 0.25 * hot);
  });
  // four voices running after one another
  const now = 760;
  const sp = 210;
  const y = (m: number) => 1465 - (m - 36) * 4.1;
  ["b0", "b1", "b2", "b3"].forEach((v, vi) => {
    const list = by(v).filter((e) => e.t <= t);
    if (!list.length) return;
    const pts: Pt[] = [];
    list.forEach((e) => {
      const x0 = now - (t - e.t) * sp;
      const x1 = now - Math.max(0, t - e.t - e.d) * sp;
      if (x1 < -60) return;
      pts.push([x0, y(e.m)], [x1, y(e.m)]);
    });
    stroke(c, pts, VOICES[vi], 5, 1, intro);
    const last = list[list.length - 1];
    if (t < 25.6) dot(c, now, y(last.m), 9 + 7 * Math.exp(-(t - last.t) * 8), VOICES[vi], 1);
  });
};

/* ---------- Beethoven: storm ---------- */
const SF = by("sf");
const BV = by("v", "sf").sort((a, b) => a.t - b.t);
const drawStorm = (c: Ctx, t: number) => {
  const first = SF[0].t;
  const p = pulse(SF, t, 3.2);
  const small = pulse(BV, t, 7);
  const quiet = t < first || (t > 30 && t < 32);
  if (t < first) {
    CATH.forEach((s) => stroke(c, s, GOLD, 3, 1, mix(0.75, 0.32, ramp(t, 26, 27))));
    stroke(c, waveLine(t, 5, 1330), "#ff9a8d", 5, 1, ramp(t, 26.2, 26.7));
    return;
  }
  // shattered cathedral
  const u = t - first;
  if (u < 3.4)
    CATH.forEach((s, i) => {
      const [mx, my] = s[Math.floor(s.length / 2)];
      const d = out(clamp(u / 2.4)) * (320 + 620 * rnd(i));
      const an = Math.atan2(my - 850, mx - CX) + (rnd(i + 50) - 0.5);
      const ro = u * (rnd(i + 90) - 0.5) * 5;
      const pts = s.map(([x, y]): Pt => {
        const dx = x - mx;
        const dy = y - my;
        return [mx + Math.cos(an) * d + dx * Math.cos(ro) - dy * Math.sin(ro), my + Math.sin(an) * d + u * u * 60 + dx * Math.sin(ro) + dy * Math.cos(ro)];
      });
      stroke(c, pts, i % 3 ? GOLD : RED, 3, 1, 1 - u / 3.4);
    });
  // sea
  const en = clamp(quiet ? 0.12 : 0.3 + p * 1 + small * 0.35, 0, 1.4) * ramp(t, first, first + 0.15);
  for (let l = 0; l < 9; l++) {
    const y0 = 1010 + l * 62;
    const pts: Pt[] = [];
    for (let i = 0; i <= 90; i++) {
      const x = (i / 90) * W;
      const s1 = Math.sin(x * 0.006 + t * (1.5 + l * 0.12) + l * 1.7);
      const s2 = Math.sin(x * 0.017 - t * 2.4 + l * 2.3);
      const spike = Math.pow(Math.abs(Math.sin(x * 0.0085 + l * 0.9 + t * 0.9)), 5);
      pts.push([x, y0 + s1 * 26 + s2 * 14 * (0.4 + en) - spike * en * (270 - l * 16) - (rnd(i + l * 100 + Math.floor(t * 15)) * 20 * p)]);
    }
    c.save();
    c.fillStyle = `rgba(6,10,28,${0.8 * ramp(t, first, first + 0.5)})`;
    c.beginPath();
    c.moveTo(0, H);
    pts.forEach(([x, y]) => c.lineTo(x, y));
    c.lineTo(W, H);
    c.fill();
    c.restore();
    stroke(c, pts, l % 3 === 0 ? RED : l % 3 === 1 ? "#4668d8" : "#2b3f96", l % 3 === 0 ? 4 : 3, 1, 0.9 * ramp(t, first, first + 0.4));
  }
  // lightning
  SF.forEach((e, k) => {
    const a = t - e.t;
    if (a < 0 || a > 0.55 || e.t > 37) return;
    const bolt = (seed: number, x0: number, y0: number, len: number, w: number, depth: number) => {
      const pts: Pt[] = [[x0, y0]];
      let x = x0;
      for (let i = 1; i <= 13; i++) {
        x += (rnd(seed + i) - 0.5) * 130;
        pts.push([x, y0 + (len * i) / 13]);
      }
      stroke(c, pts, "#ffe3df", w, 2, 1 - a / 0.55);
      if (depth) [4, 7].forEach((j) => bolt(seed + j * 31, pts[j][0], pts[j][1], len * 0.4, w * 0.5, 0));
    };
    bolt(k * 97 + 3, 250 + rnd(k + 5) * 580, 330, 780, 9, 1);
  });
  // four dots: short short short long
  if (t > 32 && t < 36.1) {
    const g = [32.1, 33.05, 34.0, 34.95].filter((x) => x <= t + 0.02).pop();
    if (g !== undefined) {
      const q = g > 34.5 ? 0.13 : 0.16;
      for (let i = 0; i < 3; i++) if (t >= g + q * i) dot(c, 330 + i * 95, 560, 24, "#fff", 1);
      if (t >= g + 3 * q) stroke(c, [[630, 560], [630 + 170 * out(ramp(t, g + 3 * q, g + 3 * q + 0.35)), 560]], RED, 44, 0.7);
    }
  }
};

/* ---------- Zimmer: space ---------- */
const TICK = by("tick");
const BOOM = by("boom");
const drawSpace = (c: Ctx, t: number) => {
  const u = t - 37;
  const g = ramp(t, 38, 48.5);
  const cy = 860;
  const b = pulse(BOOM, t, 2.4);
  for (let i = 0; i < 190; i++) {
    const z = (rnd(i) - (u * (0.035 + 0.02 * u * g)) % 1 + 1) % 1;
    const an = rnd(i + 300) * Math.PI * 2;
    const r = (70 + 160 * rnd(i + 600)) / (z + 0.12);
    const x = CX + Math.cos(an) * r;
    const y = cy + Math.sin(an) * r;
    const len = 1 + 0.10 * g * (1 - z);
    const a = (1 - z) * ramp(t, 37, 39);
    stroke(c, [[x, y], [CX + (x - CX) * len + 0.5, cy + (y - cy) * len]], i % 4 ? "#bfe0ff" : WARM, 1.5 + 2.5 * (1 - z), 0.5, a);
  }
  const R = 60 + 270 * Math.pow(g, 1.5) + 34 * b;
  const gr = c.createRadialGradient(CX, cy, 0, CX, cy, R * 3.2);
  gr.addColorStop(0, `rgba(255,170,80,${0.16 + 0.6 * g})`);
  gr.addColorStop(0.4, `rgba(255,120,40,${0.05 + 0.25 * g})`);
  gr.addColorStop(1, "transparent");
  c.fillStyle = gr;
  c.fillRect(0, 0, W, H);
  TICK.forEach((e, i) => {
    const a = t - e.t;
    if (a < 0) return;
    const life = 3.2;
    if (a > life) return;
    const k = a / life;
    const r = 20 + out(k) * (160 + 720 * Math.pow(i / TICK.length, 0.8));
    const pts: Pt[] = [];
    for (let j = 0; j <= 96; j++) {
      const th = (j / 96) * Math.PI * 2;
      const wob = Math.sin(th * 16 + t * 4) * 9 * g * level(t) * 5 * (1 - k);
      pts.push([CX + Math.cos(th) * (r + wob), cy + Math.sin(th) * (r + wob)]);
    }
    stroke(c, pts, i % 4 === 0 ? WARM : ICE, mix(3, 8, g) * (1 - k * 0.6), 1 + b, Math.pow(1 - k, 1.3));
  });
  dot(c, CX, cy, 16 + 60 * g + 16 * pulse(TICK, t, 9), mix(0, 1, g) > 0.35 ? "#ffd9a8" : "#e8f5ff", 1, 5);
  const flash = Math.pow(ramp(t, 47.2, 48.5), 2.2);
  c.fillStyle = `rgba(255,238,215,${flash})`;
  c.fillRect(0, 0, W, H);
};

/* ---------- recap ---------- */
const PY = [560, 940, 1320];
const drawRecap = (c: Ctx, t: number) => {
  const times = [0, 1, 2].map((i) => by("r" + i).map((e) => (i === 0 ? e.t : e.t)));
  if (times[0].length !== 7) times[0] = by("r0").map((e) => e.t);
  const close = ease(ramp(t, 54.5, 55.4));
  c.save();
  c.translate(0, MID * close);
  c.scale(1, Math.max(0.002, 1 - close));
  c.globalAlpha = 1;
  const show = (i: number) => out(ramp(t, 49 + i * 1.8, 49.4 + i * 1.8));
  if (t >= 49) {
    c.save();
    c.translate(255 - CX * 0.36, PY[0] - 850 * 0.36);
    c.scale(0.36, 0.36);
    CATH.forEach((s) => stroke(c, s, GOLD, 6, 1, show(0)));
    c.restore();
  }
  if (t >= 50.8) {
    const p = pulse(by("r1", "sf"), t, 4);
    for (let l = 0; l < 6; l++) {
      const pts: Pt[] = [];
      for (let i = 0; i <= 40; i++) {
        const x = i / 40;
        const e = Math.sin(x * Math.PI);
        pts.push([110 + x * 290, PY[1] - 20 + l * 24 - e * Math.pow(Math.abs(Math.sin(x * 7 + l + t * 2)), 4) * (60 + 70 * p) + Math.sin(x * 14 + t * 4 + l) * 7]);
      }
      stroke(c, pts, l % 2 ? "#4668d8" : RED, 3.5, 1, show(1));
    }
  }
  if (t >= 52.6) {
    for (let i = 0; i < 6; i++) {
      const k = ((t - 52.6) * 0.5 + i / 6) % 1;
      c.save();
      const pts = Array.from({ length: 49 }, (_, j): Pt => [255 + Math.cos((j / 48) * 6.2832) * 140 * k, PY[2] + Math.sin((j / 48) * 6.2832) * 140 * k]);
      stroke(c, pts, i % 3 ? ICE : WARM, 4, 1, (1 - k) * show(2));
      c.restore();
    }
    dot(c, 255, PY[2], 15, "#ffd9a8", show(2));
  }
  [GOLD, RED, ICE].forEach((col, i) => {
    if (t >= 49 + i * 1.8) drawTune(c, t, 500, PY[i] + 85, 430, 85, times[i], col, 14);
  });
  c.restore();
  if (close > 0) stroke(c, [[CX - CX * close, MID], [CX + CX * close, MID]], "#fff", 5, 1, close);
};

const wash = (c: Ctx, color: string, a: number) => {
  const g = c.createRadialGradient(CX, 850, 50, CX, 850, 1150);
  g.addColorStop(0, color);
  g.addColorStop(1, "transparent");
  c.save();
  c.globalAlpha = a;
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  c.restore();
};

export const paint = (c: Ctx, t: number) => {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.fillStyle = "#07080f";
  c.fillRect(0, 0, W, H);
  wash(c, "#1b2040", 0.55);
  if (t < 4) {
    const h = pulse(by("hook"), t, 3);
    wash(c, "#7a1f1a", h * 0.5);
    stroke(c, waveLine(t, 5.5), "#fff", 5 + h * 4, 1 + h);
  } else if (t < 10) drawSignature(c, t);
  else if (t < 15) {
    const k = ramp(t, 10, 10.4);
    stroke(c, [[0, MID], [W, MID]], "#fff", 5, 1, 1 - k);
    c.save();
    // the melody folds into one line, which becomes Bach's first voice
    const f = ease(ramp(t, 14.5, 15));
    c.globalAlpha = 1;
    drawTune(c, t, 170, mix(1000, 1330, f), 740, 260 * (1 - f), by("plain").map((e) => e.t), "#ffffff", 26 * (1 - f * 0.7));
    c.restore();
  } else if (t < 26) {
    wash(c, "#5a3c0c", 0.65 * ramp(t, 15, 17));
    drawBach(c, t);
  } else if (t < 37) {
    const p = pulse(SF, t, 4);
    wash(c, "#5a3c0c", 0.65 * (1 - ramp(t, 26, 27.5)));
    wash(c, "#7d1512", (0.25 + p * 0.75) * ramp(t, 28, 28.1));
    c.save();
    const sh = 26 * p;
    c.translate((rnd(Math.floor(t * 30)) - 0.5) * sh * 2, (rnd(Math.floor(t * 30) + 9) - 0.5) * sh * 2);
    drawStorm(c, t);
    c.restore();
    c.fillStyle = `rgba(7,8,15,${ramp(t, 36.5, 37)})`;
    c.fillRect(0, 0, W, H);
  } else if (t < 48.5) {
    wash(c, "#0f3a66", 0.8 * ramp(t, 37, 39));
    drawSpace(c, t);
  } else if (t < 49) {
    c.fillStyle = "#07080f";
    c.fillRect(0, 0, W, H);
  } else if (t < 55.4) drawRecap(c, t);
  else stroke(c, waveLine(t, 5), "#fff", 5);
};

/* ---------- cover: one line becomes three signatures ---------- */
export const paintCover = (c: Ctx) => {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = "#07080f";
  c.fillRect(0, 0, W, H);
  const glow = (x: number, color: string) => {
    const g = c.createRadialGradient(x, 1130, 10, x, 1130, 430);
    g.addColorStop(0, color);
    g.addColorStop(1, "transparent");
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
  };
  glow(205, "rgba(170,110,20,0.42)");
  glow(540, "rgba(170,30,24,0.5)");
  glow(875, "rgba(30,100,180,0.45)");
  const base = 1270;
  const k = 0.37;
  c.save();
  c.translate(205 - CX * k, base - 1190 * k);
  c.scale(k, k);
  CATH.forEach((s) => stroke(c, s, GOLD, 9, 1));
  c.restore();
  stroke(c, [[0, base], [370, base]], GOLD, 7);
  for (let l = 0; l < 5; l++) {
    const pts: Pt[] = [];
    for (let i = 0; i <= 80; i++) {
      const x = i / 80;
      const e = Math.pow(Math.sin(x * Math.PI), 1.3);
      pts.push([370 + x * 340, base - e * (l * 26 + (230 - l * 22) * Math.pow(Math.abs(Math.sin(x * 9.4 + l * 0.8)), 3))]);
    }
    stroke(c, pts, l % 2 ? "#5b7dff" : RED, l ? 5 : 7, 1);
  }
  stroke(c, [[710, base], [W, base]], ICE, 7);
  [28, 62, 98, 134].forEach((r, i) =>
    stroke(c, Array.from({ length: 65 }, (_, j): Pt => [875 + Math.cos((j / 64) * 6.2832) * r, 1115 + Math.sin((j / 64) * 6.2832) * r]), i % 2 ? WARM : ICE, 7 - i, 1),
  );
  dot(c, 875, 1115, 15, "#ffe2bd");
};
