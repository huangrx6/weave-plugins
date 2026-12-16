// Durable's generation hooks only need task identity. Never inspect messages or provider data.
export function trackTasks(engine) {
  const running = new Map();
  const listeners = new Set();
  let following;
  function changed() {
    for (const notify of listeners) {
      try {
        notify();
      } catch {
        /* A closed status popover must not interrupt generation. */
      }
    }
  }

  function finish(api) {
    const key = String(api.conversationId);
    const task = running.get(key);
    if (!task || task.id !== api.taskId) return;
    running.delete(key);
    task.detach();
    if (following === task) {
      following = undefined;
      if (engine.snapshot.mode !== 'off') engine.invoke('stop');
    }
    changed();
  }

  return {
    hook: {
      task: 'pi.generation',
      handlers: {
        beforeRequest(_, api, context) {
          if (api?.taskId == null || api.conversationId == null) return;
          const key = String(api.conversationId);
          const signal = context?.abortSignal;
          const previous = running.get(key);
          if (previous?.id === api.taskId) return;
          if (previous) finish({ conversationId: key, taskId: previous.id });
          if (signal?.aborted) return;
          const ref = { conversationId: key, taskId: api.taskId };
          const abort = () => finish(ref);
          signal?.addEventListener('abort', abort, { once: true });
          running.set(key, { id: api.taskId, detach: () => signal?.removeEventListener('abort', abort) });
          changed();
        },
        afterRun(_, api) {
          finish(api);
        },
      },
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    status(context) {
      const task = running.get(String(context?.durableSessionId));
      if (engine.snapshot.mode === 'off') following = undefined;
      return {
        taskRunning: Boolean(task),
        tracking: Boolean(following),
        trackingHere: Boolean(task && following === task),
      };
    },
    invoke(context, method, params) {
      if (method === 'followTask') {
        const task = running.get(String(context?.durableSessionId));
        if (!task) throw new Error('当前聊天没有正在执行的 AI 任务');
        const previous = following;
        following = task;
        try {
          return engine.invoke('startDuration', { minutes: 120 });
        } catch (err) {
          following = previous;
          throw err;
        }
      }
      const previous = following;
      if (['startDuration', 'startIndefinite', 'startUntil', 'stop'].includes(method)) following = undefined;
      let result;
      try {
        result = engine.invoke(method, params);
      } catch (err) {
        following = previous;
        throw err;
      }
      if (method === 'startDuration') {
        engine.invoke('updateOptions', {
          lastMinutes: params.minutes,
          ...(params.pin ? { favoriteMinutes: params.minutes } : {}),
        });
      }
      return result;
    },
    close() {
      for (const task of running.values()) task.detach();
      listeners.clear();
      running.clear();
    },
  };
}
