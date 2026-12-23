// Hair, grown on the scalp when the app starts: a few hundred tapered locks per head, each a curved ribbon with fine strands drawn by the shader.
// Nothing is downloaded for it. Everything is in the rest pose (metres, z up, face towards -y) and follows the head bone.

const mix = (a, b, t) => a + (b - a) * t, clamp = (x, a = 0, b = 1) => Math.min(Math.max(x, a), b), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Height above which hair grows; the same line is painted on the skin (hairline() in stage.js).
export function hairline(x, y) { return 1.664 - 0.50 * y - 0.9 * Math.max(y, 0) - 1.9 * Math.max(Math.abs(x) - 0.055, 0); }

export const STYLES = {
  // len: top, sides, nape (m). lift: how far locks stand off. curl: radius and turns of the coil. locks: count
  curly: { locks: 1150, len: [.062, .034, .026], width: .0135, lift: .95, curl: .0085, turns: 2.1, comb: .25, messy: .75 },
  short: { locks: 1250, len: [.058, .024, .014], width: .0120, lift: .42, curl: .0012, turns: .6, comb: 1.0, messy: .26 },
};
const SEG = 7;

// pos, tri: rest pose of the whole figure; ok(i) says whether vertex i is head skin.
export function growHair(pos, nor, tri, ok, style) {
  const S = STYLES[style]; let seed = 7919; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], N = (i) => [nor[i * 4], nor[i * 4 + 1], nor[i * 4 + 2]];
  const tris = [], cum = []; let area = 0;
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t], b = tri[t + 1], c = tri[t + 2]; if (!ok(a) || !ok(b) || !ok(c)) continue;
    const A = P(a), B = P(b), C = P(c), m = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3, (A[2] + B[2] + C[2]) / 3];
    if (m[2] < hairline(m[0], m[1]) + .003 || (Math.abs(m[0]) > .080 && m[2] < 1.685)) continue;                                  // the ears stay free
    const e = cross([B[0] - A[0], B[1] - A[1], B[2] - A[2]], [C[0] - A[0], C[1] - A[1], C[2] - A[2]]); area += Math.hypot(...e) / 2; tris.push(t); cum.push(area);
  }
  const VN = (SEG + 1) * 3, vp = new Float32Array(S.locks * VN * 3), vn = new Float32Array(S.locks * VN * 3), vt = new Float32Array(S.locks * VN * 3), uv = new Float32Array(S.locks * VN * 3), idx = new Uint16Array(S.locks * SEG * 12);
  let o = 0, q = 0; const mid = [0, -.030, 1.672], crown = [.012, .045, 1.755];
  for (let l = 0; l < S.locks; l++) {
    const u = (l + rnd()) / S.locks * area; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < u) lo = m + 1; else hi = m; }
    const t = tris[lo]; let a = rnd(), b = rnd(); if (a + b > 1) { a = 1 - a; b = 1 - b; } const c = 1 - a - b, i = tri[t], j = tri[t + 1], k = tri[t + 2];
    const mixv = (f) => { const x = f(i), y = f(j), z = f(k); return [x[0] * c + y[0] * a + z[0] * b, x[1] * c + y[1] * a + z[1] * b, x[2] * c + y[2] * a + z[2] * b]; };
    const root = mixv(P), n = norm(mixv(N)), above = root[2] - hairline(root[0], root[1]);
    const top = smooth(.02, .085, above), back = smooth(.0, .05, root[1]), L = mix(mix(S.len[1], S.len[2], back * (1 - top)), S.len[0], top) * (.72 + .5 * rnd()) * mix(.55, 1, smooth(0, .018, above));
    // comb direction: away from the crown, over the head, forwards on top; down on the sides
    let g = [root[0] - crown[0], root[1] - crown[1], 0]; g = norm(g); g = [g[0] + (style === 'short' ? .35 : 0), g[1] - .55 * top, g[2] - .35 - .6 * (1 - top)];
    g = [g[0] + (rnd() - .5) * 2 * S.messy, g[1] + (rnd() - .5) * 2 * S.messy, g[2] + (rnd() - .5) * 2 * S.messy * .6]; const d0 = dot(g, n); g = norm([g[0] - n[0] * d0, g[1] - n[1] * d0, g[2] - n[2] * d0]);
    const lift = S.lift * (.65 + .7 * rnd()) * mix(.55, 1, top), ph = rnd() * 6.283, hand = rnd() < .5 ? -1 : 1, turns = S.turns * (.7 + .6 * rnd()), curl = S.curl * (.6 + .8 * rnd()), w = S.width * (.7 + .6 * rnd()), id = rnd();
    const pts = []; let p = [root[0] - n[0] * .002, root[1] - n[1] * .002, root[2] - n[2] * .002]; const side = cross(n, g);
    for (let s = 0; s <= SEG; s++) {
      const x = s / SEG, up = lift * (1 - x * 1.15) + .10; const dir = norm([g[0] * (.35 + x) + n[0] * up, g[1] * (.35 + x) + n[1] * up, g[2] * (.35 + x) + n[2] * up - .25 * x * x]);
      if (s) p = [p[0] + dir[0] * L / SEG, p[1] + dir[1] * L / SEG, p[2] + dir[2] * L / SEG];
      const an = ph + hand * x * turns * 6.283, r = curl * smooth(0, .35, x); let v = [p[0] + (side[0] * Math.cos(an) + n[0] * Math.sin(an)) * r, p[1] + (side[1] * Math.cos(an) + n[1] * Math.sin(an)) * r, p[2] + (side[2] * Math.cos(an) + n[2] * Math.sin(an)) * r];
      const e = [(v[0] - mid[0]) / .074, (v[1] - mid[1]) / .096, (v[2] - mid[2]) / .092], el = Math.hypot(...e); if (el < 1 && s) v = [mid[0] + (v[0] - mid[0]) / el, mid[1] + (v[1] - mid[1]) / el, mid[2] + (v[2] - mid[2]) / el];   // never into the skull
      pts.push(v);
    }
    const base = l * VN;
    for (let s = 0; s <= SEG; s++) {
      const x = s / SEG, T = norm([0, 1, 2].map(r => pts[Math.min(s + 1, SEG)][r] - pts[Math.max(s - 1, 0)][r])), out = norm([pts[s][0] - mid[0], pts[s][1] - mid[1], pts[s][2] - mid[2]]); let W = norm(cross(T, out)); const O = cross(W, T), ww = w * (x < .25 ? mix(.7, 1, x * 4) : mix(1, .22, (x - .25) / .75));
      for (let e = -1; e <= 1; e++) {
        const h = (base + s * 3 + e + 1) * 3; for (let r = 0; r < 3; r++) { vp[h + r] = pts[s][r] + W[r] * e * ww / 2 - O[r] * Math.abs(e) * ww * .22; vn[h + r] = O[r] + W[r] * e * .75; vt[h + r] = T[r]; }
        uv[h] = x; uv[h + 1] = e * .5 + .5; uv[h + 2] = id;
      }
      if (s < SEG) for (let e = 0; e < 2; e++) { const A = base + s * 3 + e; idx[q++] = A; idx[q++] = A + 1; idx[q++] = A + 3; idx[q++] = A + 1; idx[q++] = A + 4; idx[q++] = A + 3; }
    }
  }
  return { pos: vp, nor: vn, tan: vt, uv, idx };
}
