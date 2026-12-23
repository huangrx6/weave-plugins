import { withLocalMetrics } from './local-metrics.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createGenerationHook } from './core/generation.mjs';
import { createDiagnostics } from './core/diagnostics.mjs';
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

  const generation = createGenerationHook(engine);
  const diagnostics = createDiagnostics(() => engine.snapshot);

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

  return withLocalMetrics(dataDirectory, {
    durableExtension: { name: 'studio.keep-awake', tools: [diagnostics.tool], hooks: [generation.hook] },
    dataSources: {
      summary: provider(snapshot => [{ kind: 'text', text: snapshot.chipLabel }]),
      state: {
        ...provider(snapshot => ({ viewData: snapshot })),
        invoke(context, method, params) {
          context?.signal?.throwIfAborted();
          if (method === 'diagnose') return diagnostics.report();
          return engine.invoke(method, params);
        },
      },
    },
    cleanup() { generation.close(); engine.close(); },
  });
}
