import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { ANOMALIES, MUTATORS, UPGRADES, STRATA, Level, describeStratum, snareHolds, upgradeCost, newSave } from './core.js';
import { buildLevel, makeEcho, makeAnomaly, dispose } from './world.js';

const $ = (id) => document.getElementById(id);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// ---------- save ----------
const KEY = 'long-interior-save';
let save = newSave();
try { const s = JSON.parse(localStorage.getItem(KEY)); if (s?.version === 1) save = s; } catch { /* unreadable save: start fresh */ }
const store = () => localStorage.setItem(KEY, JSON.stringify(save));

// ---------- scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
// Standalone headsets have a phone-class chip: fewer lights, and less detail at the edge of view.
const STANDALONE = /OculusBrowser|Quest/i.test(navigator.userAgent);
renderer.xr.setFoveation(STANDALONE ? 1 : 0.3);
document.body.prepend(renderer.domElement);
document.body.append(VRButton.createButton(renderer));
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0, 0.05);
scene.background = new THREE.Color(0);
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 120);
const rig = new THREE.Group();
rig.add(camera); scene.add(rig);
const EYE = 1.65;
camera.position.y = EYE;
const ambient = new THREE.HemisphereLight(0xffffff, 0x333333, 0.5);
const pool = (STANDALONE ? [0, 1] : [0, 1, 2]).map(() => new THREE.PointLight(0xffffff, 0, 13, 1.6));
const torch = new THREE.SpotLight(0xfff0cf, 0, 26, 0.48, 0.5, 1.4);
scene.add(ambient, ...pool, torch, torch.target);
const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 6).rotateX(Math.PI / 2).translate(0, 0, 0.5), new THREE.MeshBasicMaterial({ color: 0x7de0a8 }));
beam.visible = false; scene.add(beam);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); if (!renderer.xr.isPresenting) renderer.setSize(innerWidth, innerHeight); });

function makeTool(color) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.2, 10).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x7b5a34, emissive: 0x1a1208 }));
  const tip = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 18), new THREE.MeshBasicMaterial({ color }));
  tip.position.z = -0.12; g.add(body, tip); return g;
}
const deskTool = makeTool(0xf2c879); deskTool.position.set(0.24, -0.2, -0.45); camera.add(deskTool);

// ---------- text panels, used inside the headset ----------
function makePanel(w, h, pw, ph) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthTest: false, fog: false }));
  mesh.renderOrder = 999; mesh.visible = false;
  return { c, g: c.getContext('2d'), t, mesh, last: '' };
}
function write(g, text, x, y, width, lh) {
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) { if (line && g.measureText(line + word).width > width) { g.fillText(line, x, y); y += lh; line = ''; } line += word + ' '; }
    g.fillText(line, x, y); y += lh;
  }
  return y;
}
const vrMenu = makePanel(1024, 1024, 1.5, 1.5); scene.add(vrMenu.mesh);
const vrHud = makePanel(640, 440, 0.32, 0.22); vrHud.mesh.position.set(0, 0.13, -0.02); vrHud.mesh.rotation.x = -0.7;

// ---------- sound: everything is synthesised ----------
let audio, hum;
function wakeAudio() {
  if (audio) { audio.resume(); return; }
  audio = new AudioContext();
  hum = audio.createGain(); hum.gain.value = 0.025; hum.connect(audio.destination);
  for (const f of [58, 87.3, 116.4]) { const o = audio.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.connect(hum); o.start(); }
}
function tone(freq, dur = 0.2, vol = 0.08, type = 'sine', to = freq, pan = 0) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), p = audio.createStereoPanner(), t = audio.currentTime;
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); p.pan.value = clamp(pan, -1, 1);
  o.connect(g).connect(p).connect(audio.destination); o.start(t); o.stop(t + dur);
}
function panTo(pos) { const h = headPos(), d = V(pos.x - h.x, 0, pos.z - h.z).normalize(); return d.dot(V(1, 0, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()))); }

// ---------- input ----------
const keys = new Set(), hands = {};
let pitch = 0, mouseL = false, mouseR = false, crouch = false, snapReady = true, locked = false;
const prev = {};
for (const i of [0, 1]) {
  const c = renderer.xr.getController(i);
  c.add(makeTool(i ? 0x7de0a8 : 0xf2c879)); rig.add(c);
  c.addEventListener('connected', (e) => { c.userData.source = e.data; hands[e.data.handedness] = c; if (e.data.handedness === 'left') c.add(vrHud.mesh); });
  c.addEventListener('disconnected', (e) => { if (hands[e.data.handedness] === c) delete hands[e.data.handedness]; });
}
addEventListener('keydown', (e) => {
  if (state !== 'play' || e.repeat) return;
  keys.add(e.code);
  if (e.code === 'KeyF') toggleLamp();
  if (e.code === 'KeyC') crouch = !crouch;
  if (e.code === 'KeyP') pause();
  if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouseL = mouseR = false; });
