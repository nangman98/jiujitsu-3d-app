// The 3D stage: two skinned people in gi on a mat, one key light with a soft shadow, drawn with WebGL2.
// Space is in metres with z up. Person 0 is the one doing the technique, person 1 the partner.

import { growHair, MID, STYLES } from './hair.js?v=a344ccb3c9';
import { TUG_V, tugUniforms, setTugUniforms } from './tug.js?v=a344ccb3c9';
import { growFlesh, bend, REACH, COUNT } from './flesh.js?v=a344ccb3c9';

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
`;

const skinV = (depthOnly) => HEAD + (depthOnly ? '#define DEPTH\n' : '') + `
uniform mat4 viewProj; uniform mat4 bones[52];
uniform sampler2D foldPos; uniform sampler2D foldNor; uniform vec4 fold[30];   // fold shapes of the cloth and how strong each one is in this pose
layout(location=6) in vec4 fles; layout(location=7) in vec4 flesN; layout(location=8) in float joint; uniform float flex[${COUNT}];   // what bending does to flesh and cloth (flesh.js)
${TUG_V}
layout(location=5) in float zone;                                              // -1: no cloth, 0..3: a sleeve or a leg, 4: torso only
layout(location=0) in vec3 pos; layout(location=1) in vec3 nor; layout(location=2) in vec4 jidx; layout(location=3) in vec4 jwgt; layout(location=4) in vec4 mat;
#ifndef DEPTH
out vec3 wpos; out vec3 wnor; out vec3 rpos; out vec3 rnor; out vec3 vex; out float moved; out float squeeze; flat out int vmat;
#endif
void main(){
  mat4 M = bones[int(jidx.x)]*jwgt.x + bones[int(jidx.y)]*jwgt.y + bones[int(jidx.z)]*jwgt.z + bones[int(jidx.w)]*jwgt.w;
  vec3 p = pos, n = nor;
  if(zone>-0.5){ int z=int(zone+0.5)*3, id=gl_VertexID*24, W=textureSize(foldPos,0).x;
    for(int k=z>=12?12:0;k<24;k++){ ivec2 c=ivec2((id+k)%W,(id+k)/W); int b=k<12?z:12; int j=k<12?k:k-12; float f=fold[b+j/4][j%4];
      p+=texelFetch(foldPos,c,0).xyz*f; 
#ifndef DEPTH
      n+=texelFetch(foldNor,c,0).xyz*fold[b+15+j/4][j%4]*1.5;
#endif
    } }
  float bent=joint<-0.5?0.0:flex[int(joint+0.5)]; p+=fles.xyz*${REACH}*bent;
  vec4 w = M*vec4(p,1.0);
  vec3 pull=vec3(0.0), slope=vec3(0.0); if(zone>-0.5&&tugs>0) tug(pos,w.xyz,mat3(M),normalize(mat3(M)*n),int(mat.x+0.5),pull,slope); w.xyz+=pull;
#ifndef DEPTH
  wpos = w.xyz; n+=flesN.xyz*bent; squeeze=fles.w*bent; wnor = mat3(M)*n; wnor -= slope*length(wnor); moved = length(p-pos); rpos = pos; rnor = nor; vmat = int(mat.x+0.5);
  vex = vec3(mat.y*0.0003, mat.z/255.0, mat.w*0.008);   // metres to the nearest hem, place across the lapel, metres along it
#endif
  gl_Position = viewProj*vec4(w.xyz,1.0);
}`;

const DEPTH_F = HEAD + `out vec4 c; void main(){ c = vec4(1.0); }`;

// Shared lighting: shadow lookup, contact shading from body capsules, tone curve.
const LIGHT = `
uniform sampler2D shadowMap; uniform mat4 lightVP; uniform vec3 eye; uniform vec3 keyDir; uniform int taps;
uniform vec4 capA[36]; uniform vec4 capB[36];
uniform sampler2D nearTex; uniform int nearOn; uniform vec3 fwd;
// darkness where surfaces touch, from the picture itself (NEAR_F): the four nearest texels, weighed by how well their depth fits
float touch(vec3 p){
  if(nearOn==0) return 1.0; float z=dot(p-eye,fwd); vec2 q=gl_FragCoord.xy*0.5-0.5; ivec2 i=ivec2(floor(q)), hi=textureSize(nearTex,0)-1; vec2 f=q-vec2(i); float s=0.0,n=0.0;
  for(int k=0;k<4;k++){ ivec2 o=ivec2(k&1,k>>1); vec3 t=texelFetch(nearTex,clamp(i+o,ivec2(0),hi),0).rgb; float d=(t.g+t.b/255.0)*12.0;
    float w=(o.x==1?f.x:1.0-f.x)*(o.y==1?f.y:1.0-f.y)+0.02; w*=1.0/(0.0004+pow(d-z,2.0)); s+=t.r*w; n+=w; }
  return s/n; }
