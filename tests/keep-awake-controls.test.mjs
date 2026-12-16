import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeTimer } from '../packages/keep-awake/extension/ui/time.js';

test('duration accepts 1 minute through 24 hours and rejects incomplete fields', () => {
  for (const [h, m] of [['0', '1'], ['23', '59'], ['24', '00']]) {
    assert.deepEqual(describeTimer(h, m, false), { valid: true, message: '' });
  }
  for (const [h, m] of [['0', '0'], ['24', '01'], ['1', '60'], ['', '1'], ['2', ''], ['-1', '9'], ['1', '3a']]) {
    assert.equal(describeTimer(h, m, false).valid, false);
  }
});

test('end time labels show the next occurrence including midnight and the current minute', () => {
  const now = new Date(2026, 11, 17, 9, 5, 0);
  const at = (h, m) => describeTimer(h, m, true, now);
  assert.equal(at('9', '6').message, '今天 09:06 结束');
  assert.equal(at('9', '5').message, '明天 09:05 结束');
  assert.equal(at('0', '0').message, '明天 00:00 结束');
  assert.equal(at('23', '59').valid, true);
  assert.equal(at('24', '00').valid, false);
  assert.equal(at('0', '60').valid, false);
});
