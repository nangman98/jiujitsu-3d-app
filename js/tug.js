// Cloth that a hand holds. The gi is skinned to its wearer, so a lapel would stay on the chest while the partner's fist closes on air.
// A tug names the point of the cloth that is held (place on the resting body) and the hand that holds it; that point is carried into the
// fist and the cloth around it follows, less and less with distance, like a tent pulled up at one spot.
// { on: 'B', at: [x, y, z], along: [x, y, z], by: 'A.hand_r', t: [start, held, held until, free again], reach: metres, most: metres the cloth moves at most (the band around the neck gives little) }

export const TUGS = 4;
export const TUG_V = `
uniform int tugs; uniform vec4 tugAt[${TUGS}]; uniform vec4 tugBy[${TUGS}]; uniform vec4 tugIn[${TUGS}]; uniform vec4 tugAx[${TUGS}]; uniform vec4 tugTo[${TUGS}];   // held point at rest + reach; how far it is pulled + strength; held point in the world; run of the cloth there; run of the cloth in the fist
// rest: place on the resting body, w: place in the world, R: turn of the skin there, kind: material. n: normal. Gives the shift and the change of the normal.
void tug(vec3 rest, vec3 w, mat3 R, vec3 n, int kind, inout vec3 pull, inout vec3 slope){
  if(kind==5||kind==2) return;
  for(int i=0;i<tugs;i++){
    vec3 d=rest-tugAt[i].xyz; float l=length(d), r=tugAt[i].w, u=1.0-max(l-0.015,0.0)/r; if(u<=0.0) continue;
    float f=u*u*(1.7-0.7*u), df=-(3.4*u-2.1*u*u)/r; vec3 D=tugBy[i].xyz; pull+=D*f;
    vec3 g=R*(d/max(l,1e-4))*df*step(0.015,l); slope+=g*dot(D,n)/max(1.0+dot(D,g),0.35);
    // inside the fist the band is gathered and turned to lie along the palm
    float k=tugBy[i].w*smoothstep(0.085,0.020,l); if(k>0.0){ vec3 o=w-tugIn[i].xyz; float a=dot(o,tugAx[i].xyz); vec3 side=o-tugAx[i].xyz*a; pull+=(tugTo[i].xyz*a+side*0.35-o)*k; }
  } }`;

const col = (M, m, v, w) => [0, 1, 2].map(r => M[m + r] * v[0] + M[m + 4 + r] * v[1] + M[m + 8 + r] * v[2] + w * M[m + 12 + r]);
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); }, ease = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

// middle of the closed fist and the line across the palm, on the resting body
function fist(fig, by) {
  const s = by.slice(-1), at = (n) => { const i = fig.names.indexOf(n + '_' + s) * 3; return [fig.head[i], fig.head[i + 1], fig.head[i + 2]]; };
  const h = at('hand'), m = at('middle_01'), out = s === 'l' ? -1 : 1;
  return { mid: [0, 1, 2].map(r => h[r] + (m[r] - h[r]) * .95 + (r ? 0 : out * .030)), line: unit(at('index_01').map((x, r) => x - at('pinky_01')[r])) };
}
export function tugUniforms(fig, M, p, list, t) {
  const o = { n: 0, at: new Float32Array(16), by: new Float32Array(16), in: new Float32Array(16), ax: new Float32Array(16), to: new Float32Array(16) };
  for (const g of list) {
    if ('AB'.indexOf(g.on) !== p || o.n === TUGS) continue;
    const k = ease((t - g.t[0]) / (g.t[1] - g.t[0])) * (1 - ease((t - g.t[2]) / (g.t[3] - g.t[2]))); if (k <= 0) continue;
    const c = g.bone ?? 'spine_03', a = (p * fig.names.length + fig.names.indexOf(c)) * 16, b = ('AB'.indexOf(g.by[0]) * fig.names.length + fig.names.indexOf(g.by.slice(2))) * 16, F = fist(fig, g.by);
    const held = col(M, a, g.at, 1), hand = col(M, b, F.mid, 1), ax = unit(col(M, a, g.along, 0)); let to = unit(col(M, b, F.line, 0)); if (to[0] * ax[0] + to[1] * ax[1] + to[2] * ax[2] < 0) to = to.map(x => -x);
    const i = o.n++ * 4; o.at.set([...g.at, g.reach ?? .24], i); const far = Math.min(1, (g.most ?? 9) / (Math.hypot(...hand.map((x, r) => x - held[r])) || 1));
    o.by.set([...hand.map((x, r) => (x - held[r]) * k * far), k], i); o.in.set(held, i); o.ax.set(ax, i); o.to.set(to, i);
  }
  return o;
}
export function setTugUniforms(gl, u, o) {
  gl.uniform1i(u.tugs, o.n); if (!o.n) return;
  gl.uniform4fv(u.tugAt, o.at); gl.uniform4fv(u.tugBy, o.by); gl.uniform4fv(u.tugIn, o.in); gl.uniform4fv(u.tugAx, o.ax); gl.uniform4fv(u.tugTo, o.to);
}
