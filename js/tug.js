// Cloth that a hand holds. The gi is skinned to its wearer, so a lapel would stay on the chest while the partner's fist closes on air.
// A tug names the point of the cloth that is held (place on the resting body) and the hand that holds it; that point is carried into the
// fist and the cloth around it follows, less and less with distance, like a tent pulled up at one spot.
// { on: 'B', at: [x, y, z], along: [x, y, z], by: 'A.hand_r', t: [start, held, held until, free again], reach: metres, most: metres the cloth moves at most (the band around the neck gives little) }
// with bone: 'lowerarm_l' the held cloth is a sleeve end, bunched into a fist beside the arm; only the gi moves, not the skin in it. build/cuff.py makes these lines.
// with pants: true and bone: 'thigh_l' or 'calf_l' the held cloth is a fold of the trousers.
// with belt: true (no bone: the belt bends with both pelvis and spine_01) the held cloth is the belt, pulled a few centimetres off the body into the fist.

// { on: 'B', arm: 'r', at: metres from the wrist towards the elbow, t: [start, held, held until, free again] }: a hand closes round the forearm there. The sleeve is
// far wider than the arm, so it is pressed onto the arm under the hand and gathers in small folds; build/wrist.py does the same to the cloth the fingers close on (keep the two alike).
// { on: 'B', leg: 'r', at: metres from the ankle towards the knee, t: ... }: the same for a hand round the ankle. The trouser leg is pressed onto the shin under it; build/ankle.py makes these lines.

// band: true beside bone: the lapel is led round a leg and drawn as a band of its own (band.js); here the corner of the skirt follows its first part.
import { bandAt, along } from './band.js?v=76d78ab401';