const canvas = renderer.domElement;
canvas.addEventListener('mousedown', (e) => { if (e.button === 0) mouseL = true; if (e.button === 2) mouseR = true; if (state === 'play' && !locked) grabMouse(); });
addEventListener('mouseup', (e) => { if (e.button === 0) mouseL = false; if (e.button === 2) mouseR = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('mousemove', (e) => { if (!locked || state !== 'play') return; rig.rotation.y -= e.movementX * 0.0022; pitch = clamp(pitch - e.movementY * 0.0022, -1.45, 1.45); });
document.addEventListener('pointerlockchange', () => { const was = locked; locked = document.pointerLockElement === canvas; if (was && !locked && state === 'play' && !renderer.xr.isPresenting) pause(); });
function grabMouse() { if (!renderer.xr.isPresenting) { try { canvas.requestPointerLock()?.catch?.(() => {}); } catch { /* arrow keys still turn */ } } }

const headPos = () => camera.getWorldPosition(V());
function aim(hand = 'right') {
  const o = renderer.xr.isPresenting ? hands[hand] || hands.right || hands.left || camera : camera;
  return { origin: o.getWorldPosition(V()), dir: V(0, 0, -1).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion())), object: o };
}
function readInput(dt) {
  const inp = { x: 0, z: 0, run: false, fire: false, use: false, select: false, menu: false };
  if (!renderer.xr.isPresenting) {
    const k = (c) => (keys.has(c) ? 1 : 0);
    inp.x = k('KeyD') - k('KeyA'); inp.z = k('KeyS') - k('KeyW');
    inp.run = !!k('ShiftLeft'); inp.fire = mouseL || !!k('Space'); inp.use = mouseR || !!k('KeyE');
    rig.rotation.y += (k('ArrowLeft') - k('ArrowRight')) * 2 * dt; pitch = clamp(pitch + (k('ArrowUp') - k('ArrowDown')) * 1.5 * dt, -1.45, 1.45);
    return inp;
  }
  for (const hand of ['left', 'right']) {
    const gp = hands[hand]?.userData.source?.gamepad; if (!gp) continue;
    const b = (i) => !!gp.buttons[i]?.pressed, edge = (i) => { const id = hand + i, now = b(i), hit = now && !prev[id]; prev[id] = now; return hit; };
    const ax = gp.axes[2] || gp.axes[0] || 0, ay = gp.axes[3] || gp.axes[1] || 0;
    if (hand === 'left') {
      if (Math.hypot(ax, ay) > 0.15) { inp.x = ax; inp.z = ay; }
      inp.run = b(3) || b(1); inp.use = b(0); if (edge(4) || edge(5)) inp.menu = true;
    } else {
      inp.fire = b(0); if (edge(0)) inp.select = true;
      if (edge(1) && state === 'play') toggleLamp();
      if (Math.abs(ax) < 0.3) snapReady = true;
      else if (Math.abs(ax) > 0.7 && snapReady && state === 'play') { snapReady = false; turnAboutHead(-Math.sign(ax) * Math.PI / 6); }
    }
  }
  return inp;
}
function turnAboutHead(angle) {
  const h = headPos(), off = V(rig.position.x - h.x, 0, rig.position.z - h.z).applyAxisAngle(V(0, 1, 0), angle);
  rig.rotation.y += angle; rig.position.x = h.x + off.x; rig.position.z = h.z + off.z;
}
function buzz(power = 0.5, ms = 60) { for (const h of Object.values(hands)) h.userData.source?.gamepad?.hapticActuators?.[0]?.pulse?.(power, ms); }

// ---------- run state ----------
let state = 'menu', page = 'main', mode = 'expedition', level, view, desc, P, foes = [], echoes = [], clock = 0, pulseOn = false, message = '', messageUntil = 0, stepAt = 0, thump = 0;
const say = (t, s = 3) => { message = t; messageUntil = clock + s; };
const toggleLamp = () => { if (mode === 'anomaly') return; P.lamp = !P.lamp; tone(P.lamp ? 900 : 500, 0.06, 0.05, 'square'); };

