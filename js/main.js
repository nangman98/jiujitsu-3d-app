// OSS (주짓수 3D): technique list, playback, camera, look picker, memos.
import { inflate, Skeleton, Clip } from './clip.js?v=1d8147449b';
import { INBOX_KEY, sendCorrection } from './inbox.js?v=1d8147449b';
import { Stage } from './stage.js?v=1d8147449b';
import { jamo, fromKeys } from './hangul.js?v=1d8147449b';

// The public copy is stamped with a version (tools/make_public.py). Every file is asked for with it, so a new release is never mixed with
// files the browser kept from the one before, and a page that was left open, or kept by the phone, moves to the new release by itself.
const VER = new URL(import.meta.url).searchParams.get('v') || '', ver = (u) => VER ? `${u}?v=${VER}` : u;
async function fresh() {
  if (!VER) return;
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return;
    const v = String((await r.json()).v || '');
    if (/^\w+$/.test(v) && v !== VER && sessionStorage.getItem('oss-moved') !== v) { sessionStorage.setItem('oss-moved', v); location.replace(location.pathname + '?v=' + v); }
  } catch { /* offline, or storage is closed: keep what is open */ }
}

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const rad = (d) => d * Math.PI / 180;

// name, swatch shown in the picker, colour the renderer uses (linear light)
const GI = [['흰색', '#f2f1ec', [.56, .555, .53]], ['파랑', '#2456b8', [.022, .085, .36]], ['네이비', '#1d2d55', [.018, .036, .095]], ['검정', '#17181b', [.012, .012, .014]],
  ['회색', '#80858d', [.20, .21, .23]], ['올리브', '#5a6040', [.085, .10, .042]], ['핑크', '#d98aa0', [.56, .22, .30]]];
const BELT = [['흰 띠', '#f2f1ec', [.62, .62, .59]], ['파란 띠', '#1f57c3', [.03, .085, .30]], ['보라 띠', '#6a2c9c', [.11, .035, .20]], ['갈색 띠', '#6b3f22', [.115, .045, .018]], ['검은 띠', '#111214', [.010, .010, .012]]];
const SKIN = [[.56, .53, .48], [.050, .054, .064]];            // nobody has a face or hair; one person is light and one dark, so that it shows at once whose hand is where
const TONES = [[.80, .78, .73], [.075, .20, .74]], POSE = [176, 160];   // the small picture of each point: its two colours and its size in pixels
const BELT_RULE = { W: ['모든 띠', '#7ccf9b'], B: ['파란 띠부터', '#7fb0ff'], N: ['갈색 띠부터', '#d6a27c'], X: ['도복 경기 금지', '#ff7d6b'] };
const ALIAS = { triangle: '삼각조르기 세모조르기', cross_collar: '기본초크 기본 깃 초크 십자조르기', bow_arrow: '백초크 활조르기', lapel_choke_back: '백초크 깃초크', upa_escape: '마운트 탈출 우파 브릿지',
  elbow_escape: '마운트 탈출 새우빼기', armbar: '십자꺾기 팔십자', mount_armbar: '십자꺾기', rnc: '백초크 맨손조르기 알엔씨', side_control: '사이드마운트', scarf_hold: '케사가타메',
  doubleleg: '더블렉 태클', singleleg: '싱글렉 태클', shrimp: '힙 이스케이프 엉덩이 빼기', americana: '키락 아메리카나', kimura: '기무라 락', guillotine: '길로틴 단두대', ezekiel: '에제키엘' };
const KINDS = ['고칠 점', '추가할 기술', '그 밖에'];
const MEMO_HINT = ['동작이 어색한 곳이나 설명이 틀린 곳을 적어 주세요', '넣고 싶은 기술 이름과 아는 만큼의 순서를 적어 주세요', '바라는 점을 자유롭게 적어 주세요'];
const VIEWS = { side: [-90, 12], opp: [90, 18], top: [-90, 86] };
const FIT = ['pelvis', 'spine_03', 'head', ...['upperarm_', 'thigh_', 'hand_', 'lowerarm_', 'calf_', 'foot_', 'ball_', 'middle_03_'].flatMap(k => [k + 'l', k + 'r'])];
// the picture is fitted to the bodies, not to their joints: how much body there is around each point (m), and how far along its bone the point sits
const FITR = { pelvis: [.17, 0], spine_03: [.2, 1], head: [.15, .5], upperarm: [.08, 0], thigh: [.1, 0], calf: [.07, 0], lowerarm: [.06, 0], hand: [.05, 0], foot: [.06, 0], ball: [.04, 0], middle_03: [.02, 0] };
const compact = matchMedia('(max-width: 820px), (max-height: 520px)');

const S = {
  cats: [], techs: [], byId: new Map(), motion: {}, cur: null, clip: null, clipId: null, steps: [], ktimes: [], load: 0,
  t: 0, playing: true, speed: .5, mirror: false, autocam: true, spin: false, step: 0,
  az: -50, el: 26, dist: 3, goal: null, tgt: [0, 0, .5], pan: [0, 0, 0], snap: true, drag: null, wake: 0,
  turn: [0, 0], drift: [0, 0, 0], zoom: 0, track: null,         // how fast the camera is turning, moving and zooming; where everybody is through the clip
  filter: 'all', query: '', kind: 0, hinted: false,
  wear: 0,                                                      // 0 in the gi, 1 in shorts
  studio: false, poseQ: [],                                     // a dark studio instead of the mat; the small pictures still to be drawn
  look: { A: { gi: 0, belt: 1, grau: 2 }, B: { gi: 2, belt: 2, grau: 1 } },
  maxDpr: 2,
};
let stage, skel, idle, M, fig; const clips = new Map(); const glow = new Float32Array(32), glowAt = new Float32Array(32);
const store = { db: null, memos: [], mine: [], local: { memos: [], mine: [] } };

// ---------- saved choices (this browser only) ----------
function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem('bjj3d') || '{}');
    if (p.wear === 1) S.wear = 1;
    if (p.studio === true) S.studio = true; S.slid = p.slid === true;
    for (const w of 'AB') for (const [k, n] of [['gi', GI.length], ['belt', BELT.length], ['grau', 5]]) { const v = p.look?.[w]?.[k]; if (Number.isInteger(v) && v >= 0 && v < n) S.look[w][k] = v; }
    if ([.25, .5, 1, 2].includes(p.speed)) S.speed = p.speed;
    S.last = typeof p.last === 'string' ? p.last : null;
    S.hinted = p.hinted === true;
    store.local.memos = Array.isArray(p.memos) ? p.memos : []; store.local.mine = Array.isArray(p.mine) ? p.mine : [];
  } catch { /* storage can be missing; the app works without it */ }
}
function savePrefs() {
  try { localStorage.setItem('bjj3d', JSON.stringify({ look: S.look, wear: S.wear, studio: S.studio, speed: S.speed, hinted: S.hinted, slid: S.slid, last: S.cur?.id, memos: store.local.memos, mine: store.local.mine })); } catch { /* same */ }
}

