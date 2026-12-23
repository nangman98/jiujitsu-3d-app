// Hair, grown on the scalp when the app starts, strand by strand; nothing is downloaded for it. A few hundred guide curves are combed over the skull
// and each one carries a tuft of strands that draw together towards the tip. The shader turns every strand into a ribbon facing the camera.
// Everything is in the rest pose (metres, z up, face towards -y) and follows the head bone.

const mix = (a, b, t) => a + (b - a) * t, clamp = (x, a = 0, b = 1) => Math.min(Math.max(x, a), b), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], add = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const random = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// Height above which hair grows; the same line is painted on the skin (hairline() in stage.js).
export function hairline(x, y) { return 1.664 - 0.50 * y - 0.9 * Math.max(y, 0) - 1.9 * Math.max(Math.abs(x) - 0.055, 0); }

export const STYLES = {
  // tufts, strands per tuft, segments; len: top, sides, nape (m). thick: how far the hair stands off the head there. curl: coil radius, turns: coils per strand
  // spread: radius of a tuft at the root, tip: what is left of it at the end; width of a strand (thicker than real ones, which number a hundred thousand)
  curly: { tufts: 580, per: 12, seg: 14, len: [.090, .062, .046], thick: [.034, .021, .014], curl: .0105, turns: 1.55, spread: .0080, tip: .34, width: .00075, messy: .50, fringe: .25 },
  short: { tufts: 860, per: 10, seg: 7, len: [.078, .050, .034], thick: [.018, .0105, .006], curl: .0006, turns: .5, spread: .0090, tip: .60, width: .00065, messy: .17, fringe: 1 },
};
export const MID = [0, -.030, 1.672], CROWN = [.010, .042, 1.75];

// Distance from the middle of the head to the skin in every direction, so that cards can walk over the skull.
function skull(P, tris) {
  const nu = 72, nv = 40, R = new Float32Array(nu * nv), rnd = random(5);
  const cell = (d) => [((Math.atan2(d[1], d[0]) / 6.283185 + 1) % 1) * nu, clamp(Math.acos(clamp(d[2], -1, 1)) / Math.PI * nv - .5, 0, nv - 1.001)];
  for (const [a, b, c] of tris) for (let k = 0; k < 14; k++) {
    let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const q = [0, 1, 2].map(r => a[r] * (1 - u - v) + b[r] * u + c[r] * v - MID[r]), l = Math.hypot(...q), [i, j] = cell([q[0] / l, q[1] / l, q[2] / l]);
    const o = Math.round(j) * nu + Math.floor(i) % nu; if (l > R[o]) R[o] = l;
  }
  for (let pass = 0; pass < 12; pass++) for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) if (!R[j * nu + i]) { let s = 0, n = 0; for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const w = R[clamp(j + y, 0, nv - 1) * nu + (i + x + nu) % nu]; if (w) { s += w; n++; } } if (n) R[j * nu + i] = s / n; }
  for (let pass = 0; pass < 2; pass++) { const Q = R.slice(); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { let s = Q[j * nu + i] * 2; for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) s += Q[clamp(j + y, 0, nv - 1) * nu + (i + x + nu) % nu]; R[j * nu + i] = s / 6; } }
  return (d) => { const [x, y] = cell(d), xx = (x - .5 + nu) % nu, i = Math.floor(xx), j = Math.floor(y), u = xx - i, v = y - j, g = (a, b) => R[Math.min(b, nv - 1) * nu + a % nu]; return mix(mix(g(i, j), g(i + 1, j), u), mix(g(i, j + 1), g(i + 1, j + 1), u), v); };
}