function load(m) {
  mode = m;
  if (view) dispose(view.group);
  for (const f of foes) dispose(f.mesh);
  for (const e of echoes) dispose(e.mesh);
  const rank = m === 'warden' ? save.wardenRank : save.anomalyRank;
  desc = m === 'expedition' ? describeStratum(save.depth, save.seed, save.attempt) : describeStratum(rank + 2, save.seed ^ (m === 'warden' ? 0x1111 : 0x2222), save.attempt);
  if (m === 'warden') desc.anomalies = Math.min(16, 2 + rank);
  if (m === 'anomaly') desc.anomalies = Math.min(14, 2 + rank);
  level = new Level(desc); view = buildLevel(level); scene.add(view.group);
  view.lift.visible = m === 'expedition';
  scene.background.set(desc.theme.fog); scene.fog.color.set(desc.theme.fog);
  for (const l of pool) l.color.set(desc.theme.light);
  const max = 100 + save.upgrades.plating * 15;
  P = { hp: max, max, stamina: 1, lamp: m !== 'anomaly', speed: 0, noise: 0, snuff: 0, strike: 0, trail: [], got: 0, hurt: 0 };
  foes = level.spawns.map((s) => spawnFoe(m === 'anomaly' ? 'guard' : s.kind, s.cell));
  echoes = m !== 'expedition' ? [] : level.echoes.map((c) => { const mesh = makeEcho(), p = level.center(c); mesh.position.set(p.x, 0, p.z); scene.add(mesh); return { mesh, taken: false }; });
  clock = 0; pulseOn = false; beam.visible = false; message = ''; messageUntil = 0;
  const s = level.center(level.spawn);
  if (!level.wall(2, 1)) rig.rotation.y = -Math.PI / 2; else rig.rotation.y = Math.PI;
  pitch = 0; crouch = false; rig.position.set(0, 0, 0); rig.updateMatrixWorld(true);
  const h = headPos(); rig.position.set(s.x - h.x, 0, s.z - h.z); // stand the head, not the play area, on the start
}
function spawnFoe(kind, cell) {
  const base = ANOMALIES[kind] || { name: 'Bureau guard', speed: 2.1, damage: 0, value: 15 };
  const mesh = makeAnomaly(kind), p = level.center(cell);
  mesh.position.set(p.x, 0, p.z); scene.add(mesh);
  if (mesh.userData.disguise) { mesh.userData.disguise.position.copy(mesh.position); }
  const f = { kind, base, mesh, pos: mesh.position, hold: 0, study: 0, stun: 0, alert: 0, target: null, field: null, fieldKey: '', cool: 0, face: Math.random() * 6, hidden: kind === 'understudy' };
  if (f.hidden) { // carry the disguise inside the body so both move together
    const parts = [...mesh.children], body = new THREE.Group(); body.add(...parts); mesh.add(body, mesh.userData.disguise);
    mesh.userData.disguise.position.set(0, 0, 0); f.body = body; body.visible = false;
  }
  return f;
}
function start(m) {
  wakeAudio(); load(m); state = 'play'; menuChanged(); grabMouse();
  const intro = { expedition: `Depth ${desc.depth}: ${desc.theme.name}\n${desc.theme.blurb}`, warden: `Rank ${save.wardenRank}: contain ${foes.length} anomalies`, anomaly: `Rank ${save.anomalyRank}: ${foes.length} guards. Stay out of their light.` }[m];
  say(intro, 6); tone(110, 1.4, 0.1, 'triangle', 55);
}
function pause() { if (state === 'play') openMenu('pause'); }
function openMenu(p) { state = 'menu'; page = p; keys.clear(); mouseL = mouseR = false; beam.visible = false; if (document.pointerLockElement) document.exitPointerLock(); placeMenu(); menuChanged(); }
function resume() { state = 'play'; menuChanged(); grabMouse(); }

let result = '';
function finish(won) {
  if (won) {
    const prize = mode === 'expedition' ? 25 + desc.depth * 10 : 40 + 20 * (mode === 'warden' ? save.wardenRank : save.anomalyRank);
    save.research += prize;
    if (mode === 'expedition') { save.depth++; save.deepest = Math.max(save.deepest, save.depth); result = `The lift goes down.\n+${prize} research.`; }
    if (mode === 'warden') { save.wardenRank++; result = `Site secure. +${prize} research. You are now rank ${save.wardenRank}.`; }
    if (mode === 'anomaly') { save.anomalyRank++; result = `Every lamp is out. +${prize} research. You are now rank ${save.anomalyRank}.`; }
    save.attempt = 0; tone(330, 0.9, 0.1, 'triangle', 660);
  } else {
    save.attempt++;
    if (mode === 'expedition') { save.depth = Math.max(1, save.depth - 1); result = `The building keeps what you were carrying.\nYou wake at depth ${save.depth}. Your logbook and research are safe.`; }
    else result = 'You are gone. The site has rearranged itself.';
    tone(200, 1.3, 0.12, 'sawtooth', 35);
  }
  store(); openMenu(won ? 'won' : 'lost');
}

