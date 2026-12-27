// Pure game rules: no rendering, so this file can be tested in Node.
export const CELL = 3;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const mix = (a, b, c = 0) => (Math.imul(a ^ 0x9e3779b9, 2654435761) ^ Math.imul(b + 101, 1597334677) ^ Math.imul(c + 7, 3812015801)) >>> 0;

export const STRATA = [
  { id: 'laundry', name: 'The Night Laundry', blurb: 'Every machine is running. Nobody is waiting.', height: 3.0, fog: 0x18302f, density: 0.05, light: 0xbdf5e6, pulse: 'steam', pulseText: 'STEAM: visibility failing' },
  { id: 'garage', name: 'Orchard Garage', blurb: 'The trees have parked here for years.', height: 3.4, fog: 0x141c14, density: 0.045, light: 0xffc98a, pulse: 'blackout', pulseText: 'BLACKOUT: ceiling lights down' },
  { id: 'library', name: 'The Tidal Library', blurb: 'Low tide. The lower shelves are still wet.', height: 4.6, fog: 0x0e1a30, density: 0.045, light: 0x9fc4ff, pulse: 'flood', pulseText: 'FLOOD: you wade slowly' },
  { id: 'hothouse', name: 'Hothouse Court', blurb: 'An apartment courtyard, indoors, blooming.', height: 3.8, fog: 0x2c1420, density: 0.05, light: 0xff9fc0, pulse: 'spores', pulseText: 'SPORES: stamina draining' },
  { id: 'exchange', name: 'The Quiet Exchange', blurb: 'If it rings, it is ringing about you.', height: 2.8, fog: 0x231a10, density: 0.055, light: 0xffe0a0, pulse: 'ringing', pulseText: 'RINGING: they know where you are' },
];

export const ANOMALIES = {
  usher: { name: 'Tallow Usher', minDepth: 1, speed: 2.3, damage: 22, value: 30, habit: 'Walks toward lamplight it can see.', rule: 'Snare holds only while your lamp is OFF.' },
  murmur: { name: 'Murmur', minDepth: 2, speed: 3.3, damage: 18, value: 40, habit: 'Blind. Rushes to any footstep it hears.', rule: 'Snare holds only while you STAND STILL.' },
  lodger: { name: 'The Lodger', minDepth: 3, speed: 2.0, damage: 30, value: 50, habit: 'Follows the exact path you walked.', rule: 'Snare holds only within 4 METRES.' },
  understudy: { name: 'The Understudy', minDepth: 4, speed: 3.9, damage: 26, value: 60, habit: 'Poses as an echo until you come close.', rule: 'Snare holds only while your lamp is ON.' },
};

export function snareHolds(kind, { lamp, speed, dist }) {
  switch (kind) {
    case 'usher': return !lamp;
    case 'murmur': return speed < 0.4;
    case 'lodger': return dist <= 4;
    case 'understudy': return lamp;
  }
  return false;
}

export const MUTATORS = {
  restless: 'Restless: anomalies move faster',
  dim: 'Dim: few lights work',
  winding: 'Winding: fewer shortcuts',
  crowded: 'Crowded: more anomalies',
};

export function describeStratum(depth, seed, attempt = 0) {
  const r = rng(mix(seed, depth, attempt));
  const theme = depth <= STRATA.length ? STRATA[depth - 1] : STRATA[Math.floor(r() * STRATA.length)];
  const mutators = [];
  const pool = Object.keys(MUTATORS);
  const count = depth < 6 ? 0 : Math.min(3, 1 + Math.floor((depth - 6) / 8));
  while (mutators.length < count) mutators.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  const size = Math.min(61, 17 + 2 * Math.floor(depth * 0.8));
  const anomalies = Math.min(16, 1 + Math.floor(depth * 0.6) + (mutators.includes('crowded') ? 3 : 0));
  const score = depth + mutators.length * 2;
  const difficulty = score < 3 ? 'Calm' : score < 6 ? 'Uneasy' : score < 12 ? 'Hostile' : score < 25 ? 'Severe' : 'Unsurvivable';
  return { depth, seed: mix(seed, depth, attempt), theme, mutators, size, anomalies, echoes: Math.min(8, 3 + Math.floor(depth / 3)), difficulty };
}

