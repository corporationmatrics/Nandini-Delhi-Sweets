import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_BUSINESS_STATE } from './seedData';
import {
  buildGreatCircleArcPoints,
  buildSweetShopGlobeNetwork,
  generateFibonacciSpherePoints,
  latLonToVec3,
  vec3Length,
} from './globeNetwork';

test('latLonToVec3 maps coordinates accurately onto sphere radius', () => {
  const radius = 2.4;
  const samples = [
    [0, 0],
    [90, 0],
    [-90, 45],
    [21.25, 81.63],
    [-33.86, 151.2],
  ];

  for (const [lat, lon] of samples) {
    const p = latLonToVec3(lat, lon, radius);
    const len = vec3Length(p);
    assert.ok(
      Math.abs(len - radius) < 1e-6,
      `Expected length ${radius} at (${lat}, ${lon}), got ${len}`
    );
  }

  const northPole = latLonToVec3(90, 0, radius);
  assert.ok(Math.abs(northPole.y - radius) < 1e-6);
  const southPole = latLonToVec3(-90, 0, radius);
  assert.ok(Math.abs(southPole.y + radius) < 1e-6);
});

test('buildGreatCircleArcPoints anchors endpoints on surface and elevates midpoint', () => {
  const radius = 2.2;
  const altitude = 0.45;
  const from = latLonToVec3(18, 12, radius);
  const to = latLonToVec3(34, 54, radius);
  const pts = buildGreatCircleArcPoints(from, to, radius, altitude, 24);

  assert.equal(pts.length, 25);
  assert.ok(Math.abs(vec3Length(pts[0]) - radius) < 1e-5);
  assert.ok(Math.abs(vec3Length(pts[pts.length - 1]) - radius) < 1e-5);

  const mid = pts[Math.floor(pts.length / 2)];
  const midLen = vec3Length(mid);
  assert.ok(
    midLen > radius + altitude * 0.9,
    `Expected midpoint radius > ${radius + altitude * 0.9}, got ${midLen}`
  );
});

test('generateFibonacciSpherePoints produces deterministic evenly-spaced surface points', () => {
  const radius = 2.0;
  const a = generateFibonacciSpherePoints(120, radius);
  const b = generateFibonacciSpherePoints(120, radius);

  assert.equal(a.length, 120);
  assert.deepEqual(a, b);

  for (const p of a) {
    assert.ok(Math.abs(vec3Length(p) - radius) < 1e-6);
  }
});

test('buildSweetShopGlobeNetwork maps live seed state nodes, arcs, and summary metrics', () => {
  const network = buildSweetShopGlobeNetwork(INITIAL_BUSINESS_STATE);

  assert.ok(network.nodes.length >= 8);
  assert.ok(network.arcs.length >= 8);

  const nodeIds = new Set(network.nodes.map((n) => n.id));
  assert.ok(nodeIds.has('HQ-01'));
  assert.ok(nodeIds.has('BR-A'));
  assert.ok(nodeIds.has('BR-B'));

  for (const arc of network.arcs) {
    assert.ok(nodeIds.has(arc.fromId), `Missing arc source ${arc.fromId}`);
    assert.ok(nodeIds.has(arc.toId), `Missing arc target ${arc.toId}`);
    assert.ok(arc.altitude > 0);
  }

  assert.equal(network.summary.branchCount, INITIAL_BUSINESS_STATE.branches.length);
  assert.equal(network.summary.ledgerEventsCount, INITIAL_BUSINESS_STATE.ledger.length);
  assert.ok(network.summary.totalSalesINR > 0);
  assert.ok(network.summary.totalSalesFormatted.includes('₹'));
});