// ---------- menu: one list, drawn as buttons on screen and as a panel in VR ----------
function menuData() {
  const back = { label: 'Back', go: () => show('main') };
  const next = describeStratum(save.depth, save.seed, save.attempt);
  if (page === 'log') {
    const entries = Object.entries(ANOMALIES).map(([k, a]) => { const l = save.log[k]; return l?.studied ? `${a.name}: ${a.habit} ${a.rule} Contained: ${l.contained}` : `Unknown anomaly. First reported at depth ${a.minDepth}.`; });
    return { title: 'Logbook', info: entries.join('\n\n'), items: [back] };
  }
  if (page === 'upgrades') return { title: 'Upgrades', info: `Research: ${save.research}`, items: [...Object.entries(UPGRADES).map(([k, u]) => { const cost = upgradeCost(save.upgrades[k]); return { label: `${u.name} (level ${save.upgrades[k]}): ${cost} research`, off: save.research < cost, go: () => { save.research -= cost; save.upgrades[k]++; store(); menuChanged(); } }; }), back] };
  if (page === 'controls') return { title: 'Controls', info: 'VR: left stick moves, left grip runs, right stick turns. Right trigger fires the snare or strikes. Left trigger studies or snuffs lamps. Right grip switches your lamp. X or Y pauses.\n\nKeyboard: WASD moves, mouse or arrow keys look, Shift runs, C crouches. Left click or Space fires the snare or strikes. Right click or E studies or snuffs lamps. F switches your lamp. P pauses.', items: [back] };
  if (page === 'pause') return { title: 'Paused', info: `${desc.theme.name}`, items: [{ label: 'Keep going', go: resume }, { label: 'Leave (this attempt is lost, nothing else)', go: () => { save.attempt++; store(); show('main'); } }] };
  if (page === 'won') return { title: mode === 'expedition' ? 'Deeper' : 'Done', info: result, items: [{ label: 'Continue', go: () => start(mode) }, { label: 'Main menu', go: () => show('main') }] };
  if (page === 'lost') return { title: 'Lost', info: result, items: [{ label: 'Try again', go: () => start(mode) }, { label: 'Main menu', go: () => show('main') }] };
  return {
    title: 'The Long Interior',
    info: `Depth ${next.depth}: ${next.theme.name}. ${next.difficulty}.${next.mutators.map((m) => '\n' + MUTATORS[m]).join('')}\nDeepest: ${save.deepest}. Research: ${save.research}.`,
    items: [
      { label: `Expedition: explore depth ${save.depth}`, go: () => start('expedition') },
      { label: `Warden: contain anomalies (rank ${save.wardenRank})`, go: () => start('warden') },
      { label: `Anomaly: hunt the guards (rank ${save.anomalyRank})`, go: () => start('anomaly') },
      { label: 'Logbook', go: () => show('log') }, { label: 'Upgrades', go: () => show('upgrades') }, { label: 'Controls', go: () => show('controls') },
    ],
  };
}
let menu, hover = -1;
const show = (p) => { page = p; menuChanged(); };
const ROW = 88, ROWS_END = 990;
function menuChanged() {
  const xr = renderer.xr.isPresenting;
  menu = menuData(); hover = -1;
  $('menu').hidden = state !== 'menu' || xr; $('hud').hidden = state !== 'play' || xr;
  vrMenu.mesh.visible = state === 'menu' && xr;
  $('title').textContent = menu.title; $('info').textContent = menu.info;
  $('items').replaceChildren(...menu.items.map((it) => { const b = document.createElement('button'); b.textContent = it.label; b.disabled = !!it.off; b.onclick = it.go; return b; }));
  drawVrMenu();
}
function drawVrMenu() {
  const { g, t } = vrMenu;
  g.fillStyle = '#12171a'; g.fillRect(0, 0, 1024, 1024); g.strokeStyle = '#5b4a2c'; g.lineWidth = 6; g.strokeRect(3, 3, 1018, 1018);
  g.fillStyle = '#f2c879'; g.font = '58px Georgia'; g.fillText(menu.title, 50, 85);
  g.fillStyle = '#e9e2d0'; const small = menu.info.length > 260; g.font = small ? '30px Georgia' : '36px Georgia'; write(g, menu.info, 50, 145, 924, small ? 38 : 46);
  const top = ROWS_END - menu.items.length * ROW;
  menu.items.forEach((it, i) => { const y = top + i * ROW; g.globalAlpha = it.off ? 0.45 : 1; g.fillStyle = i === hover ? '#5b4a2c' : '#1e272b'; g.fillRect(50, y, 924, ROW - 12); g.fillStyle = '#e9e2d0'; g.font = '34px Georgia'; g.fillText(it.label, 72, y + 49); g.globalAlpha = 1; });
  t.needsUpdate = true;
}
function placeMenu() {
  const h = headPos(), d = V(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize();
  vrMenu.mesh.position.set(h.x + d.x * 1.8, Math.max(1.1, h.y - 0.05), h.z + d.z * 1.8); vrMenu.mesh.lookAt(h.x, vrMenu.mesh.position.y, h.z);
}
const caster = new THREE.Raycaster();
function vrMenuInput(select) {
  const a = aim('right'); caster.set(a.origin, a.dir);
  const hit = caster.intersectObject(vrMenu.mesh)[0]; let now = -1;
  if (hit) { const py = (1 - hit.uv.y) * 1024, px = hit.uv.x * 1024, i = Math.floor((py - (ROWS_END - menu.items.length * ROW)) / ROW); if (menu.items[i] && px > 50 && px < 974) now = i; }
  if (now !== hover) { hover = now; drawVrMenu(); if (now >= 0) buzz(0.2, 15); }
  showBeam(a, hit ? hit.distance : 3, 0xf2c879);
  if (select && now >= 0 && !menu.items[now].off) { beam.visible = false; menu.items[now].go(); }
}
let placeIn = 0;
renderer.xr.addEventListener('sessionstart', () => { placeIn = 5; deskTool.visible = false; menuChanged(); }); // wait for the first tracked frames
renderer.xr.addEventListener('sessionend', () => { camera.position.set(0, EYE, 0); camera.rotation.set(0, 0, 0); deskTool.visible = true; beam.visible = false; if (state === 'play') pause(); else menuChanged(); });

function showBeam(a, length, color) { beam.visible = true; beam.position.copy(a.origin); if (a.object === camera) beam.position.add(V(0.24, -0.2, -0.5).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()))); beam.lookAt(a.origin.clone().addScaledVector(a.dir, length)); beam.scale.z = length; beam.material.color.set(color); }

