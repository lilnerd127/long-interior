// Builds everything you can see. All shapes and textures are generated here.
import * as THREE from 'three';
import { CELL, rng } from './core.js';

const LOOK = {
  laundry: { wall: '#3f7f78', line: '#2b5752', floor: '#a9b7ac', ceil: '#54706b', prop: 0xd9e2dd },
  garage: { wall: '#77756b', line: '#d08c3a', floor: '#4a4b45', ceil: '#3d3f3a', prop: 0x5a4028 },
  library: { wall: '#33425f', line: '#7a5a3a', floor: '#24405a', ceil: '#1c2740', prop: 0x8a6238 },
  hothouse: { wall: '#8c4a55', line: '#5f2f3a', floor: '#6b5a4a', ceil: '#4a2a35', prop: 0x3f7a45 },
  exchange: { wall: '#6d5433', line: '#3a2b18', floor: '#51332b', ceil: '#3f3222', prop: 0xc9a35a },
};

function texture(id, part, rand) {
  const L = LOOK[id], c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = L[part]; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = g.fillStyle = L.line;
  if (part === 'wall') {
    if (id === 'laundry') { g.lineWidth = 3; for (let i = 0; i <= 256; i += 32) { g.strokeRect(i, -5, 0.1, 270); g.strokeRect(-5, i, 270, 0.1); } }
    if (id === 'garage') { g.fillRect(0, 150, 256, 26); g.globalAlpha = 0.25; g.fillRect(126, 0, 3, 256); }
    if (id === 'library') for (let y = 0; y < 256; y += 51) {
      for (let x = 0; x < 256;) { const w = 7 + rand() * 12, h = 28 + rand() * 14; g.fillStyle = `hsl(${rand() * 360},28%,${22 + rand() * 20}%)`; g.fillRect(x, y + 44 - h, w - 1, h); x += w; }
      g.fillStyle = L.line; g.fillRect(0, y + 44, 256, 7);
    }
    if (id === 'hothouse') for (let y = 0; y < 256; y += 32) for (let x = -64; x < 256; x += 64) g.strokeRect(x + (y % 64 ? 32 : 0), y, 64, 32);
    if (id === 'exchange') { g.fillRect(0, 20, 256, 150); for (let y = 34; y < 165; y += 16) for (let x = 10; x < 256; x += 16) { g.fillStyle = rand() < 0.12 ? '#ffb648' : '#a98a55'; g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill(); } }
  } else if (part === 'floor') {
    g.globalAlpha = 0.35; g.lineWidth = 2; g.strokeRect(0, 0, 256, 256); g.strokeRect(0, 128, 256, 0.1); g.strokeRect(128, 0, 0.1, 256);
  }
  for (let i = 0; i < 1400; i++) { g.globalAlpha = rand() * 0.13; g.fillStyle = rand() < 0.6 ? '#000' : '#fff'; const s = 1 + rand() * 5; g.fillRect(rand() * 256, rand() * 256, s, s); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const mat = (color, emissive = 0, intensity = 1) => new THREE.MeshLambertMaterial({ color, emissive, emissiveIntensity: intensity });

export function buildLevel(level) {
  const { theme, mutators } = level.desc, n = level.n, H = theme.height, rand = rng(level.desc.seed ^ 0x55aa);
  const group = new THREE.Group(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const near = (x, z) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !level.wall(x + a, z + b));
  const walls = [];
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) if (level.wall(x, z) && near(x, z)) walls.push([x, z]);
  const wallMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL, H, CELL), new THREE.MeshLambertMaterial({ map: texture(theme.id, 'wall', rand) }), walls.length);
  walls.forEach((c, i) => { const p = level.center(c); wallMesh.setMatrixAt(i, m.makeTranslation(p.x, H / 2, p.z)); });
  group.add(wallMesh);
  for (const part of ['floor', 'ceil']) {
    const map = texture(theme.id, part, rand); map.repeat.set(n, n);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(n * CELL, n * CELL), new THREE.MeshLambertMaterial({ map }));
    plane.rotation.x = part === 'floor' ? -Math.PI / 2 : Math.PI / 2;
    plane.position.set(n * CELL / 2, part === 'floor' ? 0 : H, n * CELL / 2);
    group.add(plane);
  }
  // Ceiling lights
  const chance = mutators.includes('dim') ? 0.06 : 0.2;
  const lights = level.floor.filter((c) => rand() < chance || (c[0] === 1 && c[1] === 1)).map((c) => level.center(c));
  const lampMat = new THREE.MeshBasicMaterial({ color: theme.light });
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(1.3, 0.06, 0.35), lampMat, lights.length);
  lights.forEach((p, i) => lamps.setMatrixAt(i, m.makeTranslation(p.x, H - 0.05, p.z)));
  group.add(lamps);
  // Wall and corner props: decoration only, kept shallow so they never block the path.
  const spots = [];
  for (const c of level.floor) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (level.wall(c[0] + dx, c[1] + dz) && rand() < 0.22) spots.push({ c, dx, dz });
  const geo = {
    laundry: () => new THREE.CylinderGeometry(0.55, 0.55, 0.24, 20).rotateX(Math.PI / 2),
    garage: () => new THREE.CylinderGeometry(0.13, 0.26, H, 8),
    library: () => new THREE.BoxGeometry(1.8, 0.12, 0.3),
    hothouse: () => new THREE.ConeGeometry(0.32, 1.5, 7),
    exchange: () => new THREE.BoxGeometry(0.42, 0.55, 0.22),
  }[theme.id]();
  const y = { laundry: 1.0, garage: H / 2, library: 0.5, hothouse: 0.75, exchange: 1.35 }[theme.id];
  const props = new THREE.InstancedMesh(geo, mat(LOOK[theme.id].prop), spots.length);
  spots.forEach((s, i) => {
    const p = level.center(s.c), off = CELL / 2 - 0.14;
    q.setFromAxisAngle(up, s.dx ? Math.PI / 2 : 0);
    props.setMatrixAt(i, m.compose(new THREE.Vector3(p.x + s.dx * off, y, p.z + s.dz * off), q, one));
  });
  group.add(props);
  // Lift
  const exit = level.center(level.exit), lift = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.07, 8, 32), mat(0x222222, 0x8a2f1c));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.08;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, H, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0x8a2f1c, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.y = H / 2;
  lift.add(ring, beam); lift.position.set(exit.x, 0, exit.z); group.add(lift);
  return { group, lights, lampMat, lift, setLift(open) { const c = open ? 0x7de0a8 : 0x8a2f1c; ring.material.emissive.set(c); beam.material.color.set(c); } };
}

