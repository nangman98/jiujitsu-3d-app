// The 3D stage: two skinned people in gi on a mat, one key light with a soft shadow, drawn with WebGL2.
// Space is in metres with z up. Person 0 is the one doing the technique, person 1 the partner.

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
`;

const SKIN_V = HEAD + `
uniform mat4 viewProj; uniform mat4 bones[52];
layout(location=0) in vec3 pos; layout(location=1) in vec3 nor; layout(location=2) in vec4 jidx; layout(location=3) in vec4 jwgt; layout(location=4) in vec4 mat;
out vec3 wpos; out vec3 wnor; out vec3 rpos; out vec3 rnor; out vec3 vex; flat out int vmat;
void main(){
  mat4 M = bones[int(jidx.x)]*jwgt.x + bones[int(jidx.y)]*jwgt.y + bones[int(jidx.z)]*jwgt.z + bones[int(jidx.w)]*jwgt.w;
  vec4 w = M*vec4(pos,1.0);
  wpos = w.xyz; wnor = mat3(M)*nor; rpos = pos; rnor = nor; vmat = int(mat.x+0.5);
  vex = vec3(mat.y*0.0003, mat.z/255.0, mat.w*0.008);   // metres to the nearest hem, place across the lapel, metres along it
  gl_Position = viewProj*vec4(w.xyz,1.0);
}`;

const DEPTH_F = HEAD + `out vec4 c; void main(){ c = vec4(1.0); }`;

// Shared lighting: shadow lookup, contact shading from body capsules, tone curve.
const LIGHT = `
uniform sampler2D shadowMap; uniform mat4 lightVP; uniform vec3 eye; uniform vec3 keyDir; uniform int taps;
uniform vec4 capA[36]; uniform vec4 capB[36];
float shadow(vec3 p, vec3 n){
  vec4 q = lightVP*vec4(p+n*0.007,1.0); vec3 s = q.xyz/q.w*0.5+0.5;
  if(s.x<0.0||s.x>1.0||s.y<0.0||s.y>1.0) return 1.0;
  float r=0.0; vec2 px = 1.0/vec2(textureSize(shadowMap,0));
  float a = fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)*6.2831;
  for(int i=0;i<taps;i++){ float t=float(i)*2.39996+a; float d=sqrt((float(i)+0.5)/float(taps))*2.6;
    r += texture(shadowMap,s.xy+vec2(cos(t),sin(t))*d*px).r < s.z-0.0009 ? 0.0 : 1.0; }
  return r/float(taps);
}
float capAO(vec3 p, vec3 n, int from, int to){
  float o=1.0;
  for(int i=from;i<to;i++){
    vec3 a=capA[i].xyz, b=capB[i].xyz; vec3 ab=b-a; float h=clamp(dot(p-a,ab)/max(dot(ab,ab),1e-5),0.0,1.0);
    vec3 d=a+ab*h-p; float l=length(d); float r=mix(capA[i].w,capB[i].w,h);
    float c=clamp(dot(n,d/max(l,1e-4))*0.5+0.5,0.0,1.0); float k=clamp(r*r/max(l*l,r*r*0.8),0.0,1.0);
    o *= 1.0-0.62*c*c*k*(1.0-smoothstep(1.0*r,4.5*r,l));
  }
  return o;
}
vec3 tone(vec3 c){ c=max(c,0.0); c=(c*(2.51*c+0.03))/(c*(2.43*c+0.59)+0.14); return pow(clamp(c,0.0,1.0),vec3(1.0/2.2)); }
`;

// vmat: 0 skin (and hair), 1 jacket (pearl weave), 2 trousers (drill cotton), 3 lapel and collar, 4 eyes, 5 belt
// The rest pose faces -y with z up and the left arm on +x, arms held down and out; seams, tape and patches are placed in that space.
const SKIN_F = HEAD + `
in vec3 wpos; in vec3 wnor; in vec3 rpos; in vec3 rnor; in vec3 vex; flat in int vmat;
uniform vec3 skinCol; uniform vec3 giCol; uniform vec3 beltCol; uniform vec3 barCol; uniform int grau; uniform int who; uniform vec4 glow[4]; uniform vec3 glowCol;
uniform sampler2D patchTex; uniform float mir;
out vec4 frag;
` + LIGHT + `
float hash(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float weave(vec2 u){ u*=vec2(210.0,150.0); float row=floor(u.y); u.x+=0.5*mod(row,2.0); vec2 f=fract(u)-0.5; return exp(-dot(f*vec2(1.5,1.9),f*vec2(1.5,1.9))*3.0); }
float ribs(float x){ return 0.5+0.5*cos(x); }
// a sewn line: 1 where d is within w of c, with an edge that stays one pixel soft at any distance
float line(float d,float c,float w){ float a=fwidth(d)*0.8+1e-6; return (1.0-smoothstep(w-a,w+a,abs(d-c)))*clamp(w*1.6/a,0.25,1.0); }
vec3 sewn(vec2 p, vec4 cell, float on){ vec2 q=clamp(p,0.0,1.0); if(mir>0.5) q.x=1.0-q.x;    // when the picture is mirrored the lettering is turned back
  vec3 t=texture(patchTex,cell.xy+vec2(q.x,1.0-q.y)*cell.zw).rgb;
  return t*on*step(0.0,p.x)*step(p.x,1.0)*step(0.0,p.y)*step(p.y,1.0); }
void main(){
  vec3 N=normalize(wnor); vec3 V=normalize(eye-wpos); if(!gl_FrontFacing) N=-N;
  vec3 alb; float rough=0.8, sheen=0.0, spec=0.04, h=0.0;
  vec3 an=abs(rnor);
  vec2 uv = an.y>an.x&&an.y>an.z ? rpos.xz : (an.x>an.z ? rpos.yz : rpos.xy);
  float fine=1.0-smoothstep(0.30,0.85,max(fwidth(uv.x)*210.0,fwidth(uv.y)*150.0));      // the weave fades out before it can shimmer
  float amt=0.0, groove=0.0; vec3 pt=vec3(0.0);
  float lum=dot(giCol,vec3(0.3,0.6,0.1)); bool pale=lum>0.25;
  vec3 pBg=pale?vec3(0.030,0.040,0.085):vec3(0.66,0.66,0.63), pInk=pale?vec3(0.74,0.74,0.71):vec3(0.028,0.036,0.075), pAcc=vec3(0.60,0.065,0.045);
  if(vmat==0){ alb=skinCol; rough=0.42; spec=0.05;
    float hz=1.664-0.50*rpos.y-0.9*max(rpos.y,0.0)+0.006*sin(rpos.x*70.0)-0.10*max(abs(rpos.x)-0.055,0.0);              // hairline: high on the forehead, over the ears, down to the nape
    float hair=smoothstep(-0.005,0.005,rpos.z-hz+(noise(rpos.xy*500.0)-0.5)*0.008);
    if(hair>0.0){ vec3 hc=skinCol*0.10+vec3(0.012,0.010,0.009); float st=noise(vec2(rpos.x*900.0,rpos.y*140.0+rpos.z*140.0));
      alb=mix(alb,hc*(0.75+0.5*st),hair*0.94); rough=mix(rough,0.6,hair); spec=mix(spec,0.02,hair); } }
  else if(vmat==4){ alb=skinCol*0.55; rough=0.15; spec=0.08; }
  else if(vmat==1){ h=weave(uv); alb=giCol*mix(0.97,0.86+0.18*h,fine); sheen=0.3; amt=0.75;
    float e=vex.x; groove=max(line(e,0.0045,0.0010),line(e,0.0215,0.0010));              // two rows of stitching along every hem and cuff
    alb*=1.0+0.05*(1.0-smoothstep(0.024,0.027,e)); groove=max(groove,line(e,0.0262,0.0008)*0.5);
    if(abs(rpos.x)<0.23){ groove=max(groove,line(rpos.z,1.135,0.0011)*0.8);              // waist seam, and the seam down the middle of the back
      if(rnor.y>0.3&&rpos.z>1.135) groove=max(groove,line(rpos.x,0.0,0.0011)*0.8); }
    float ax=abs(rpos.x);
    float tape=(1.0-smoothstep(0.015,0.017,abs(rpos.y+0.012)))*step(0.095,ax)*step(ax,0.238)*smoothstep(0.2,0.4,rnor.z)*step(1.33,rpos.z);   // tape over the shoulder seam
    vec3 q=vec3(ax,rpos.y,rpos.z)-vec3(0.203,-0.016,1.401); float al=dot(q,vec3(0.668,0.0,-0.744));
    float outw=dot(vec3(abs(rnor.x),rnor.y,rnor.z),vec3(0.744,0.0,0.668));
    pt=sewn(vec2((rpos.x>0.0?q.y:-q.y)/0.09+0.5,1.0-(al-0.045)/0.14),vec4(0.640625,0.0078125,0.17578125,0.546875),smoothstep(0.25,0.5,outw));          // upper sleeves
    pt+=sewn(vec2((0.13-rpos.x)/0.26,(rpos.z-1.215)/0.16),vec4(0.00390625,0.0078125,0.625,0.76953125),smoothstep(0.3,0.55,rnor.y));                    // back
    pt+=sewn(vec2((rpos.x-0.09)/0.08,(rpos.z-1.215)/0.05),vec4(0.640625,0.578125,0.234375,0.29296875),smoothstep(0.3,0.55,-rnor.y));                   // chest
    pt+=sewn(vec2((rpos.x-0.085)/0.08,(rpos.z-0.765)/0.04),vec4(0.00390625,0.79296875,0.1953125,0.1953125),smoothstep(0.3,0.55,-rnor.y));              // skirt label
    pt.g=max(pt.g,tape); }
  else if(vmat==2){ h=ribs(dot(uv,vec2(1.0,0.6))*2400.0); alb=giCol*0.97*mix(0.975,0.94+0.07*h,fine); sheen=0.3; amt=0.25;
    float e=vex.x; groove=max(line(e,0.005,0.0010),line(e,0.030,0.0010)); alb*=1.0+0.05*(1.0-smoothstep(0.032,0.035,e));
    float lx=mix(0.196,0.11,clamp((rpos.z-0.07)/0.87,0.0,1.0));                             // the outside seam of each leg
    if(abs(rpos.x)>lx&&rpos.z<0.9) groove=max(groove,max(line(rpos.y,-0.016,0.0009),line(rpos.y,-0.008,0.0009))*smoothstep(0.5,0.8,abs(rnor.x)));
    float knee=smoothstep(0.05,0.25,-rnor.y)*step(0.33,rpos.z)*step(rpos.z,0.68); alb*=1.0+0.05*knee;   // a second layer of cloth over the knees
    if(rnor.y<-0.05) groove=max(groove,max(max(line(rpos.z,0.33,0.001),line(rpos.z,0.338,0.001)),max(line(rpos.z,0.68,0.001),line(rpos.z,0.672,0.001))));
    pt=sewn(vec2((rpos.x+0.165)/0.07,(rpos.z-0.56)/0.14),vec4(0.828125,0.0078125,0.13671875,0.546875),smoothstep(0.3,0.55,-rnor.y)); }
  else if(vmat==3){ h=ribs(uv.y*1500.0+uv.x*900.0); alb=giCol*1.03; sheen=0.25; amt=0.3;
    for(int i=0;i<5;i++) groove=max(groove,line(vex.y,0.14+0.18*float(i),0.020));          // rows of stitching along the collar
    alb*=1.0-0.12*smoothstep(0.82,1.0,abs(vex.y*2.0-1.0)); }
  else { float across=rpos.z>1.008?rpos.z:(abs(rpos.x)<0.03&&rpos.z>1.0?rpos.x:abs(rpos.x)*0.944+rpos.z*0.33);   // ring, knot, hanging ends
    h=ribs(across*1700.0); alb=beltCol*(0.9+0.14*h*fine); rough=0.6; sheen=0.15; amt=0.6;
    if(rpos.x>0.03 && rpos.z<0.925 && rpos.z>0.822){ alb=barCol;          // the rank bar on the belt tail, with its stripes
      for(int i=0;i<grau;i++){ float c=0.838+float(i)*0.0195; if(abs(rpos.z-c)<0.0052){ alb=vec3(0.86); h=0.5; } } } }
  if(vmat!=0&&vmat!=4){
    alb*=0.95+0.07*noise(uv*14.0)+0.03*noise(uv*95.0);
    alb=mix(alb,alb*0.60+(pale?vec3(0.0):vec3(0.05,0.055,0.07)),groove*0.85);              // thread sits in a groove: darker on pale cloth, catching light on dark cloth
    alb=mix(alb,pBg,pt.g); alb=mix(alb,pInk,pt.r); alb=mix(alb,pAcc,pt.b); h*=1.0-0.7*pt.g; h-=groove*0.8;
    vec3 dx=dFdx(wpos),dy=dFdy(wpos); float hx=dFdx(h),hy=dFdy(h);
    vec3 r1=cross(dy,N),r2=cross(N,dx); float det=dot(dx,r1);
    vec3 g=sign(det)*(hx*r1+hy*r2); N=normalize(abs(det)*N-g*0.0011*amt*fine);
  }
  float sh=shadow(wpos,normalize(wnor));
  int o0 = who==0?18:0; float ao=capAO(wpos,N,o0,o0+18);                 // shading from the other person's body
  ao*=mix(0.62,1.0,smoothstep(0.0,0.30,wpos.z+0.14*(N.z+0.6)));
  vec3 L=normalize(keyDir); float nl=max(dot(N,L),0.0);
  vec3 H=normalize(L+V); float a2=pow(rough,4.0); float nh=max(dot(N,H),0.0); float dD=nh*nh*(a2-1.0)+1.0; float D=a2/(3.1416*dD*dD);
  float F=pow(1.0-max(dot(N,V),0.0),5.0);
  vec3 key=vec3(1.0,0.965,0.91)*2.0;
  vec3 col=alb*key*nl*sh*0.80 + key*sh*nl*D*spec*0.5;
  vec3 L2=normalize(vec3(-0.75,0.55,0.35)); float w2=max(dot(N,L2)*0.6+0.4,0.0); col+=alb*vec3(0.42,0.52,0.70)*w2*w2*0.62*ao;
  vec3 L3=normalize(vec3(0.7,0.75,0.55)); col+=alb*vec3(0.9,0.95,1.0)*pow(max(dot(N,L3),0.0),2.0)*0.32*ao;
  vec3 amb=mix(vec3(0.17,0.18,0.20),vec3(0.46,0.49,0.54),N.z*0.5+0.5); col+=alb*amb*ao;
  col+=(sheen*alb+0.02)*F*vec3(0.75,0.82,0.95)*ao*0.9;
  if(vmat==0) col+=F*vec3(0.5,0.6,0.75)*0.35*ao;
  for(int i=0;i<4;i++) if(glow[i].w>0.0){ float g=exp(-pow(length(wpos-glow[i].xyz)/0.085,2.0)); col=mix(col,glowCol*1.5,g*glow[i].w*0.75); }
  frag=vec4(tone(col),1.0);
}`;

// The patches sewn on the gi, drawn once into a texture: red is thread, green is the patch cloth, blue is the accent colour.
// These are this app's own designs. Cells (x, y, w, h in pixels of 1024x512) match the rectangles used in SKIN_F.
function patchAtlas() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d');
  const CLOTH = '#00ff00', INK = '#ffff00', ACC = '#00ffff', F = '"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",system-ui,sans-serif';
  g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 512); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const rr = (x, y, w, h, r) => g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h);
  const cell = (x, y, w, h, r, draw) => { g.save(); g.translate(x, y); g.fillStyle = CLOTH; g.beginPath(); rr(0, 0, w, h, r); g.fill();
    g.strokeStyle = INK; g.lineWidth = 3; g.setLineDash([9, 6]); g.beginPath(); rr(7, 7, w - 14, h - 14, Math.max(2, r - 5)); g.stroke(); g.setLineDash([]); g.fillStyle = INK; draw(w, h); g.restore(); };
  const mark = (x, y, r) => { g.strokeStyle = INK; g.lineWidth = r * .16; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();          // a triangle in a ring
    g.lineWidth = r * .15; g.beginPath(); for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + i * 2.0944; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r * .62, y + Math.sin(a) * r * .62); } g.closePath(); g.stroke(); };
  const text = (t, x, y, px, sp = 0) => { g.font = `900 ${px}px ${F}`; if ('letterSpacing' in g) g.letterSpacing = sp + 'px'; g.fillText(t, x, y); };
  cell(4, 4, 640, 394, 26, (w, h) => { mark(130, 180, 86); text('주짓수', 420, 160, 150); g.fillRect(250, 262, 340, 8); text('JIU-JITSU', 420, 318, 58, 6); g.fillStyle = ACC; g.fillRect(40, 352, w - 80, 14); });   // back
  cell(656, 4, 180, 280, 18, (w, h) => { mark(90, 92, 56); text('BJJ', 90, 200, 62, 4); g.fillStyle = ACC; g.fillRect(34, 240, w - 68, 10); });                                                    // sleeve
  cell(848, 4, 140, 280, 12, (w, h) => { mark(70, 50, 28); g.save(); g.translate(70, 178); g.rotate(-Math.PI / 2); text('JIU-JITSU', 0, 2, 40, 3); g.restore(); });                                  // trousers
  cell(656, 296, 240, 150, 14, (w, h) => { mark(54, 75, 32); text('주짓수', 152, 76, 54); });                                                                                                      // chest
  cell(4, 406, 200, 100, 10, (w, h) => { g.fillStyle = ACC; g.fillRect(16, 18, 14, h - 36); g.fillRect(36, 18, 6, h - 36); g.fillStyle = INK; text('JIU-JITSU', 118, 52, 27, 1); });                 // skirt label
  return c;
}

const MAT_V = HEAD + `
uniform mat4 viewProj; layout(location=0) in vec3 pos; out vec3 wpos;
void main(){ wpos=pos; gl_Position=viewProj*vec4(pos,1.0); }`;

const MAT_F = HEAD + `
in vec3 wpos; out vec4 frag; uniform vec3 bg; uniform vec3 matCol; uniform vec3 matCol2;
` + LIGHT + `
float seam(vec2 p){ vec2 f=abs(fract(p)-0.5); vec2 w=fwidth(p)*1.2+0.003; vec2 s=smoothstep(vec2(0.5)-w,vec2(0.5),f); return max(s.x,s.y); }
void main(){
  vec3 N=vec3(0,0,1); vec2 p=wpos.xy; vec2 g=(p+vec2(0.5,0.5));
  float edge=max(abs(p.x),abs(p.y)); vec3 alb=mix(matCol,matCol2,smoothstep(2.495,2.505,edge));
  alb*=1.0-0.45*seam(g);
  float grain=fract(sin(dot(floor(p*260.0),vec2(12.9,78.2)))*43758.5); alb*=0.985+0.03*grain;
  float ao=capAO(wpos,N,0,36); float sh=shadow(wpos,N); vec3 V=normalize(eye-wpos);
  vec3 L=normalize(keyDir); vec3 col=alb*(vec3(1.0,0.965,0.91)*2.1*L.z*sh*0.8+vec3(0.50,0.54,0.60)*ao);
  float F=pow(1.0-max(V.z,0.0),5.0); col+=F*0.10*ao;
  float d=length(p); col=tone(col); col=mix(col,bg,smoothstep(2.2,5.6,d));
  frag=vec4(col,1.0);
}`;

export const BG = [0.035, 0.038, 0.045];

// ---- small matrix helpers (column-major 4x4) ----
export function mul(a, b, o = new Float32Array(16)) {
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
export function lookAt(e, t, up = [0, 0, 1]) {
  let f = [t[0] - e[0], t[1] - e[1], t[2] - e[2]]; const fl = Math.hypot(...f); f = f.map(x => x / fl);
  let s = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]]; const sl = Math.hypot(...s) || 1; s = s.map(x => x / sl);
  const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]];
  return new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0,
    -(s[0] * e[0] + s[1] * e[1] + s[2] * e[2]), -(u[0] * e[0] + u[1] * e[1] + u[2] * e[2]), f[0] * e[0] + f[1] * e[1] + f[2] * e[2], 1]);
}
// tanH, tanV: tangents of the half angles; shiftY moves the picture up by that many half-screens.
export function perspective(tanH, tanV, near, far, shiftY = 0) {
  return new Float32Array([1 / tanH, 0, 0, 0, 0, 1 / tanV, 0, 0, 0, -shiftY, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);
}
function ortho(h, near, far) { return new Float32Array([1 / h, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, 2 / (near - far), 0, 0, 0, (far + near) / (near - far), 1]); }

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}

export class Stage {
  // fig: figure.json, buf: inflated figure.bin
  constructor(canvas, fig, buf) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('이 기기에서는 3D 화면(WebGL2)을 켤 수 없어요');
    this.gl = gl; this.canvas = canvas; this.fig = fig; this.nb = fig.names.length;
    this.skin = program(gl, SKIN_V, SKIN_F); this.depth = program(gl, SKIN_V, DEPTH_F); this.mat = program(gl, MAT_V, MAT_F);
    const nv = fig.nv, nt = fig.nt; let o = 0;
    const part = (bytes) => { const v = new Uint8Array(buf, o, bytes); o += bytes + (-bytes & 3); return v; };
    const pos = part(nv * 12), nor = part(nv * 8), ji = part(nv * 4), jw = part(nv * 8), mt = part(nv * 4), tri = part(nt * 6);
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    const attr = (loc, data, size, type, norm, stride) => {
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, stride, 0);
    };
    attr(0, pos, 3, gl.FLOAT, false, 12); attr(1, nor, 3, gl.SHORT, true, 8); attr(2, ji, 4, gl.UNSIGNED_BYTE, false, 4);
    attr(3, jw, 4, gl.UNSIGNED_SHORT, true, 8); attr(4, mt, 4, gl.UNSIGNED_BYTE, false, 4);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tri, gl.STATIC_DRAW); this.count = nt * 3;
    this.floor = gl.createVertexArray(); gl.bindVertexArray(this.floor);
    attr(0, new Float32Array([-7, -7, 0, 7, -7, 0, 7, 7, 0, -7, -7, 0, 7, 7, 0, -7, 7, 0]), 3, gl.FLOAT, false, 12);
    gl.bindVertexArray(null);
    this.look = [{ skin: [.40, .345, .31], gi: [.60, .60, .575], belt: [.03, .085, .30], bar: [.01, .01, .012], grau: 2 },
                 { skin: [.16, .135, .125], gi: [.018, .036, .095], belt: [.11, .035, .20], bar: [.01, .01, .012], grau: 1 }];
    this.keyDir = (() => { const k = [.42, -.55, 1.05], l = Math.hypot(...k); return k.map(x => x / l); })();
    this.capA = new Float32Array(36 * 4); this.capB = new Float32Array(36 * 4);
    this.ptex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.ptex);
    let pa; try { pa = patchAtlas(); } catch (e) { pa = document.createElement('canvas'); pa.width = pa.height = 4; pa.getContext('2d').fillRect(0, 0, 4, 4); }   // without patches rather than without a picture
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pa); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.quality(2);
  }
  // level 2: full shadow detail, 1: lighter (phones that drop frames), 0: lightest
  quality(level) {
    const gl = this.gl; this.level = level; this.taps = [5, 8, 12][level]; const size = [1024, 1536, 2048][level];
    if (this.sres === size) return; this.sres = size;
    if (this.stex) { gl.deleteTexture(this.stex); gl.deleteFramebuffer(this.sfbo); }
    this.stex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.stex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.sfbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.sfbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.stex, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  // M: Float32Array(2·nb·16) skin matrices. cam: {eye, at, tanH, tanV, shiftY}. glow: Float32Array(2·4·4). mirror flips left and right.
  // people: 1 draws only the first person (drills done alone)
  render(M, cam, glow, mirror, people = 2) {
    const gl = this.gl, nb = this.nb, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    for (let p = 0; p < 2; p++) this.fig.caps.forEach((c, i) => {
      const m = (p * nb + c[0]) * 16, o = (p * 18 + i) * 4;
      for (let r = 0; r < 3; r++) {
        this.capA[o + r] = M[m + r] * c[1] + M[m + 4 + r] * c[2] + M[m + 8 + r] * c[3] + M[m + 12 + r];
        this.capB[o + r] = M[m + r] * c[4] + M[m + 4 + r] * c[5] + M[m + 8 + r] * c[6] + M[m + 12 + r];
      }
      this.capA[o + 3] = c[7]; this.capB[o + 3] = c[8];
    });
    // the light follows the pair so the shadow map stays tight around them
    const hd = this.fig.head, ctr = [0, 0, .5];
    for (let p = 0; p < people; p++) for (let r = 0; r < 2; r++) { const m = p * nb * 16; ctr[r] += (M[m + r] * hd[0] + M[m + 4 + r] * hd[1] + M[m + 8 + r] * hd[2] + M[m + 12 + r]) / people; }
    const k = this.keyDir, lightVP = mul(ortho(2.1, .5, 9), lookAt([ctr[0] + k[0] * 4.5, ctr[1] + k[1] * 4.5, ctr[2] + k[2] * 4.5], ctr));
    const viewProj = mul(perspective(cam.tanH, cam.tanV, .08, 40, cam.shiftY || 0), lookAt(cam.eye, cam.at));
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.frontFace(mirror ? gl.CW : gl.CCW);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sfbo); gl.viewport(0, 0, this.sres, this.sres); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.depth.p); gl.uniformMatrix4fv(this.depth.u.viewProj, false, lightVP); gl.bindVertexArray(this.vao);
    for (let p = 0; p < people; p++) { gl.uniformMatrix4fv(this.depth.u.bones, false, M, p * nb * 16, nb * 16); gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0); }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.clearColor(BG[0], BG[1], BG[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.stex);
    const common = (pr) => {
      gl.useProgram(pr.p); gl.uniformMatrix4fv(pr.u.viewProj, false, viewProj); gl.uniformMatrix4fv(pr.u.lightVP, false, lightVP);
      gl.uniform1i(pr.u.shadowMap, 0); gl.uniform1i(pr.u.taps, this.taps); gl.uniform3fv(pr.u.eye, cam.eye); gl.uniform3fv(pr.u.keyDir, k);
      gl.uniform4fv(pr.u.capA, this.capA); gl.uniform4fv(pr.u.capB, this.capB);
    };
    common(this.mat); gl.uniform3fv(this.mat.u.bg, BG); gl.uniform3f(this.mat.u.matCol, .052, .074, .088); gl.uniform3f(this.mat.u.matCol2, .026, .032, .038);
    gl.bindVertexArray(this.floor); gl.drawArrays(gl.TRIANGLES, 0, 6);
    common(this.skin); gl.uniform3f(this.skin.u.glowCol, 1, .33, .12); gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.ptex); gl.uniform1i(this.skin.u.patchTex, 1); gl.uniform1f(this.skin.u.mir, mirror ? 1 : 0); gl.activeTexture(gl.TEXTURE0);
    for (let p = 0; p < people; p++) {
      const l = this.look[p], u = this.skin.u;
      gl.uniformMatrix4fv(u.bones, false, M, p * nb * 16, nb * 16); gl.uniform1i(u.who, p); gl.uniform1i(u.grau, l.grau);
      gl.uniform3fv(u.skinCol, l.skin); gl.uniform3fv(u.giCol, l.gi); gl.uniform3fv(u.beltCol, l.belt); gl.uniform3fv(u.barCol, l.bar);
      gl.uniform4fv(u.glow, glow, p * 16, 16); gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    }
    gl.bindVertexArray(null);
  }
}
