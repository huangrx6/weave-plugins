import assert from 'node:assert/strict';
import { createGenerationHook } from '../../packages/keep-awake/extension/core/generation.mjs';
import { createDiagnostics } from '../../packages/keep-awake/extension/core/diagnostics.mjs';
import { createKeepAwakeEngine } from '../../packages/keep-awake/extension/core/engine.mjs';
import { createBlocker, createManualTimers, createPowerMonitor } from '../helpers/keep-awake-fakes.mjs';
import { withPanel } from './plugin-host.mjs';

const blocker = createBlocker();
const timers = createManualTimers();
const engine = createKeepAwakeEngine({ blocker, powerMonitor: createPowerMonitor(), ...timers });
const generation = createGenerationHook(engine, timers);
const diagnostics = createDiagnostics(() => engine.snapshot, {
  platform: 'darwin',
  read: async () => 'PreventUserIdleSystemSleep 1\nPreventSystemSleep 0\npid 42(Player): [0x4] 00:00:05 PreventUserIdleSystemSleep named: "private"',
});
const state = {
  read: () => ({ viewData: engine.snapshot }),
  invoke: (_, method, args) => method === 'diagnose' ? diagnostics.report() : engine.invoke(method, args),
};
await withPanel('keep-awake', 'state', () => ({ dataSources: { state }, cleanup() { generation.close(); engine.close(); } }), async host => {
  await host.start();
  const toggle = host.panel.locator('#btn-primary-toggle');
  await toggle.click();
  await host.panel.getByText('防休眠已开启', { exact: true }).waitFor();
  const diagnose = host.panel.locator('#diagnose');
  await diagnose.click();
  await host.panel.getByText('Player', { exact: true }).waitFor();
  assert.match(await host.panel.locator('#diagnosis-info').innerText(), /保持系统唤醒/);
  assert.equal(blocker.locks.size, 1);
  await host.panel.locator('#diagnosis-refresh').click();
  await host.panel.locator('#diagnosis-refresh').press('Escape');
  assert.equal(await host.panel.locator('#diagnosis').isVisible(), false);
  const stop = blocker.stop;
  blocker.stop = () => { throw new Error('busy'); };
  await toggle.click();
  await host.panel.getByText('等待释放', { exact: true }).waitFor();
  assert.equal(await toggle.innerText(), '关闭');
  blocker.stop = stop;
  await host.panel.locator('#retry').click();
  await host.panel.getByText('防休眠已关闭', { exact: true }).waitFor();
  assert.equal(blocker.locks.size, 0);
  await host.panel.locator('#guard-toggle').click();
  const auto = host.panel.locator('#opt-ai');
  assert.equal(await auto.isChecked(), false);
  await auto.check();
  await host.panel.locator('#opt-ai:enabled:checked').waitFor();
  generation.hook.handlers.beforeRequest({}, { taskId: 1 });
  await host.refresh();
  await host.panel.getByText('AI 任务中', { exact: true }).waitFor();
  assert.equal(blocker.locks.size, 1);
  await auto.uncheck();
  await host.panel.getByText('防休眠已关闭', { exact: true }).waitFor();
  assert.equal(blocker.locks.size, 0);
  assert.equal(timers.pending, 0);
});
