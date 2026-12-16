import { trackTasks } from './core/tasks.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createKeepAwakeEngine } from './core/engine.mjs';
import { createMacLidControl } from './core/mac-lid.mjs';
import { createPowerGuard } from './core/power-guard.mjs';
import { createScreenSaverController } from './core/screen-saver.mjs';
import { createJsonFileStore } from './core/store.mjs';

const require = createRequire(import.meta.url);

export function activate({ dataDirectory }) {
  const { powerMonitor, powerSaveBlocker, screen } = require('electron');
  const engine = createKeepAwakeEngine({
    blocker: powerSaveBlocker,
    powerMonitor,
    store: createJsonFileStore(path.join(dataDirectory, 'state.json')),
    powerGuard: createPowerGuard({ powerMonitor, screen }),
    screenSaver: createScreenSaverController({ powerMonitor }),
    lidControl: process.platform === 'darwin' ? createMacLidControl({ powerMonitor }) : undefined,
  });

  const tasks = trackTasks(engine);

  function projectSummary(snapshot) {
    return [{ kind: 'text', text: snapshot.chipLabel }];
  }

  function projectControl(snapshot, context) {
    return { viewData: { ...snapshot, ...tasks.status(context) } };
  }

  function provider(project) {
    return {
      read: context => project(engine.snapshot, context),
      subscribe(context, publish) {
        const stop = engine.subscribe(snapshot => {
          if (!context?.signal?.aborted) publish(project(snapshot, context));
        });
        const detach = tasks.subscribe(() => publish(project(engine.snapshot, context)));
        const off = () => { stop(); detach(); };
        context?.signal?.addEventListener('abort', off, { once: true });
        return () => {
          context?.signal?.removeEventListener('abort', off);
          off();
        };
      },
    };
  }

  return {
    durableExtension: { name: 'studio.keep-awake', hooks: [tasks.hook] },
    dataSources: {
      summary: provider(projectSummary),
      state: {
        ...provider(projectControl),
        async invoke(context, method, params = {}) {
          context?.signal?.throwIfAborted();
          await tasks.invoke(context, method, params);
          return projectControl(engine.snapshot, context).viewData;
        },
      },
    },
    cleanup() {
      tasks.close();
      engine.close();
    },
  };
}
