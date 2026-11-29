import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WORLD_CONTINENT_POLYGONS,
  fbmPeriodic,
  isPointInPolygon,
  lonLatToEquirectangular,
} from './earthGeometry';

test('lonLatToEquirectangular maps cardinal coordinates accurately', () => {
  const width = 2048;
  const height = 1024;

  const center = lonLatToEquirectangular(0, 0, width, height);
  assert.equal(center.x, 1024);
  assert.equal(center.y, 512);

  const northWest = lonLatToEquirectangular(-180, 90, width, height);
  assert.equal(northWest.x, 0);
  assert.equal(northWest.y, 0);

  const southEast = lonLatToEquirectangular(180, -90, width, height);
  assert.equal(southEast.x, 2048);
  assert.equal(southEast.y, 1024);
});

test('WORLD_CONTINENT_POLYGONS contains recognizable major landmasses including India', () => {
  const eurasia = WORLD_CONTINENT_POLYGONS.find((p) => p.id === 'eurasia');
  const africa = WORLD_CONTINENT_POLYGONS.find((p) => p.id === 'africa');
  const australia = WORLD_CONTINENT_POLYGONS.find((p) => p.id === 'australia');
  const northAmerica = WORLD_CONTINENT_POLYGONS.find((p) => p.id === 'north-america');
  const southAmerica = WORLD_CONTINENT_POLYGONS.find((p) => p.id === 'south-america');

  assert.ok(eurasia && africa && australia && northAmerica && southAmerica);

  // Raipur, Central India (81.63E, 21.25N) is inside Eurasia/India polygon
  assert.equal(isPointInPolygon(81.63, 21.25, eurasia.points), true);
  // Central Indian Ocean (75E, -15S) is NOT inside Eurasia or Africa
  assert.equal(isPointInPolygon(75, -15, eurasia.points), false);
  assert.equal(isPointInPolygon(75, -15, africa.points), false);
  // Central Africa (20E, 5N) is inside Africa
  assert.equal(isPointInPolygon(20, 5, africa.points), true);
  // Central Australia (134E, -25S) is inside Australia
  assert.equal(isPointInPolygon(134, -25, australia.points), true);
  // Brazil (-52W, -10S) is inside South America
  assert.equal(isPointInPolygon(-52, -10, southAmerica.points), true);
});

test('fbmPeriodic is deterministic and seamless across longitude seam u=0 and u=1', () => {
  const a = fbmPeriodic(0, 0.42, 8, 4, 4, 7);
  const b = fbmPeriodic(1, 0.42, 8, 4, 4, 7);
  assert.ok(Math.abs(a - b) < 1e-9, `Expected seamless seam noise, got ${a} vs ${b}`);
  assert.ok(a >= 0 && a <= 1);
});