float shadow(vec3 p, vec3 n){
  vec4 q = lightVP*vec4(p+n*0.011,1.0); vec3 s = q.xyz/q.w*0.5+0.5;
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
const vec3 KEY=vec3(1.0,0.965,0.91)*2.15, RIM1=vec3(-0.755,0.554,0.352), RIM2=vec3(0.602,0.645,0.473);     // the lamps over the mat
vec3 tone(vec3 c){ c=max(c,0.0); c=(c*(2.51*c+0.03))/(c*(2.43*c+0.59)+0.14); return pow(clamp(c,0.0,1.0),vec3(1.0/2.2)); }
`;

// vmat: 0 skin (and hair), 1 jacket (pearl weave), 2 trousers (drill cotton), 3 lapel and collar, 4 eyes, 5 belt
// The rest pose faces -y with z up and the left arm on +x, arms held down and out; seams, tape and patches are placed in that space.
const SKIN_F = HEAD + `
in vec3 wpos; in vec3 wnor; in vec3 rpos; in vec3 rnor; in vec3 vex; flat in int vmat;
uniform vec3 skinCol; uniform vec3 giCol; uniform vec3 beltCol; uniform vec3 barCol; uniform int grau; uniform int who; uniform vec4 glow[4]; uniform vec4 glowAt[4]; uniform vec3 glowCol;       // glowAt: the same point in the rest pose, w: 1 if it is under the cloth
uniform sampler2D patchTex; uniform highp sampler3D creaseTex; in float moved; in float squeeze; uniform float mir; uniform vec3 hairCol; uniform float beard; uniform int hairy;
const float BROWZ=1.6660, LIPZ=1.5945;
float hairline(vec2 p){ return 1.664-0.50*p.y-0.9*max(p.y,0.0)-1.9*max(abs(p.x)-0.055,0.0); }
out vec4 frag;
` + LIGHT + `
float hash(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float weave(vec2 u){ u*=vec2(300.0,215.0); float row=floor(u.y); u.x+=0.5*mod(row,2.0); vec2 f=fract(u)-0.5; return exp(-dot(f*vec2(1.5,1.9),f*vec2(1.5,1.9))*3.0); }
float ribs(float x){ return 0.5+0.5*cos(x); }
// a sewn line: 1 where d is within w of c, with an edge that stays one pixel soft at any distance
float line(float d,float c,float w){ float a=fwidth(d)*0.8+1e-6; return (1.0-smoothstep(w-a,w+a,abs(d-c)))*clamp(w*1.6/a,0.25,1.0); }
vec3 sewn(vec2 p, vec4 cell, float on){ vec2 q=clamp(p,0.0,1.0); if(mir>0.5) q.x=1.0-q.x;    // when the picture is mirrored the lettering is turned back
  vec3 t=texture(patchTex,cell.xy+vec2(q.x,1.0-q.y)*cell.zw).rgb;
  return t*on*step(0.0,p.x)*step(p.x,1.0)*step(0.0,p.y)*step(p.y,1.0); }
// tilts the normal by a slope that is given in the rest pose, carried over to the posed surface
vec3 tilt(vec3 N, vec3 g, float most){
  vec3 tx=dFdx(rpos),ty=dFdy(rpos),wx=dFdx(wpos),wy=dFdy(wpos); float a=dot(tx,tx),b=dot(tx,ty),c=dot(ty,ty),gx=dot(g,tx),gy=dot(g,ty),dt=max(a*c-b*b,1e-14);
  vec3 gw=(wx*((c*gx-b*gy)/dt)+wy*((a*gy-b*gx)/dt)); gw-=N*dot(gw,N); return normalize(N-gw*min(1.0,most/max(length(gw),1e-4))); }
void main(){
  vec3 N=normalize(wnor); vec3 V=normalize(eye-wpos); if(!gl_FrontFacing) N=-N; float wet=0.0;
  vec3 alb; float rough=0.8, sheen=0.0, spec=0.04, h=0.0;
  vec3 an=abs(rnor);
  vec2 uv = an.y>an.x&&an.y>an.z ? rpos.xz : (an.x>an.z ? rpos.yz : rpos.xy);
  float fine=1.0-smoothstep(0.30,0.85,max(fwidth(uv.x)*300.0,fwidth(uv.y)*215.0));      // the weave fades out before it can shimmer
  float amt=0.0, groove=0.0; vec3 pt=vec3(0.0);
  float lum=dot(giCol,vec3(0.3,0.6,0.1)); bool pale=lum>0.25;
  vec3 pBg=pale?vec3(0.030,0.040,0.085):vec3(0.66,0.66,0.63), pInk=pale?vec3(0.74,0.74,0.71):vec3(0.028,0.036,0.075), pAcc=vec3(0.60,0.065,0.045);
  if(vmat==0){ rough=0.50; spec=0.045;
    vec4 broad=texture(creaseTex,rpos*vec3(3.1,3.1,2.3)+0.11)*2.0-1.0, mid=texture(creaseTex,rpos*17.0+0.53)*2.0-1.0, pore=texture(creaseTex,rpos*61.0)*2.0-1.0;     // veins and tendons, fine lines, pores
    bool limb=rpos.z<1.12; vec3 g=pore.xyz*(limb?0.20:0.10)+mid.xyz*(limb?0.10:0.03); if(limb) g+=broad.xyz*0.10*smoothstep(0.0,0.25,rpos.z);
    N=tilt(N,g,0.55);
    wet=smoothstep(0.35,0.75,noise(rpos.xz*21.0+rpos.y*17.0))*0.55+0.45*smoothstep(1.64,1.68,rpos.z)*step(rpos.y,0.0)+0.35*smoothstep(1.56,1.50,rpos.z)*step(1.2,rpos.z); wet=clamp(wet*(limb?0.6:1.0),0.0,1.0);     // sweat: forehead, neck and chest most
    rough=mix(0.52,0.30,wet)+0.06*mid.w; float ax=abs(rpos.x); bool face=rpos.z>1.52&&rpos.y<0.02;
    alb=skinCol*mix(vec3(1.0),vec3(1.06,0.93,0.90),clamp(broad.w*0.6+0.4,0.0,1.0))*(1.0+0.05*mid.w+0.05*pore.w)*(0.94+0.10*noise(rpos.xz*45.0+rpos.y*31.0)+0.05*noise(rpos.xz*230.0+rpos.y*170.0));
    float red=0.0;                                                                        // blood shows at cheeks, nose, ears, knuckles, heels and toes
    if(face){ red=0.55*exp(-pow(length(vec2(ax-0.040,rpos.z-1.612))/0.022,2.0))+0.5*exp(-pow(length(vec2(ax,rpos.z-1.617))/0.013,2.0)); }
    red+=0.5*smoothstep(0.072,0.082,ax)*step(1.58,rpos.z)*step(rpos.z,1.70)+0.35*step(rpos.z,0.03)+0.30*step(0.52,ax)*smoothstep(0.98,0.90,rpos.z);
    alb*=mix(vec3(1.0),vec3(1.08,0.80,0.74),clamp(red,0.0,1.0));
    if(rpos.z<1.4&&rpos.y<0.0){ float t=length(vec2(ax-0.108,rpos.z-1.300)*vec2(1.0,1.15)); alb=mix(alb,skinCol*vec3(0.62,0.40,0.36),0.75*smoothstep(0.0135,0.0105,t+0.002*mid.w)); }           // chest
    float hc=hairline(rpos.xy), root=noise(vec2(rpos.x*1500.0,rpos.y*320.0+rpos.z*320.0));                            // the scalp darkens through short separate hairs, not along a line
    if(hairy>0){ float in1=smoothstep(-0.013,0.012,rpos.z-hc); alb=mix(alb,hairCol*0.9,clamp(in1*in1*0.65+smoothstep(1.0-in1,1.35-in1,root)*in1*0.7,0.0,0.97)*step(ax,0.080+0.02*step(1.685,rpos.z))); rough=mix(rough,0.9,in1); spec*=1.0-in1; wet*=1.0-in1; }
    if(face){
      vec2 q=vec2(ax,rpos.z);
      float bx=clamp((ax-0.013)/0.038,0.0,1.0), by=BROWZ+0.0075*sin(bx*2.3)-0.004*bx*bx, bw=mix(0.0050,0.0018,bx*bx);                // eyebrows
      float hs=noise(vec2(ax*1100.0-(rpos.z-by)*700.0,rpos.z*160.0)); float br=smoothstep(bw+0.0022,bw-0.0022,abs(rpos.z-by))*(0.35+0.85*hs)*smoothstep(0.010,0.014,ax)*smoothstep(0.053,0.047,ax);
      alb=mix(alb,hairCol*1.4,clamp(br,0.0,1.0)*0.85);
      float lash=smoothstep(0.0022,0.0,abs(length((q-vec2(0.0306,1.6470))*vec2(1.0,2.3))-0.0150))*step(1.6470,rpos.z); alb*=1.0-0.35*lash;
      float lip=smoothstep(1.0,0.72,length((q-vec2(0.0,LIPZ))/vec2(0.0255,0.0088))); alb=mix(alb,skinCol*vec3(0.80,0.50,0.47),lip*0.75); alb*=1.0-0.45*lip*smoothstep(0.0012,0.0,abs(rpos.z-LIPZ));
      float jaw=smoothstep(1.606,1.590,rpos.z+0.0)*smoothstep(1.520,1.545,rpos.z); jaw=max(jaw*(1.0-lip),0.8*smoothstep(1.616,1.604,rpos.z)*smoothstep(1.590,1.600,rpos.z)*smoothstep(0.034,0.018,ax)); jaw=max(jaw,smoothstep(0.050,0.062,ax)*smoothstep(1.655,1.63,rpos.z)*smoothstep(0.02,0.0,rpos.y+0.02)*step(1.54,rpos.z));
      jaw*=smoothstep(-0.015,-0.05,rpos.y); alb=mix(alb,hairCol*2.0,jaw*(1.0-lip)*beard*(0.45+0.75*noise(rpos.xz*900.0+rpos.y*700.0))); } }
  else if(vmat==4){ float d=length(vec2(abs(rpos.x)-0.0306,rpos.z-1.6478)); alb=mix(vec3(0.012,0.008,0.006),vec3(0.085,0.045,0.022),smoothstep(0.0020,0.0032,d)); alb=mix(alb,vec3(0.40,0.36,0.33),smoothstep(0.0060,0.0072,d)); alb*=mix(1.0,0.35,smoothstep(1.6485,1.6525,rpos.z)); rough=0.12; spec=0.09; }
  else if(vmat==1){ h=weave(uv); alb=giCol*mix(0.97,0.86+0.18*h,fine); sheen=0.3; amt=0.55;
    float e=vex.x; groove=max(line(e,0.0045,0.0010),line(e,0.0215,0.0010));              // two rows of stitching along every hem and cuff
    alb*=1.0+0.05*(1.0-smoothstep(0.024,0.027,e)); groove=max(groove,line(e,0.0262,0.0008)*0.5);
    if(abs(rpos.x)<0.23){ groove=max(groove,line(rpos.z,1.135,0.0011)*0.8);              // waist seam, and the seam down the middle of the back
      if(rnor.y>0.3&&rpos.z>1.135) groove=max(groove,line(rpos.x,0.0,0.0011)*0.8); }
    float ax=abs(rpos.x);
    float tape=(1.0-smoothstep(0.015,0.017,abs(rpos.y+0.012)))*step(0.095,ax)*step(ax,0.238)*smoothstep(0.2,0.4,rnor.z)*step(1.33,rpos.z);   // tape over the shoulder seam
    vec3 q=vec3(ax,rpos.y,rpos.z)-vec3(0.203,-0.016,1.401); float al=dot(q,vec3(0.668,0.0,-0.744));
    float outw=dot(vec3(abs(rnor.x),rnor.y,rnor.z),vec3(0.744,0.0,0.668));
    pt=sewn(vec2((rpos.x>0.0?q.y:-q.y)/0.09+0.5,1.0-(al-0.045)/0.14),vec4(0.640625,0.0078125,0.17578125,0.546875),smoothstep(0.25,0.5,outw)*step(0.215,ax));          // upper sleeves
    pt+=sewn(vec2((0.13-rpos.x)/0.26,(rpos.z-1.215)/0.16),vec4(0.00390625,0.0078125,0.625,0.76953125),smoothstep(0.3,0.55,rnor.y));                    // back
    pt+=sewn(vec2((rpos.x-0.09)/0.08,(rpos.z-1.215)/0.05),vec4(0.640625,0.578125,0.234375,0.29296875),smoothstep(0.3,0.55,-rnor.y));                   // chest
    pt+=sewn(vec2((rpos.x-0.085)/0.08,(rpos.z-0.765)/0.04),vec4(0.00390625,0.79296875,0.1953125,0.1953125),smoothstep(0.3,0.55,-rnor.y));              // skirt label
    pt.g=max(pt.g,tape); }
  else if(vmat==2){ fine=1.0-smoothstep(0.20,0.45,fwidth(dot(uv,vec2(1.0,0.6)))*400.0); h=ribs(dot(uv,vec2(1.0,0.6))*2400.0)*fine; alb=giCol*0.97*mix(0.975,0.94+0.07*h,fine); sheen=0.3; amt=0.25;
    float e=vex.x; groove=max(line(e,0.005,0.0010),line(e,0.030,0.0010)); alb*=1.0+0.05*(1.0-smoothstep(0.032,0.035,e));
    float lx=mix(0.196,0.11,clamp((rpos.z-0.07)/0.87,0.0,1.0));                             // the outside seam of each leg
    if(abs(rpos.x)>lx&&rpos.z<0.9) groove=max(groove,max(line(rpos.y,-0.016,0.0009),line(rpos.y,-0.008,0.0009))*smoothstep(0.5,0.8,abs(rnor.x)));
    float knee=smoothstep(0.05,0.25,-rnor.y)*step(0.33,rpos.z)*step(rpos.z,0.68); alb*=1.0+0.05*knee;   // a second layer of cloth over the knees
    if(rnor.y<-0.05) groove=max(groove,max(max(line(rpos.z,0.33,0.001),line(rpos.z,0.338,0.001)),max(line(rpos.z,0.68,0.001),line(rpos.z,0.672,0.001))));
    pt=sewn(vec2((rpos.x+0.165)/0.07,(rpos.z-0.56)/0.14),vec4(0.828125,0.0078125,0.13671875,0.546875),smoothstep(0.3,0.55,-rnor.y)); }
  else if(vmat==3){ fine=1.0-smoothstep(0.20,0.45,fwidth(uv.y*1500.0+uv.x*900.0)*0.16); h=ribs(uv.y*1500.0+uv.x*900.0)*fine; alb=giCol*1.03; sheen=0.25; amt=0.3;
    for(int i=0;i<5;i++) groove=max(groove,line(vex.y,0.14+0.18*float(i),0.020));          // rows of stitching along the collar
    alb*=1.0-0.12*smoothstep(0.82,1.0,abs(vex.y*2.0-1.0)); }
  else { float across=rpos.z>1.008?rpos.z:(abs(rpos.x)<0.03&&rpos.z>1.0?rpos.x:abs(rpos.x)*0.944+rpos.z*0.33);   // ring, knot, hanging ends
    h=ribs(across*1700.0); alb=beltCol*(0.9+0.14*h*fine); rough=0.6; sheen=0.15; amt=0.6;
    if(rpos.x>0.03 && rpos.z<0.925 && rpos.z>0.822){ alb=barCol;          // the rank bar on the belt tail, with its stripes
      for(int i=0;i<grau;i++){ float c=0.838+float(i)*0.0195; if(abs(rpos.z-c)<0.0052){ alb=vec3(0.86); h=0.5; } } } }
  if(vmat==6){ fine=1.0-smoothstep(0.20,0.45,fwidth(dot(uv,vec2(1.0,0.4)))*300.0); h=ribs(uv.x*2600.0+uv.y*900.0)*fine; sheen=0.45; amt=0.12; rough=0.55; float e=vex.x;      // grappling shorts: thin smooth cloth
    alb=giCol*mix(0.94,1.0,h); bool band=rpos.z>1.008; groove=band?line(rpos.z,1.010,0.0010):line(e,0.020,0.0010);
    float side=smoothstep(0.020,0.017,abs(rpos.y+0.012))*step(0.10,abs(rpos.x))*step(0.4,abs(rnor.x))*step(rpos.z,1.008);                                                      // a stripe down each side
    alb=mix(alb,pInk*vec3(1.0,0.98,0.94),side*0.9); if(band) alb=mix(giCol*0.55,pInk*0.8,line(rpos.z,1.027,0.0035));
    pt=sewn(vec2((rpos.x-0.075)/0.055,(rpos.z-0.70)/0.11),vec4(0.828125,0.0078125,0.13671875,0.546875),smoothstep(0.3,0.55,-rnor.y)); }
  if(vmat!=0&&vmat!=4){
    alb*=0.95+0.07*noise(uv*14.0)+0.03*noise(uv*95.0);
    if(vmat!=5){ vec3 k=vmat==2?vec3(0.75,0.75,1.7):vmat==6?vec3(0.8,0.8,0.9):vec3(0.85,0.8,1.5);                      // creases of heavy cotton: broad ones where the cloth is pushed together, faint small ones everywhere
      vec4 big=texture(creaseTex,rpos*k*2.7)*2.0-1.0, small=texture(creaseTex,rpos*k*8.3+0.37)*2.0-1.0; float push=vmat==3?0.0:vmat==6?0.16+0.8*squeeze:0.30+0.70*smoothstep(0.004,0.030,moved)+0.95*squeeze;
      vec3 g=k*(big.xyz*0.70*push+small.xyz*0.22); alb*=1.0+0.10*big.w*push;
      N=tilt(N,g,1.2); }
    alb=mix(alb,alb*0.60+(pale?vec3(0.0):vec3(0.05,0.055,0.07)),groove*0.85);              // thread sits in a groove: darker on pale cloth, catching light on dark cloth
    alb=mix(alb,pBg,pt.g); alb=mix(alb,pInk,pt.r); alb=mix(alb,pAcc,pt.b); h*=1.0-0.7*pt.g; h-=groove*0.8;
    vec3 dx=dFdx(wpos),dy=dFdy(wpos); float hx=dFdx(h),hy=dFdy(h);
    vec3 r1=cross(dy,N),r2=cross(N,dx); float det=dot(dx,r1);
    vec3 g=sign(det)*(hx*r1+hy*r2); N=normalize(abs(det)*N-g*0.0011*amt*fine);
  }
  float near=touch(wpos), sh=shadow(wpos,normalize(wnor))*mix(0.30,1.0,near);
  int o0 = who==0?18:0; float ao=capAO(wpos,N,o0,o0+18)*near;             // shading from the other person's body
  ao*=mix(0.62,1.0,smoothstep(0.0,0.30,wpos.z+0.14*(N.z+0.6)));
  vec3 L=normalize(keyDir); float nl=max(dot(N,L),0.0), nv=max(dot(N,V),0.0);
  vec3 H=normalize(L+V); float a2=pow(rough,4.0); float nh=max(dot(N,H),0.0); float dD=nh*nh*(a2-1.0)+1.0; float D=a2/(3.1416*dD*dD);
  float F=pow(1.0-nv,5.0);
  vec3 key=KEY;
  vec3 col=alb*key*nl*sh*0.80 + key*sh*nl*D*spec*(vmat==0?0.75:0.5);
  float w2=max(dot(N,RIM1)*0.6+0.4,0.0); col+=alb*vec3(0.36,0.48,0.72)*w2*w2*0.42*ao;                         // a cool light from behind on the left, a white one behind on the right
  float w3=max(dot(N,RIM2),0.0); col+=alb*vec3(0.95,0.97,1.0)*w3*w3*0.75*ao;
  vec3 amb=mix(vec3(0.085,0.080,0.075),vec3(0.27,0.30,0.35),N.z*0.5+0.5); amb+=vec3(0.075,0.060,0.030)*max(-N.z,0.0)*smoothstep(0.7,0.0,wpos.z); col+=alb*amb*ao;     // the last part comes back up from the mat
  col+=(sheen*alb+0.02)*F*vec3(0.75,0.82,0.95)*ao*0.9;
  if(vmat==0){ float wrap=max((dot(N,L)+0.35)/1.35,0.0); col+=alb*key*vec3(0.95,0.32,0.18)*(wrap-nl)*mix(0.35,1.0,sh)*0.45*ao;       // light bleeding through skin
    vec3 R=reflect(-V,N); float Fr=0.035+0.55*F, tight=mix(10.0,46.0,wet);                                                          // the lamps of the hall mirrored in damp skin
    col+=Fr*ao*(1.0+wet)*spec/0.045*(vec3(0.55,0.68,0.90)*1.9*pow(max(dot(R,RIM1),0.0),tight)+vec3(1.0)*2.6*pow(max(dot(R,RIM2),0.0),tight)+vec3(0.9)*0.55*smoothstep(0.25,0.95,R.z)); }
  for(int i=0;i<4;i++) if(glow[i].w>0.0){ float g=exp(-pow(length(wpos-glow[i].xyz)/(vmat==0?0.085:0.12),2.0))*smoothstep(0.24,0.13,length(rpos-glowAt[i].xyz));     // only the part that is meant, not what happens to be near it
    if(vmat!=0&&glowAt[i].w<0.5) g=0.0; float lit=dot(col,vec3(0.3,0.6,0.1)); vec3 tint=vmat==0?(col*0.55+lit*0.55+0.05)*glowCol*1.75:(lit*0.85+0.06)*vec3(1.55,0.52,0.13);       // clear orange on cloth, or it reads as bare skin
    col=mix(col,tint,g*glow[i].w*0.8); }
  frag=vec4(tone(col),1.0);
}`;

const HAIR_V = HEAD + `
uniform mat4 viewProj; uniform mat4 bone; uniform vec4 from; uniform vec2 thick;   // from: the camera (w 1) or the direction of the light (w 0); thick: strand width, size of a pixel at one metre
layout(location=0) in vec3 pos; layout(location=1) in vec4 tan; layout(location=2) in vec4 par;   // par: place along the strand, strand number, how far out in the hair
out vec3 wpos; out vec3 wnor; out vec3 wtan; out vec4 st;
void main(){ vec4 w=bone*vec4(pos,1.0); wtan=mat3(bone)*tan.xyz; wnor=mat3(bone)*normalize(pos-vec3(${MID}));
  vec3 d=from.w>0.5?from.xyz-w.xyz:from.xyz; float real=thick.x*mix(1.0,0.35,smoothstep(0.55,1.0,par.x)), wide=max(real,from.w>0.5?length(d)*thick.y*0.9:real);
  w.xyz+=normalize(cross(wtan,d)+1e-6)*tan.w*wide*0.5; wpos=w.xyz; st=vec4(par.xyz,real/wide); gl_Position=viewProj*w; }`;
const HAIR_DF = HEAD + `out vec4 c; void main(){ c=vec4(1.0); }`;
const HAIR_F = HEAD + `
in vec3 wpos; in vec3 wnor; in vec3 wtan; in vec4 st; uniform vec3 hairCol; uniform int who; uniform int soft; out vec4 frag;
` + LIGHT + `
void main(){
  float a=mix(1.0,clamp(st.w*1.6+0.25,0.0,1.0),smoothstep(0.55,1.0,st.z))*(1.0-0.5*smoothstep(0.8,1.0,st.x)), id=st.y, s=id;      // seen from afar the inner hair stays solid and only the outermost strands thin out
  vec3 V=normalize(eye-wpos), N=normalize(wnor); if(dot(N,V)<0.0) N=normalize(N-1.6*dot(N,V)*V);
  vec3 T=normalize(wtan), L=normalize(keyDir), H=normalize(L+V);
  float sh=mix(0.25,1.0,shadow(wpos+N*0.006,N)); int o0=who==0?18:0; float ao=capAO(wpos,N,o0,o0+18)*mix(0.10,1.0,smoothstep(0.05,0.95,st.z)); ao*=mix(0.62,1.0,smoothstep(0.0,0.30,wpos.z));
  vec3 alb=hairCol*(0.5+1.0*s);
  float tl=dot(T,L), dif=max(dot(N,L)*0.75+0.25,0.0)*mix(1.0,sqrt(max(1.0-tl*tl,0.0)),0.6), jit=(fract(id*37.0)-0.5)*0.20;
  float t1=dot(T,H)-0.06+jit, t2=dot(T,H)+0.13+jit, s1=pow(max(1.0-t1*t1,0.0),110.0), s2=pow(max(1.0-t2*t2,0.0),22.0), face=smoothstep(-0.15,0.55,dot(N,L));
  vec3 key=KEY, gloss=vec3(0.030)*s1+(hairCol*1.7+0.004)*s2;                       // a white shine on the surface and a coloured one from inside the hair
  vec3 col=(alb*dif*0.80+gloss*(0.35+0.9*s)*face)*key*sh*mix(0.35,1.0,ao);
  vec3 L3=normalize(vec3(-0.4,0.8,0.55)), H3=normalize(L3+V); float t3=dot(T,H3)+jit; col+=vec3(0.55,0.65,0.8)*(0.010+hairCol*0.8)*pow(max(1.0-t3*t3,0.0),26.0)*max(dot(N,L3)+0.1,0.0)*ao*1.3;
  col+=alb*mix(vec3(0.16,0.16,0.18),vec3(0.50,0.53,0.58),N.z*0.5+0.5)*ao; frag=vec4(tone(col),soft==1?a:1.0);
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

// A tile of crumpled cloth, 48 cells wide: slope of the surface in rgb, height in alpha. Repeats without a seam in all directions.
function creaseTile() {
  const n = 48, H = new Float32Array(n * n * n); let seed = 11; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (const [cells, amp] of [[6, .72], [12, .28]]) {
    const L = Float32Array.from({ length: cells ** 3 }, rnd), S = n / cells, at = (x, y, z) => L[((z % cells) * cells + y % cells) * cells + x % cells], e = Float32Array.from({ length: S }, (_, i) => { const f = i / S; return f * f * (3 - 2 * f); });
    for (let z = 0, o = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, o++) {
      const i = Math.floor(x / S), j = Math.floor(y / S), k = Math.floor(z / S), u = e[x % S], v = e[y % S], w = e[z % S], l = (a, b, t) => a + (b - a) * t;
      const q = l(l(l(at(i, j, k), at(i + 1, j, k), u), l(at(i, j + 1, k), at(i + 1, j + 1, k), u), v), l(l(at(i, j, k + 1), at(i + 1, j, k + 1), u), l(at(i, j + 1, k + 1), at(i + 1, j + 1, k + 1), u), v), w);
      const d = q * 2 - 1; H[o] += amp * (1 - Math.sqrt(d * d + .012) * 1.6);                 // ridges with a slightly rounded top
    } }
  const T = new Uint8Array(n * n * n * 4), h = (x, y, z) => H[(((z + n) % n) * n + (y + n) % n) * n + (x + n) % n], b = (v) => Math.max(0, Math.min(255, Math.round((v * .5 + .5) * 255)));
  for (let z = 0, o = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, o += 4) { T[o] = b((h(x + 1, y, z) - h(x - 1, y, z)) * 1.6); T[o + 1] = b((h(x, y + 1, z) - h(x, y - 1, z)) * 1.6); T[o + 2] = b((h(x, y, z + 1) - h(x, y, z - 1)) * 1.6); T[o + 3] = b(h(x, y, z)); }
  return [n, T];
}

const MAT_V = HEAD + `
uniform mat4 viewProj; layout(location=0) in vec3 pos; out vec3 wpos;
void main(){ wpos=pos; gl_Position=viewProj*vec4(pos,1.0); }`;

const MAT_F = HEAD + `
in vec3 wpos; out vec4 frag; uniform vec3 bg; uniform vec3 matCol; uniform vec3 matCol2; uniform vec3 matCol3; uniform vec2 mid;
` + LIGHT + `
// A competition mat laid as IBJJF lays its smallest match area: 64 m2 of 2 m x 1 m segments, a 6 m x 6 m combat area (18 segments)
// and 1 m of safety area around it in another colour (14 segments). Beyond the mat is the hall floor.
float seam(vec2 p){ vec2 f=abs(fract(p)-0.5); vec2 w=fwidth(p)*1.2+vec2(0.0015,0.003); vec2 s=smoothstep(vec2(0.5)-w,vec2(0.5),f); return max(s.x,s.y); }
void main(){
  vec3 N=vec3(0,0,1); vec2 p=wpos.xy; vec2 q=abs(p); float edge=max(q.x,q.y), aa=fwidth(edge)*1.2+0.003;
  float safe=smoothstep(3.0-aa,3.0+aa,edge), hall=smoothstep(4.0-aa,4.0+aa,edge);
  vec2 g=q.x>3.0?vec2(p.x,p.y*0.5):vec2((p.x+1.0)*0.5,p.y);                        // the side strips run along y, everything else along x
  float line=max(seam(g),max(1.0-smoothstep(0.0,aa*2.0,abs(edge-3.0)),1.0-smoothstep(0.0,aa*2.0,abs(edge-4.0))));
  vec3 alb=mix(matCol,matCol2,safe)*(1.0-0.42*line);
  float fine=1.0-smoothstep(0.25,0.9,fwidth(p.x)*330.0);                           // the pressed straw pattern of a vinyl tatami, only where it can be seen
  vec2 c=floor(p*330.0); float grain=fract(sin(dot(c,vec2(12.9,78.2)))*43758.5); alb*=1.0+(0.06*grain-0.03+0.035*(mod(c.x+c.y,2.0)-0.5))*fine;
  alb=mix(alb,matCol3,hall);
  float near=touch(wpos), ao=capAO(wpos,N,0,36)*near, sh=shadow(wpos,N)*mix(0.30,1.0,near); vec3 V=normalize(eye-wpos);
  float d=length(p-mid), pool=mix(0.16,1.0,exp(-pow(d/2.9,2.2)));               // the lamps are aimed at the middle of the mat
  vec3 L=normalize(keyDir); vec3 col=alb*(KEY*0.92*L.z*sh*0.8+vec3(0.36,0.40,0.47)*ao)*pool;
  vec3 R=reflect(-V,N); float Fr=0.03+0.34*pow(1.0-max(V.z,0.0),4.0); col+=Fr*ao*(1.0-0.9*hall)*(vec3(0.5,0.62,0.85)*pow(max(dot(R,RIM1),0.0),18.0)+vec3(0.9)*pow(max(dot(R,RIM2),0.0),18.0))*0.8;
  vec3 Hh=normalize(L+V); float F=pow(1.0-max(V.z,0.0),5.0); col+=(F*0.10*(1.0-0.8*hall)+pow(max(Hh.z,0.0),60.0)*0.05*sh*(1.0-hall))*ao;   // vinyl has a soft shine
  col=tone(col); col=mix(col,bg,smoothstep(4.6,10.5,length(p)));
  frag=vec4(col,1.0);
}`;

// The hall behind the mat: dark stands with a few points of light, and the lamps hanging above. Drawn first, without depth.
const HALL_V = HEAD + `
uniform vec3 fwd; uniform vec3 right; uniform vec3 upw; uniform vec2 tans; uniform float shift; layout(location=0) in vec3 pos; out vec3 dir;
void main(){ vec2 q=vec2(pos.x,pos.y)/14.0; dir=fwd+right*q.x*tans.x+upw*(q.y-shift)*tans.y; gl_Position=vec4(q,1.0,1.0); }`;
const HALL_F = HEAD + `
in vec3 dir; out vec4 frag; uniform vec3 bg;
float hash(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5); }
void main(){ vec3 d=normalize(dir); float az=atan(d.y,d.x), el=d.z; vec3 c=bg;
  float stand=smoothstep(0.015,0.05,el)*smoothstep(0.34,0.16,el); vec2 g=vec2(az*34.0,el*46.0), i=floor(g); g.x+=0.5*mod(i.y,2.0); i=floor(g); vec2 f=fract(g)-0.5; float h=hash(i);
  float head=smoothstep(0.42,0.18,length(f*vec2(1.0,0.85)+vec2(0.0,0.1))); c+=stand*vec3(0.030,0.033,0.042)*(0.35+0.65*head*h);                                          // rows of people, out of focus
  c+=stand*step(0.965,h)*exp(-dot(f,f)*22.0)*vec3(0.30,0.32,0.36);
  for(int k=0;k<8;k++){ float a=float(k)*0.7854+0.39; vec2 q=vec2(mod(az-a+3.1416,6.2832)-3.1416,(el-0.46)*1.2); float l=length(q*vec2(1.0,2.6)); c+=vec3(0.75,0.85,1.0)*(0.85*smoothstep(0.075,0.045,l)+0.10*exp(-l*7.0)); }
  c+=(hash(gl_FragCoord.xy)-0.5)/255.0; frag=vec4(c,1.0); }`;

// Darkness where things touch: the depth of the picture at half size, then for every texel how much of the space just above the surface is filled.
const FULL_V = HEAD + `layout(location=0) in vec3 pos; void main(){ gl_Position=vec4(pos.xy/14.0,0.0,1.0); }`;
const VIEWZ = `uniform sampler2D depthTex; uniform vec2 tans; uniform float shift; out vec4 c;
float far(ivec2 i){ float z=texelFetch(depthTex,clamp(i,ivec2(0),textureSize(depthTex,0)-1),0).r*2.0-1.0; return 6.4/(40.08-z*39.92); }
vec4 pack(float a,float z){ float d=clamp(z/12.0,0.0,0.9999)*255.0; return vec4(a,floor(d)/255.0,fract(d),1.0); }
`;
const NEAR_F = HEAD + VIEWZ + `uniform int count;
vec3 at(ivec2 i){ vec2 q=(vec2(i)+0.5)/vec2(textureSize(depthTex,0))*2.0-1.0; float z=far(i); return vec3(q.x*tans.x*z,(q.y-shift)*tans.y*z,-z); }
void main(){ ivec2 i=ivec2(gl_FragCoord.xy); vec3 p=at(i); float z=-p.z; if(z>9.0){ c=pack(1.0,z); return; }
  vec3 r=at(i+ivec2(1,0))-p, l=p-at(i-ivec2(1,0)), u=at(i+ivec2(0,1))-p, d=p-at(i-ivec2(0,1)); vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(u.z)<abs(d.z)?u:d));
  float px=float(textureSize(depthTex,0).y)*0.5/(tans.y*z), R=min(0.19*px,110.0), turn=float((i.x&3)*4+(i.y&3))*0.3927*2.0+float((i.x&3)^(i.y&3))*0.7, o=0.0;
  for(int k=0;k<count;k++){ float t=(float(k)+0.5+0.5*float((i.x+i.y*2)&3)/4.0)/float(count), a=float(k)*2.39996+turn; vec3 v=at(i+ivec2(vec2(cos(a),sin(a))*(1.0+R*t*t)))-p; float vv=dot(v,v);
    o+=max(dot(v,n)-0.004-0.0015*z,0.0)/(sqrt(vv)+0.004)*smoothstep(0.045,0.006,vv)*(0.6+0.8*t); }
  c=pack(clamp(1.0-3.1*o/float(count),0.0,1.0),z); }`;
const SMOOTH_F = HEAD + VIEWZ + `uniform sampler2D rawTex;
void main(){ ivec2 i=ivec2(gl_FragCoord.xy), hi=textureSize(rawTex,0)-1; float z=far(i),s=0.0,n=0.0;
  for(int y=-2;y<2;y++) for(int x=-2;x<2;x++){ vec3 t=texelFetch(rawTex,clamp(i+ivec2(x,y),ivec2(0),hi),0).rgb; float d=((t.g+t.b/255.0)*12.0-z)/(0.02+0.01*z), w=exp(-d*d)+1e-4; s+=t.r*w; n+=w; }
  c=pack(pow(s/n,2.3),z); }`;

const HAIR_COL = [[.0165, .0088, .0052], [.0085, .0075, .0075]], BEARD = [.55, .12];   // used when a look names no hair of its own

export const BG = [0.035, 0.038, 0.045];
const MAT = [[.33, .20, .016], [.022, .07, .25], [.022, .026, .032]];   // combat area, safety area, hall floor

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
    this.skin = program(gl, skinV(false), SKIN_F); this.depth = program(gl, skinV(true), DEPTH_F); this.mat = program(gl, MAT_V, MAT_F); this.flat = program(gl, MAT_V, DEPTH_F); this.hair = program(gl, HAIR_V, HAIR_F); this.hairDepth = program(gl, HAIR_V, HAIR_DF);
    this.hall = program(gl, HALL_V, HALL_F); this.near = program(gl, FULL_V, NEAR_F); this.smooth = program(gl, FULL_V, SMOOTH_F);
    const nv = fig.nv, nt = fig.nt; let o = 0;
    const part = (bytes) => { const v = new Uint8Array(buf, o, bytes); o += bytes + (-bytes & 3); return v; };
    const pos = part(nv * 12), nor = part(nv * 8), ji = part(nv * 4), jw = part(nv * 8), mt = part(nv * 4), tri = part(nt * 6);
    const P = new Float32Array(pos.slice().buffer), Nq = new Int16Array(nor.slice().buffer), T = new Uint16Array(tri.slice().buffer), folds = this.unfold(new Int8Array(buf, o), P, T, mt);
    for (let i = 0; i < nv; i++) if (folds.zone[i] >= 0) for (let r = 0; r < 3; r++) Nq[i * 4 + r] = Math.round(folds.N[i * 3 + r] * 32767);
    const attr = this.attr = (loc, data, size, type, norm, stride) => {
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, stride, 0);
    };
    this.body = { gi: this.figure({ nv, nt, P, N: Nq, ji, jw, mt, T, zone: folds.zone }) };
    this.floor = gl.createVertexArray(); gl.bindVertexArray(this.floor);
    attr(0, new Float32Array([-14, -14, 0, 14, -14, 0, 14, 14, 0, -14, -14, 0, 14, 14, 0, -14, 14, 0]), 3, gl.FLOAT, false, 12);
    this.locks = {};
    for (const s of Object.keys(STYLES)) {
      const hd = fig.names.indexOf('head'), h = growHair(P, T, i => mt[i * 4] === 0 && ji[i * 4] === hd && P[i * 3 + 2] > 1.56, s), vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      attr(0, h.buf, 3, gl.FLOAT, false, 20);
      for (const [i, at] of [[1, 12], [2, 16]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.BYTE, true, 20, at); }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, h.idx, gl.STATIC_DRAW); this.locks[s] = { vao, strands: STYLES[s].tufts * STYLES[s].per, per: STYLES[s].seg * 6, width: h.width };
    }
    gl.bindVertexArray(null);
    this.look = [{ skin: [.47, .275, .185], gi: [.56, .555, .53], belt: [.03, .085, .30], bar: [.01, .01, .012], grau: 2 },
                 { skin: [.40, .225, .145], gi: [.018, .036, .095], belt: [.11, .035, .20], bar: [.01, .01, .012], grau: 1 }];
    this.keyDir = (() => { const k = [.42, -.55, 1.05], l = Math.hypot(...k); return k.map(x => x / l); })();
    this.capA = new Float32Array(36 * 4); this.capB = new Float32Array(36 * 4);
    this.ptex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.ptex);
    let pa; try { pa = patchAtlas(); } catch (e) { pa = document.createElement('canvas'); pa.width = pa.height = 4; pa.getContext('2d').fillRect(0, 0, 4, 4); }   // without patches rather than without a picture
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pa); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.soft = gl.getParameter(gl.SAMPLES) > 1;                                 // with several samples per pixel strands can end softly
    const [cn, ct] = creaseTile(); this.ctex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, this.ctex); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, cn, cn, cn, 0, gl.RGBA, gl.UNSIGNED_BYTE, ct); gl.generateMipmap(gl.TEXTURE_3D);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.quality(2);
  }
  // Puts one figure on the graphics card. P, N, T: places, normals, triangles; ji, jw: bones and weights; mt: four bytes for the shader; zone: folds it takes part in
  figure({ nv, nt, P, N, ji, jw, mt, T, zone }) {
    const gl = this.gl, vao = gl.createVertexArray(), attr = this.attr; gl.bindVertexArray(vao);
    attr(0, P, 3, gl.FLOAT, false, 12); attr(1, N, 3, gl.SHORT, true, 8); attr(2, ji, 4, gl.UNSIGNED_BYTE, false, 4); attr(3, jw, 4, gl.UNSIGNED_SHORT, true, 8); attr(4, mt, 4, gl.UNSIGNED_BYTE, false, 4); attr(5, zone, 1, gl.BYTE, false, 1);
    const fl = growFlesh({ ...this.fig, nv }, P, N, ji, new Uint16Array(jw.slice().buffer), T); attr(6, fl.D, 4, gl.BYTE, true, 4); attr(7, fl.DN, 4, gl.BYTE, true, 4); attr(8, fl.id, 1, gl.BYTE, false, 1);
    this.joints = fl.rest; this.flex ||= [new Float32Array(COUNT), new Float32Array(COUNT)];
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, T, gl.STATIC_DRAW); gl.bindVertexArray(null); return { vao, count: nt * 3 };
  }
  // The figure without a gi (nogi.z.json), loaded when somebody chooses it. A look with wear: 'nogi' uses it from then on.
  addNogi(buf) {
    const [nv, nt] = new Uint32Array(buf, 0, 2); let o = 8; const part = (n) => { const v = new Uint8Array(buf, o, n).slice(); o += n + (-n & 3); return v; };
    const P = new Float32Array(part(nv * 12).buffer), N = new Int16Array(part(nv * 8).buffer), ji = part(nv * 4), jw = part(nv * 8), mt = part(nv * 4), T = new Uint16Array(part(nt * 6).buffer);
    this.body.nogi = this.figure({ nv, nt, P, N, ji, jw, mt, T, zone: new Int8Array(nv).fill(-1) });
  }
  // Hands that hold cloth in this clip (motion.json _tugs) and the moment shown; the cloth then follows the hand (tug.js).
  setTugs(list, t) { this.tugs = list || []; this.tugT = t; }
  cloth(pr, p) { setTugUniforms(this.gl, pr.u, this.tugU[p]); }
  // draws person p with the program in use
  person(p) { const b = this.body[this.look[p].wear] || this.body.gi, gl = this.gl; gl.bindVertexArray(b.vao); gl.drawElements(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, 0); }
  // The folds of the gi. After the figure the file holds, per cloth vertex, 12 fold shapes of its sleeve or leg and 12 of the torso (signed bytes).
  // Returns the zone of each vertex and the resting normals; fills two textures with the shapes and with the change of the normals each one causes.
  unfold(b, P, T, mt) {
    const gl = this.gl, F = this.fig.folds, nv = this.fig.nv, K = 12, W = 2048, rows = Math.ceil(nv * 24 / W), zone = new Int8Array(b.buffer, b.byteOffset, nv).slice(), D = new Int8Array(W * rows * 3), DN = new Int8Array(W * rows * 3); let o = nv + (-nv & 3);
    for (let k = 0; k < 24; k++) for (let r = 0; r < 3; r++) { let a = 0; for (let v = 0; v < nv; v++) if (zone[v] >= 0) { a = (a + b[o++]) << 24 >> 24; D[(v * 24 + k) * 3 + r] = a; } }     // stored as steps from vertex to vertex
    const cloth = []; for (let t = 0; t < T.length; t += 3) if (zone[T[t]] >= 0) cloth.push(T[t], T[t + 1], T[t + 2]);
    const tri = Uint16Array.from(cloth), Q = new Float32Array(nv * 3), normals = (out) => {
      out.fill(0);
      for (let t = 0; t < tri.length; t += 3) {
        const a = tri[t] * 3, c = tri[t + 1] * 3, d = tri[t + 2] * 3, ux = Q[c] - Q[a], uy = Q[c + 1] - Q[a + 1], uz = Q[c + 2] - Q[a + 2], vx = Q[d] - Q[a], vy = Q[d + 1] - Q[a + 1], vz = Q[d + 2] - Q[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
        out[a] += x; out[a + 1] += y; out[a + 2] += z; out[c] += x; out[c + 1] += y; out[c + 2] += z; out[d] += x; out[d + 1] += y; out[d + 2] += z;
      }
      for (let i = 0; i < out.length; i += 3) { const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1; out[i] /= l; out[i + 1] /= l; out[i + 2] /= l; }
      return out; };
    Q.set(P); const N = normals(new Float32Array(nv * 3)), N1 = new Float32Array(nv * 3); this.nlim = new Float32Array(24);
    for (let k = 0; k < 24; k++) {
      const s = F.lim[k < K ? 0 : 1][k % K] / 127; for (let v = 0; v < nv; v++) if (zone[v] >= 0) for (let r = 0; r < 3; r++) Q[v * 3 + r] = P[v * 3 + r] + D[(v * 24 + k) * 3 + r] * s;
      normals(N1); let m = 1e-6; for (let i = 0; i < N.length; i++) { N1[i] -= N[i]; const a = Math.abs(N1[i]); if (a > m) m = a; }
      m = Math.min(m, .8); this.nlim[k] = m; for (let v = 0; v < nv; v++) if (zone[v] >= 0) for (let r = 0; r < 3; r++) DN[(v * 24 + k) * 3 + r] = Math.round(Math.max(-1, Math.min(1, N1[v * 3 + r] / m)) * 127);
    }
    this.ftex = [D, DN].map(d => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB8_SNORM, W, rows); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, rows, gl.RGB, gl.BYTE, d);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); return t; });
    this.fw = [new Float32Array(120), new Float32Array(120)];
    return { zone, N };
  }
  // Strength of every fold shape for person p, from the joint angles (small networks trained in build/folds.py).
  foldWeights(M, p) {
    const F = this.fig.folds, C = this.fig.C, par = this.fig.par, w = this.fw[p], R = (i) => { const m = (p * this.nb + i) * 16, a = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) a.push(M[m + r] * C[i * 9 + c * 3] + M[m + 4 + r] * C[i * 9 + c * 3 + 1] + M[m + 8 + r] * C[i * 9 + c * 3 + 2]); return a; };
    const root = R(0), cache = {}; const local = (i) => cache[i] ||= (() => { const a = R(par[i]), b = R(i), o = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) o.push(a[r] * b[c] + a[3 + r] * b[3 + c] + a[6 + r] * b[6 + c]); return o; })();
    F.zones.forEach((z, zi) => {
      const f = z.j.flatMap(local).concat(root.slice(6)), n = f.length, h = new Float32Array(F.H);
      for (let i = 0; i < F.H; i++) { let a = z.b1[i]; for (let k = 0; k < n; k++) a += z.W1[i * n + k] * (f[k] - z.m[k]) / z.s[k]; h[i] = Math.tanh(a); }
      for (let k = 0; k < 12; k++) { let a = z.b2[k]; for (let i = 0; i < F.H; i++) a += z.W2[k * F.H + i] * h[i]; a = Math.max(-3, Math.min(3, a)); w[zi * 12 + k] = a * F.lim[zi < 4 ? 0 : 1][k]; w[60 + zi * 12 + k] = a * this.nlim[(zi < 4 ? 0 : 12) + k]; }
    });
    return w;
  }
  // part: share of the strands to draw; the rest is made up for by wider ones
  drawHair(pr, M, p, from, pixel, part) {
    const s = this.look[p].hair ?? ['curly', 'short'][p], k = this.locks[s], gl = this.gl; if (!k) return;
    gl.uniformMatrix4fv(pr.u.bone, false, M, (p * this.nb + this.fig.names.indexOf('head')) * 16, 16); gl.uniform4fv(pr.u.from, from); gl.uniform2f(pr.u.thick, k.width / Math.sqrt(part), pixel);
    gl.bindVertexArray(k.vao); gl.drawElements(gl.TRIANGLES, Math.floor(k.strands * part) * k.per, gl.UNSIGNED_INT, 0);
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
  // Fills ntex[1] with the darkness where things touch, at half the size of the picture.
  contact(M, viewProj, cam, w, h, people, foldTex) {
    const gl = this.gl, W = Math.max(2, w >> 1), H = Math.max(2, h >> 1), nb = this.nb;
    if (!this.nsize || this.nsize[0] !== W || this.nsize[1] !== H) {
      this.nsize = [W, H]; if (this.ntex) { this.ntex.forEach(t => gl.deleteTexture(t)); gl.deleteTexture(this.dtex); this.nfbo.forEach(b => gl.deleteFramebuffer(b)); }
      const tex = (f) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, f, W, H); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
      const fbo = (at, t) => { const b = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, b); gl.framebufferTexture2D(gl.FRAMEBUFFER, at, gl.TEXTURE_2D, t, 0); if (at === gl.DEPTH_ATTACHMENT) { gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); } return b; };
      gl.activeTexture(gl.TEXTURE5); this.dtex = tex(gl.DEPTH_COMPONENT24); this.ntex = [tex(gl.RGBA8), tex(gl.RGBA8)]; this.nfbo = [fbo(gl.DEPTH_ATTACHMENT, this.dtex), fbo(gl.COLOR_ATTACHMENT0, this.ntex[0]), fbo(gl.COLOR_ATTACHMENT0, this.ntex[1])];
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.nfbo[0]); gl.viewport(0, 0, W, H); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(this.depth.p); gl.uniformMatrix4fv(this.depth.u.viewProj, false, viewProj); foldTex(this.depth);
    for (let p = 0; p < people; p++) { gl.uniformMatrix4fv(this.depth.u.bones, false, M, p * nb * 16, nb * 16); gl.uniform4fv(this.depth.u.fold, this.fw[p]); gl.uniform1fv(this.depth.u.flex, this.flex[p]); this.cloth(this.depth, p); this.person(p); }
    gl.useProgram(this.flat.p); gl.uniformMatrix4fv(this.flat.u.viewProj, false, viewProj); gl.bindVertexArray(this.floor); gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disable(gl.DEPTH_TEST); gl.activeTexture(gl.TEXTURE5);
    [this.near, this.smooth].forEach((pr, i) => { gl.bindFramebuffer(gl.FRAMEBUFFER, this.nfbo[i + 1]); gl.useProgram(pr.p); gl.uniform1i(pr.u.depthTex, 5); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.dtex);
      if (i) { gl.uniform1i(pr.u.rawTex, 6); gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.ntex[0]); } else { gl.uniform1i(pr.u.count, [0, 7, 12][this.level]); gl.uniform2f(pr.u.tans, cam.tanH, cam.tanV); gl.uniform1f(pr.u.shift, cam.shiftY || 0); }
      gl.drawArrays(gl.TRIANGLES, 0, 6); });
    gl.enable(gl.DEPTH_TEST);
  }
  // M: Float32Array(2·nb·16) skin matrices. cam: {eye, at, tanH, tanV, shiftY}. glow: Float32Array(2·4·4), glowAt: the same points in the rest pose. mirror flips left and right.
  // people: 1 draws only the first person (drills done alone)
  render(M, cam, glow, mirror, people = 2, glowAt = null) {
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

    const foldTex = (pr) => { this.ftex.forEach((t, i) => { gl.activeTexture(gl.TEXTURE2 + i); gl.bindTexture(gl.TEXTURE_2D, t); }); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(pr.u.foldPos, 2); if (pr.u.foldNor) gl.uniform1i(pr.u.foldNor, 3); };
    this.tugU = [0, 1].map(p => tugUniforms(this.fig, M, p, people > 1 ? this.tugs || [] : [], this.tugT));
    for (let p = 0; p < people; p++) { this.foldWeights(M, p); bend(this.joints, M, p, nb, this.flex[p]); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sfbo); gl.viewport(0, 0, this.sres, this.sres); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.depth.p); gl.uniformMatrix4fv(this.depth.u.viewProj, false, lightVP); foldTex(this.depth);
    for (let p = 0; p < people; p++) { gl.uniformMatrix4fv(this.depth.u.bones, false, M, p * nb * 16, nb * 16); gl.uniform4fv(this.depth.u.fold, this.fw[p]); gl.uniform1fv(this.depth.u.flex, this.flex[p]); this.cloth(this.depth, p); this.person(p); }
    gl.useProgram(this.hairDepth.p); gl.uniformMatrix4fv(this.hairDepth.u.viewProj, false, lightVP); for (let p = 0; p < people; p++) this.drawHair(this.hairDepth, M, p, [k[0], k[1], k[2], 0], 0, .25);

    const f = [0, 1, 2].map(r => cam.at[r] - cam.eye[r]), fl = Math.hypot(...f), fwd = f.map(x => x / fl), rl = Math.hypot(fwd[0], fwd[1]) || 1, right = [fwd[1] / rl, -fwd[0] / rl, 0], upw = [right[1] * fwd[2], -right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
    const touching = this.level > 0; if (touching) this.contact(M, viewProj, cam, w, h, people, foldTex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.clearColor(BG[0], BG[1], BG[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.stex);
    gl.useProgram(this.hall.p); gl.uniform3fv(this.hall.u.fwd, fwd); gl.uniform3fv(this.hall.u.right, right); gl.uniform3fv(this.hall.u.upw, upw); gl.uniform2f(this.hall.u.tans, cam.tanH, cam.tanV); gl.uniform1f(this.hall.u.shift, cam.shiftY || 0); gl.uniform3fv(this.hall.u.bg, BG);
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(this.floor); gl.drawArrays(gl.TRIANGLES, 0, 6); gl.enable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, touching ? this.ntex[1] : this.ptex); gl.activeTexture(gl.TEXTURE0);
    const common = (pr) => {
      gl.useProgram(pr.p); gl.uniform1i(pr.u.nearTex, 5); gl.uniform1i(pr.u.nearOn, touching ? 1 : 0); gl.uniform3fv(pr.u.fwd, fwd); gl.uniformMatrix4fv(pr.u.viewProj, false, viewProj); gl.uniformMatrix4fv(pr.u.lightVP, false, lightVP);
      gl.uniform1i(pr.u.shadowMap, 0); gl.uniform1i(pr.u.taps, this.taps); gl.uniform3fv(pr.u.eye, cam.eye); gl.uniform3fv(pr.u.keyDir, k);
      gl.uniform4fv(pr.u.capA, this.capA); gl.uniform4fv(pr.u.capB, this.capB);
    };
    common(this.mat); gl.uniform2f(this.mat.u.mid, ctr[0], ctr[1]); gl.uniform3fv(this.mat.u.bg, BG); gl.uniform3fv(this.mat.u.matCol, MAT[0]); gl.uniform3fv(this.mat.u.matCol2, MAT[1]); gl.uniform3fv(this.mat.u.matCol3, MAT[2]);
    gl.bindVertexArray(this.floor); gl.drawArrays(gl.TRIANGLES, 0, 6);
    common(this.skin); gl.uniform3f(this.skin.u.glowCol, 1, .33, .12);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.ptex); gl.uniform1i(this.skin.u.patchTex, 1); gl.uniform1f(this.skin.u.mir, mirror ? 1 : 0); gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_3D, this.ctex); gl.uniform1i(this.skin.u.creaseTex, 4); foldTex(this.skin);
    for (let p = 0; p < people; p++) {
      const l = this.look[p], u = this.skin.u;
      gl.uniformMatrix4fv(u.bones, false, M, p * nb * 16, nb * 16); gl.uniform4fv(u.fold, this.fw[p]); gl.uniform1fv(u.flex, this.flex[p]); gl.uniform1i(u.who, p); gl.uniform1i(u.hairy, (l.hair ?? 'curly') === 'none' ? 0 : 1); gl.uniform3fv(u.hairCol, l.hairCol ?? HAIR_COL[p]); gl.uniform1f(u.beard, l.beard ?? BEARD[p]); gl.uniform1i(u.grau, l.grau);
      gl.uniform3fv(u.skinCol, l.skin); gl.uniform3fv(u.giCol, l.gi); gl.uniform3fv(u.beltCol, l.belt); gl.uniform3fv(u.barCol, l.bar);
      gl.uniform4fv(u.glow, glow, p * 16, 16); if (glowAt) gl.uniform4fv(u.glowAt, glowAt, p * 16, 16); this.cloth(this.skin, p); this.person(p);
    }
    common(this.hair); gl.uniform1i(this.hair.u.soft, this.soft ? 1 : 0); if (this.soft) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    for (let p = 0; p < people; p++) { gl.uniform1i(this.hair.u.who, p); gl.uniform3fv(this.hair.u.hairCol, this.look[p].hairCol ?? HAIR_COL[p]); const m = (p * nb + this.fig.names.indexOf('head')) * 16, far = Math.hypot(...[0, 1, 2].map(r => M[m + r] * MID[0] + M[m + 4 + r] * MID[1] + M[m + 8 + r] * MID[2] + M[m + 12 + r] - cam.eye[r])), pixel = 2 * cam.tanV / h;
      this.drawHair(this.hair, M, p, [...cam.eye, 1], pixel, Math.min([.45, .7, 1][this.level], Math.max(.3, .0012 / (far * pixel)))); /* the smaller the head on the screen, the fewer strands it takes */ }
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.bindVertexArray(null);
  }
}
