// Skeleton and baked two-person motion. A clip stores local joint rotations (quaternions) and the pelvis path
// for both people; mats() turns one moment of it into the skinning matrices the renderer needs.

// Binary data travels as {"z": base64 of a raw-deflate stream} in a JSON file; this returns the inflated bytes.
export async function inflate(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  if (typeof DecompressionStream === 'undefined') throw new Error('이 브라우저는 너무 오래되어 동작 파일을 풀 수 없어요');
  const s = atob((await r.json()).z), bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
}

export class Skeleton {
  constructor(fig) {
    this.n = fig.names.length; this.names = fig.names; this.par = fig.par;
    this.C = Float64Array.from(fig.C); this.OFF = Float64Array.from(fig.OFF);
    this.head = Float64Array.from(fig.head); this.tail = Float64Array.from(fig.tail);
    this.Ch = new Float64Array(this.n * 3);                       // C · head, per joint
    for (let i = 0; i < this.n; i++) for (let r = 0; r < 3; r++)
      this.Ch[i * 3 + r] = this.C[i * 9 + r * 3] * this.head[i * 3] + this.C[i * 9 + r * 3 + 1] * this.head[i * 3 + 1] + this.C[i * 9 + r * 3 + 2] * this.head[i * 3 + 2];
    this.R = new Float64Array(this.n * 9); this.P = new Float64Array(this.n * 3);
  }
  // q: Float32Array(2·n·4) unit quaternions (x,y,z,w), p: Float32Array(2·3) pelvis positions.
  // out: Float32Array(2·n·16), column-major world matrices.
  mats(q, p, out) {
    const n = this.n, R = this.R, P = this.P, C = this.C, L = new Float64Array(9);
    for (let w = 0; w < 2; w++) {
      for (let i = 0; i < n; i++) {
        const o = (w * n + i) * 4, x = q[o], y = q[o + 1], z = q[o + 2], s = q[o + 3];
        L[0] = 1 - 2 * (y * y + z * z); L[1] = 2 * (x * y - z * s); L[2] = 2 * (x * z + y * s);
        L[3] = 2 * (x * y + z * s); L[4] = 1 - 2 * (x * x + z * z); L[5] = 2 * (y * z - x * s);
        L[6] = 2 * (x * z - y * s); L[7] = 2 * (y * z + x * s); L[8] = 1 - 2 * (x * x + y * y);
        const a = i * 9;
        if (i === 0) { R.set(L, 0); P[0] = p[w * 3]; P[1] = p[w * 3 + 1]; P[2] = p[w * 3 + 2]; }
        else {
          const k = this.par[i] * 9, f = i * 3, g = this.par[i] * 3;
          for (let r = 0; r < 3; r++) {
            for (let c = 0; c < 3; c++) R[a + r * 3 + c] = R[k + r * 3] * L[c] + R[k + r * 3 + 1] * L[3 + c] + R[k + r * 3 + 2] * L[6 + c];
            P[f + r] = P[g + r] + R[k + r * 3] * this.OFF[f] + R[k + r * 3 + 1] * this.OFF[f + 1] + R[k + r * 3 + 2] * this.OFF[f + 2];
          }
        }
        const m = (w * n + i) * 16;
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 3; c++) out[m + c * 4 + r] = R[a + r * 3] * C[a + c] + R[a + r * 3 + 1] * C[a + 3 + c] + R[a + r * 3 + 2] * C[a + 6 + c];
          out[m + 12 + r] = P[i * 3 + r] - (R[a + r * 3] * this.Ch[i * 3] + R[a + r * 3 + 1] * this.Ch[i * 3 + 1] + R[a + r * 3 + 2] * this.Ch[i * 3 + 2]);
        }
        out[m + 3] = out[m + 7] = out[m + 11] = 0; out[m + 15] = 1;
      }
    }
    return out;
  }
}

export class Clip {
  constructor(buf) {
    const h = new DataView(buf); this.nf = h.getUint32(0, true); this.nb = h.getUint32(4, true); this.fps = h.getFloat32(8, true);
    const nk = h.getUint32(12, true); let o = 16;
    this.times = Array.from(new Float32Array(buf, o, nk)); o += nk * 4;
    this.p = new Float32Array(buf, o, this.nf * 6); o += this.nf * 24;
    const q = new Int16Array(buf, o, this.nf * 2 * this.nb * 4), w = 2 * this.nb * 4;
    for (let i = w; i < q.length; i++) q[i] += q[i - w];           // undo the frame deltas
    this.q = q; this.dur = (this.nf - 1) / this.fps; this.w = w;
    this.qo = new Float32Array(w); this.po = new Float32Array(6);
  }
  // Between two frames the pose follows a curve through the frames around them. A straight line from frame to frame changes
  // speed abruptly at every frame, twenty times a second, and the eye reads that as a tremble.
  at(t) {
    const f = Math.min(Math.max(t, 0), this.dur) * this.fps, i = Math.min(Math.floor(f), this.nf - 2), u = f - i, w = this.w, q = this.q, o = this.qo, p = this.p;
    const u2 = u * u, u3 = u2 * u, h1 = 2 * u3 - 3 * u2 + 1, h2 = u3 - 2 * u2 + u, h3 = 3 * u2 - 2 * u3, h4 = u3 - u2;
    const b = i * w, a = i > 0 ? b - w : b, c = b + w, d = i < this.nf - 2 ? c + w : c;
    for (let k = 0; k < w; k += 4) {
      let l = 0;
      for (let j = k; j < k + 4; j++) { const v = curve(q[a + j], q[b + j], q[c + j], q[d + j], h1, h2, h3, h4); o[j] = v; l += v * v; }
      l = 1 / Math.sqrt(l); o[k] *= l; o[k + 1] *= l; o[k + 2] *= l; o[k + 3] *= l;
    }
    const B = i * 6, A = i > 0 ? B - 6 : B, C = B + 6, D = i < this.nf - 2 ? C + 6 : C;
    for (let k = 0; k < 6; k++) this.po[k] = curve(p[A + k], p[B + k], p[C + k], p[D + k], h1, h2, h3, h4);
    return [o, this.po];
  }
}
// A value between the frames p1 and p2 (p0 and p3 are the frames before and after): a cubic that passes through the frames with
// a slope at each of them that is zero where the value turns round and otherwise the harmonic mean of the steps on either side.
// The speed no longer jumps at a frame, and the value never leaves the span between the two frames, so nothing swings past
// where the frames put it (a hand that stops on the mat does not dip into it).
const slope = (x, y) => x * y <= 0 ? 0 : 2 * x * y / (x + y);
const curve = (p0, p1, p2, p3, h1, h2, h3, h4) => { const d = p2 - p1; return h1 * p1 + h2 * slope(p1 - p0, d) + h3 * p2 + h4 * slope(d, p3 - p2); };
