import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMultiLevelProfitability } from './ledger';
import { INITIAL_BUSINESS_STATE } from './seedData';
import { detectVoiceMetricIntent, parseVoiceMetricQuery } from './voiceQueryEngine';

test('detectVoiceMetricIntent recognizes English and Hindi profitability and waste level queries', () => {
  assert.equal(
    detectVoiceMetricIntent('What is our overall profitability right now?'),
    'PROFITABILITY'
  );
  assert.equal(
    detectVoiceMetricIntent('Show me current waste levels and spoilage'),
    'WASTE_LEVELS'
  );
  assert.equal(
    detectVoiceMetricIntent('किस ब्रांच में सबसे ज्यादा माल खराब हुआ?'),
    'WASTE_LEVELS'
  );
  assert.equal(
    detectVoiceMetricIntent('इस महीने असली मुनाफा कितना हुआ?'),
    'PROFITABILITY'
  );
  assert.equal(
    detectVoiceMetricIntent('कल कितना दूध और खोया खरीदना चाहिए?'),
    'RAW_MATERIALS_PURCHASE'
  );
  assert.equal(
    detectVoiceMetricIntent('आज किस मिठाई की बिक्री सबसे ज्यादा हुई?'),
    'SALES_VELOCITY'
  );
  assert.equal(
    detectVoiceMetricIntent('Check Diwali advertising campaign ROI'),
    'CAMPAIGN_ROI'
  );
});

test('parseVoiceMetricQuery grounds profitability card directly in live central ledger math', () => {
  const expected = computeMultiLevelProfitability(INITIAL_BUSINESS_STATE);
  const result = parseVoiceMetricQuery(
    'How is our profitability across branches?',
    INITIAL_BUSINESS_STATE,
    'weekday'
  );

  assert.ok(result);
  assert.equal(result.intent, 'PROFITABILITY');
  assert.equal(result.targetModule, 'profitability');
  assert.ok(result.headlineValue.includes(`${expected.totals.realizedNetMarginPct}%`));
  assert.equal(result.metrics.length, 4);
});

test('parseVoiceMetricQuery grounds waste levels card in live wastage & expiry lots', () => {
  const result = parseVoiceMetricQuery(
    'Tell me our waste levels and expired sweets',
    INITIAL_BUSINESS_STATE,
    'weekday'
  );

  assert.ok(result);
  assert.equal(result.intent, 'WASTE_LEVELS');
  assert.equal(result.targetModule, 'finished-goods');
  assert.ok(result.summary.includes('Rasgulla'));
  assert.ok(result.summary.includes('Branch B'));
});
