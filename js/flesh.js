// What bending does to the flesh. Plain skinning rounds elbows and knees off and lets the limbs shrink there; this adds the bony tip, the muscle that
// bunches up and the soft side that is pressed flat. Worked out once from the rest pose when the app starts, so nothing is downloaded for it.
// Every vertex gets one offset at full bend, the change of its normal, and the joint it listens to. The gi lies on the body and follows the same rule.

const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const bell = (x, c, w) => Math.exp(-(((x - c) / w) ** 2)), clamp = (x) => Math.min(Math.max(x, 0), 1);
export const REACH = .03;                                                         // metres that a stored value of 1 stands for

// upper and lower bone, the bone after them; full: change of angle (radians) at which the effect is complete
const JOINTS = ['l', 'r'].flatMap(s => [
  { up: 'upperarm_' + s, lo: 'lowerarm_' + s, end: 'hand_' + s, full: 1.75, kind: 'elbow' },
  { up: 'thigh_' + s, lo: 'calf_' + s, end: 'foot_' + s, full: 2.1, kind: 'knee' },
  { up: 'clavicle_' + s, lo: 'upperarm_' + s, end: 'lowerarm_' + s, full: 1.5, kind: 'shoulder' }]);
export const COUNT = JOINTS.length;

// s: metres past the joint along the limb; c: 1 on the side that closes, -1 on the side that opens; a: 1 at the two flanks
// returns [outwards, along the closing direction, to the flanks, how much cloth is pushed together]
const SHAPE = {
  elbow: (s, c, a) => { const i = Math.max(c, 0), o = Math.max(-c, 0);
    return [.013 * i * bell(s, -.12, .055) + .009 * i * bell(s, .065, .035) + .005 * a * bell(s, .07, .05) - .010 * i * bell(s, 0, .022), -.015 * o * o * bell(s, .004, .030), 0, (.35 + .65 * i) * bell(s, 0, .075)]; },
  knee: (s, c, a) => { const i = Math.max(c, 0), o = Math.max(-c, 0);
    return [.007 * o * bell(s, -.17, .07) - .012 * i * bell(s, 0, .030), -.017 * o * o * bell(s, .005, .045) - .016 * i * (bell(s, -.13, .09) + bell(s, .12, .08)), .013 * a * (bell(s, -.12, .09) + bell(s, .12, .07)), (.30 + .70 * i) * bell(s, 0, .11)]; },
  shoulder: (s, c, a) => [.011 * bell(s, .055, .050) * (.4 + .6 * Math.max(-c, 0)), 0, 0, .8 * bell(s, .01, .07)],
};

// shapes: the figure brings learned shapes of its own for skin and cloth (build/anat); then only the count of cloth pushed together is taken from here, for the creases
export function growFlesh(fig, P, N, ji, jw, tri, shapes = false) {
  const nv = fig.nv, at = (n) => { const i = fig.names.indexOf(n) * 3; return [fig.head[i], fig.head[i + 1], fig.head[i + 2]]; }, id = new Int8Array(nv).fill(-1), off = new Float32Array(nv * 3), D = new Int8Array(nv * 4), DN = new Int8Array(nv * 4), rest = [];
  const best = new Float32Array(nv);
  JOINTS.forEach((J, k) => {
    const h = at(J.up), m = at(J.lo), e = at(J.end), u = norm(m.map((x, r) => x - h[r])), l = norm(e.map((x, r) => x - m[r])), iu = fig.names.indexOf(J.up), il = fig.names.indexOf(J.lo), ie = fig.names.indexOf(J.end);
    let inn = J.kind === 'elbow' ? l.map((x, r) => x - u[r]) : J.kind === 'knee' ? [0, 1, 0] : [0, 0, -1]; const ax = norm(u.map((x, r) => x + l[r])); inn = norm(inn.map((x, r) => x - ax[r] * dot(inn, ax))); const side = cross(ax, inn);
    rest.push({ iu, il, u, l, base: Math.acos(dot(u, l)), full: J.full });
    for (let v = 0; v < nv; v++) {
      let w = 0, wl = 0; for (let q = 0; q < 4; q++) { const b = ji[v * 4 + q], g = jw[v * 4 + q] / 65535; if (b === iu || b === il) w += g; if (b === il || b === ie) wl += g; }
      if (J.kind === 'shoulder') w *= clamp(wl * 1.6); if (w < .05) continue;
      const p = [P[v * 3] - m[0], P[v * 3 + 1] - m[1], P[v * 3 + 2] - m[2]], low = dot(p, ax) > 0, d = low ? l : u, s = dot(p, d), ra = p.map((x, r) => x - d[r] * s), R = norm(ra), c = dot(R, inn), a = Math.abs(dot(R, side)), f = SHAPE[J.kind](s, c, a), size = Math.hypot(...f) * w;
      if (size <= best[v]) continue; best[v] = size; id[v] = k; const sg = Math.sign(dot(R, side));
      for (let r = 0; r < 3; r++) off[v * 3 + r] = shapes ? 0 : (R[r] * f[0] + inn[r] * f[1] + side[r] * sg * f[2]) * w * 1.3;
      D[v * 4 + 3] = Math.round(clamp(f[3] * w) * 127);
    }
  });
  // normals of the bent shape: the same change of the surface, measured on the mesh
  const sum = (Q) => { const o = new Float32Array(nv * 3); for (let t = 0; t < tri.length; t += 3) { const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3; if (best[tri[t]] + best[tri[t + 1]] + best[tri[t + 2]] === 0) continue;
      const x = cross([Q[b] - Q[a], Q[b + 1] - Q[a + 1], Q[b + 2] - Q[a + 2]], [Q[c] - Q[a], Q[c + 1] - Q[a + 1], Q[c + 2] - Q[a + 2]]); for (const i of [a, b, c]) for (let r = 0; r < 3; r++) o[i + r] += x[r]; }
    return o; };
  const Q = P.map((x, i) => x + off[i]), n0 = sum(P), n1 = sum(Q);
  for (let v = 0; v < nv; v++) if (id[v] >= 0) { const i = v * 3, a = norm([n0[i], n0[i + 1], n0[i + 2]]), b = norm([n1[i], n1[i + 1], n1[i + 2]]); for (let r = 0; r < 3; r++) { D[v * 4 + r] = Math.round(Math.max(-1, Math.min(1, off[i + r] / REACH)) * 127); DN[v * 4 + r] = Math.round(Math.max(-1, Math.min(1, b[r] - a[r])) * 127); } }
  return { id, D, DN, rest };
}

// how far each joint of person p is bent, 0 at rest and 1 at full bend
export function bend(rest, M, p, nb, out) {
  rest.forEach((J, k) => { const go = (i, d) => { const m = (p * nb + i) * 16; return norm([0, 1, 2].map(r => M[m + r] * d[0] + M[m + 4 + r] * d[1] + M[m + 8 + r] * d[2])); };
    const x = clamp((Math.acos(Math.max(-1, Math.min(1, dot(go(J.iu, J.u), go(J.il, J.l))))) - J.base) / J.full); out[k] = x * (1.5 - .5 * x * x); });
  return out;
}
