import assert from 'node:assert/strict';
import test from 'node:test';
import { buildInitialBusinessState } from './seedData';
import { parseBarcodeScan, parseWeighingScaleReading } from './posHardware';

const state = buildInitialBusinessState();

test('parseBarcodeScan resolves exact SKU, SKU*QTY, grams, and piece suffixes', () => {
  const exact = parseBarcodeScan('SW-KK-09', state.products);
  assert.equal(exact.ok, true);
  if (exact.ok) {
    assert.equal(exact.product.sku, 'SW-KK-09');
    assert.equal(exact.saleUnit, 'kg');
    assert.equal(exact.quantity, 0.5);
  }

  const withKg = parseBarcodeScan('SW-KK-09*1.25', state.products);
  assert.equal(withKg.ok, true);
  if (withKg.ok) {
    assert.equal(withKg.saleUnit, 'kg');
    assert.equal(withKg.quantity, 1.25);
  }

  const withGrams = parseBarcodeScan('SW-KK-09*250g', state.products);
  assert.equal(withGrams.ok, true);
  if (withGrams.ok) {
    assert.equal(withGrams.saleUnit, 'kg');
    assert.equal(withGrams.quantity, 0.25);
  }

  const withPcs = parseBarcodeScan('SW-RG-10*6PCS', state.products);
  assert.equal(withPcs.ok, true);
  if (withPcs.ok) {
    assert.equal(withPcs.product.sku, 'SW-RG-10');
    assert.equal(withPcs.saleUnit, 'pcs');
    assert.equal(withPcs.quantity, 6);
  }
});

test('parseBarcodeScan decodes EAN-13 weight-embedded scale barcode (20 + PLU + grams)', () => {
  // 20 + 00001 (product #1 / SKU ending 01) + 00750 (750g) + 5 (check)
  const res = parseBarcodeScan('2000001007505', state.products);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.source, 'EAN13_WEIGHT');
    assert.equal(res.saleUnit, 'kg');
    assert.equal(res.quantity, 0.75);
  }
});

test('parseBarcodeScan returns helpful error on unknown barcode', () => {
  const res = parseBarcodeScan('UNKNOWN-999', state.products);
  assert.equal(res.ok, false);
});

test('parseWeighingScaleReading parses Essae, Sansui, CAS, and gram serial streams', () => {
  const essae = parseWeighingScaleReading('ST,GS,+000.520kg', 1000);
  assert.ok(essae);
  assert.equal(essae.weightKg, 0.52);
  assert.equal(essae.stable, true);
  assert.equal(essae.unit, 'kg');

  const unstable = parseWeighingScaleReading('US,NT,+001.250 kg', 1000);
  assert.ok(unstable);
  assert.equal(unstable.weightKg, 1.25);
  assert.equal(unstable.stable, false);

  const grams = parseWeighingScaleReading('S   450 g', 1000);
  assert.ok(grams);
  assert.equal(grams.weightKg, 0.45);
  assert.equal(grams.stable, true);
  assert.equal(grams.unit, 'g');

  const negDrift = parseWeighingScaleReading('ST,NT,-000.005kg', 1000);
  assert.ok(negDrift);
  assert.equal(negDrift.weightKg, 0);

  assert.equal(parseWeighingScaleReading('READY OK'), null);
});
