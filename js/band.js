// A lapel that is led round a leg. The gi is skinned to its wearer, so its own skirt cannot run half a metre round a knee: the far part is drawn as a band of its own,
// from under the skirt over the points of its way to the fist, with the tip hanging out of the hand. The corner of the skirt is drawn along to the first part of it (tug.js), so that the two read as one cloth.
// Lines of motion.json _tugs with band: true make it: { on, band: true, bone, at, along, by, t, way: [['B.calf_r', [x, y, z]], ...] }. at, along, by and t are those of a sleeve (tug.js); way holds places on the
// resting body, each carried by its bone. Lines that follow each other (one hand passes the lapel to the other) flow into one another.

const RINGS = 56, ROUND = 10, WIDE = .024, THICK = .0055, START = .13;   // half the width, half the thickness, how far under the skirt it begins (metres)
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], unit = (v) => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], add = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
// a smooth line over the points (Catmull-Rom by distance), cut into equal steps
function even(P, n) {
  const Q = [add(P[0], sub(P[1], P[0]), -1), ...P, add(P[P.length - 1], sub(P[P.length - 1], P[P.length - 2]), 1)], D = [];
  for (let i = 1; i < Q.length - 2; i++) {
    const t = [0]; for (let k = 0; k < 3; k++) t.push(t[k] + Math.sqrt(Math.hypot(...sub(Q[i + k], Q[i + k - 1])) + 1e-6)); const mix = (a, b, ta, tb, s) => a.map((x, r) => (x * (tb - s) + b[r] * (s - ta)) / (tb - ta));
    for (let k = 0; k < 14; k++) { const s = t[1] + (t[2] - t[1]) * k / 14, a = mix(Q[i - 1], Q[i], t[0], t[1], s), b = mix(Q[i], Q[i + 1], t[1], t[2], s), c = mix(Q[i + 1], Q[i + 2], t[2], t[3], s); D.push(mix(mix(a, b, t[0], t[2], s), mix(b, c, t[1], t[3], s), t[1], t[2], s)); }
  }
  D.push(P[P.length - 1]); const L = [0]; for (let i = 1; i < D.length; i++) L.push(L[i - 1] + Math.hypot(...sub(D[i], D[i - 1])));
  const o = []; for (let k = 0, j = 0; k < n; k++) { const l = L[L.length - 1] * k / (n - 1); while (j < D.length - 2 && L[j + 1] < l) j++; const u = (l - L[j]) / (L[j + 1] - L[j] || 1); o.push(D[j].map((x, r) => x + (D[j + 1][r] - x) * u)); }
  return o;
}
// The band of person p at this moment, or null. lines: [strength, g, held, fist, along, across the palm, side], all in the world, as tug.js finds them
export function bandAt(fig, M, lines) {
  const on = (n, v) => { const m = ('AB'.indexOf(n[0]) * fig.names.length + fig.names.indexOf(n.slice(2))) * 16; return [0, 1, 2].map(r => M[m + r] * v[0] + M[m + 4 + r] * v[1] + M[m + 8 + r] * v[2] + M[m + 12 + r]); };
  const sum = lines.reduce((s, x) => s + x[0], 0), [, , held, , ax, , side] = lines[0], slack = Math.max(0, 1 - sum), A = Array.from({ length: RINGS }, () => [0, 0, 0]), start = add(held, ax, START);
  const put = (P, k) => even(P, RINGS).forEach((x, i) => { for (let r = 0; r < 3; r++) A[i][r] += x[r] * k; });
  if (slack > 0) put([start, held, add(held, ax, -.02)], slack / Math.max(1, sum + slack));
  for (const [k, g, , fist, , palm] of lines) {
    const P = [start, ...(g.way || []).map(([n, v]) => on(n, v))], out = dot(palm, sub(fist, P[P.length - 1])) < 0 ? -1 : 1, tip = add(fist, palm, out * .13); tip[2] -= .02;
    put([...P, add(fist, palm, -out * .035), add(fist, palm, out * .03), tip], k / Math.max(1, sum));
  }
  const T = A.map((_, i) => unit(sub(A[Math.min(i + 1, RINGS - 1)], A[Math.max(i - 1, 0)]))), W = []; let w = side;
  for (let i = 0; i < RINGS; i++) { w = unit(add(w, T[i], -dot(w, T[i]))); W.push(w); }       // the flat side is carried along without twisting
  let len = 0; const L = A.map((a, i) => i ? len += Math.hypot(...sub(a, A[i - 1])) : 0);
  return { A, T, W, L, len };
}
// the place on the line that far (metres) from its start, and its direction there
export function along(b, l) { let i = 0; while (i < RINGS - 2 && b.L[i + 1] < l) i++; const u = Math.min(1, (l - b.L[i]) / (b.L[i + 1] - b.L[i] || 1)); return [add(b.A[i], sub(b.A[i + 1], b.A[i]), u), b.T[i]]; }