// ---------- data ----------
async function loadClip(id, from = 'anim') {
  const k = `${from}/${id}`; if (!clips.has(k)) clips.set(k, inflate(ver(`data/${k}.json`)).then(b => new Clip(b)).catch(e => { clips.delete(k); throw e; }));
  return clips.get(k);
}
// in shorts a technique shows its no-gi variant (clip and captions under <id>_nogi), when one was made
// Techniques drawn with the body made from the bones up (build/anat): it has joints of its own, so figure and clip come together from data/anat.
// Everybody else keeps the first body, and so do these when the new files cannot be had.
const ANAT = new Set(['armbar']); const bodies = { '': { dir: '' } }; let body = bodies[''], anat = null;
function wearBody(b) {
  if (body === b) return; b.stage.quality(stage.level); body = b; ({ stage, skel, fig } = b); fitIdx = null; applyLook();
}
async function bodyClip(id) {
  if (ANAT.has(id)) try {
    anat ||= Promise.all([fetch(ver('data/anat/figure.json')).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }), inflate(ver('data/anat/figure.z.json'))])
      .then(([f, buf]) => ({ dir: 'anat/', fig: f, stage: new Stage($('gl'), f, buf), skel: new Skeleton(f) })).catch(e => { anat = null; throw e; });
    const [b, c] = await Promise.all([anat, loadClip(id, 'anat')]); return [b, c];
  } catch (e) { console.warn('new body', e); }
  return [bodies[''], await loadClip(id)];
}
const clipOf = (x) => (S.wear && S.motion[x.id + '_nogi']) ? x.id + '_nogi' : x.id;
function rewear() { if (S.cur?.has3d && S.clipId && clipOf(S.cur) !== S.clipId) select(S.cur.id); else if (S.cur) renderHead(); }
function index() {
  S.byId.clear();
  for (const x of S.techs) { x.has3d = !!S.motion[x.id]; x.key = jamo([x.ko, x.en, ALIAS[x.id] || ''].join(' ')); S.byId.set(x.id, x); }
}
// techniques the person added themselves: text only, kept in the store (or in this browser if the store is unreachable)
function mergeMine() {
  const mine = [...store.mine, ...store.local.mine.map((m, i) => ({ ...m, id: 'local' + i, local: i }))];
  S.techs = S.techs.filter(x => !x.user).concat(mine.filter(m => m.ko && Array.isArray(m.steps)).map(m => ({
    id: 'my_' + m.id, ko: String(m.ko), en: String(m.en || ''), cat: S.cats.some(c => c.id === m.cat) ? m.cat : 'move', belt: 'W', desc: String(m.desc || ''), steps: m.steps.map(String), user: true, doc: m.local == null ? m.id : null, local: m.local })));
  index();
  if (S.cur && !S.byId.has(S.cur.id)) select('shrimp'); else { renderList(); }
}

// ---------- playback ----------
async function select(id) {
  const x = S.byId.get(id) || S.byId.get('shrimp'); const token = ++S.load;
  S.cur = x; S.t = 0; S.step = 0; S.pan = [0, 0, 0]; S.playing = true; S.autocam = true; S.spin = false; S.view = null; S.clip = null; S.track = null; S.steps = []; S.ktimes = []; S.solo = false;
  const cid = x.has3d ? clipOf(x) : null; S.clipId = cid;
  renderHead(); renderCoach(); markList(); savePrefs(); poke();
  try {
    if (x.has3d) {
      veil('동작을 불러오는 중'); const [b, c] = await bodyClip(cid); if (token !== S.load) return; wearBody(b);
      S.clip = c; S.track = track(c); S.steps = S.motion[cid]; S.solo = (S.motion._solo || []).includes(cid); S.ktimes = S.steps.map(s => c.times[Math.min(s.key, c.times.length - 1)]);
    } else { if (!idle) { veil('불러오는 중'); idle = await loadClip('doubleleg'); } if (token !== S.load) return; wearBody(bodies['']); }
    veil(null);
  } catch (e) { if (token === S.load) veil('동작 파일을 불러오지 못했어요. 연결을 확인하고 다시 눌러 주세요'); return; }
  aim(true); renderPoses(); renderCoach(); poke();
}
function aim(snap) {
  let [az, elv] = S.steps.length ? [S.steps[S.step].az, S.steps[S.step].el ?? 26] : [-80, 14];
  if (S.mirror) az = -az;
  if (S.autocam) S.goal = [az, elv];
  if (snap && S.goal) { S.az = S.goal[0]; S.el = S.goal[1]; S.snap = true; }
}
function toggle() { if (!S.clip) return; if (S.t >= S.clip.dur - .01) S.t = 0; S.playing = !S.playing; renderPlay(); poke(); }
function go(d) { if (S.clip) jump(clamp(S.step + d, 0, S.steps.length - 1)); }
function jump(i) { if (!S.clip || !(i in S.ktimes)) return; S.t = S.ktimes[i]; S.playing = false; setStep(i, true); renderPlay(); poke(); }
function setStep(i, force) { if (i !== S.step || force) { S.step = i; aim(); renderStep(); } }
function order() { return rows().filter(r => r.x).map(r => r.x.id); }
function hop(d) { const ids = order(); if (!ids.length) return; const i = ids.indexOf(S.cur.id); select(ids[clamp(i < 0 ? 0 : i + d, 0, ids.length - 1)]); }
function setView(v) {
  S.view = null;
  if (v === 'spin') { S.spin = !S.spin; S.autocam = false; S.goal = null; }
  else { S.spin = false; S.pan = [0, 0, 0]; if (v === 'auto') { S.autocam = true; aim(); } else { S.autocam = false; S.goal = VIEWS[v]; S.view = v; } }
  renderView(); poke();
}
function setMirror() { S.mirror = !S.mirror; S.goal = [-S.az, S.el]; S.az = -S.az; S.snap = true; $('b-mirror').setAttribute('aria-pressed', S.mirror); drawPoses(); poke(); }
function poke() { S.wake = performance.now() + 2500; }

// a named body point of one person, in world space (used for the glowing "look here" marks)
const POINT = { palm: ['hand_', null], wrist: ['hand_', 0], elbow: ['lowerarm_', 0], shoulder: ['upperarm_', 0], knee: ['calf_', 0], ankle: ['foot_', 0], sole: ['foot_', 1], heel: ['foot_', 0], toe: ['ball_', 1], calf: ['calf_', .4], thigh: ['thigh_', .5], hip: ['thigh_', 0] };
const CENTER = { pelvis: 'pelvis', belly: 'spine_01', chestb: 'spine_03', face: 'head', head: 'head', neck: 'neck_01', chest: 'spine_03' };
function point(who, name) {
  const J = (n) => fig.names.indexOf(n), s = name.slice(-1), b = name.slice(0, -2), H = skel.head, T = skel.tail; let j, r;
  if (POINT[b]) { j = J(POINT[b][0] + s); const k = POINT[b][1] === null ? J('middle_01_' + s) : j, f = POINT[b][1] || 0; r = [0, 1, 2].map(a => H[k * 3 + a] + (T[k * 3 + a] - H[k * 3 + a]) * f); if (b === 'knee') r[1] -= .05; }
  else { j = J(CENTER[name] || 'pelvis'); r = [0, 1, 2].map(a => (H[j * 3 + a] + T[j * 3 + a]) / 2); }
  const m = (who * fig.names.length + j) * 16;
  const cloth = ['elbow', 'shoulder', 'knee', 'calf', 'thigh', 'hip'].includes(b) || ['chest', 'chestb', 'pelvis', 'belly'].includes(name) ? 1 : 0;      // these lie under the gi
  return Object.assign([0, 1, 2].map(a => M[m + a] * r[0] + M[m + 4 + a] * r[1] + M[m + 8 + a] * r[2] + M[m + 12 + a]), { rest: [...r, cloth] });
}

