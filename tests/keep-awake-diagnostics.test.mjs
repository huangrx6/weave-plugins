import assert from 'node:assert/strict';
import test from 'node:test';
import { createDiagnostics, parseAssertions } from '../packages/keep-awake/extension/core/diagnostics.mjs';

const clear = 'PreventSystemSleep 0\nPreventUserIdleSystemSleep 0\nPreventUserIdleDisplaySleep 0';
const sample = clear + `
   pid 12(Media Player): [0xa0] 00:01:05 PreventUserIdleDisplaySleep named: "private window title"
   pid 12(Media Player): [0xa1] 00:01:05 NoIdleSleepAssertion named: "private document"
   pid 32(process): [0x01] 02:13:48 UserIsActive named: "unrelated"
`;
const off = { mode: 'off', active: false };

test('diagnostics distinguish display assertions, idle prevention and unsupported platforms', async () => {
  assert.deepEqual(parseAssertions(sample).owners, [{ name: 'Media Player', system: true, display: true }]);
  for (const [read, verdict] of [
    [async () => clear, 'no-system-assertion'],
    [async () => clear.replace('PreventSystemSleep 0', 'PreventSystemSleep 1'), 'blocked'],
    [async () => 'unrecognized', 'unknown'],
    [async () => { throw new Error('timeout'); }, 'unknown'],
  ]) {
    assert.equal((await createDiagnostics(() => off, { platform: 'darwin', read }).report()).verdict, verdict);
  }
  for (const phase of ['failed', 'restoreFailed', 'stopping']) {
    const status = await createDiagnostics(() => ({ ...off, lid: { phase } }), { platform: 'darwin', read: async () => clear }).report();
    assert.equal(status.verdict, 'unknown');
  }
  let called = false;
  const diag = state => createDiagnostics(() => state, { platform: 'win32', read: () => { called = true; } }).report();
  assert.equal((await diag(off)).verdict, 'unknown');
  assert.equal((await diag({ ...off, lid: { phase: 'external' } })).verdict, 'blocked');
  assert.match((await diag({ ...off, paused: true })).plugin, /暂停/);
  assert.equal(called, false);
});

test('concurrent UI and read-only AI checks share one query, only UI gets process names', async () => {
  let reads = 0;
  const { report, tool } = createDiagnostics(() => Object.freeze(off), {
    platform: 'darwin', read: async () => { reads++; return sample; },
  });
  const [ui, ai] = await Promise.all([report(), tool.execute({ method: 'startIndefinite' })]);
  assert.equal(reads, 1);
  assert.equal(ui.verdict, 'blocked');
  assert.doesNotMatch(JSON.stringify(ui), /private|0xa0/);
  assert.doesNotMatch(JSON.stringify(ai), /Player|private|owners/);
  assert.equal(JSON.parse(ai.output[0].text).processCount, 1);
  assert.deepEqual(tool.parameters, { type: 'object', properties: {}, additionalProperties: false });
});