export const TUGS = 4, LEAD = .24;   // LEAD: how far along the band the corner of the skirt reaches (metres)
const FLAT = .042, FADE = .075;
export const TUG_V = `
uniform int tugs; uniform vec4 tugAt[${TUGS}]; uniform vec4 tugBy[${TUGS}]; uniform vec4 tugIn[${TUGS}]; uniform vec4 tugAx[${TUGS}]; uniform vec4 tugTo[${TUGS}]; uniform int wraps; uniform vec4 wrapAt[${TUGS}]; uniform vec4 wrapAx[${TUGS}]; uniform vec4 wrapIn[${TUGS}];   // held point at rest + reach; how far it is pulled + strength; held point in the world; run of the cloth there; run of the cloth in the fist
// wrapAt: wrist at rest + metres to the hand, wrapAx: wrist to elbow + strength (below zero: ankle to knee, the trousers), wrapIn: middle of the sleeve seen from the arm's line + how much of its width stays
// Two hands can hold the same arm: the cloth is pressed once, by whichever is nearer, never twice.
void wrap(inout vec3 p, inout vec3 n, int kind){
  if(kind<1||kind>3) return;
  vec3 a=vec3(0.0), q=a, m=a; float z=0.0, keep=1.0, dl=0.0, s=0.0, sum=0.0;   // keep: product of (1-f), dl: slope of its logarithm
  for(int i=0;i<wraps;i++){
    float on=wrapAx[i].w; if((on<0.0)!=(kind==2)) continue; on=abs(on); vec3 b=wrapAx[i].xyz, o=p-wrapAt[i].xyz; float y=dot(o,b); vec3 r=o-b*y; if(y<-0.03||dot(r,r)>0.0144) continue;
    float v=clamp((abs(y-wrapAt[i].w)-${FLAT.toFixed(3)})/${FADE.toFixed(3)},0.0,1.0), f=(1.0-v*v*(3.0-2.0*v))*on; if(f<=0.0) continue;
    a=b; q=r; z=y; m=wrapIn[i].xyz; dl+=6.0*v*(1.0-v)/${FADE.toFixed(3)}*sign(y-wrapAt[i].w)*on/max(1.0-f,0.01); keep*=1.0-f; s+=wrapIn[i].w*f; sum+=f; }
  if(sum<=0.0) return;
  float f=1.0-keep, df=-dl*keep; s/=sum;
  vec3 e=q-m, u=normalize(e), b=cross(a,u), w=e*s-q; float r=length(e);
  vec3 ref=normalize(abs(a.z)<0.9?cross(a,vec3(0.0,0.0,1.0)):vec3(1.0,0.0,0.0)); float th=atan(dot(u,cross(a,ref)),dot(u,ref));
  float amp=0.0010*f+0.012*f*(1.0-f), ph=9.0*th+22.0*z, k=mix(1.0,s,f);
  p+=w*f+u*amp*sin(ph);
  float na=dot(n,a), nu=dot(n,u), nb=dot(n,b);
  n=normalize(u*nu/k+b*(nb/k-nu*amp*9.0*cos(ph)/max(r*k*k,0.01))+a*(na-(dot(w,u)*df+amp*22.0*cos(ph))*nu/k)); }
// rest: place on the resting body, w: place in the world, R: turn of the skin there, kind: material. n: normal. Gives the shift and the change of the normal.
void tug(vec3 rest, vec3 w, mat3 R, vec3 n, int kind, inout vec3 pull, inout vec3 slope){
  for(int i=0;i<tugs;i++){
    if((tugTo[i].w>2.5)!=(kind==5)) continue;   // a held belt comes away from the jacket under it, and only the belt
    if((tugTo[i].w>1.5&&tugTo[i].w<2.5)!=(kind==2)) continue;   // a fold of the trousers and the jacket do not pull on each other
    if(tugTo[i].w>0.5&&tugTo[i].w<1.5&&kind!=1&&kind!=3) continue;   // a sleeve is pulled off the arm, the arm stays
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
// how much of a sleeve's width is left when it is pressed onto the arm z metres from the wrist
const stay = (z) => (.030 + .08 * Math.max(0, z - .05)) / (.056 + .07 * Math.max(0, z - .05));
// the same for a trouser leg z metres above the ankle
const stayLeg = (z) => (.046 + .12 * Math.max(0, z - .06)) / (.0725 + .07 * Math.max(0, z - .06));
export function tugUniforms(fig, M, p, list, t) {
  const o = { n: 0, at: new Float32Array(16), by: new Float32Array(16), in: new Float32Array(16), ax: new Float32Array(16), to: new Float32Array(16), wn: 0, wAt: new Float32Array(16), wAx: new Float32Array(16), wIn: new Float32Array(16) };
  const lines = [];
  for (const g of list) {
    if ('AB'.indexOf(g.on) !== p || o.n === TUGS) continue;
    const k = ease((t - g.t[0]) / (g.t[1] - g.t[0])) * (1 - ease((t - g.t[2]) / (g.t[3] - g.t[2]))); if (k <= 0) continue;
    if (g.arm || g.leg) {
      if (o.wn === TUGS) continue; const at = (n) => { const i = fig.names.indexOf(n + '_' + (g.arm || g.leg)) * 3; return [fig.head[i], fig.head[i + 1], fig.head[i + 2]]; }, h = at(g.leg ? 'foot' : 'hand'), a = unit(at(g.leg ? 'calf' : 'lowerarm').map((x, r) => x - h[r])), i = o.wn++ * 4;
      o.wAt.set([...h, g.at], i); o.wAx.set([...a, g.leg ? -k : k], i); o.wIn.set(g.leg ? [0, 0, 0, stayLeg(g.at)] : [a[0] < 0 ? -.0038 : .0038, .0053, -.0119, stay(g.at)], i); continue;   // the sleeve hangs a little below the arm's line
    }
    const c = g.belt ? 'pelvis' : g.bone ?? 'spine_03', a = (p * fig.names.length + fig.names.indexOf(c)) * 16, b = ('AB'.indexOf(g.by[0]) * fig.names.length + fig.names.indexOf(g.by.slice(2))) * 16, F = fist(fig, g.by);
    let held = col(M, a, g.at, 1); if (g.belt) { const q = col(M, (p * fig.names.length + fig.names.indexOf('spine_01')) * 16, g.at, 1); held = held.map((x, r) => (x + q[r]) / 2); }
    const hand = col(M, b, F.mid, 1), ax = unit(col(M, a, g.along, 0)); let to = unit(col(M, b, F.line, 0)); if (to[0] * ax[0] + to[1] * ax[1] + to[2] * ax[2] < 0) to = to.map(x => -x);
    if (g.band) { lines.push([k, g, held, hand, ax, to, unit(col(M, a, [1, 0, 0], 0))]); continue; }
    const i = o.n++ * 4; o.at.set([...g.at, g.reach ?? .24], i); const far = Math.min(1, (g.most ?? 9) / (Math.hypot(...hand.map((x, r) => x - held[r])) || 1));
    o.by.set([...hand.map((x, r) => (x - held[r]) * k * far), k], i); o.in.set(held, i); o.ax.set(ax, i); o.to.set([...to, g.belt ? 3 : g.pants ? 2 : g.bone ? 1 : 0], i);
  }
  if (lines.length && o.n < TUGS) {
    const g = lines[0][1], held = lines[0][2], b = o.band = bandAt(fig, M, lines), k = Math.min(1, lines.reduce((s, x) => s + x[0], 0)), [x, T] = along(b, Math.min(LEAD, b.len * .8)), i = o.n++ * 4;
    o.at.set([...g.at, g.reach ?? .13], i); o.by.set([...x.map((v, r) => (v - held[r]) * k), k], i); o.in.set(held, i); o.ax.set(lines[0][4], i); o.to.set([...T.map(v => -v), 1], i);
  }
  return o;
}
export function setTugUniforms(gl, u, o) {
  gl.uniform1i(u.wraps, o.wn); if (o.wn) { gl.uniform4fv(u.wrapAt, o.wAt); gl.uniform4fv(u.wrapAx, o.wAx); gl.uniform4fv(u.wrapIn, o.wIn); }
  gl.uniform1i(u.tugs, o.n); if (!o.n) return;
  gl.uniform4fv(u.tugAt, o.at); gl.uniform4fv(u.tugBy, o.by); gl.uniform4fv(u.tugIn, o.in); gl.uniform4fv(u.tugAx, o.ax); gl.uniform4fv(u.tugTo, o.to);
}