let fitIdx = null;
// Where every fitted part of both people is at each quarter second of a clip. The camera frames the next moments and the last
// ones together with what is on screen now, so that it does not chase every arm and leg that moves.
const TRACK = .25, AHEAD = 1.3, BEHIND = .7;
function track(c) {
  fitPoints(); const n = Math.ceil(c.dur / TRACK) + 1, np = fitIdx.length, nb = fig.names.length, at = new Float32Array(n * 2 * np * 3), T = new Float32Array(M.length);
  for (let k = 0; k < n; k++) {
    const [q, p] = c.at(Math.min(k * TRACK, c.dur)); skel.mats(q, p, T);
    for (let w = 0; w < 2; w++) fitIdx.forEach(([j, , h], i) => { const m = (w * nb + j) * 16, o = ((k * 2 + w) * np + i) * 3; for (let r = 0; r < 3; r++) at[o + r] = T[m + r] * h[0] + T[m + 4 + r] * h[1] + T[m + 8 + r] * h[2] + T[m + 12 + r]; });
  }
  return { n, np, at };
}
// A camera value goes to its goal like a weight on a damped spring, so it sets off and arrives gently. (Easing by a share of
// what is left each frame sets off at full speed, and with a goal that changes all the time the picture never rests.)
const follow = (x, v, g, w, dt) => { const e = Math.exp(-w * dt), d = x - g, t = (v + w * d) * dt; return [g + (d + t) * e, (v - w * t) * e]; };
const fitPoints = () => fitIdx ||= FIT.map(n => { const j = fig.names.indexOf(n), [r, f] = FITR[n.replace(/_[lr]$/, '')]; return [j, r, [0, 1, 2].map(a => skel.head[j * 3 + a] + (skel.tail[j * 3 + a] - skel.head[j * 3 + a]) * f)]; });

// ---------- the row of small pictures: every point of the clip as a pose, in order ----------
let Mp = null;
function renderPoses() {
  const box = $('poses'); box.textContent = '';
  S.steps.forEach((st, i) => { const b = el('button', 'pose'), c = el('canvas'); b.type = 'button'; b.dataset.i = i; b.setAttribute('aria-label', `포인트 ${i + 1}: ${st.title}`); c.width = POSE[0]; c.height = POSE[1]; b.append(c, el('b', null, String(i + 1))); box.append(b); });
  drawPoses();
}
function drawPoses() { S.poseQ = S.clip ? S.steps.map((_, i) => i) : []; poke(); }
// the camera of a small picture: the side its point is shown from, as far away as it takes to hold everybody
function poseCam(Mx, az, elv, people) {
  const a = rad(az), e = rad(elv), fw = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)], rt = [-Math.sin(a), Math.cos(a), 0];
  const up = [fw[1] * rt[2] - fw[2] * rt[1], fw[2] * rt[0] - fw[0] * rt[2], fw[0] * rt[1] - fw[1] * rt[0]], tanV = Math.tan(rad(8)), tanH = tanV * POSE[0] / POSE[1];
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, zs = 0; const pts = [];
  for (let w = 0; w < people; w++) for (const [j, br, h] of fitPoints()) {
    const m = (w * fig.names.length + j) * 16, P = [0, 1, 2].map(r => Mx[m + r] * h[0] + Mx[m + 4 + r] * h[1] + Mx[m + 8 + r] * h[2] + Mx[m + 12 + r]);
    const x = P[0] * rt[0] + P[1] * rt[1], y = P[0] * up[0] + P[1] * up[1] + P[2] * up[2], z = P[0] * fw[0] + P[1] * fw[1] + P[2] * fw[2];
    x0 = Math.min(x0, x - br); x1 = Math.max(x1, x + br); y0 = Math.min(y0, y - br); y1 = Math.max(y1, y + br); zs += z; pts.push(x, y, z, br);
  }
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, mz = zs / (pts.length / 4); let d = 0;
  for (let i = 0; i < pts.length; i += 4) d = Math.max(d, pts[i + 2] - mz + Math.max((Math.abs(pts[i] - mx) + pts[i + 3]) / (tanH * .95), (Math.abs(pts[i + 1] - my) + pts[i + 3]) / (tanV * .95)));
  const at = [0, 1, 2].map(r => rt[r] * mx + up[r] * my + fw[r] * mz);
  return { eye: at.map((v, r) => v + d * fw[r]), at, tanH, tanV, shiftY: 0 };
}
function drawPose(i) {
  const c = $('poses').children[i]?.firstChild, st = S.steps[i]; if (!c || !st || !S.clip) return;
  Mp ||= new Float32Array(M.length); const [q, p] = S.clip.at(S.ktimes[i]), people = S.solo ? 1 : 2; skel.mats(q, p, Mp);
  if (S.mirror) for (let m = 0; m < Mp.length; m += 16) { Mp[m + 1] = -Mp[m + 1]; Mp[m + 5] = -Mp[m + 5]; Mp[m + 9] = -Mp[m + 9]; Mp[m + 13] = -Mp[m + 13]; }
  stage.setTugs(S.motion._tugs?.[S.clipId], S.ktimes[i]);
  const px = stage.shot(Mp, poseCam(Mp, S.mirror ? -st.az : st.az, st.el ?? 26, people), POSE[0], POSE[1], TONES, S.mirror, people);
  c.getContext('2d').putImageData(new ImageData(px, POSE[0], POSE[1]), 0, 0);
}

