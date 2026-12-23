// Only hold opaque task IDs in memory. Neither the conversation nor the request
// body is needed. Retries for the same generation must not undo a manual stop.
export function createGenerationHook(engine, { setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const active = new Map();
  const holders = new Set();
  // A long-running tool can issue another request after the watchdog fires.
  // Bound this history too, since a lost worker may never send afterRun.
  const expired = new Set();
  let closed = false;
  const unsubscribe = engine.subscribe(snapshot => {
    // Manual controls and power guards take priority. Keep the IDs for deduplication
    // but never let a superseded task extend a subsequent automatic wake period.
    if (snapshot.mode !== 'automatic') holders.clear();
    if (!snapshot.options.wakeForAI) {
      for (const detach of active.values()) detach();
      active.clear();
      expired.clear();
    }
  });
  function finish(id) {
    expired.delete(id);
    const detach = active.get(id);
    if (!detach) return;
    active.delete(id);
    detach();
    if (holders.delete(id) && !closed && !holders.size) engine.endAutomatic();
  }
  const hook = {
    task: 'pi.generation',
    handlers: {
      beforeRequest(_, api, context) {
        if (closed || !engine.snapshot.options.wakeForAI) return;
        const id = api?.taskId;
        const signal = context?.abortSignal;
        if (id == null || signal?.aborted || active.has(id) || expired.has(id)) return;
        const release = () => finish(id);
        // afterRun only fires for answered generations. Bound the lifetime even
        // if the worker disappears without an abort or a terminal response.
        const timer = setTimer(() => {
          release();
          if (expired.size >= 256) expired.delete(expired.values().next().value);
          expired.add(id);
        }, 120 * 60_000);
        timer?.unref?.();
        signal?.addEventListener('abort', release, { once: true });
        active.set(id, () => {
          clearTimer(timer);
          signal?.removeEventListener('abort', release);
        });
        engine.beginAutomatic();
        if (engine.snapshot.mode === 'automatic') holders.add(id);
      },
      afterResponse(response, api) {
        if (['error', 'aborted'].includes(response?.stopReason)) finish(api?.taskId);
      },
      afterRun(_, api) { finish(api?.taskId); },
    },
  };
  return {
    hook,
    close() {
      closed = true;
      unsubscribe();
      expired.clear();
      for (const id of active.keys()) finish(id);
      engine.endAutomatic();
    },
  };
}