// pos: rest pose of the whole figure; ok(i) says whether vertex i is head skin.
export function growHair(pos, tri, ok, style) {
  const S = STYLES[style], rnd = random(style === 'curly' ? 7919 : 104729), P = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], roots = [], cum = [], head = []; let area = 0;
  for (let t = 0; t < tri.length; t += 3) {
    if (!ok(tri[t]) || !ok(tri[t + 1]) || !ok(tri[t + 2])) continue; const T = [P(tri[t]), P(tri[t + 1]), P(tri[t + 2])], m = [0, 1, 2].map(r => (T[0][r] + T[1][r] + T[2][r]) / 3), ear = Math.abs(m[0]) > .078 && m[2] < 1.69;
    if (!ear) head.push(T); if (ear || m[2] < hairline(m[0], m[1]) - .002) continue;
    const e = cross(add(T[1], T[0], -1), add(T[2], T[0], -1)); area += Math.hypot(...e) / 2; roots.push(T); cum.push(area);
  }
  const rad = skull(P, head), SEG = S.seg, n = S.tufts, total = n * S.per, VN = (SEG + 1) * 2;
  const buf = new ArrayBuffer(total * VN * 20), F = new Float32Array(buf), B = new Int8Array(buf), idx = new Uint32Array(total * SEG * 6), order = Array.from({ length: total }, (_, i) => i);
  for (let i = total - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }          // mixed, so that drawing only the first part thins the hair evenly
  const lift = (p, h) => { const d = norm(add(p, MID, -1)); const r = rad(d) + h; return [MID[0] + d[0] * r, MID[1] + d[1] * r, MID[2] + d[2] * r]; };
  for (let l = 0; l < n; l++) {
    const u = (l + rnd()) / n * area, extra = l % 9 === 0; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < u) lo = m + 1; else hi = m; }
    let a = rnd(), b = rnd(); if (a + b > 1) { a = 1 - a; b = 1 - b; } const T = roots[lo]; let root = [0, 1, 2].map(r => T[0][r] * (1 - a - b) + T[1][r] * a + T[2][r] * b);
    if (extra) { const an = rnd() * 6.283, far = Math.sqrt(rnd()) * .034; root = lift([CROWN[0] + Math.cos(an) * far, CROWN[1] + .006 + Math.sin(an) * far, CROWN[2]], 0); }     // a few more where the hair parts around the crown
    const above = root[2] - hairline(root[0], root[1]), rim = 1 - smooth(.002, .018, above), top = smooth(.030, .075, above), back = smooth(-.01, .05, root[1]), pick = (v) => mix(mix(v[1], v[2], back * (1 - top)), v[0], top);
    const temple = smooth(.045, .062, Math.abs(root[0])) * smooth(.0, -.03, root[1]) * (1 - top);       // short in front of the ears
    const layer = Math.sqrt(rnd()), front = smooth(-.055, -.095, root[1]) * smooth(.062, .035, Math.abs(root[0])) * (1 - back), thick = pick(S.thick) * mix(1, .45, rim) * (.12 + .88 * layer) * (style === 'curly' ? .72 + .75 * rnd() : 1), len = pick(S.len) * (.72 + .5 * rnd()) * mix(1, .62, rim * (1 - front)) * mix(1, S.fringe > .5 ? 1.12 : .85, front) * (style === 'curly' && rnd() < .16 ? 1 + .3 * top : 1) * mix(1, .58, temple);
    const twist = (rnd() - .5) * 2 * S.messy, hand = rnd() < .5 ? -1 : 1, ph = rnd() * 6.283, turns = S.turns * (.65 + .7 * rnd()), curl = S.curl * (.55 + .9 * rnd()), tone = rnd();
    const pts = [], outs = [], sides = []; let p = root, d = null;
    for (let s = 0; s <= SEG; s++) {
      const x = s / SEG, o = norm(add(p, MID, -1)), sideways = smooth(.045, .075, Math.abs(p[0])), low = smooth(1.735, 1.69, p[2]);
      // combing: away from the crown, forwards over the top, down at the sides and the back
      const cx = p[0] - CROWN[0], cy = p[1] - CROWN[1], near = smooth(.045, .008, Math.hypot(cx, cy)); let g = norm([cx - cy * .7 * near, cy + cx * .7 * near, 0]); g = [g[0] * .9 + .22 * S.fringe * (1 - low), g[1] * (1 - .4 * near) - .75 * mix(1 - back, 1, near * .8) * (1 - .6 * sideways), -.25 - 1.1 * low - .6 * sideways];
      const sd = norm(cross(o, g)); g = add(g, sd, twist * mix(1.6, 2.6 / Math.max(S.messy * 2, .4), near)); g = norm(add(g, o, -dot(g, o))); d = d ? norm(add([d[0] * .55, d[1] * .55, d[2] * .55], g, .45)) : g;
      if (s) p = add(p, d, len / SEG); const h = thick * smooth(0, .38, x) * (style === 'curly' ? 1 - .22 * x * x : 1 - .55 * x * x) + .0012; p = lift(p, h);
      const an = ph + hand * x * turns * 6.283, r = curl * smooth(0, .3, x) * (1 + .4 * x), W = cross(o, d); let v = add(add(p, W, Math.cos(an) * r), o, (Math.sin(an) * .8 + .55) * r); pts.push(v); outs.push(o); sides.push(W);
      if (s > 2 && Math.abs(p[0]) > .066 && p[2] < 1.683 && p[1] > -.062 && p[1] < .022) { while (pts.length <= SEG) { pts.push(add(v, d, .0006 * (pts.length - s))); outs.push(o); sides.push(W); } break; }       // stop above the ear
    }
    for (let k = 0; k < S.per; k++) {
      const an = rnd() * 6.283, off = Math.sqrt(rnd()) * S.spread * mix(1, .8, rim), ox = Math.cos(an) * off, oy = Math.sin(an) * off, cut = .62 + .38 * Math.sqrt(rnd()), stray = rnd() < .10 ? 1 : 0, wx = (rnd() - .5) * (stray ? (style === 'curly' ? .026 : .012) : .004), wy = (rnd() - .3) * (stray ? (style === 'curly' ? .016 : .006) : .002), id = clamp(tone * .55 + rnd() * .45), slot = order[l * S.per + k];
      const line = pts.map((v, s) => { const f = s / SEG * cut * SEG, i = Math.min(Math.floor(f), SEG - 1), u = f - i, x = f / SEG, c = add(pts[i], add(pts[i + 1], pts[i], -1), u), W = sides[i], o = outs[i], m = mix(1, S.tip, smooth(0, .8, x));
        return add(add(c, W, ox * m + wx * x * x), o, oy * m * .55 * smooth(0, .3, x) + wy * x * x); });
      for (let s = 0; s <= SEG; s++) {
        const t = norm(add(line[Math.min(s + 1, SEG)], line[Math.max(s - 1, 0)], -1)), x = s / SEG, dd = add(line[s], MID, -1), rise = Math.hypot(...dd) - rad(norm(dd));
        for (let e = 0; e < 2; e++) { const v = slot * VN + s * 2 + e, f = v * 5, i = v * 20; F[f] = line[s][0]; F[f + 1] = line[s][1]; F[f + 2] = line[s][2]; B[i + 12] = t[0] * 127; B[i + 13] = t[1] * 127; B[i + 14] = t[2] * 127; B[i + 15] = e ? 127 : -127;
          B[i + 16] = x * 127; B[i + 17] = id * 127; B[i + 18] = clamp(rise / Math.max(pick(S.thick), .004)) * 127; B[i + 19] = 0; }
        if (s < SEG) { const A = slot * VN + s * 2, q = (slot * SEG + s) * 6; idx[q] = A; idx[q + 1] = A + 1; idx[q + 2] = A + 2; idx[q + 3] = A + 1; idx[q + 4] = A + 3; idx[q + 5] = A + 2; }
      }
    }
  }
  return { buf, idx, width: S.width };
}