// ---------- creatures ----------
function pickTarget(a, range, spread) {
  let best = null, score = spread;
  for (const f of foes) {
    const reach = Math.hypot(f.pos.x - a.origin.x, f.pos.z - a.origin.z);
    // Aim at the nearest height on the body, not one fixed point.
    const y = clamp(a.origin.y + a.dir.y * reach, 0.3, 1.9), to = V(f.pos.x, y, f.pos.z).sub(a.origin), d = to.length();
    if (d > range || !level.sees(a.origin, f.pos)) continue;
    const off = a.dir.angleTo(to) - Math.atan2(0.75, d); // allow for body width
    if (off < score) { score = off; best = { f, d }; }
  }
  return best;
}
function walk(f, goal, speed, dt) {
  const goalCell = level.cell(goal), key = String(goalCell);
  if (key !== f.fieldKey) { f.field = level.field(...goalCell); f.fieldKey = key; }
  const c = level.cell(f.pos), n = level.n, here = f.field[c[1] * n + c[0]];
  let to = goal;
  if (here > 0) {
    let bestCell = c, best = here;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const d = f.field[(c[1] + dz) * n + c[0] + dx]; if (d >= 0 && d < best) { best = d; bestCell = [c[0] + dx, c[1] + dz]; } }
    if (here > 1 || !level.sees(f.pos, goal)) to = level.center(bestCell);
  }
  return step(f, to, speed, dt);
}
function step(f, to, speed, dt) {
  const dx = to.x - f.pos.x, dz = to.z - f.pos.z, d = Math.hypot(dx, dz);
  if (d < 0.15) return true;
  const s = Math.min(d, speed * dt); f.pos.x += (dx / d) * s; f.pos.z += (dz / d) * s; level.collide(f.pos, 0.35);
  const want = Math.atan2(dx, dz); f.face += Math.atan2(Math.sin(want - f.face), Math.cos(want - f.face)) * Math.min(1, dt * 6);
  return false;
}
function wander(f, dt, k = 0.5) { if (!f.target || walk(f, f.target, f.base.speed * k, dt)) f.target = level.center(level.floor[Math.floor(Math.random() * level.floor.length)]); }

