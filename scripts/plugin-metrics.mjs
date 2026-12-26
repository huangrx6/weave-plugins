import { homedir } from 'node:os';
import { join } from 'node:path';
import { manageCounters } from '../src/shared/local-metrics.mjs';

const [name, action = 'status', dir] = process.argv.slice(2);
if (!['task-board', 'notes-library', 'asset-library', 'keep-awake', 'excalidraw'].includes(name)) {
  throw new Error('用法：npm run metrics -- <插件名> [status|enable|disable|clear] [插件数据目录]');
}
const id = 'studio.' + name;
const directory = dir ?? join(homedir(), '.weave', 'data', 'plugin-data', id, id);
console.log(JSON.stringify(manageCounters(directory, action), null, 2));
if (action === 'enable') console.log('重新加载该插件后开始计数。');