export class Level {
  constructor(desc) {
    this.desc = desc;
    const n = (this.n = desc.size);
    const r = (this.rand = rng(desc.seed));
    const g = (this.grid = new Uint8Array(n * n).fill(1)); // 1 = wall
    const at = (x, z) => z * n + x;
    // Spanning maze first: this guarantees that every open cell is reachable.
    const stack = [[1, 1]];
    g[at(1, 1)] = 0;
    while (stack.length) {
      const [x, z] = stack[stack.length - 1];
      const opts = [[2, 0], [-2, 0], [0, 2], [0, -2]].filter(([dx, dz]) => {
        const a = x + dx, b = z + dz;
        return a > 0 && b > 0 && a < n - 1 && b < n - 1 && g[at(a, b)];
      });
      if (!opts.length) { stack.pop(); continue; }
      const [dx, dz] = opts[Math.floor(r() * opts.length)];
      g[at(x + dx / 2, z + dz / 2)] = 0;
      g[at(x + dx, z + dz)] = 0;
      stack.push([x + dx, z + dz]);
    }
    // Rooms of odd size on odd corners always overlap maze cells.
    for (let i = 0; i < Math.floor((n * n) / 70); i++) {
      const w = 3 + 2 * Math.floor(r() * 2), h = 3 + 2 * Math.floor(r() * 2);
      const x = 1 + 2 * Math.floor(r() * ((n - w - 1) / 2)), z = 1 + 2 * Math.floor(r() * ((n - h - 1) / 2));
      for (let b = z; b < z + h; b++) for (let a = x; a < x + w; a++) g[at(a, b)] = 0;
    }
    const loops = desc.mutators.includes('winding') ? 0.03 : 0.14;
    for (let z = 1; z < n - 1; z++) for (let x = 1; x < n - 1; x++) {
      if ((x + z) % 2 === 1 && g[at(x, z)] && r() < loops) g[at(x, z)] = 0;
    }
    this.spawn = [1, 1];
    const field = this.field(1, 1);
    this.floor = [];
    for (let i = 0; i < g.length; i++) if (!g[i]) this.floor.push([i % n, Math.floor(i / n)]);
    this.exit = this.floor.reduce((a, b) => (field[at(...b)] > field[at(...a)] ? b : a));
    const taken = new Set([at(...this.exit), at(1, 1)]);
    const pick = (min) => {
      for (let t = 0; t < 500; t++) {
        const c = this.floor[Math.floor(r() * this.floor.length)];
        if (field[at(...c)] >= min && !taken.has(at(...c))) { taken.add(at(...c)); return c; }
      }
      return this.floor.find((c) => !taken.has(at(...c)));
    };
    this.echoes = Array.from({ length: desc.echoes }, () => pick(6));
    const kinds = Object.keys(ANOMALIES).filter((k) => ANOMALIES[k].minDepth <= desc.depth);
    this.spawns = Array.from({ length: desc.anomalies }, (_, i) => ({
      // The newest kind always appears, so each early depth introduces something.
      kind: i === 0 ? kinds[Math.min(kinds.length, desc.depth) - 1] : kinds[Math.floor(r() * kinds.length)],
      cell: pick(9),
    }));
  }
  wall(x, z) { return x < 0 || z < 0 || x >= this.n || z >= this.n || this.grid[z * this.n + x] === 1; }
  // Walking distance from every cell to (tx, tz); -1 means unreachable.
  field(tx, tz) {
    const n = this.n, d = new Int16Array(n * n).fill(-1);
    if (this.wall(tx, tz)) return d;
    const q = [tz * n + tx];
    d[q[0]] = 0;
    for (let i = 0; i < q.length; i++) {
      const c = q[i];
      for (const o of [c + 1, c - 1, c + n, c - n]) if (!this.grid[o] && d[o] < 0) { d[o] = d[c] + 1; q.push(o); }
    }
    return d;
  }
  center(c) { return { x: (c[0] + 0.5) * CELL, z: (c[1] + 0.5) * CELL }; }
  cell(p) { return [Math.floor(p.x / CELL), Math.floor(p.z / CELL)]; }
  sees(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z, steps = Math.ceil(Math.hypot(dx, dz) / 0.25);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.wall(Math.floor((a.x + dx * t) / CELL), Math.floor((a.z + dz * t) / CELL))) return false;
    }
    return true;
  }
  // Push a circle out of walls. Mutates and returns p.
  collide(p, radius) {
    const [cx, cz] = this.cell(p);
    for (let z = cz - 1; z <= cz + 1; z++) for (let x = cx - 1; x <= cx + 1; x++) {
      if (!this.wall(x, z)) continue;
      const nx = Math.max(x * CELL, Math.min(p.x, (x + 1) * CELL));
      const nz = Math.max(z * CELL, Math.min(p.z, (z + 1) * CELL));
      const dx = p.x - nx, dz = p.z - nz, d = Math.hypot(dx, dz);
      if (d > 0 && d < radius) { p.x = nx + (dx / d) * radius; p.z = nz + (dz / d) * radius; }
    }
    return p;
  }
}

export const UPGRADES = {
  snare: { name: 'Stronger snare' },
  lungs: { name: 'Deeper lungs' },
  plating: { name: 'Coat plating' },
};
export const upgradeCost = (level) => Math.round(60 * Math.pow(level + 1, 1.5));
export const newSave = () => ({ version: 1, seed: Math.floor(Math.random() * 2 ** 31), depth: 1, deepest: 1, attempt: 0, research: 0, wardenRank: 1, anomalyRank: 1, upgrades: { snare: 0, lungs: 0, plating: 0 }, log: {} });