export class Band {
  constructor(gl) {
    this.gl = gl; const n = RINGS * ROUND, tri = [], keep = (loc, data, size, type, norm) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 0, 0); return b; };
    this.pos = new Float32Array(n * 3); this.nor = new Float32Array(n * 3); const mat = new Uint8Array(n * 4), rest = new Float32Array(n * 4), restN = new Float32Array(n * 4), jw = new Float32Array(n * 4);
    for (let i = 0, o = 0; i < RINGS; i++) for (let k = 0; k < ROUND; k++, o++) {
      const a = 2 * Math.PI * k / ROUND, x = Math.cos(a); mat.set([3, 90, Math.round((x * .5 + .5) * 255), 0], o * 4); rest.set([x * WIDE, -.2, 3 + i * .016, 0], o * 4); restN.set([0, -1, 0, 0], o * 4); jw[o * 4] = 1;   // a place of its own in the rest pose, so that weave and creases stay put on it
      if (i < RINGS - 1) { const q = o - k + (k + 1) % ROUND; tri.push(o, q, o + ROUND, q, q + ROUND, o + ROUND); }
    }
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    this.pb = keep(0, this.pos, 3, gl.FLOAT, false); this.nb = keep(1, this.nor, 3, gl.FLOAT, false); keep(2, new Uint8Array(n * 4), 4, gl.UNSIGNED_BYTE, false); keep(3, jw, 4, gl.FLOAT, false); keep(4, mat, 4, gl.UNSIGNED_BYTE, false);
    keep(5, new Float32Array(n).fill(-2), 1, gl.FLOAT, false); keep(6, rest, 4, gl.FLOAT, false); keep(7, restN, 4, gl.FLOAT, false); keep(8, new Float32Array(n).fill(-1), 1, gl.FLOAT, false);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(tri), gl.STATIC_DRAW); gl.bindVertexArray(null); this.count = tri.length;
    const one = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; this.still = new Float32Array(52 * 16); for (let i = 0; i < 52; i++) this.still.set(one, i * 16);
  }
  shape(b) {
    const gl = this.gl;
    for (let i = 0, o = 0; i < RINGS; i++) {
      const W = b.W[i], N = cross(W, b.T[i]), hand = Math.max(0, 1 - Math.abs(b.len - .10 - b.L[i]) / .07), end = i === RINGS - 1 ? .3 : 1, x = WIDE * (1 - .45 * hand) * end, y = THICK * (1 + .8 * hand) * end;   // gathered where the fist closes on it
      for (let k = 0; k < ROUND; k++, o += 3) { const a = 2 * Math.PI * k / ROUND, c = Math.cos(a), s = Math.sin(a), f = Math.sign(s) * Math.abs(s) ** .5, n = unit([0, 1, 2].map(r => W[r] * c * Math.abs(c) ** 3 / x * THICK + N[r] * s)); for (let r = 0; r < 3; r++) { this.pos[o + r] = b.A[i][r] + W[r] * c * x + N[r] * f * y; this.nor[o + r] = n[r]; } }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.pos); gl.bindBuffer(gl.ARRAY_BUFFER, this.nb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.nor);
  }
  draw(u) { const gl = this.gl; gl.uniformMatrix4fv(u.bones, false, this.still); gl.bindVertexArray(this.vao); gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0); }
}