function advance(dt, now) {
  let q, p;
  if (S.clip) {
    if (S.playing && S.drag !== 'time') { S.t += dt * S.speed; if (S.t >= S.clip.dur + .8 * S.speed) S.t = 0; }
    let i = 0; S.ktimes.forEach((kt, k) => { const prev = k ? S.ktimes[k - 1] : 0; if (S.t >= prev + (kt - prev) * .22) i = k; });
    setStep(i); [q, p] = S.clip.at(S.t);
  } else if (idle) [q, p] = idle.at(0); else return false;
  skel.mats(q, p, M);
  if (S.mirror) for (let m = 0; m < M.length; m += 16) { M[m + 1] = -M[m + 1]; M[m + 5] = -M[m + 5]; M[m + 9] = -M[m + 9]; M[m + 13] = -M[m + 13]; }

  // glowing marks on the body parts this point is about; they pulse while the clip is near the point's moment
  const F = S.steps.length ? S.steps[S.step].focus : []; let near = 0;
  if (F.length) near = Math.max(0, 1 - Math.abs(S.t - S.ktimes[S.step]) / 1.1) * (.72 + .28 * Math.sin(now * .005));
  glow.fill(0);
  ['A', 'B'].forEach((w, wi) => F.filter(f => f[0] === w).slice(0, 4).forEach((f, i) => { const pt = point(wi, f.slice(2)); glow.set([pt[0], pt[1], pt[2], near], wi * 16 + i * 4); glowAt.set(pt.rest, wi * 16 + i * 4); }));

  // camera: ease toward the angle chosen for this point, and keep both people in frame
  const first = S.snap;
  if (S.goal && S.drag !== 'orbit') {
    if (first) { S.az = S.goal[0]; S.el = S.goal[1]; S.turn = [0, 0]; }
    const da = ((S.goal[0] - S.az + 180) % 360 + 360) % 360 - 180;
    [S.az, S.turn[0]] = follow(S.az, S.turn[0], S.az + da, 2.2, dt); [S.el, S.turn[1]] = follow(S.el, S.turn[1], S.goal[1], 2.2, dt);
  } else S.turn = [0, 0];
  if (S.spin && !S.drag) { S.goal = null; S.az += dt * 14; }
  const a = rad(S.az), e = rad(S.el), fw = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)], rt = [-Math.sin(a), Math.cos(a), 0];
  const up = [fw[1] * rt[2] - fw[2] * rt[1], fw[2] * rt[0] - fw[0] * rt[2], fw[0] * rt[1] - fw[1] * rt[0]];
  fitPoints();
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, zs = 0, n = 0; const pts = [];
  for (let w = 0; w < (S.solo ? 1 : 2); w++) for (const [j, br, h] of fitIdx) {
    const m = (w * fig.names.length + j) * 16, P = [0, 1, 2].map(r => M[m + r] * h[0] + M[m + 4 + r] * h[1] + M[m + 8 + r] * h[2] + M[m + 12 + r]);
    const x = P[0] * rt[0] + P[1] * rt[1], y = P[0] * up[0] + P[1] * up[1] + P[2] * up[2], z = P[0] * fw[0] + P[1] * fw[1] + P[2] * fw[2];
    x0 = Math.min(x0, x - br); x1 = Math.max(x1, x + br); y0 = Math.min(y0, y - br); y1 = Math.max(y1, y + br); zs += z; n++; pts.push(x, y, z, br);
  }
  if (S.clip && S.track) {                                       // the same parts a little earlier and a little later in the clip
    const T = S.track, k0 = Math.max(0, Math.ceil((S.t - BEHIND) / TRACK)), k1 = Math.min(T.n - 1, Math.floor((S.t + AHEAD) / TRACK)), sy = S.mirror ? -1 : 1;
    for (let k = k0; k <= k1; k++) for (let w = 0; w < (S.solo ? 1 : 2); w++) for (let i = 0; i < T.np; i++) {
      const o = ((k * 2 + w) * T.np + i) * 3, X = T.at[o], Y = T.at[o + 1] * sy, Z = T.at[o + 2], br = fitIdx[i][1];
      const x = X * rt[0] + Y * rt[1], y = X * up[0] + Y * up[1] + Z * up[2], z = X * fw[0] + Y * fw[1] + Z * fw[2];
      x0 = Math.min(x0, x - br); x1 = Math.max(x1, x + br); y0 = Math.min(y0, y - br); y1 = Math.max(y1, y + br); pts.push(x, y, z, br);
    }
  }
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, mz = zs / n, tgt = [0, 1, 2].map(r => rt[r] * mx + up[r] * my + fw[r] * mz);
  const cv = stage.canvas, asp = cv.width / Math.max(1, cv.height);
  let tanV, tanH;
  if (asp >= 1) { tanV = Math.tan(rad(17)); tanH = tanV * asp; } else { tanH = Math.tan(rad(Math.min(60, 26 / asp)) / 2); tanV = tanH / asp; }
  // the name sits over the top of the stage and the caption over the bottom, so the picture is fitted into the part between them
  const ch = Math.max(1, cv.clientHeight), top = cv.getBoundingClientRect().top;
  const sheet = compact.matches ? [$('opt'), $('look')].find(x => !x.hidden) : null;      // on a phone an open settings sheet covers more than the caption
  const beside = !sheet && $('coach').offsetWidth < cv.clientWidth * .7;                  // a phone held sideways: the caption is beside the people, not under them
  const cb = beside ? .03 : clamp((ch - ((sheet || $('coach-body')).getBoundingClientRect().top - top) + 10) / ch, 0, .6), ct = clamp(($('h-name').getBoundingClientRect().bottom - top + 6) / ch, 0, .3);
  const cover = cb - ct, fitV = Math.max(.3, .96 - cb - ct);
  const side = beside ? clamp($('coach').offsetWidth / Math.max(1, cv.clientWidth), 0, .6) : 0;   // sideways, the people go into the part of the screen that the caption leaves free
  // every part must fit as the camera sees it: what is nearer to the camera looks bigger, so each part asks for its own distance (a leg raised towards the camera used to leave the screen)
  let d = 0; for (let i = 0; i < pts.length; i += 4) d = Math.max(d, pts[i + 2] - mz + Math.max((Math.abs(pts[i] - mx) + pts[i + 3] + .04) / (tanH * .95 * (1 - side)), (Math.abs(pts[i + 1] - my) + pts[i + 3] + .03) / (tanV * fitV)));
  if (first) { S.tgt = tgt.slice(); S.drift = [0, 0, 0]; S.zoom = 0; if (S.autocam) S.dist = Math.min(6, d); }
  for (let r = 0; r < 3; r++) [S.tgt[r], S.drift[r]] = follow(S.tgt[r], S.drift[r], tgt[r], 3.4, dt);
  if (S.autocam) [S.dist, S.zoom] = follow(S.dist, S.zoom, Math.min(6, d), 3.4, dt); else S.zoom = 0;
  S.snap = false;
  const at = [0, 1, 2].map(r => S.tgt[r] + S.pan[r] - rt[r] * side * S.dist * tanH), eye = [0, 1, 2].map(r => at[r] + S.dist * fw[r]); eye[2] = Math.max(eye[2], .06);
  S.cam = { eye, at, tanH, tanV, shiftY: cover };
  return true;
}

// ---------- drawing loop ----------
let last = 0, slow = 0, shown = false;
function resize() {
  const cv = stage.canvas, s = Math.min(window.devicePixelRatio || 1, S.maxDpr), w = Math.max(2, Math.round(cv.clientWidth * s)), h = Math.max(2, Math.round(cv.clientHeight * s));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; poke(); }
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, .1); last = now;
  if (!stage || document.hidden) return;
  resize();
  const moving = (S.playing && S.clip) || S.drag || S.spin || now < S.wake || glow[3] > 0 || glow[19] > 0 || S.poseQ.length;
  if (!moving && shown) return;
  if (!advance(dt, now)) return;
  stage.setTugs(S.clip ? S.motion._tugs?.[S.clipId] : null, S.t); stage.render(M, S.cam, glow, S.mirror, S.solo ? 1 : 2, glowAt); shown = true;
  if (S.poseQ.length) drawPose(S.poseQ.shift());                  // one small picture a frame, so that opening a technique does not stutter
  // if the device cannot keep up, trade sharpness and shadow detail for smooth motion
  if (dt > .042) slow++; else slow = Math.max(0, slow - 2);
  if (slow > 45 && (S.maxDpr > 1 || stage.level > 0)) { slow = 0; if (S.maxDpr > 1.5) S.maxDpr = 1.5; else if (stage.level > 0) stage.quality(stage.level - 1); else S.maxDpr = 1; }
}

