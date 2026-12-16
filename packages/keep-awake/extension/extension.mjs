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

  function provider(project) {
    return {
      read: () => project(engine.snapshot),
      subscribe({ signal } = {}, publish) {
        if (signal?.aborted) return () => {};
        const stop = engine.subscribe(snapshot => publish(project(snapshot)));
        signal?.addEventListener('abort', stop, { once: true });
        return () => {
          signal?.removeEventListener('abort', stop);
          stop();
        };
      },
    };
  }

  return {
    dataSources: {
      summary: provider(snapshot => [{ kind: 'text', text: snapshot.chipLabel }]),
      state: {
        ...provider(snapshot => ({ viewData: snapshot })),
        invoke(context, method, params) {
          context?.signal?.throwIfAborted();
          return engine.invoke(method, params);
        },
      },
    },
    cleanup: () => engine.close(),
  };
}
