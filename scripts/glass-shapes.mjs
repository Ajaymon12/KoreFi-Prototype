// Draws the glass shapes behind the sign-in pages (components/onboarding/GlassPage): the KoreFi agents' own shapes as
// thick rippled glass, lit from one side. Plain maths, no libraries; needs ffmpeg and cwebp.
//   node scripts/glass-shapes.mjs   → public/get-started/glass-*.webp, and glass-*-light.webp for the light theme
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const N = 1100; // pixels; a shape is about 2 units across in a 2.9 unit frame
const FRAME = 2.9;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// Value noise
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v) * 2 - 1;
};

// Distance to each outline: below 0 is inside
const smin = (a, b, k) => { const h = clamp(0.5 + (0.5 * (b - a)) / k); return mix(b, a, h) - k * h * (1 - h); };
const hexagon = (x, y) => {
  const [kx, ky, kz] = [-0.866025, 0.5, 0.57735], r = 0.66;
  let px = Math.abs(x), py = Math.abs(y);
  const d = 2 * Math.min(kx * px + ky * py, 0);
  px -= d * kx; py -= d * ky;
  px -= clamp(px, -kz * r, kz * r); py -= r;
  return Math.hypot(px, py) * Math.sign(py) - 0.24;
};
const clover = (x, y) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => Math.hypot(x - a * 0.42, y - b * 0.42) - 0.5).concat(Math.hypot(x, y) - 0.3).reduce((a, b) => smin(a, b, 0.16));
const flower = (x, y) => Math.hypot(x, y) - (0.88 + 0.09 * Math.cos(6 * Math.atan2(y, x)));

const SHAPES = {
  coral: { sd: hexagon, turn: 0.35, dark: [30, 9, 2], mid: [214, 84, 30], light: [255, 190, 140], glow: 0.9, slab: [0.2, 0.16], seed: 3 },
  indigo: { sd: clover, turn: 0.25, dark: [16, 12, 44], mid: [98, 92, 226], light: [204, 200, 255], glow: 2.2, slab: [-0.2, 0.14], seed: 11 },
  green: { sd: flower, turn: 0.1, dark: [2, 22, 14], mid: [18, 148, 92], light: [150, 246, 196], glow: 1.1, slab: [0.22, 0.1], seed: 23 },
};

// In the light theme the shadows keep their colour and the edge behind is pale, tinted glass.
const lit = (s) => ({ ...s, dark: s.dark.map((v, q) => mix(v, s.mid[q], 0.62)), mid: s.mid.map((v, q) => mix(v, s.light[q], 0.22)), pale: s.light.map((v) => mix(v, 236, 0.45)) });

for (const [name, s] of Object.entries(SHAPES).flatMap(([k, v]) => [[k, v], [`${k}-light`, lit(v)]])) {
  const c = Math.cos(s.turn), n = Math.sin(s.turn);
  const at = (i) => ((i + 0.5) / N - 0.5) * FRAME;
  const sd = (x, y) => s.sd(c * x + n * y, -n * x + c * y);
  // The surface: a rounded edge, slow waves, and fine ripples like cast glass
  const H = new Float32Array(N * N), D = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = at(i), y = at(j), d = sd(x, y);
    D[j * N + i] = d;
    const e = clamp(-d / 0.2), bevel = Math.sqrt(1 - (1 - e) ** 2) * 0.17;
    const wx = x + 0.25 * noise(x * 1.7 + s.seed, y * 1.7), wy = y + 0.25 * noise(x * 1.7, y * 1.7 + s.seed);
    const waves = noise(wx * 1.5 + s.seed, wy * 3.1) * 0.085 + noise(wx * 3.2, wy * 5.5 + s.seed) * 0.025;
    const ripple = noise(x * 15 + s.seed, y * 24) * 0.0016 + noise(x * 44, y * 50 + s.seed) * 0.00022;
    H[j * N + i] = bevel + (waves + ripple) * smooth(0, 0.35, e);
  }
  const out = Buffer.alloc(N * N * 4), px = FRAME / N, [gx, gy] = [Math.cos(s.glow), Math.sin(s.glow)];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, x = at(i), y = at(j), d = D[k];
    // The glass's own thickness: the same outline, dark, sliding away behind it
    let back = 9, deep = 0;
    for (let t = 1; t <= 14; t++) { const b = sd(x - (s.slab[0] * t) / 14, y - (s.slab[1] * t) / 14); if (b < back) { back = b; deep = t / 14; } }
    const slabA = clamp(0.5 - back / px) * (s.pale ? 0.62 : 0.92);
    const edge = Math.exp(-Math.abs(back) / 0.012) * 22;
    const g = mix(44, 22, deep) + edge;
    let col = s.pale ? s.pale.map((v) => v * mix(0.97, 0.88, deep) + edge) : [g * 1.02, g, g * 0.98], a = slabA;
    const A = clamp(0.5 - d / px);
    if (A > 0) {
      const l = Math.max(i - 1, 0), r = Math.min(i + 1, N - 1), u = Math.max(j - 1, 0), v = Math.min(j + 1, N - 1);
      let nx = -(H[j * N + r] - H[j * N + l]) / (2 * px), ny = -(H[v * N + i] - H[u * N + i]) / (2 * px);
      const len = Math.hypot(nx, ny, 1); nx /= len; ny /= len; const nz = 1 / len;
      // Darker on the side away from the light, with the waves bending it
      const along = clamp(0.5 + 0.5 * (x * gx + y * gy) + nx * 0.55 * gx + ny * 0.95);
      const body = smooth(0.12, 0.95, along);
      const facing = clamp(nx * gx * 0.75 + ny * gy * 0.75 + nz * 0.62);
      const shine = Math.pow(facing, 26) * 0.55 * body + Math.pow(clamp(-nx * gx * 0.6 - ny * gy * 0.6 + nz * 0.8), 60) * 0.28;
      const rim = Math.exp(-Math.abs(d + 0.012) / 0.01) * (0.25 + 0.5 * body);
      const face = [0, 1, 2].map((q) => {
        const base = body < 0.6 ? mix(s.dark[q], s.mid[q], body / 0.6) : mix(s.mid[q], s.light[q], ((body - 0.6) / 0.4) * 0.55);
        return clamp(base * (0.72 + 0.4 * facing) + s.light[q] * (shine + rim * 0.5), 0, 255);
      });
      col = col.map((b, q) => mix(b * slabA, face[q], A) / Math.max(A + slabA * (1 - A), 1e-4));
      a = A + slabA * (1 - A);
    }
    col.forEach((v, q) => (out[k * 4 + q] = clamp(v, 0, 255)));
    out[k * 4 + 3] = a * 255;
  }
  const dir = mkdtempSync(join(tmpdir(), "glass-")), raw = join(dir, "a.rgba"), png = join(dir, "a.png");
  writeFileSync(raw, out);
  execFileSync("ffmpeg", ["-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${N}x${N}`, "-i", raw, "-y", png]);
  execFileSync("cwebp", ["-quiet", "-q", "80", "-alpha_q", "90", png, "-o", `public/get-started/glass-${name}.webp`]);
}
