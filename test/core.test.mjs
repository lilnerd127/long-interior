import test from 'node:test';
import assert from 'node:assert/strict';
import { Level, describeStratum, snareHolds, upgradeCost, CELL, ANOMALIES } from '../src/core.js';

test('every goal and anomaly is reachable across 400 strata', () => {
  for (let depth = 1; depth <= 80; depth++) for (let seed = 0; seed < 5; seed++) {
    const l = new Level(describeStratum(depth, seed));
    const f = l.field(...l.spawn);
    for (const c of [l.exit, ...l.echoes, ...l.spawns.map((s) => s.cell)]) assert.ok(f[c[1] * l.n + c[0]] > 0, `depth ${depth} seed ${seed}`);
    assert.ok(l.floor.every((c) => f[c[1] * l.n + c[0]] >= 0));
    const keys = [l.exit, ...l.echoes].map(String);
    assert.equal(new Set(keys).size, keys.length);
  }
});
test('the same seed gives the same place, a new attempt does not', () => {
  const a = new Level(describeStratum(7, 42)), b = new Level(describeStratum(7, 42)), c = new Level(describeStratum(7, 42, 1));
  assert.deepEqual(a.grid, b.grid);
  assert.notDeepEqual(a.grid, c.grid);
});
test('strata grow and stay bounded', () => {
  assert.ok(describeStratum(20, 1).size > describeStratum(1, 1).size);
  assert.ok(describeStratum(5000, 1).size <= 61);
  assert.ok(describeStratum(5000, 1).anomalies <= 16);
});
test('first four depths each introduce their anomaly', () => {
  Object.keys(ANOMALIES).forEach((k, i) => assert.equal(new Level(describeStratum(i + 1, 9)).spawns[0].kind, k));
});
test('snare rules differ', () => {
  const c = { lamp: true, speed: 2, dist: 6 };
  assert.deepEqual(Object.keys(ANOMALIES).map((k) => snareHolds(k, c)), [false, false, false, true]);
  assert.deepEqual(Object.keys(ANOMALIES).map((k) => snareHolds(k, { lamp: false, speed: 0, dist: 3 })), [true, true, true, false]);
});
test('walls block sight and bodies', () => {
  const l = new Level(describeStratum(1, 3));
  assert.equal(l.sees(l.center([1, 1]), { x: -5, z: CELL * 1.5 }), false);
  assert.ok(l.collide({ x: CELL + 0.05, z: CELL * 1.5 }, 0.3).x >= CELL + 0.299);
});
test('upgrades keep getting dearer', () => assert.ok(upgradeCost(5) > upgradeCost(4)));