function updateAnomaly(f, me, dt) {
  const d = flat(f.pos, me), seen = d < 18 && level.sees(f.pos, me);
  const speed = f.base.speed * (desc.mutators.includes('restless') ? 1.25 : 1) * (1 + Math.min(0.3, desc.depth * 0.01));
  f.cool -= dt; f.alert -= dt;
  if (f.stun > 0) { f.stun -= dt; return; }
  if (f.snared) { f.snared = false; return; }
  if (f.kind === 'usher' && P.lamp && seen) { f.alert = 2; f.goal = { x: me.x, z: me.z }; }
  if (f.kind === 'murmur' && d < P.noise * 14) { f.alert = 3; f.goal = { x: me.x, z: me.z }; }
  if (pulseOn && desc.theme.pulse === 'ringing' && f.kind !== 'understudy') { f.alert = 2; f.goal = { x: me.x, z: me.z }; }
  if (f.kind === 'understudy') {
    if (f.hidden) { if (d < 3.6 && seen) { f.hidden = false; f.alert = 6; tone(1400, 0.5, 0.12, 'sawtooth', 200, panTo(f.pos)); } else return; }
    if (f.alert <= 0) { if (d > 8 || !seen) f.hidden = true; else f.alert = 1; }
    f.goal = { x: me.x, z: me.z };
  }
  if (f.kind === 'lodger' && !(f.alert > 0)) {
    // Walks the player's breadcrumbs in order, skipping ahead whenever it crosses a fresher one.
    const fresh = P.trail.findLast((t) => Math.hypot(t.x - f.pos.x, t.z - f.pos.z) < (f.trailAt == null ? 5 : 1.2));
    if (fresh && P.trail.length > 8 && fresh.id > (f.trailAt ?? 0)) f.trailAt = fresh.id;
    if (d < 5 && seen) walk(f, me, speed, dt);
    else if (f.trailAt != null) { const crumb = P.trail.find((t) => t.id >= f.trailAt); if (crumb && walk(f, crumb, speed, dt)) f.trailAt = crumb.id + 1; }
    else wander(f, dt);
  } else if (f.alert > 0 && f.goal) { if (walk(f, f.goal, speed, dt) && f.kind !== 'understudy') f.goal = null; } else wander(f, dt);
  if (d < 1.15 && f.cool <= 0 && level.sees(f.pos, me)) { f.cool = 1.4; f.stun = 1.6; hurt(f.base.damage); tone(120, 0.4, 0.2, 'sawtooth', 40); }
}
function updateGuard(f, me, dt) {
  const d = flat(f.pos, me), dark = P.snuff > 9, range = (dark ? 2.5 : 12) * (pulseOn && desc.theme.pulse === 'blackout' ? 0.6 : 1);
  const bearing = Math.atan2(me.x - f.pos.x, me.z - f.pos.z), off = Math.abs(Math.atan2(Math.sin(bearing - f.face), Math.cos(bearing - f.face)));
  const sees = d < range && off < 0.6 && level.sees(f.pos, me);
  f.alert -= dt; f.mesh.userData.cone.visible = !dark; f.mesh.userData.lantern.material.color.set(dark ? 0x222222 : sees ? 0xff6a3a : 0xffdf9a);
  if (sees) { f.alert = 5; f.goal = { x: me.x, z: me.z }; hurt(9 * dt, true); f.face += Math.atan2(Math.sin(bearing - f.face), Math.cos(bearing - f.face)) * Math.min(1, dt * 3); if (d > 6) walk(f, me, f.base.speed, dt); }
  else {
    if (d < P.noise * 8) { f.alert = 4; f.goal = { x: me.x, z: me.z }; }
    if (f.alert > 0 && f.goal) { if (walk(f, f.goal, f.base.speed * 1.35, dt)) { f.face += dt * 2.2; } } else wander(f, dt, 0.7);
  }
}
function keepApart(f, me) { const d = flat(f.pos, me); if (d >= 0.75) return; const k = d > 0.01 ? 0.75 / d : 0; f.pos.x = me.x + (k ? (f.pos.x - me.x) * k : 0.75); f.pos.z = me.z + (f.pos.z - me.z) * k; level.collide(f.pos, 0.35); }
function hurt(n, soft) { P.hp -= n; P.hurt = soft ? Math.max(P.hurt, 0.45) : 1; if (!soft) buzz(1, 160); }
function remove(f) { dispose(f.mesh); foes = foes.filter((x) => x !== f); }