// ---------- list ----------
function visible() {
  let v = S.techs;
  if (S.filter === 'mine') v = v.filter(x => x.user); else if (S.filter !== 'all') v = v.filter(x => x.cat === S.filter);
  const q = S.query.trim();
  if (q) { const a = jamo(q), b = fromKeys(q); v = v.filter(x => x.key.includes(a) || x.key.includes(b)); }
  return v;
}
// rows in learning order: section headers (only when browsing everything) and techniques
function rows() {
  const v = visible(), grouped = S.filter === 'all' && !S.query.trim(), out = [];
  if (!grouped) return v.map(x => ({ x }));
  S.cats.forEach((c, i) => { const it = v.filter(x => x.cat === c.id); if (it.length) { out.push({ sec: c.ko, no: i + 1, n: it.length }); it.forEach(x => out.push({ x })); } });
  return out;
}
function renderChips() {
  const box = $('chips'); box.textContent = '';
  // "전체" and the eleven categories in learning order fill the grid exactly (see .cats in app.css)
  const all = [['all', '전체'], ...S.cats.map(c => [c.id, c.ko])]; if (S.techs.some(x => x.user)) all.push(['mine', '내 기술']);
  for (const [id, name] of all) { const b = el('button', 'chip', name); b.type = 'button'; b.setAttribute('aria-pressed', id === S.filter); b.addEventListener('click', () => { S.filter = id; renderChips(); renderList(); $('list').scrollTop = 0; }); box.append(b); }
}
function renderList() {
  const box = $('list'), R = rows(), f = document.createDocumentFragment(); let n = 0;
  for (const r of R) {
    if (r.sec) { const h = el('div', 'sec'); h.append(el('span', 'no', String(r.no).padStart(2, '0')), el('span', null, r.sec), el('span', 'n', String(r.n))); f.append(h); continue; }
    const x = r.x, b = el('button', 'item' + (x.has3d ? ' has3d' : '')); b.type = 'button'; b.dataset.id = x.id; n++;
    const nm = el('span', 'nm'); nm.append(el('span', 'ko', x.ko), el('span', 'en', x.en)); b.append(nm);
    if (x.user) b.append(el('span', 'badge mine', '내 기술'));   // every listed technique has a motion, so only one's own additions are marked
    if (S.cur && x.id === S.cur.id) b.setAttribute('aria-current', 'true');
    f.append(b);
  }
  if (!n) f.append(el('div', 'empty', '찾는 기술이 없어요'));
  box.textContent = ''; box.append(f); $('count').textContent = n + '개';
}
function markList() {
  for (const b of $('list').querySelectorAll('.item')) { if (b.dataset.id === S.cur.id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }
}

// ---------- head and coaching card ----------
function renderHead() {
  const c = S.cur, [rule, col] = BELT_RULE[c.belt] || BELT_RULE.W;
  $('h-cat').textContent = c.user ? '내 기술' : (S.cats.find(k => k.id === c.cat)?.ko || '') + (S.clipId && S.clipId !== c.id ? ' (노기)' : ''); $('h-belt').textContent = rule; $('h-belt').style.color = col;
  $('h-name').textContent = c.ko; $('h-en').textContent = c.en; $('h-desc').textContent = c.desc;
  $('memo-where').textContent = '지금 보는 기술: ' + c.ko;
}
function renderCoach() {
  const has = !!S.clip, c = S.cur;
  $('coach-3d').hidden = !has; $('coach-text').hidden = has; renderPlay();
  if (!has) {
    $('c-soon').textContent = c.has3d ? '동작을 불러오는 중이에요' : c.user ? '직접 추가한 기술이에요. 순서를 보며 연습해 보세요' : '3D 동작은 준비 중이에요. 순서를 먼저 익혀 보세요';
    const ol = $('c-steps'); ol.textContent = ''; for (const s of c.steps || []) ol.append(el('li', null, s)); $('mine-del').hidden = !c.user; return;
  }
  renderStep(); renderPlay(); renderView();
  for (const b of $('speeds').children) b.setAttribute('aria-pressed', Number(b.dataset.speed) === S.speed);
  $('b-mirror').setAttribute('aria-pressed', S.mirror);
}
function renderStep() {
  if (!S.clip) return; const s = S.steps[S.step];
  $('c-tag').textContent = `${S.step + 1} / ${S.steps.length}`; $('c-title').textContent = s.title; $('c-text').textContent = s.text;
  [...$('poses').children].forEach((b, i) => { b.setAttribute('aria-current', i === S.step); b.classList.toggle('past', i < S.step); });
  $('memo-where').textContent = `지금 보는 기술: ${S.cur.ko} · POINT ${String(S.step + 1).padStart(2, '0')}`;
}
// there is no play button and no bar: a tap stops and starts the clip, a finger slid over the caption moves it, and a small note says so while it is stopped
let tipTimer = 0;
function tip(text, ms) { const t = $('tip'); clearTimeout(tipTimer); t.hidden = !text; if (text) t.textContent = text; if (text && ms) tipTimer = setTimeout(renderPlay, ms); }
function renderPlay() { tip(S.clip && !S.playing ? '멈춤 · 누르면 재생 · 아래를 밀면 앞뒤로' : ''); }
function renderView() {
  for (const b of $('views').querySelectorAll('button')) { const v = b.dataset.view; b.setAttribute('aria-pressed', v === 'auto' ? S.autocam : v === 'spin' ? S.spin : S.view === v); }
}
function veil(text) { $('veil').hidden = !text; if (text) $('veil').textContent = text; }

// ---------- look picker ----------
// the figure in shorts is only fetched when it is chosen; until it is there people stay in the gi
function applyLook() {
  const own = body; if (S.wear && !stage.body.nogi) own.nogi ||= inflate(ver(`data/${own.dir}nogi.z.json`)).then(b => { own.stage.addNogi(b); applyLook(); }).catch(() => { own.nogi = null; S.wear = 0; applyLook(); rewear(); savePrefs(); if (!$('look').hidden) renderLook(); tip('노기 복장을 받지 못했습니다. 연결을 확인하고 다시 골라 주세요.', 4000); });
  stage.studio = S.studio; for (const b of $('backs').children) b.setAttribute('aria-pressed', (b.dataset.studio === '1') === S.studio);
  ['A', 'B'].forEach((w, i) => { const p = S.look[w]; stage.look[i] = { wear: S.wear ? 'nogi' : 'gi', skin: SKIN[i], gi: GI[p.gi][2], belt: BELT[p.belt][2], bar: p.belt === 4 ? [.42, .012, .012] : [.010, .010, .012], grau: p.grau }; });
  drawPoses(); shown = false;
}
function renderLook() {
  const box = $('look-body'); box.textContent = '';
  const both = el('div', 'look-grp'), wl = el('div', 'look-line'), wr = el('div', 'seg'); wl.append(el('span', null, '복장'), el('b', null, S.wear ? '노기' : '도복')); wr.setAttribute('role', 'radiogroup'); wr.setAttribute('aria-label', '복장');
  ['도복', '노기 (반바지)'].forEach((n, i) => { const b = el('button', null, n); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', S.wear === i); b.setAttribute('aria-pressed', S.wear === i); b.addEventListener('click', () => { S.wear = i; applyLook(); rewear(); savePrefs(); renderLook(); }); wr.append(b); });
  both.append(wl, wr); if (S.wear) both.append(el('p', 'look-hint', '깃이나 소매를 잡는 기술은 도복으로 보는 것이 정확합니다.')); box.append(both);
  for (const [w, title] of [['A', '기술을 거는 사람'], ['B', '받아 주는 사람']]) {
    const p = S.look[w], g = el('div', 'look-grp'); g.append(el('div', 'who', title));
    const line = (label, value) => { const l = el('div', 'look-line'); l.append(el('span', null, label), el('b', null, value)); return l; };
    const pick = (cls, key, i, label, bg) => { const b = el('button', cls); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', p[key] === i); b.setAttribute('aria-label', label); if (bg) b.style.background = bg; else b.textContent = label;
      b.addEventListener('click', () => { p[key] = i; applyLook(); savePrefs(); renderLook(); }); return b; };
    const gi = el('div', 'sw-row'); gi.setAttribute('role', 'radiogroup'); GI.forEach((c, i) => gi.append(pick('sw', 'gi', i, c[0], c[1])));
    const belt = el('div', 'sw-row'); belt.setAttribute('role', 'radiogroup'); BELT.forEach((c, i) => belt.append(pick('sw belt' + (i === 4 ? ' black' : ''), 'belt', i, c[0], c[1])));
    const grau = el('div', 'sw-row'); grau.setAttribute('role', 'radiogroup'); for (let i = 0; i < 5; i++) grau.append(pick('num', 'grau', i, String(i)));
    g.append(line(S.wear ? '반바지' : '도복', GI[p.gi][0]), gi); if (!S.wear) g.append(line('띠', BELT[p.belt][0]), belt, line('그랄', p.grau + '개'), grau); box.append(g);
  }
}

// ---------- sheets ----------
function openSheet(id) {
  for (const s of document.querySelectorAll('.sheet')) s.hidden = s.id !== id;
  $('scrim').hidden = id === 'look' || id === 'opt' || !id; $('rail').classList.remove('open');
  if (id === 'memo') { S.playing = false; renderPlay(); renderMemo(); if (!compact.matches) $('memo-text').focus(); }
  if (id === 'look') renderLook();
  poke();
}
const closeSheets = () => openSheet(null);
// the technique list is a drawer in every layout: closed until asked for, closed again once a technique is picked
function openRail() { closeSheets(); $('rail').classList.add('open'); $('scrim').hidden = false; $('list').querySelector('[aria-current]')?.scrollIntoView({ block: 'center' }); }
function closeRail() { if (!$('rail').classList.contains('open')) return; $('rail').classList.remove('open'); $('scrim').hidden = true; poke(); }

// ---------- memos and added techniques: saved where Claude can read them ----------
function renderMemo() {
  const box = $('memo-kinds'); box.textContent = '';
  KINDS.forEach((k, i) => { const b = el('button', 'chip', k); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', i === S.kind); b.addEventListener('click', () => { S.kind = i; renderMemo(); }); box.append(b); });
  const own = !!store.db, send = sends();   // the owner's notes go to the page's own store, a visitor's are mailed to the owner
  $('memo-text').placeholder = own || send ? MEMO_HINT[S.kind] : '연습하면서 기억해 둘 점을 적어 보세요'; box.hidden = !own && !send;
  $('memo-who').hidden = !send; $('memo-save').textContent = send ? '보내기' : '저장';
  $('memo-fine').textContent = own ? '여기 적은 메모는 Claude가 읽을 수 있어요. 프로젝트 채팅에서 "앱 메모 확인해줘"라고 하면 반영합니다.' : send ? '보내면 만든 사람에게 메일로 전달됩니다. 메일을 전해 주는 서비스(Web3Forms)에 적은 글과 접속 정보(IP 주소 등)가 함께 저장됩니다. 연락처 같은 개인정보는 적지 마세요.' : '메모는 이 기기의 브라우저에만 저장됩니다. 다른 사람에게는 보이지 않습니다.';
  const ul = $('memo-list'); ul.textContent = '';
  const all = [...store.local.memos.map((m, i) => ({ ...m, local: i })), ...store.memos];
  for (const m of all.slice(0, 30)) {
    const li = el('li'), meta = el('div', 'meta'); meta.append(el('span', null, String(m.at || '').slice(0, 10)), el('span', null, String(m.kind || '')), el('span', null, String(m.name || '') + (m.point ? ` · POINT ${String(m.point).padStart(2, '0')}` : '')));
    if (m.sent) meta.append(el('span', 'st', '보냄'));
    else if (m.local != null) {
      meta.append(el('span', null, m.sent === false ? '못 보냄' : '이 기기에만 있음'));
      if (send && m.sent === false) { const again = el('button', null, '다시 보내기'); again.type = 'button'; again.addEventListener('click', () => { again.disabled = true; mail(store.local.memos[m.local]); }); meta.append(again); }
    } else if (m.status === 'done') meta.append(el('span', 'st', '반영됨'));
    const del = el('button', null, '지우기'); del.type = 'button'; del.addEventListener('click', () => removeMemo(m)); meta.append(del);
    li.append(meta, el('div', 'body', String(m.text || ''))); if (m.reply) li.append(el('div', 'reply', 'Claude: ' + String(m.reply))); ul.append(li);
  }
}
// Only what is written while the sheet says it will be sent is ever sent. Notes kept from before stay on the device.
function sends() { return !store.db && !window.claude && !!INBOX_KEY; }
async function mail(m) {
  note('memo-note', '보내는 중');
  try { await sendCorrection(INBOX_KEY, m, VER); m.sent = true; note('memo-note', '보냈어요. 고맙습니다'); }
  catch { m.sent = false; note('memo-note', '보내지 못했어요. 아래에서 다시 보낼 수 있어요', true); }
  savePrefs(); renderMemo();
}
function note(id, text, warn) { const n = $(id); n.textContent = text; n.classList.toggle('warn', !!warn); }
async function saveMemo() {
  const ta = $('memo-text'), text = ta.value.trim();
  if (!text) { note('memo-note', '내용을 먼저 적어 주세요', true); return; }
  const doc = { at: new Date().toISOString(), kind: KINDS[S.kind], tech: S.cur.id, name: S.cur.ko, point: S.clip ? S.step + 1 : 0, text, status: 'new' };
  $('memo-save').disabled = true;
  if (sends()) {
    Object.assign(doc, { sent: false, title: S.clip ? $('c-title').textContent : '', wear: S.wear ? '노기' : '도복', who: $('memo-name').value.trim() });
    store.local.memos.unshift(doc); savePrefs(); await mail(doc);
    $('memo-save').disabled = false; if (ta.value.trim() === text) ta.value = '';   // kept in the list below, sent or not
    return;
  }
  try { if (!store.db) throw 0; await store.db.collection('memos').add(doc); note('memo-note', '저장했어요'); }
  catch { store.local.memos.unshift(doc); savePrefs(); note('memo-note', '이 기기에 저장했어요'); }
  $('memo-save').disabled = false; ta.value = ''; renderMemo();
}
async function removeMemo(m) {
  if (m.local != null) { store.local.memos.splice(m.local, 1); savePrefs(); renderMemo(); return; }
  try { await store.db.collection('memos').doc(m.id).delete(); } catch { note('memo-note', '지우지 못했어요. 잠시 뒤에 다시 눌러 주세요', true); }
}
async function saveMine() {
  const ko = $('add-ko').value.trim(), steps = $('add-steps').value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 12);
  if (!ko || !steps.length) { note('add-note', '기술 이름과 순서를 적어 주세요', true); return; }
  const doc = { at: new Date().toISOString(), ko, en: $('add-en').value.trim(), cat: $('add-cat').value, desc: $('add-desc').value.trim(), steps };
  $('add-save').disabled = true; let id;
  try { if (!store.db) throw 0; const ref = await store.db.collection('mytechs').add(doc); id = 'my_' + ref.id; store.mine = store.mine.filter(m => m.id !== ref.id).concat({ ...doc, id: ref.id }); }
  catch { store.local.mine.push(doc); savePrefs(); id = 'my_local' + (store.local.mine.length - 1); }
  $('add-save').disabled = false; for (const f of ['add-ko', 'add-en', 'add-desc', 'add-steps']) $(f).value = ''; note('add-note', '');
  mergeMine(); renderChips(); closeSheets(); select(id);
}
async function removeMine() {
  const c = S.cur; if (!c?.user) return;
  if (c.local != null) { store.local.mine.splice(c.local, 1); savePrefs(); }
  else { try { await store.db.collection('mytechs').doc(c.doc).delete(); store.mine = store.mine.filter(m => m.id !== c.doc); } catch { return; } }
  mergeMine(); renderChips();
}
// The wording follows who is looking: the owner leaves notes for Claude, everyone else keeps private notes in their own browser.
function roleLabels() {
  const own = !!store.db, send = sends();
  $('memo-open').textContent = $('memo-h').textContent = own ? '메모 남기기' : send ? '첨삭 남기기' : '내 메모';
  for (const b of document.querySelectorAll('.js-memo')) b.textContent = send ? '첨삭 남기기' : '메모';
  $('add-hint').textContent = own ? '이름과 순서를 적으면 목록에 바로 들어갑니다. 3D 동작이 필요하면 메모에 남겨 주세요.' : '이름과 순서를 적으면 이 기기의 목록에 바로 들어갑니다.';
}
async function connectStore() {
  let db = null;
  try { db = await window.claude?.use?.('db'); } catch { db = null; }
  if (!db) return;
  // The store's rules let only the owner read or write notes. Anyone else is refused here, and the page then works as if there were no store.
  try { await db.collection('memos').limit(1).get(); } catch { return; }
  store.db = db; roleLabels();
  // things saved on this device while the store was out of reach move over now
  for (const [name, list] of [['memos', store.local.memos], ['mytechs', store.local.mine]]) {
    while (list.length) { try { await db.collection(name).add(list[0]); list.shift(); savePrefs(); } catch { break; } }
  }
  db.collection('memos').orderBy('at', 'desc').limit(100).onSnapshot((snap) => { store.memos = snap.docs.map(d => ({ ...d.data(), id: d.id })); if (!$('memo').hidden) renderMemo(); }, () => { /* the list simply stops updating */ });
  db.collection('mytechs').onSnapshot((snap) => { store.mine = snap.docs.map(d => ({ ...d.data(), id: d.id })); mergeMine(); renderChips(); }, () => {});
  if (!$('memo').hidden) renderMemo();
}

// ---------- Mac app: the Claude desktop app can install this page as an app with its own window and icon ----------
function iconUrl() {
  // the same picture as the home screen icon: a gi collar with OSS between the lapels, and a black belt
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#f1efe8'; g.beginPath(); if (g.roundRect) g.roundRect(0, 0, 256, 256, 56); else g.rect(0, 0, 256, 256); g.fill(); g.clip();
  g.fillStyle = '#0b0c0f'; g.beginPath(); g.moveTo(-26, -20); g.lineTo(282, -20); g.lineTo(128, 159); g.closePath(); g.fill();
  g.fillStyle = '#f4f3ee'; g.font = '900 58px "Pretendard Variable", Pretendard, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('OSS', 128, 58);
  g.lineCap = 'butt'; g.lineWidth = 22;
  g.strokeStyle = '#e3dfd3'; g.beginPath(); g.moveTo(282, -20); g.lineTo(93, 200); g.stroke(); g.strokeStyle = '#fbfaf6'; g.lineWidth = 19; g.stroke();
  g.lineWidth = 22; g.strokeStyle = '#d6d1c4'; g.beginPath(); g.moveTo(-26, -20); g.lineTo(163, 200); g.stroke(); g.strokeStyle = '#fbfaf6'; g.lineWidth = 19; g.stroke();
  g.fillStyle = '#0b0c0f'; g.fillRect(0, 182, 256, 41); g.fillStyle = '#d32a1e'; g.fillRect(148, 182, 72, 41);
  g.fillStyle = '#f4f3ee'; for (const x of [164, 182, 200]) g.fillRect(x, 182, 5, 41);
  return c.toDataURL('image/png');
}
async function connectDesktop() {
  let d = null;
  try { d = await window.claude?.use?.('desktop'); } catch { d = null; }
  if (!d) return;
  d.app?.dock?.setIcon(iconUrl()).catch(() => {});
  const btn = $('install');
  btn.addEventListener('click', () => d.install.request().then((r) => { if (r === 'installed') btn.hidden = true; }, () => {}));
  try { btn.hidden = (await d.install?.state()) !== 'available'; } catch { btn.hidden = true; }
}

// ---------- input ----------
function bind() {
  $('list').addEventListener('click', (e) => { const b = e.target.closest('.item'); if (b) { select(b.dataset.id); closeRail(); } });
  $('q').addEventListener('input', (e) => { S.query = e.target.value; renderList(); $('list').scrollTop = 0; });
  $('rail-open').addEventListener('click', openRail);
  $('rail-close').addEventListener('click', closeRail);
  $('opt-open').addEventListener('click', () => openSheet($('opt').hidden ? 'opt' : null));
  $('speeds').addEventListener('click', (e) => { const v = Number(e.target.dataset?.speed); if (v) { S.speed = v; savePrefs(); for (const b of $('speeds').children) b.setAttribute('aria-pressed', Number(b.dataset.speed) === v); } });
  $('b-mirror').addEventListener('click', setMirror);
  $('backs').addEventListener('click', (e) => { const v = e.target.dataset?.studio; if (v) { S.studio = v === '1'; applyLook(); savePrefs(); } });
  $('views').addEventListener('click', (e) => { const v = e.target.dataset?.view; if (v) setView(v); });
  for (const b of document.querySelectorAll('.js-look')) b.addEventListener('click', () => openSheet($('look').hidden ? 'look' : null));
  for (const b of document.querySelectorAll('.js-memo')) b.addEventListener('click', () => openSheet('memo'));
  $('memo-open').addEventListener('click', () => openSheet('memo')); $('add-open').addEventListener('click', () => openSheet('add'));
  for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', closeSheets);
  $('scrim').addEventListener('click', closeSheets);
  $('memo-save').addEventListener('click', saveMemo); $('add-save').addEventListener('click', saveMine); $('mine-del').addEventListener('click', removeMine);
  $('memo-text').addEventListener('input', () => note('memo-note', ''));

  // stage: one finger or left button turns the view, two fingers pinch to zoom and slide to move, right button moves
  const cv = $('gl'), pts = new Map(); let pinch = 0, mid = null;
  const orbit = (dx, dy) => { S.az -= dx * .35; S.el = clamp(S.el + dy * .3, -4, 88); S.goal = null; if (S.autocam || S.spin || S.view) { S.autocam = false; S.spin = false; S.view = null; renderView(); } };
  const pan = (dx, dy) => { const a = rad(S.az), k = S.dist * .0011; S.pan[0] += Math.sin(a) * dx * k; S.pan[1] -= Math.cos(a) * dx * k; S.pan[2] += dy * k; };
  const zoom = (f) => { S.dist = clamp(S.dist * f, 1.1, 6); if (S.autocam) { S.autocam = false; renderView(); } };
  // a short press that does not move is a tap: it stops or starts the clip (or closes an open settings sheet)
  // a second tap right after it puts the clip back as it was and returns the camera to the view the technique starts with
  let tap = null, last = null;
  const onTap = (e) => {
    if (!$('opt').hidden || !$('look').hidden) { closeSheets(); last = null; return; }
    toggle();
    if (last && e.timeStamp - last.t < 380 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 44) { last = null; S.dist = Math.min(S.dist, 6); setView('auto'); tip('처음 시점으로 돌아왔습니다', 1600); }
    else last = { t: e.timeStamp, x: e.clientX, y: e.clientY };
  };
  cv.addEventListener('pointerdown', (e) => {
    try { cv.setPointerCapture(e.pointerId); } catch { /* a pointer that is already gone */ } pts.set(e.pointerId, [e.clientX, e.clientY]); S.drag = (e.button === 2 || e.shiftKey) ? 'pan' : 'orbit'; pinch = 0; mid = null; poke();
    tap = pts.size === 1 && e.button === 0 && !e.shiftKey ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
  });
  cv.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId); if (!p) return;
    if (tap) { if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 7) return; tap = null; }
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) { if (S.drag === 'pan') pan(dx, dy); else orbit(dx, dy); }
    else if (pts.size === 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (pinch) zoom(pinch / Math.max(d, 1)); if (mid) pan(m[0] - mid[0], m[1] - mid[1]); pinch = d; mid = m; S.drag = 'pinch';
    }
    poke();
  });
  for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, (e) => {
    pts.delete(e.pointerId); pinch = 0; mid = null; S.drag = pts.size ? 'orbit' : null;
    if (t === 'pointerup' && tap && tap.id === e.pointerId && e.timeStamp - tap.t < 700) onTap(e);   // the events' own times: a slow frame must not turn a tap into a hold
    tap = null;
  });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); zoom(1 + .0016 * clamp(e.deltaY, -120, 120)); poke(); }, { passive: false });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());

  // the caption is the handle of the clip: a finger slid sideways over it moves the clip on (to the right) and back, slowly, and leaves it stopped there;
  // a press on a small picture goes to that point, any other press stops and starts the clip
  const co = $('coach-3d'); let sl = null;
  const slide = (e) => {
    if (!sl || e.pointerId !== sl.id || !S.clip) return;
    if (!sl.on) { if (Math.abs(e.clientX - sl.x) < 7) return; sl.on = true; sl.x = e.clientX; sl.t = S.t; S.drag = 'time'; S.playing = false; renderPlay(); if (!S.slid) { S.slid = true; savePrefs(); } }
    S.t = clamp(sl.t + (e.clientX - sl.x) * .008, 0, S.clip.dur); poke();
  };
  const slid = (e) => {
    if (!sl || e.pointerId !== sl.id) return; const was = sl; sl = null;
    for (const [t, f] of [['pointermove', slide], ['pointerup', slid], ['pointercancel', slid]]) removeEventListener(t, f);
    if (was.on) S.drag = null;
    else if (e.type === 'pointerup') { const b = was.el.closest?.('.pose'); if (b) jump(Number(b.dataset.i)); else if (e.timeStamp - was.t0 < 700) toggle(); }      // a picture is a button: however long it is pressed
    poke();
  };
  co.addEventListener('pointerdown', (e) => {
    if (!S.clip || sl || e.button > 0) return; sl = { id: e.pointerId, x: e.clientX, t0: e.timeStamp, on: false, el: e.target };
    for (const [t, f] of [['pointermove', slide], ['pointerup', slid], ['pointercancel', slid]]) addEventListener(t, f);
  });
  co.addEventListener('click', (e) => { const b = e.detail === 0 && e.target.closest('.pose'); if (b) jump(Number(b.dataset.i)); });      // from the keyboard
  co.addEventListener('wheel', (e) => { if (!S.clip) return; e.preventDefault(); S.playing = false; S.t = clamp(S.t + clamp(e.deltaY, -120, 120) * .004, 0, S.clip.dur); renderPlay(); poke(); }, { passive: false });

  // iOS can still enlarge the whole page on a double tap or a pinch, whatever the viewport tag says. Stop both, and if the page is ever
  // found enlarged, set the viewport again, which brings it back to its real size.
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  let ended = 0;
  document.addEventListener('touchend', (e) => {
    const quick = e.timeStamp - ended < 380; ended = e.timeStamp;
    if (quick && !(e.target.closest && e.target.closest('button, a, input, textarea, select, label'))) e.preventDefault();
  }, { passive: false });
  const vv = window.visualViewport, vp = document.querySelector('meta[name=viewport]');
  if (vv && vp) {
    const full = vp.content, unzoom = () => { if (vv.scale > 1.01) { vp.content = full + ', minimum-scale=1'; requestAnimationFrame(() => { vp.content = full; }); } };
    vv.addEventListener('resize', unzoom); addEventListener('pageshow', unzoom); unzoom();
  }

  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeSheets(); return; }
    if (e.target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === ' ') { toggle(); e.preventDefault(); } else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowUp') { hop(-1); e.preventDefault(); } else if (e.key === 'ArrowDown') { hop(1); e.preventDefault(); }
  });
  addEventListener('resize', poke); compact.addEventListener('change', () => { S.snap = true; poke(); });
  document.addEventListener('visibilitychange', () => { last = performance.now(); poke(); });
}