export function makeEcho() {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.2), new THREE.MeshBasicMaterial({ color: 0xffdf9a }));
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.02, 6, 28), new THREE.MeshBasicMaterial({ color: 0xf2a94a }));
  core.position.y = halo.position.y = 1.15;
  g.add(core, halo); g.userData.spin = [core, halo];
  return g;
}

const add = (g, geo, material, x, y, z) => { const o = new THREE.Mesh(geo, material); o.position.set(x, y, z); g.add(o); return o; };

export function makeAnomaly(kind) {
  const g = new THREE.Group();
  if (kind === 'usher') { // a melted candle taller than a person, with an unlit hoop for a head
    const wax = mat(0xd8c7a0, 0x2a1c08);
    add(g, new THREE.CylinderGeometry(0.16, 0.5, 1.5, 12), wax, 0, 0.75, 0);
    add(g, new THREE.CylinderGeometry(0.1, 0.2, 0.7, 10), wax, 0.04, 1.75, 0);
    for (let i = 0; i < 7; i++) add(g, new THREE.ConeGeometry(0.06, 0.5 + (i % 3) * 0.25, 6), wax, Math.cos(i * 0.9) * 0.27, 0.9, Math.sin(i * 0.9) * 0.27).rotation.x = Math.PI;
    add(g, new THREE.TorusGeometry(0.24, 0.05, 8, 24), wax, 0, 2.3, 0);
    g.userData.spin = [add(g, new THREE.ConeGeometry(0.07, 0.24, 8), new THREE.MeshBasicMaterial({ color: 0xff8a2a }), 0, 2.3, 0)];
  } else if (kind === 'murmur') { // a floating knot of brass listening horns
    const brass = mat(0xb5853a, 0x1c1002), knot = new THREE.Group();
    add(knot, new THREE.SphereGeometry(0.25, 14, 10), mat(0x15110d), 0, 0, 0);
    for (let i = 0; i < 11; i++) {
      const t = Math.acos(1 - (2 * (i + 0.5)) / 11), p = i * 2.4, d = new THREE.Vector3(Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p));
      const horn = add(knot, new THREE.ConeGeometry(0.17, 0.5, 12, 1, true), brass, d.x * 0.45, d.y * 0.45, d.z * 0.45);
      horn.material.side = THREE.DoubleSide; horn.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d);
    }
    knot.position.y = 1.4; g.add(knot); g.userData.spin = [knot];
  } else if (kind === 'lodger') { // stacked luggage on far too many thin legs
    [[0.9, 0.42, 0x4d3021], [0.7, 0.36, 0x31473f], [0.5, 0.3, 0x5c2b2b]].forEach(([w, h, c], i) => {
      const y = 0.95 + i * 0.4;
      add(g, new THREE.BoxGeometry(w, h, 0.42), mat(c, 0x080404), i * 0.05, y, 0).rotation.y = i * 0.35;
      add(g, new THREE.BoxGeometry(0.08, 0.05, 0.46), mat(0xc9a35a, 0x332200), i * 0.05, y, 0).rotation.y = i * 0.35;
    });
    for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; add(g, new THREE.CylinderGeometry(0.02, 0.015, 0.85, 5), mat(0x17120f), Math.cos(a) * 0.42, 0.42, Math.sin(a) * 0.3).rotation.z = Math.cos(a) * 0.35; }
  } else if (kind === 'understudy') { // an echo that has unfolded
    const ink = mat(0x1a1622, 0x120a1c), spin = [];
    for (let i = 0; i < 5; i++) { const o = add(g, new THREE.TorusGeometry(0.3 + i * 0.12, 0.045, 6, 26), ink, 0, 1.15 + (i - 2) * 0.12, 0); o.rotation.set(i, i * 1.7, 0); spin.push(o); }
    spin.push(add(g, new THREE.OctahedronGeometry(0.2), new THREE.MeshBasicMaterial({ color: 0xb35cff }), 0, 1.15, 0));
    g.userData.spin = spin;
    const disguise = makeEcho(); g.userData.disguise = disguise;
  } else { // Bureau guard: long coat, lantern for a chest
    const coat = mat(0x4a5b63, 0x080b0d);
    add(g, new THREE.CylinderGeometry(0.2, 0.36, 1.25, 10), coat, 0, 0.75, 0);
    add(g, new THREE.SphereGeometry(0.17, 14, 10), mat(0xc49a78), 0, 1.56, 0);
    add(g, new THREE.CylinderGeometry(0.3, 0.3, 0.05, 16), coat, 0, 1.68, 0);
    g.userData.lantern = add(g, new THREE.BoxGeometry(0.2, 0.24, 0.12), new THREE.MeshBasicMaterial({ color: 0xffdf9a }), 0, 1.15, 0.27);
    const cone = add(g, new THREE.ConeGeometry(3.2, 7, 18, 1, true).translate(0, -3.5, 0).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false }), 0, 1.15, 0.3);
    g.userData.cone = cone;
  }
  return g;
}

export function dispose(root) {
  root.traverse((o) => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } o.dispose?.(); });
  root.removeFromParent();
}