// ---------- frame ----------
function play(dt, inp) {
  clock += dt;
  if (inp.menu) return pause();
  const theme = desc.theme, was = pulseOn; pulseOn = clock % 45 > 33;
  if (pulseOn && !was) { say(theme.pulseText, 4); tone(420, 1.2, 0.12, 'triangle', 180); }
  // Move the player's head through the level; walls push the whole play space back.
  const q = camera.getWorldQuaternion(new THREE.Quaternion()), f3 = V(0, 0, -1).applyQuaternion(q);
  if (Math.hypot(f3.x, f3.z) < 0.2) f3.copy(V(0, 1, 0).applyQuaternion(q).multiplyScalar(f3.y < 0 ? 1 : -1));
  const fwd = f3.setY(0).normalize(), right = V(-fwd.z, 0, fwd.x), h = headPos();
  const low = renderer.xr.isPresenting ? h.y < 1.15 : crouch, mv = right.multiplyScalar(inp.x).addScaledVector(fwd, -inp.z);
  if (mv.length() > 1) mv.normalize();
  const running = inp.run && !low && P.stamina > 0.02 && mv.lengthSq() > 0.05 && !P.winded;
  let v = mode === 'anomaly' ? (running ? 5 : 3.2) : low ? 1.3 : running ? 4.5 : 2.6;
  if (pulseOn && theme.pulse === 'flood') v *= 0.6;
  const drain = 0.2 / (1 + save.upgrades.lungs * 0.2);
  P.stamina = clamp(P.stamina + dt * ((running ? -drain : 0.14) - (pulseOn && theme.pulse === 'spores' ? 0.19 : 0)), 0, 1);
  if (P.stamina < 0.02) P.winded = true; if (P.stamina > 0.25) P.winded = false;
  const next = { x: h.x + mv.x * v * dt, z: h.z + mv.z * v * dt };
  level.collide(next, 0.32); level.collide(next, 0.32);
  // Walking your real body into a wall moves the play space back, so walls cannot be stepped through.
  if (P.safe && (level.wall(...level.cell(next)) || !level.sees(P.safe, next))) Object.assign(next, P.safe);
  P.safe = { x: next.x, z: next.z };
  rig.position.x += next.x - h.x; rig.position.z += next.z - h.z;
  P.speed = mv.length() * v; P.noise = P.speed < 0.2 ? 0 : low ? 0.12 : running ? 1 : 0.5;
  if (!renderer.xr.isPresenting) { camera.position.y += ((crouch ? 0.95 : EYE) - camera.position.y) * Math.min(1, dt * 10); camera.rotation.set(pitch, 0, 0); }
  rig.updateMatrixWorld(true);
  const me = headPos();
  stepAt -= P.speed * dt; if (stepAt < 0) { stepAt = 1.7; if (P.noise) tone(90, 0.09, 0.05 + P.noise * 0.08, 'triangle', 45); }
  const last = P.trail[P.trail.length - 1];
  if (!last || flat(last, me) > 1) { P.trail.push({ x: me.x, z: me.z, id: (last?.id ?? 0) + 1 }); if (P.trail.length > 250) P.trail.shift(); }

  for (const f of foes) { if (mode === 'anomaly') updateGuard(f, me, dt); else updateAnomaly(f, me, dt); keepApart(f, me); f.hold = Math.max(0, f.hold - dt * 0.12); if (f.body) { f.body.visible = !f.hidden; f.mesh.userData.disguise.visible = f.hidden; } f.mesh.rotation.y = f.hidden ? 0 : f.face; f.mesh.position.y = f.kind === 'murmur' ? Math.sin(clock * 2 + f.face) * 0.12 : 0; }
  beam.visible = false;
  if (mode === 'anomaly') anomalyActions(inp, me, dt); else bureauActions(inp, me, dt);
  if (state !== 'play') return;

  for (const e of echoes) if (!e.taken && flat(e.mesh.position, me) < 1.25) { e.taken = true; e.mesh.visible = false; P.got++; save.research += 5; tone(660, 0.5, 0.1, 'sine', 990); buzz(0.4); if (P.got === echoes.length) { view.setLift(true); say('All echoes recovered. The lift is open: follow the green light.', 6); } else say(`Echo recovered (${P.got}/${echoes.length})`); }
  if (mode === 'expedition' && P.got === echoes.length && flat(view.lift.position, me) < 1.1) return finish(true);
  P.hurt = Math.max(0, P.hurt - dt * 1.5);
  if (P.hp <= 0) return finish(false);

  const close = Math.min(99, ...foes.filter((f) => !f.hidden).map((f) => flat(f.pos, me)));
  thump -= dt; if (close < 10 && thump < 0) { thump = 0.35 + close * 0.09; tone(52, 0.14, 0.22 * (1 - close / 11), 'sine', 34); }
}
function bureauActions(inp, me, dt) {
  const a = aim('right');
  if (inp.fire) {
    const t = pickTarget(a, 9, 0.07); let color = 0x6b7a80;
    if (t) {
      const ok = !t.f.hidden && snareHolds(t.f.kind, { lamp: P.lamp, speed: P.speed, dist: t.d });
      if (ok) {
        color = 0x7de0a8; t.f.snared = true; t.f.hold += (dt / 2.6) * (1 + save.upgrades.snare * 0.2); buzz(0.25, 20); say(`Snare holding: ${Math.round(Math.min(1, t.f.hold) * 100)}%`, 0.3);
        if (t.f.hold >= 1) { const l = (save.log[t.f.kind] ??= { studied: false, contained: 0 }); l.contained++; save.research += t.f.base.value; store(); say(`${t.f.base.name} contained. +${t.f.base.value} research.`, 4); tone(220, 0.8, 0.14, 'triangle', 880); remove(t.f); if (mode === 'warden' && !foes.length) return finish(true); }
      } else { color = 0xd9532c; say(save.log[t.f.kind]?.studied ? ANOMALIES[t.f.kind].rule : 'The snare slips off. Study it to learn why.', 0.6); }
    }
    showBeam(a, t ? t.d : 9, color);
  } else if (inp.use) {
    const s = aim('left'), t = pickTarget(s, 15, 0.09);
    showBeam(s, t ? t.d : 15, 0x9fc4ff);
    if (t && !t.f.hidden) {
      if (save.log[t.f.kind]?.studied) say(`${t.f.base.name}\n${t.f.base.habit}\n${t.f.base.rule}`, 0.5);
      else { t.f.study += dt / 2.5; say(`Studying: ${Math.round(Math.min(1, t.f.study) * 100)}%`, 0.3); if (t.f.study >= 1) { const l = (save.log[t.f.kind] ??= { studied: false, contained: 0 }); l.studied = true; save.research += 20; store(); say(`Logged: ${t.f.base.name}. +20 research.\n${t.f.base.habit}\n${t.f.base.rule}`, 7); tone(520, 0.6, 0.1, 'sine', 780); } }
    }
  }
}
function anomalyActions(inp, me, dt) {
  P.snuff -= dt; P.strike -= dt;
  if (inp.use && P.snuff <= 0) { P.snuff = 14; say('Their lamps are out for five seconds.'); tone(700, 0.7, 0.12, 'sawtooth', 60); }
  if (inp.fire && P.strike <= 0) {
    P.strike = 0.7; tone(260, 0.16, 0.12, 'sawtooth', 70);
    const t = pickTarget(aim('right'), 2.6, 0.5);
    if (t) { for (const o of foes) if (flat(o.pos, t.f.pos) < 10) { o.alert = 6; o.goal = { x: me.x, z: me.z }; } remove(t.f); save.research += 15; P.hp = Math.min(P.max, P.hp + 15); buzz(0.8, 120); say(foes.length ? `Guard removed. ${foes.length} left.` : ''); if (!foes.length) return finish(true); }
  }
}
function lightsAndHud(dt) {
  const me = headPos(), theme = desc.theme, out = pulseOn && theme.pulse === 'blackout', flick = 0.92 + Math.sin(clock * 31) * Math.sin(clock * 7.3) * 0.08;
  scene.fog.density += (theme.density * (pulseOn && theme.pulse === 'steam' ? 3.2 : 1) - scene.fog.density) * Math.min(1, dt * 1.5);
  ambient.intensity = (mode === 'anomaly' ? 1.7 : 0.75) * (out ? 0.3 : 1); view.lampMat.color.set(out ? 0x111111 : theme.light);
  const near = [...view.lights].sort((a, b) => flat(a, me) - flat(b, me));
  pool.forEach((l, i) => { const p = near[i]; l.intensity = p && !out ? 15 * flick : 0; if (p) l.position.set(p.x, theme.height - 0.35, p.z); });
  const a = aim('right'); torch.intensity = P.lamp ? 55 : 0; torch.position.copy(a.origin); torch.target.position.copy(a.origin).add(a.dir); torch.target.updateMatrixWorld();
  for (const o of [...echoes.map((e) => e.mesh), ...foes.map((f) => f.mesh)]) { (o.userData.spin || []).forEach((s, i) => { s.rotation.y += dt * (1 + i * 0.3); }); o.userData.disguise?.userData.spin.forEach((s, i) => { s.rotation.y += dt * (1 + i * 0.3); }); }
  if (hum) hum.gain.value = P.hurt > 0 ? 0.05 : 0.025;
  if (state !== 'play') return;
  const goal = mode === 'expedition' ? (P.got < echoes.length ? `Find echoes: ${P.got}/${echoes.length}` : 'Reach the lift') : mode === 'warden' ? `Anomalies left: ${foes.length}` : `Guards left: ${foes.length}`;
  const extra = mode === 'anomaly' ? `Snuff: ${P.snuff > 0 ? Math.ceil(P.snuff) + 's' : 'ready'}` : `Lamp: ${P.lamp ? 'on' : 'off'}`;
  const top = `${theme.name}\n${goal}`, low = `Health ${Math.max(0, Math.ceil(P.hp))}/${P.max}\nStamina ${Math.round(P.stamina * 100)}%\n${extra}`, msg = clock < messageUntil ? message : '';
  vrHud.mesh.visible = renderer.xr.isPresenting;
  if (renderer.xr.isPresenting) {
    const all = [top, low, msg, P.hurt > 0.4].join('|');
    if (all !== vrHud.last) { vrHud.last = all; const { g, t } = vrHud; g.fillStyle = P.hurt > 0.4 ? '#7a2616' : '#12171a'; g.fillRect(0, 0, 640, 440); g.fillStyle = '#f2c879'; g.font = `${msg.length > 90 ? 30 : 38}px Georgia`; write(g, msg || top, 22, 48, 600, msg.length > 90 ? 36 : 44); g.fillStyle = '#e9e2d0'; g.font = '38px Georgia'; write(g, low, 22, 320, 600, 46); t.needsUpdate = true; }
  } else { $('goal').textContent = top; $('status').textContent = low; $('msg').textContent = msg; $('hurt').style.opacity = P.hurt * 0.8; }
}

const timer = new THREE.Timer();
function frame() {
  timer.update();
  const dt = Math.min(0.05, timer.getDelta());
  const inp = readInput(dt);
  if (placeIn > 0 && --placeIn === 0) { // first good head pose: recentre on the start cell and show the panel
    const s = level.center(level.spawn), h = headPos(); if (state === 'menu' && page === 'main') { rig.position.x += s.x - h.x; rig.position.z += s.z - h.z; rig.updateMatrixWorld(true); } placeMenu();
  }
  if (state === 'play') play(dt, inp); else if (renderer.xr.isPresenting) { if (placeIn <= 0) vrMenuInput(inp.select); }
  lightsAndHud(dt);
  if (state !== 'play') vrHud.mesh.visible = false;
  renderer.render(scene, camera);
}
load('expedition'); menuChanged();
renderer.setAnimationLoop(frame);

// Test hook, read by hand from the browser console.
window.game = { get s() { return { state, page, mode, P, foes, echoes, level, desc, save, menu, hover, view, clock, message, xr: renderer.xr.isPresenting }; }, rig, camera, renderer, keys, start, play, headPos, vrMenu, hands };
