import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
async function readAssertions() {
  const { stdout } = await run('/usr/bin/pmset', ['-g', 'assertions'], { timeout: 2000, maxBuffer: 256 * 1024 });
  return stdout;
}

const system = new Set(['PreventSystemSleep', 'PreventUserIdleSystemSleep', 'NoIdleSleepAssertion']);
const display = new Set(['PreventUserIdleDisplaySleep', 'InternalPreventDisplaySleep', 'NoDisplaySleepAssertion']);

export function parseAssertions(text) {
  let systemBlocked = false;
  let displayBlocked = false;
  let hasSystemStatus = false;
  let hasIdleStatus = false;
  const owners = new Map();
  for (const line of text.split(/\r?\n/)) {
    const flag = /^\s*(\w+)\s+(\d+)\s*$/.exec(line);
    if (flag) {
      hasSystemStatus ||= flag[1] === 'PreventSystemSleep';
      hasIdleStatus ||= flag[1] === 'PreventUserIdleSystemSleep';
      if (Number(flag[2]) > 0) {
        systemBlocked ||= system.has(flag[1]);
        displayBlocked ||= display.has(flag[1]);
      }
      continue;
    }
    // Ignore assertion names, reasons and command lines. They can contain private document titles.
    const owner = /^\s*pid\s+\d+\((.{1,160})\):\s+\[\S+\]\s+\S+\s+(\w+)\b/.exec(line);
    if (!owner) continue;
    const [, name, kind] = owner;
    if (!system.has(kind) && !display.has(kind)) continue;
    const entry = owners.get(name) || { name, system: false, display: false };
    entry.system ||= system.has(kind);
    entry.display ||= display.has(kind);
    owners.set(name, entry);
    systemBlocked ||= entry.system;
    displayBlocked ||= entry.display;
  }
  if (!hasSystemStatus || !hasIdleStatus) throw new Error('系统未返回完整的休眠状态');
  return { systemBlocked, displayBlocked, owners: [...owners.values()] };
}

export function createDiagnostics(snapshot, { platform = process.platform, read = readAssertions } = {}) {
  let pending;
  async function inspect() {
    let assertions;
    if (platform === 'darwin') {
      try { assertions = parseAssertions(await read()); }
      catch { /* Keep the plugin state available even if the OS query fails. */ }
    }
    const current = snapshot();
    const lid = current.lid?.phase;
    const uncertain = Boolean(current.error) || ['stopping', 'failed', 'restoreFailed', 'authorizing'].includes(lid);
    const blocked = current.active || ['active', 'external'].includes(lid) || assertions?.systemBlocked;
    const verdict = blocked ? 'blocked' : uncertain || !assertions ? 'unknown' : 'no-system-assertion';
    const plugin = current.error || (current.active && current.mode === 'automatic' ? 'AI 任务正在运行，Weave 正保持系统唤醒'
      : current.paused ? '拔电后已暂停，接通电源可恢复'
      : current.active ? (current.options.allowDisplaySleep ? 'Weave 正保持系统唤醒，允许屏幕熄灭' : 'Weave 正保持系统唤醒和屏幕常亮')
      : 'Weave 未请求保持唤醒');
    const summary = verdict === 'blocked' ? '当前有阻止系统休眠的请求'
      : verdict === 'unknown' ? '暂时无法确认系统能否自动休眠'
      : assertions.displayBlocked ? '仍有保持屏幕常亮的请求' : '未发现阻止自动休眠的请求';
    const scope = assertions ? '系统请求仅反映检查时的状态，实际休眠还取决于系统设置。'
      : platform === 'darwin' ? '未能读取系统请求，可稍后刷新。' : '此平台仅显示 Weave 的状态。';
    return {
      checkedAt: Date.now(), verdict, summary, plugin, scope,
      mode: current.mode, endsAt: current.endsAt, lastAutoReason: current.lastAutoReason,
      lid: lid ?? null, systemBlocked: assertions?.systemBlocked ?? null,
      displayBlocked: assertions?.displayBlocked ?? null, owners: assertions?.owners ?? [],
    };
  }
  function report() {
    pending ??= inspect().finally(() => { pending = undefined; });
    return pending;
  }
  const tool = {
    name: 'keep_awake_status',
    description: '只读检查当前全局防休眠状态及系统休眠请求。仅返回汇总，不列出进程。未发现请求时也不能保证系统一定会休眠。',
    replay: 'safe',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    async execute() {
      const { owners, ...summary } = await report();
      return { output: [{ type: 'text', text: JSON.stringify({ ...summary, processCount: summary.systemBlocked === null ? null : owners.length }) }] };
    },
  };
  return { report, tool };
}