// ---------- start ----------
async function start(saved) {
  saved = saved || {};
  fresh(); document.addEventListener('visibilitychange', () => { if (!document.hidden) fresh(); }); addEventListener('pageshow', (e) => { if (e.persisted) fresh(); });
  roleLabels(); loadPrefs(); bind(); veil('3D 모델을 불러오는 중');
  try {
    const json = (u) => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); });
    const [cat, motion, f, buf] = await Promise.all([json(ver('data/catalog.json')), json(ver('data/motion.json')), json(ver('data/figure.json')), inflate(ver('data/figure.z.json'))]);
    S.cats = cat.categories; S.techs = cat.techniques; S.motion = motion; fig = f;
    stage = new Stage($('gl'), fig, buf); skel = new Skeleton(fig); M = new Float32Array(2 * fig.names.length * 16); Object.assign(bodies[''], { stage, skel, fig });
    if (compact.matches && matchMedia('(pointer: coarse)').matches) stage.quality(1);
  } catch (e) { veil(String(e.message || e).includes('WebGL') || String(e.message || e).includes('브라우저') ? e.message : '앱을 불러오지 못했어요. 연결을 확인하고 새로 고쳐 주세요'); console.error(e); return; }
  for (const c of S.cats) { const o = el('option', null, c.ko); o.value = c.id; $('add-cat').append(o); }
  mergeMine(); applyLook(); renderChips(); renderList();
  if (typeof saved.memo === 'string') $('memo-text').value = saved.memo;
  await select(S.byId.has(saved.cur) ? saved.cur : S.byId.has(S.last) ? S.last : 'shrimp');
  $('list').querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
  if (!S.hinted && S.clip) { tip('화면을 누르면 멈춥니다', 5000); S.hinted = true; savePrefs(); }
  else if (!S.slid && S.clip) { tip('아래 설명을 옆으로 밀면 동작이 앞뒤로 넘어갑니다', 6000); S.slid = true; savePrefs(); }
  requestAnimationFrame(frame); connectStore(); connectDesktop();
  // a new version of the page reloads it; this hands the place and any unsent memo to the reloaded page
  window.claude?.hot?.snapshot?.(() => ({ cur: S.cur?.id, memo: $('memo-text').value }));
}
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});
window.bjj = { S, select, jump, toggle, setView, openSheet, store, get M() { return M; } };   // handy when checking the page from the console
